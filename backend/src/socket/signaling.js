import { z } from "zod";
import { prisma } from "../prisma.js";
import { verifyUserToken } from "../utils/token.js";
import { joinRoomTransaction, leaveRoomIfSocketStillActive, leaveRoomBySocket } from "../services/room.service.js";
import { logMeetingEvent } from "../services/log.service.js";
import { getActiveParticipant, markMessageRead, saveMessage } from "../services/call-room-chat.service.js";

const DISCONNECT_GRACE_MS = 10000;
const pendingCallLeaves = new Map();

const joinRoomSchema = z.object({
  roomCode: z.string().min(3).max(32),
  displayName: z.string().min(1).max(80).optional(),
});

const roomCodeOnlySchema = z.object({
  roomCode: z.string().min(3).max(32),
});

const mediaToggleSchema = z.object({
  roomCode: z.string().min(3).max(32),
  type: z.enum(["mic", "camera"]),
  enabled: z.boolean(),
});

const connectionStateSchema = z.object({
  roomCode: z.string().min(3).max(32).optional(),
  state: z.string().max(40),
});

const sendMessageSchema = z.object({
  roomCode: z.string().min(3).max(32).optional(),
  body: z.string().min(1).max(5000),
  clientMessageId: z.string().min(1).max(100),
});

const typingSchema = z.object({
  roomCode: z.string().min(3).max(32).optional(),
});

const messageReadSchema = z.object({
  roomCode: z.string().min(3).max(32).optional(),
  messageId: z.string().uuid(),
});

function safeCallback(callback, payload) {
  if (typeof callback === "function") {
    callback(payload);
  }
}

function serializeParticipant(participant) {
  return {
    id: participant.socketId,
    socketId: participant.socketId,
    name: participant.displayName || "Guest",
    displayName: participant.displayName || "Guest",
    joinedAt: participant.joinedAt,
  };
}

function clearPendingLeave(userId, roomCode) {
  const key = `${userId}:${roomCode}`;
  const timer = pendingCallLeaves.get(key);

  if (timer) {
    clearTimeout(timer);
    pendingCallLeaves.delete(key);
  }
}

function schedulePendingLeave({ io, socket, roomCode, roomId, userId }) {
  const key = `${userId}:${roomCode}`;
  clearPendingLeave(userId, roomCode);

  const timer = setTimeout(async () => {
    if (pendingCallLeaves.get(key) !== timer) return;
    pendingCallLeaves.delete(key);

    try {
      const result = await leaveRoomIfSocketStillActive({
        socketId: socket.id,
        roomId,
        reason: "disconnect-timeout",
      });

      if (result) {
        socket.to(roomCode).emit("peer-left", { socketId: socket.id });
        await emitParticipantUpdate(io, roomCode, result);
      }
    } catch (error) {
      console.error("disconnect grace cleanup failed", error);
    }
  }, DISCONNECT_GRACE_MS);

  pendingCallLeaves.set(key, timer);
}

function isCurrentRoom(socket, roomCode) {
  return Boolean(socket.data.roomId && socket.data.roomCode === roomCode);
}

async function emitParticipantUpdate(io, roomCode, result) {
  const participants = (result?.participants || []).map(serializeParticipant);

  io.to(roomCode).emit("participant-update", {
    activeCount: result?.activeCount || participants.length,
    participants,
  });

  io.to(roomCode).emit("participant-list", participants);
}

