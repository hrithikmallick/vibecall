import { prisma } from "../prisma.js";
import { generateRoomCode } from "../utils/roomCode.js";

export function serializeChatUser(user) {
  return {
    id: user.id,
    companyId: user.companyId,
    username: user.username,
    displayName: user.displayName,
    status: user.status,
    lastSeenAt: user.lastSeenAt,
  };
}

export function serializeChatRoom(room) {
  return {
    id: room.id,
    companyId: room.companyId,
    roomCode: room.roomCode,
    name: room.name,
    type: room.type,
    createdBy: room.createdBy,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    members: (room.members || []).map((member) => ({
      id: member.id,
      companyId: member.companyId,
      role: member.role,
      joinedAt: member.joinedAt,
      leftAt: member.leftAt,
      user: member.user ? serializeChatUser(member.user) : undefined,
    })),
    lastMessage: room.messages?.[0] ? serializeChatMessage(room.messages[0]) : null,
  };
}

export function serializeChatMessage(message) {
  return {
    id: message.id,
    companyId: message.companyId,
    roomId: message.roomId,
    senderId: message.senderId,
    sender: message.sender ? serializeChatUser(message.sender) : undefined,
    clientMessageId: message.clientMessageId,
    body: message.body,
    status: message.status,
    createdAt: message.createdAt,
  };
}

export async function listUsers({ currentUserId, companyId }) {
  const users = await prisma.appUser.findMany({
    where: {
      companyId,
      id: { not: currentUserId },
    },
    orderBy: { username: "asc" },
    select: {
      id: true,
      companyId: true,
      username: true,
      displayName: true,
      status: true,
      lastSeenAt: true,
    },
  });

  return users.map(serializeChatUser);
}

export async function createChatRoom({ userId, companyId, name, memberIds }) {
  const uniqueMemberIds = [...new Set([userId, ...(memberIds || [])])];

  const validUsers = await prisma.appUser.findMany({
    where: {
      companyId,
      id: { in: uniqueMemberIds },
    },
    select: { id: true },
  });

  if (validUsers.length !== uniqueMemberIds.length) {
    return { ok: false, reason: "INVALID_MEMBERS" };
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const room = await prisma.chatRoom.create({
        data: {
          companyId,
          roomCode: generateRoomCode(),
          name: name?.trim() || "New chat",
          type: uniqueMemberIds.length > 2 ? "GROUP" : "DIRECT",
          createdBy: userId,
          members: {
            create: uniqueMemberIds.map((memberId) => ({
              companyId,
              userId: memberId,
              role: memberId === userId ? "ADMIN" : "MEMBER",
            })),
          },
        },
        include: chatRoomInclude,
      });

      return { ok: true, room: serializeChatRoom(room) };
    } catch (error) {
      if (error?.code !== "P2002") throw error;
    }
  }

  return { ok: false, reason: "ROOM_CODE_COLLISION" };
}

const chatRoomInclude = {
  members: {
    where: { leftAt: null },
    include: { user: true },
    orderBy: { joinedAt: "asc" },
  },
  messages: {
    take: 1,
    orderBy: { createdAt: "desc" },
    include: { sender: true },
  },
};

function activeMemberWhere({ userId, companyId }) {
  return {
    userId,
    companyId,
    leftAt: null,
  };
}

async function getManageableChatRoomByCode({ roomCode, userId, companyId }) {
  const room = await prisma.chatRoom.findFirst({
    where: {
      roomCode: roomCode.toUpperCase(),
      companyId,
      members: {
        some: {
          ...activeMemberWhere({ userId, companyId }),
          role: "ADMIN",
        },
      },
    },
    include: chatRoomInclude,
  });

  return room;
}

export async function getAssignedChatRoomByCode({ roomCode, userId, companyId }) {
  const room = await prisma.chatRoom.findFirst({
    where: {
      roomCode: roomCode.toUpperCase(),
      companyId,
      members: {
        some: activeMemberWhere({ userId, companyId }),
      },
    },
    include: chatRoomInclude,
  });

  return room ? serializeChatRoom(room) : null;
}

export async function addChatRoomMembersByCode({ roomCode, userId, companyId, memberIds }) {
  const room = await getManageableChatRoomByCode({ roomCode, userId, companyId });

  if (!room) {
    return { ok: false, reason: "NOT_ALLOWED" };
  }

  const uniqueMemberIds = [...new Set(memberIds || [])].filter((memberId) => memberId !== userId);

  if (!uniqueMemberIds.length) {
    const updatedRoom = await getAssignedChatRoomByCode({ roomCode, userId, companyId });
    return { ok: true, room: updatedRoom };
  }

  const validUsers = await prisma.appUser.findMany({
    where: {
      companyId,
      id: { in: uniqueMemberIds },
    },
    select: { id: true },
  });

  if (validUsers.length !== uniqueMemberIds.length) {
    return { ok: false, reason: "INVALID_MEMBERS" };
  }

  await prisma.$transaction(
    uniqueMemberIds.map((memberId) =>
      prisma.chatRoomMember.upsert({
        where: {
          roomId_userId: {
            roomId: room.id,
            userId: memberId,
          },
        },
        update: {
          companyId,
          leftAt: null,
          role: "MEMBER",
          joinedAt: new Date(),
        },
        create: {
          companyId,
          roomId: room.id,
          userId: memberId,
          role: "MEMBER",
        },
      }),
    ),
  );

  await prisma.chatRoom.update({
    where: { id: room.id },
    data: { updatedAt: new Date() },
  });

  const updatedRoom = await getAssignedChatRoomByCode({ roomCode, userId, companyId });
  return { ok: true, room: updatedRoom };
}

