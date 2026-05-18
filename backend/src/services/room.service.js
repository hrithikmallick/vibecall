import { prisma } from "../prisma.js";
import { generateRoomCode } from "../utils/roomCode.js";
import { logMeetingEvent } from "./log.service.js";

const MAX_PARTICIPANTS = 2;

export async function createRoom({ companyId }) {
  for (let i = 0; i < 5; i += 1) {
    const roomCode = generateRoomCode();

    try {
      const room = await prisma.room.create({
        data: {
          roomCode,
          companyId,
          status: "WAITING",
          participantCount: 0,
        },
      });

      await logMeetingEvent({
        roomId: room.id,
        companyId,
        eventType: "ROOM_CREATED",
        payload: { roomCode, companyId },
      });

      return room;
    } catch (error) {
      if (i === 4) throw error;
    }
  }

  throw new Error("Failed to create unique room code");
}

export async function getRoomByCode({ roomCode, companyId }) {
  return prisma.room.findUnique({
    where: {
      companyId_roomCode: {
        companyId,
        roomCode,
      },
    },
    include: {
      participants: {
        where: { companyId, leftAt: null },
        orderBy: { joinedAt: "asc" },
      },
    },
  });
}

export async function getRoomLogs({ roomCode, companyId }) {
  const room = await prisma.room.findUnique({
    where: {
      companyId_roomCode: {
        companyId,
        roomCode,
      },
    },
    select: { id: true, companyId: true },
  });

  if (!room) return null;

  return prisma.meetingLog.findMany({
    where: { roomId: room.id, companyId: room.companyId },
    orderBy: { createdAt: "asc" },
  });
}

export async function joinRoomTransaction({ roomCode, companyId, userId, socketId, displayName }) {
  if (!roomCode || !companyId || !userId || !socketId) {
    return { ok: false, reason: "INVALID_PAYLOAD" };
  }

  return prisma.$transaction(async (tx) => {
    const lockedRooms = await tx.$queryRaw`
      SELECT id
      FROM "Room"
      WHERE "roomCode" = ${roomCode}
      AND "company_id" = ${companyId}
      FOR UPDATE
    `;

    if (!lockedRooms.length) {
      return { ok: false, reason: "ROOM_NOT_FOUND" };
    }

    const room = await tx.room.findUnique({
      where: {
        companyId_roomCode: {
          companyId,
          roomCode,
        },
      },
    });

    if (!room || room.status === "ENDED") {
      return { ok: false, reason: "ROOM_NOT_FOUND" };
    }

    const existingParticipant = await tx.participant.findFirst({
      where: {
        roomId: room.id,
        companyId,
        userId,
        leftAt: null,
      },
    });

    if (existingParticipant) {
      const updatedParticipant =
        existingParticipant.socketId === socketId
          ? existingParticipant
          : await tx.participant.update({
              where: { id: existingParticipant.id },
              data: {
                socketId,
                displayName: displayName || existingParticipant.displayName || "Guest",
              },
            });

      const activeParticipants = await tx.participant.findMany({
        where: {
          roomId: room.id,
          companyId,
          leftAt: null,
        },
        orderBy: { joinedAt: "asc" },
      });

      return {
        ok: true,
        room,
        participant: updatedParticipant,
        activeCount: activeParticipants.length,
        participants: activeParticipants.map((participant) =>
          participant.id === updatedParticipant.id ? updatedParticipant : participant,
        ),
        alreadyJoined: true,
        reconnected: existingParticipant.socketId !== socketId,
      };
    }

    const activeParticipants = await tx.participant.findMany({
      where: {
        roomId: room.id,
        companyId,
        leftAt: null,
      },
      orderBy: { joinedAt: "asc" },
    });

    if (activeParticipants.length >= MAX_PARTICIPANTS) {
      await tx.meetingLog.create({
        data: {
          companyId,
          roomId: room.id,
          eventType: "ROOM_FULL_REJECTED",
          payload: {
            socketId,
            userId,
            displayName: displayName || "Guest",
            activeCount: activeParticipants.length,
          },
        },
      });

      return {
        ok: false,
        reason: "ROOM_FULL",
        room,
        activeCount: activeParticipants.length,
      };
    }

    const participant = await tx.participant.create({
      data: {
        companyId,
        roomId: room.id,
        userId,
        socketId,
        displayName: displayName || "Guest",
      },
    });

    const nextCount = activeParticipants.length + 1;

    const updatedRoom = await tx.room.update({
      where: { id: room.id },
      data: {
        participantCount: nextCount,
        status: nextCount >= MAX_PARTICIPANTS ? "ACTIVE" : "WAITING",
        endedAt: null,
      },
    });

    await tx.meetingLog.create({
      data: {
        companyId,
        roomId: room.id,
        eventType: "USER_JOINED",
        payload: {
          socketId,
          userId,
          displayName: displayName || "Guest",
          activeCount: nextCount,
        },
      },
    });

    return {
      ok: true,
      room: updatedRoom,
      participant,
      activeCount: nextCount,
      participants: [...activeParticipants, participant],
    };
  });
}

