import { prisma } from "../prisma.js";
import { logMeetingEvent } from "./log.service.js";

export async function getActiveParticipant({ roomId, socketId }) {
  if (!roomId || !socketId) return null;

  return prisma.participant.findFirst({
    where: {
      roomId,
      socketId,
      leftAt: null,
    },
  });
}

export async function getActiveParticipantByRoomCode({ roomCode, companyId, socketId }) {
  if (!roomCode || !companyId || !socketId) return null;

  return prisma.participant.findFirst({
    where: {
      socketId,
      leftAt: null,
      room: {
        roomCode,
        companyId,
      },
    },
    include: {
      room: true,
    },
  });
}

export async function getRoomMessages({ roomCode, companyId, socketId, limit = 50, before }) {
  const participant = await getActiveParticipantByRoomCode({ roomCode, companyId, socketId });

  if (!participant) {
    return { ok: false, reason: "NOT_ALLOWED" };
  }

  const take = Math.min(Math.max(Number(limit) || 50, 1), 100);

  const messages = await prisma.message.findMany({
    where: {
      companyId,
      roomId: participant.roomId,
      ...(before ? { createdAt: { lt: new Date(before) } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take,
    include: {
      reads: {
        where: { companyId },
      },
    },
  });

  return {
    ok: true,
    messages: messages.reverse().map(serializeMessage),
  };
}

export function serializeMessage(message) {
  return {
    id: message.id,
    companyId: message.companyId,
    roomId: message.roomId,
    senderSocketId: message.senderSocketId,
    senderName: message.senderName || "Guest",
    clientMessageId: message.clientMessageId,
    body: message.body,
    status: message.status,
    createdAt: message.createdAt,
    reads: (message.reads || []).map((read) => ({
      readerSocketId: read.readerSocketId,
      companyId: read.companyId,
      readAt: read.readAt,
    })),
  };
}

export async function saveMessage({ roomId, companyId, senderSocketId, senderName, clientMessageId, body }) {
  const saved = await prisma.message.upsert({
    where: {
      senderSocketId_clientMessageId: {
        senderSocketId,
        clientMessageId,
      },
    },
    update: {
      body,
      status: "saved",
    },
    create: {
      companyId,
      roomId,
      senderSocketId,
      senderName,
      clientMessageId,
      body,
      status: "saved",
    },
  });

  await logMeetingEvent({
    roomId,
    companyId,
    eventType: "MESSAGE_SAVED",
    payload: {
      messageId: saved.id,
      clientMessageId,
      senderSocketId,
    },
  });

  return saved;
}

export async function markMessageRead({ roomId, messageId, readerSocketId }) {
  const participant = await getActiveParticipant({ roomId, socketId: readerSocketId });

  if (!participant) {
    return { ok: false, reason: "NOT_ALLOWED" };
  }

  const message = await prisma.message.findFirst({
    where: {
      id: messageId,
      roomId,
      companyId: participant.companyId,
    },
  });

  if (!message) {
    return { ok: false, reason: "MESSAGE_NOT_FOUND" };
  }

  const read = await prisma.messageRead.upsert({
    where: {
      messageId_readerSocketId: {
        messageId,
        readerSocketId,
      },
    },
    update: {
      readAt: new Date(),
    },
    create: {
      companyId: participant.companyId,
      messageId,
      roomId,
      readerSocketId,
    },
  });

  await logMeetingEvent({
    roomId,
    companyId: participant.companyId,
    eventType: "MESSAGE_READ",
    payload: {
      messageId,
      readerSocketId,
    },
  });

  return { ok: true, read };
}