export function setupSignaling(io) {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;

      if (!token) {
        return next(new Error("Unauthorized"));
      }

      const decoded = verifyUserToken(token);
      const user = await prisma.appUser.findUnique({
        where: { id: decoded.userId },
        select: {
          id: true,
          companyId: true,
          username: true,
          displayName: true,
        },
      });

      if (!user) {
        return next(new Error("Unauthorized"));
      }

      socket.data.user = user;
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    socket.on("join-room", async (payload, callback) => {
      const parsed = joinRoomSchema.safeParse(payload);

      if (!parsed.success) {
        safeCallback(callback, { ok: false, reason: "INVALID_PAYLOAD" });
        socket.emit("room-error", { reason: "INVALID_PAYLOAD" });
        return;
      }

      try {
        const { roomCode, displayName } = parsed.data;
        const user = socket.data.user;
        clearPendingLeave(user.id, roomCode);

        const result = await joinRoomTransaction({
          roomCode,
          companyId: user.companyId,
          userId: user.id,
          socketId: socket.id,
          displayName: displayName || user.displayName || user.username,
        });

        if (!result.ok) {
          safeCallback(callback, {
            ok: false,
            reason: result.reason,
            activeCount: result.activeCount || 0,
          });
          socket.emit("room-error", { reason: result.reason });
          return;
        }

        socket.join(roomCode);
        socket.data.roomCode = roomCode;
        socket.data.roomId = result.room.id;
        socket.data.displayName = displayName || user.displayName || user.username || "Guest";

        safeCallback(callback, {
          ok: true,
          room: result.room,
          participant: serializeParticipant(result.participant),
          activeCount: result.activeCount,
          participants: (result.participants || []).map(serializeParticipant),
        });

        await emitParticipantUpdate(io, roomCode, result);
        if (result.reconnected) {
          await logMeetingEvent({
            roomId: result.room.id,
            eventType: "SOCKET_RECONNECTED",
            payload: { socketId: socket.id, userId: user.id },
          });
        }
        socket.to(roomCode).emit("peer-joined", {
          socketId: socket.id,
          displayName: socket.data.displayName,
          activeCount: result.activeCount,
        });
      } catch (error) {
        console.error("join-room failed", error);
        safeCallback(callback, { ok: false, reason: "JOIN_FAILED" });
        socket.emit("room-error", { reason: "JOIN_FAILED" });
      }
    });

    socket.on("offer", async (payload) => {
      const parsed = roomCodeOnlySchema.safeParse(payload);
      if (!parsed.success || !isCurrentRoom(socket, parsed.data.roomCode)) return;

      await logMeetingEvent({
        roomId: socket.data.roomId,
        eventType: "OFFER_SENT",
        payload: { socketId: socket.id },
      });

      socket.to(parsed.data.roomCode).emit("offer", {
        offer: payload.offer,
        from: socket.id,
      });
    });

    socket.on("answer", async (payload) => {
      const parsed = roomCodeOnlySchema.safeParse(payload);
      if (!parsed.success || !isCurrentRoom(socket, parsed.data.roomCode)) return;

      await logMeetingEvent({
        roomId: socket.data.roomId,
        eventType: "ANSWER_SENT",
        payload: { socketId: socket.id },
      });

      socket.to(parsed.data.roomCode).emit("answer", {
        answer: payload.answer,
        from: socket.id,
      });
    });

    socket.on("ice-candidate", async (payload) => {
      const parsed = roomCodeOnlySchema.safeParse(payload);
      if (!parsed.success || !isCurrentRoom(socket, parsed.data.roomCode)) return;

      await logMeetingEvent({
        roomId: socket.data.roomId,
        eventType: "ICE_CANDIDATE_SENT",
        payload: {
          socketId: socket.id,
          candidateType: payload.candidate?.type,
          protocol: payload.candidate?.protocol,
        },
      });

      socket.to(parsed.data.roomCode).emit("ice-candidate", {
        candidate: payload.candidate,
        from: socket.id,
      });
    });

    socket.on("media-toggle", async (payload) => {
      const parsed = mediaToggleSchema.safeParse(payload);
      if (!parsed.success || !isCurrentRoom(socket, parsed.data.roomCode)) return;

      await logMeetingEvent({
        roomId: socket.data.roomId,
        eventType: parsed.data.type === "mic" ? "MIC_TOGGLED" : "CAMERA_TOGGLED",
        payload: {
          socketId: socket.id,
          enabled: parsed.data.enabled,
        },
      });

      socket.to(parsed.data.roomCode).emit("media-toggle", {
        socketId: socket.id,
        type: parsed.data.type,
        enabled: parsed.data.enabled,
      });
    });

    socket.on("connection-state", async (payload) => {
      const parsed = connectionStateSchema.safeParse(payload);
      if (!parsed.success || (parsed.data.roomCode && !isCurrentRoom(socket, parsed.data.roomCode)) || !socket.data.roomId) return;

      await logMeetingEvent({
        roomId: socket.data.roomId,
        eventType: "CONNECTION_STATE_CHANGED",
        payload: {
          socketId: socket.id,
          state: parsed.data.state,
        },
      });
    });

    socket.on("message:send", async (payload, callback) => {
      const parsed = sendMessageSchema.safeParse(payload);

      if (!parsed.success || !isCurrentRoom(socket, parsed.data.roomCode)) {
        safeCallback(callback, { success: false, error: "INVALID_PAYLOAD" });
        return;
      }

      try {
        const participant = await getActiveParticipant({
          roomId: socket.data.roomId,
          socketId: socket.id,
        });

        if (!participant) {
          safeCallback(callback, { success: false, error: "NOT_ALLOWED" });
          return;
        }

        const now = new Date().toISOString();
        const eventPayload = {
          tempId: parsed.data.clientMessageId,
          clientMessageId: parsed.data.clientMessageId,
          roomCode: socket.data.roomCode,
          roomId: socket.data.roomId,
          companyId: socket.data.user.companyId,
          senderSocketId: socket.id,
          senderName: socket.data.displayName || "Guest",
          body: parsed.data.body,
          createdAt: now,
          status: "sending",
        };

        io.to(socket.data.roomCode).emit("message:new", eventPayload);

        await logMeetingEvent({
          roomId: socket.data.roomId,
          eventType: "MESSAGE_SENT",
          payload: {
            clientMessageId: parsed.data.clientMessageId,
            senderSocketId: socket.id,
          },
        });

        safeCallback(callback, {
          success: true,
          tempId: parsed.data.clientMessageId,
          status: "sent_to_realtime",
        });

        saveMessage({
          roomId: socket.data.roomId,
          companyId: socket.data.user.companyId,
          senderSocketId: socket.id,
          senderName: socket.data.displayName || "Guest",
          clientMessageId: parsed.data.clientMessageId,
          body: parsed.data.body,
        })
          .then((saved) => {
            io.to(socket.data.roomCode).emit("message:saved", {
              clientMessageId: parsed.data.clientMessageId,
              messageId: saved.id,
              roomCode: socket.data.roomCode,
              roomId: socket.data.roomId,
              status: "saved",
              savedAt: saved.createdAt,
            });
          })
          .catch(async (error) => {
            console.error("message save failed", error);
            await logMeetingEvent({
              roomId: socket.data.roomId,
              eventType: "MESSAGE_FAILED",
              payload: {
                clientMessageId: parsed.data.clientMessageId,
                senderSocketId: socket.id,
              },
            });
            socket.emit("message:failed", {
              clientMessageId: parsed.data.clientMessageId,
              roomCode: socket.data.roomCode,
              roomId: socket.data.roomId,
              status: "failed",
            });
          });
      } catch (error) {
        console.error("message:send failed", error);
        safeCallback(callback, { success: false, error: "MESSAGE_SEND_FAILED" });
      }
    });

    socket.on("typing:start", async (payload) => {
      const parsed = typingSchema.safeParse(payload);
      if (!parsed.success || !isCurrentRoom(socket, parsed.data.roomCode)) return;

      const participant = await getActiveParticipant({
        roomId: socket.data.roomId,
        socketId: socket.id,
      });

      if (!participant) return;

      socket.to(socket.data.roomCode).emit("typing:start", {
        roomCode: socket.data.roomCode,
        roomId: socket.data.roomId,
        socketId: socket.id,
        displayName: socket.data.displayName || "Guest",
      });
    });

    socket.on("typing:stop", async (payload) => {
      const parsed = typingSchema.safeParse(payload);
      if (!parsed.success || !isCurrentRoom(socket, parsed.data.roomCode)) return;

      const participant = await getActiveParticipant({
        roomId: socket.data.roomId,
        socketId: socket.id,
      });

      if (!participant) return;

      socket.to(socket.data.roomCode).emit("typing:stop", {
        roomCode: socket.data.roomCode,
        roomId: socket.data.roomId,
        socketId: socket.id,
      });
    });

    socket.on("message:read", async (payload) => {
      const parsed = messageReadSchema.safeParse(payload);
      if (!parsed.success || !isCurrentRoom(socket, parsed.data.roomCode)) return;

      const result = await markMessageRead({
        roomId: socket.data.roomId,
        messageId: parsed.data.messageId,
        readerSocketId: socket.id,
      });

      if (!result.ok) return;

      socket.to(socket.data.roomCode).emit("message:read", {
        roomCode: socket.data.roomCode,
        roomId: socket.data.roomId,
        messageId: parsed.data.messageId,
        socketId: socket.id,
        readAt: result.read.readAt,
      });
    });

    socket.on("leave-room", async (payload, callback) => {
      const parsed = roomCodeOnlySchema.safeParse(payload);
      const roomCode =
        parsed.success && parsed.data.roomCode === socket.data.roomCode ? parsed.data.roomCode : socket.data.roomCode;

      try {
        if (socket.data.user?.id && roomCode) {
          clearPendingLeave(socket.data.user.id, roomCode);
        }

        const result = await leaveRoomBySocket(socket.id, "leave-room");
        if (roomCode) {
          socket.leave(roomCode);
          socket.to(roomCode).emit("peer-left", { socketId: socket.id });
          await emitParticipantUpdate(io, roomCode, result);
        }
        socket.data.roomCode = null;
        socket.data.roomId = null;
        safeCallback(callback, { ok: true });
      } catch (error) {
        console.error("leave-room failed", error);
        safeCallback(callback, { ok: false, reason: "LEAVE_FAILED" });
      }
    });

    socket.on("disconnect", async (reason) => {
      const roomCode = socket.data.roomCode;
      const roomId = socket.data.roomId;
      const userId = socket.data.user?.id;

      try {
        if (roomId) {
          await logMeetingEvent({
            roomId,
            eventType: "SOCKET_DISCONNECTED",
            payload: { socketId: socket.id, reason },
          });
        }

        if (roomCode && roomId && userId) {
          schedulePendingLeave({ io, socket, roomCode, roomId, userId });
        }
      } catch (error) {
        console.error("disconnect cleanup failed", error);
      }
    });
  });
}
