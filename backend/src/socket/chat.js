import { z } from "zod";
import { prisma } from "../prisma.js";
import { verifyUserToken } from "../utils/token.js";
import { isChatRoomMember, saveChatMessage } from "../services/user-chat.service.js";

const USER_DISCONNECT_GRACE_MS = 10000;
const activeUserSockets = new Map();
const pendingOfflineTimers = new Map();

const joinRoomSchema = z.object({
  roomId: z.string().uuid(),
});

const sendMessageSchema = z.object({
  roomId: z.string().uuid(),
  body: z.string().min(1).max(5000),
  clientMessageId: z.string().min(1).max(100),
});

function safeCallback(callback, payload) {
  if (typeof callback === "function") {
    callback(payload);
  }
}

function clearPendingOffline(userId) {
  const timer = pendingOfflineTimers.get(userId);

  if (timer) {
    clearTimeout(timer);
    pendingOfflineTimers.delete(userId);
  }
}

function pruneActiveSockets({ namespace, userId }) {
  const activeSockets = activeUserSockets.get(userId);
  if (!activeSockets) return null;

  for (const socketId of activeSockets) {
    if (!namespace.sockets.has(socketId)) {
      activeSockets.delete(socketId);
    }
  }

  if (!activeSockets.size) {
    activeUserSockets.delete(userId);
    return null;
  }

  return activeSockets;
}

function scheduleOffline({ namespace, userId }) {
  clearPendingOffline(userId);

  const timer = setTimeout(async () => {
    if (pendingOfflineTimers.get(userId) !== timer) return;
    pendingOfflineTimers.delete(userId);

    const activeSockets = pruneActiveSockets({ namespace, userId });
    if (activeSockets?.size) return;

    await prisma.appUser.update({
      where: { id: userId },
      data: {
        status: "OFFLINE",
        lastSeenAt: new Date(),
      },
    });
  }, USER_DISCONNECT_GRACE_MS);

  pendingOfflineTimers.set(userId, timer);
}

export function setupChatNamespace(io) {
  const chat = io.of("/chat");

  chat.use(async (socket, next) => {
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

  chat.on("connection", async (socket) => {
    const user = socket.data.user;
    const activeSockets = pruneActiveSockets({ namespace: chat, userId: user.id }) || new Set();
    activeSockets.add(socket.id);
    activeUserSockets.set(user.id, activeSockets);

    clearPendingOffline(user.id);

    await prisma.appUser.update({
      where: { id: user.id },
      data: {
        status: "ONLINE",
        lastSeenAt: new Date(),
      },
    });

    socket.join(`chat:user:${user.id}`);

    socket.on("chat:join-room", async (payload, callback) => {
      const parsed = joinRoomSchema.safeParse(payload);

      if (!parsed.success) {
        safeCallback(callback, { ok: false, reason: "INVALID_PAYLOAD" });
        return;
      }

      const allowed = await isChatRoomMember({
        roomId: parsed.data.roomId,
        userId: user.id,
        companyId: user.companyId,
      });

      if (!allowed) {
        safeCallback(callback, { ok: false, reason: "NOT_ALLOWED" });
        return;
      }

      socket.join(`chat:room:${parsed.data.roomId}`);
      safeCallback(callback, { ok: true });

      socket.to(`chat:room:${parsed.data.roomId}`).emit("chat:user-joined", {
        roomId: parsed.data.roomId,
        user,
      });
    });

    socket.on("message:send", async (payload, callback) => {
      const parsed = sendMessageSchema.safeParse(payload);

      if (!parsed.success) {
        safeCallback(callback, { success: false, error: "INVALID_PAYLOAD" });
        return;
      }

      const allowed = await isChatRoomMember({
        roomId: parsed.data.roomId,
        userId: user.id,
        companyId: user.companyId,
      });

      if (!allowed) {
        safeCallback(callback, { success: false, error: "NOT_ALLOWED" });
        return;
      }

      const eventPayload = {
        tempId: parsed.data.clientMessageId,
        clientMessageId: parsed.data.clientMessageId,
        roomId: parsed.data.roomId,
        senderId: user.id,
        sender: user,
        body: parsed.data.body,
        createdAt: new Date().toISOString(),
        status: "sending",
      };

      chat.to(`chat:room:${parsed.data.roomId}`).emit("message:new", eventPayload);
      safeCallback(callback, {
        success: true,
        tempId: parsed.data.clientMessageId,
        status: "sent_to_realtime",
      });

      saveChatMessage({
        roomId: parsed.data.roomId,
        senderId: user.id,
        companyId: user.companyId,
        clientMessageId: parsed.data.clientMessageId,
        body: parsed.data.body,
      })
        .then((message) => {
          chat.to(`chat:room:${parsed.data.roomId}`).emit("message:saved", {
            clientMessageId: parsed.data.clientMessageId,
            messageId: message.id,
            roomId: parsed.data.roomId,
            status: "saved",
            savedAt: message.createdAt,
          });
        })
        .catch((error) => {
          console.error("chat message save failed", error);
          socket.emit("message:failed", {
            clientMessageId: parsed.data.clientMessageId,
            roomId: parsed.data.roomId,
            status: "failed",
          });
        });
    });

    socket.on("typing:start", async (payload) => {
      const parsed = joinRoomSchema.safeParse(payload);
      if (!parsed.success) return;

      const allowed = await isChatRoomMember({
        roomId: parsed.data.roomId,
        userId: user.id,
        companyId: user.companyId,
      });

      if (!allowed) return;

      socket.to(`chat:room:${parsed.data.roomId}`).emit("typing:start", {
        roomId: parsed.data.roomId,
        user,
      });
    });

    socket.on("typing:stop", async (payload) => {
      const parsed = joinRoomSchema.safeParse(payload);
      if (!parsed.success) return;

      const allowed = await isChatRoomMember({
        roomId: parsed.data.roomId,
        userId: user.id,
        companyId: user.companyId,
      });

      if (!allowed) return;

      socket.to(`chat:room:${parsed.data.roomId}`).emit("typing:stop", {
        roomId: parsed.data.roomId,
        userId: user.id,
      });
    });

    socket.on("heartbeat", async () => {
      await prisma.appUser.update({
        where: { id: user.id },
        data: {
          status: "ONLINE",
          lastSeenAt: new Date(),
        },
      });
    });

    socket.on("disconnect", async () => {
      const activeSocketsForUser = activeUserSockets.get(user.id);

      if (activeSocketsForUser) {
        activeSocketsForUser.delete(socket.id);
      }

      pruneActiveSockets({ namespace: chat, userId: user.id });
      const prunedSocketsForUser = activeUserSockets.get(user.id);

      if (prunedSocketsForUser?.size) {
        await prisma.appUser.update({
          where: { id: user.id },
          data: { lastSeenAt: new Date() },
        });
        return;
      }

      activeUserSockets.delete(user.id);
      scheduleOffline({ namespace: chat, userId: user.id });
    });
  });
}