export async function leaveRoomBySocket(socketId, reason = "disconnect") {
  if (!socketId) return null;

  const participant = await prisma.participant.findFirst({
    where: {
      socketId,
      leftAt: null,
    },
    include: {
      room: true,
    },
  });

  if (!participant) return null;

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT id
      FROM "Room"
      WHERE id = ${participant.roomId}
      FOR UPDATE
    `;

    const updatedParticipant = await tx.participant.update({
      where: { id: participant.id },
      data: {
        leftAt: new Date(),
      },
    });

    const activeParticipants = await tx.participant.findMany({
      where: {
        roomId: participant.roomId,
        companyId: participant.companyId,
        leftAt: null,
      },
      orderBy: { joinedAt: "asc" },
    });

    const updatedRoom = await tx.room.update({
      where: { id: participant.roomId },
      data: {
        participantCount: activeParticipants.length,
        status: activeParticipants.length >= MAX_PARTICIPANTS ? "ACTIVE" : "WAITING",
      },
    });

    await tx.meetingLog.create({
      data: {
        companyId: participant.companyId,
        roomId: participant.roomId,
        eventType: "USER_LEFT",
        payload: {
          socketId,
          displayName: participant.displayName,
          activeCount: activeParticipants.length,
          reason,
        },
      },
    });

    return {
      participant: updatedParticipant,
      room: updatedRoom,
      activeCount: activeParticipants.length,
      participants: activeParticipants,
    };
  });
}

export async function leaveRoomIfSocketStillActive({ socketId, roomId, reason = "disconnect" }) {
  if (!socketId || !roomId) return null;

  const participant = await prisma.participant.findFirst({
    where: {
      socketId,
      roomId,
      leftAt: null,
    },
  });

  if (!participant) return null;

  return leaveRoomBySocket(socketId, reason);
}

export async function cleanupStaleActiveParticipantsOnStartup() {
  const activeParticipants = await prisma.participant.findMany({
    where: { leftAt: null },
    select: {
      id: true,
      companyId: true,
      roomId: true,
      socketId: true,
    },
  });

  if (!activeParticipants.length) return;

  await prisma.$transaction(async (tx) => {
    await tx.participant.updateMany({
      where: { leftAt: null },
      data: { leftAt: new Date() },
    });

    await tx.room.updateMany({
      data: {
        participantCount: 0,
        status: "WAITING",
      },
    });

    const uniqueRoomIds = [...new Set(activeParticipants.map((p) => p.roomId))];

    for (const roomId of uniqueRoomIds) {
      await tx.meetingLog.create({
        data: {
          companyId: activeParticipants.find((p) => p.roomId === roomId)?.companyId || "test",
          roomId,
          eventType: "STARTUP_CLEANUP",
          payload: {
            message: "Marked stale active participants as left after backend restart.",
          },
        },
      });
    }
  });
}