export async function removeChatRoomMemberByCode({ roomCode, userId, companyId, memberId }) {
  const room = await getManageableChatRoomByCode({ roomCode, userId, companyId });

  if (!room) {
    return { ok: false, reason: "NOT_ALLOWED" };
  }

  if (memberId === room.createdBy) {
    return { ok: false, reason: "CANNOT_REMOVE_CREATOR" };
  }

  const activeMemberCount = await prisma.chatRoomMember.count({
    where: {
      roomId: room.id,
      companyId,
      leftAt: null,
    },
  });

  if (activeMemberCount <= 1) {
    return { ok: false, reason: "LAST_MEMBER" };
  }

  const result = await prisma.chatRoomMember.updateMany({
    where: {
      roomId: room.id,
      companyId,
      userId: memberId,
      leftAt: null,
    },
    data: {
      leftAt: new Date(),
    },
  });

  if (result.count === 0) {
    return { ok: false, reason: "MEMBER_NOT_FOUND" };
  }

  await prisma.chatRoom.update({
    where: { id: room.id },
    data: { updatedAt: new Date() },
  });

  const updatedRoom = await getAssignedChatRoomByCode({ roomCode, userId, companyId });
  return { ok: true, room: updatedRoom };
}

export async function listAssignedChatRooms({ userId, companyId }) {
  const rooms = await prisma.chatRoom.findMany({
    where: {
      companyId,
      members: {
        some: {
          userId,
          leftAt: null,
        },
      },
    },
    include: chatRoomInclude,
    orderBy: { updatedAt: "desc" },
  });

  return rooms.map(serializeChatRoom);
}

export async function getAssignedChatRoom({ roomId, userId, companyId }) {
  const room = await prisma.chatRoom.findFirst({
    where: {
      id: roomId,
      companyId,
      members: {
        some: {
          userId,
          leftAt: null,
        },
      },
    },
    include: chatRoomInclude,
  });

  return room ? serializeChatRoom(room) : null;
}

export async function isChatRoomMember({ roomId, userId, companyId }) {
  const member = await prisma.chatRoomMember.findFirst({
    where: {
      roomId,
      companyId,
      userId,
      leftAt: null,
      room: {
        companyId,
      },
    },
  });

  return Boolean(member);
}

export async function getChatMessages({ roomId, userId, companyId, limit = 50, before }) {
  const allowed = await isChatRoomMember({ roomId, userId, companyId });

  if (!allowed) {
    return { ok: false, reason: "NOT_ALLOWED" };
  }

  const take = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const messages = await prisma.chatMessage.findMany({
    where: {
      companyId,
      roomId,
      room: {
        companyId,
      },
      ...(before ? { createdAt: { lt: new Date(before) } } : {}),
    },
    include: { sender: true },
    orderBy: { createdAt: "desc" },
    take,
  });

  return {
    ok: true,
    messages: messages.reverse().map(serializeChatMessage),
  };
}

export async function saveChatMessage({ roomId, senderId, companyId, clientMessageId, body }) {
  const allowed = await isChatRoomMember({ roomId, userId: senderId, companyId });

  if (!allowed) {
    throw new Error("NOT_ALLOWED");
  }

  const message = await prisma.chatMessage.upsert({
    where: {
      senderId_clientMessageId: {
        senderId,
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
      senderId,
      clientMessageId,
      body,
      status: "saved",
    },
    include: { sender: true },
  });

  await prisma.chatRoom.update({
    where: { id: roomId },
    data: { updatedAt: new Date() },
  });

  return serializeChatMessage(message);
}

export async function cleanupOnlineUsersOnStartup() {
  await prisma.appUser.updateMany({
    where: { status: "ONLINE" },
    data: {
      status: "OFFLINE",
      lastSeenAt: new Date(),
    },
  });
}

export async function cleanupZombieUsers({ olderThanMs = 90000 } = {}) {
  const cutoff = new Date(Date.now() - olderThanMs);

  return prisma.appUser.updateMany({
    where: {
      status: "ONLINE",
      lastSeenAt: {
        lt: cutoff,
      },
    },
    data: {
      status: "OFFLINE",
      lastSeenAt: new Date(),
    },
  });
}
