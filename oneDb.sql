-- VibeCall final PostgreSQL database design
-- Generated from the current Prisma schema and migrations.
-- Company isolation rule: every application table has company_id.

CREATE SCHEMA IF NOT EXISTS "public";

CREATE TYPE "RoomStatus" AS ENUM ('WAITING', 'ACTIVE', 'ENDED');
CREATE TYPE "MeetingEventType" AS ENUM (
  'ROOM_CREATED',
  'USER_JOINED',
  'USER_LEFT',
  'ROOM_FULL_REJECTED',
  'OFFER_SENT',
  'ANSWER_SENT',
  'ICE_CANDIDATE_SENT',
  'MIC_TOGGLED',
  'CAMERA_TOGGLED',
  'CONNECTION_STATE_CHANGED',
  'SOCKET_DISCONNECTED',
  'SOCKET_RECONNECTED',
  'MESSAGE_SENT',
  'MESSAGE_SAVED',
  'MESSAGE_FAILED',
  'MESSAGE_READ',
  'ROOM_ENDED',
  'STARTUP_CLEANUP'
);
CREATE TYPE "UserStatus" AS ENUM ('ONLINE', 'OFFLINE');
CREATE TYPE "ChatRoomType" AS ENUM ('DIRECT', 'GROUP');
CREATE TYPE "ChatMemberRole" AS ENUM ('ADMIN', 'MEMBER');

CREATE TABLE "Room" (
  "id" TEXT NOT NULL,
  "roomCode" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "status" "RoomStatus" NOT NULL DEFAULT 'WAITING',
  "participantCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Participant" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "roomId" TEXT NOT NULL,
  "userId" TEXT,
  "socketId" TEXT NOT NULL,
  "displayName" TEXT,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leftAt" TIMESTAMP(3),
  CONSTRAINT "Participant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MeetingLog" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "roomId" TEXT NOT NULL,
  "eventType" "MeetingEventType" NOT NULL,
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MeetingLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Message" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "roomId" TEXT NOT NULL,
  "senderSocketId" TEXT NOT NULL,
  "senderName" TEXT,
  "clientMessageId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'saved',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MessageRead" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "roomId" TEXT NOT NULL,
  "readerSocketId" TEXT NOT NULL,
  "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MessageRead_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AppUser" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "username" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "displayName" TEXT,
  "status" "UserStatus" NOT NULL DEFAULT 'OFFLINE',
  "lastSeenAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppUser_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatRoom" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "roomCode" TEXT NOT NULL,
  "type" "ChatRoomType" NOT NULL DEFAULT 'GROUP',
  "name" TEXT NOT NULL,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ChatRoom_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatRoomMember" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "roomId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" "ChatMemberRole" NOT NULL DEFAULT 'MEMBER',
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leftAt" TIMESTAMP(3),
  CONSTRAINT "ChatRoomMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatMessage" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "roomId" TEXT NOT NULL,
  "senderId" TEXT NOT NULL,
  "clientMessageId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'saved',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Room_company_id_roomCode_key" ON "Room"("company_id", "roomCode");
CREATE INDEX "Room_company_id_idx" ON "Room"("company_id");
CREATE INDEX "Room_roomCode_idx" ON "Room"("roomCode");
CREATE INDEX "Room_status_idx" ON "Room"("status");
CREATE INDEX "Room_createdAt_idx" ON "Room"("createdAt");

CREATE INDEX "Participant_roomId_idx" ON "Participant"("roomId");
CREATE INDEX "Participant_company_id_idx" ON "Participant"("company_id");
CREATE INDEX "Participant_userId_idx" ON "Participant"("userId");
CREATE INDEX "Participant_socketId_idx" ON "Participant"("socketId");
CREATE INDEX "Participant_leftAt_idx" ON "Participant"("leftAt");

CREATE INDEX "MeetingLog_company_id_idx" ON "MeetingLog"("company_id");
CREATE INDEX "MeetingLog_roomId_idx" ON "MeetingLog"("roomId");
CREATE INDEX "MeetingLog_eventType_idx" ON "MeetingLog"("eventType");
CREATE INDEX "MeetingLog_createdAt_idx" ON "MeetingLog"("createdAt");

CREATE UNIQUE INDEX "Message_senderSocketId_clientMessageId_key" ON "Message"("senderSocketId", "clientMessageId");
CREATE INDEX "Message_company_id_idx" ON "Message"("company_id");
CREATE INDEX "Message_roomId_idx" ON "Message"("roomId");
CREATE INDEX "Message_createdAt_idx" ON "Message"("createdAt");

CREATE UNIQUE INDEX "MessageRead_messageId_readerSocketId_key" ON "MessageRead"("messageId", "readerSocketId");
CREATE INDEX "MessageRead_company_id_idx" ON "MessageRead"("company_id");
CREATE INDEX "MessageRead_roomId_idx" ON "MessageRead"("roomId");
CREATE INDEX "MessageRead_readerSocketId_idx" ON "MessageRead"("readerSocketId");

CREATE UNIQUE INDEX "AppUser_company_id_username_key" ON "AppUser"("company_id", "username");
CREATE INDEX "AppUser_company_id_idx" ON "AppUser"("company_id");
CREATE INDEX "AppUser_username_idx" ON "AppUser"("username");
CREATE INDEX "AppUser_status_idx" ON "AppUser"("status");

CREATE INDEX "ChatRoom_company_id_idx" ON "ChatRoom"("company_id");
CREATE UNIQUE INDEX "ChatRoom_company_id_roomCode_key" ON "ChatRoom"("company_id", "roomCode");
CREATE INDEX "ChatRoom_roomCode_idx" ON "ChatRoom"("roomCode");
CREATE INDEX "ChatRoom_createdBy_idx" ON "ChatRoom"("createdBy");
CREATE INDEX "ChatRoom_createdAt_idx" ON "ChatRoom"("createdAt");

CREATE UNIQUE INDEX "ChatRoomMember_roomId_userId_key" ON "ChatRoomMember"("roomId", "userId");
CREATE INDEX "ChatRoomMember_company_id_idx" ON "ChatRoomMember"("company_id");
CREATE INDEX "ChatRoomMember_roomId_idx" ON "ChatRoomMember"("roomId");
CREATE INDEX "ChatRoomMember_userId_idx" ON "ChatRoomMember"("userId");
CREATE INDEX "ChatRoomMember_leftAt_idx" ON "ChatRoomMember"("leftAt");

CREATE UNIQUE INDEX "ChatMessage_senderId_clientMessageId_key" ON "ChatMessage"("senderId", "clientMessageId");
CREATE INDEX "ChatMessage_company_id_idx" ON "ChatMessage"("company_id");
CREATE INDEX "ChatMessage_roomId_idx" ON "ChatMessage"("roomId");
CREATE INDEX "ChatMessage_senderId_idx" ON "ChatMessage"("senderId");
CREATE INDEX "ChatMessage_createdAt_idx" ON "ChatMessage"("createdAt");

ALTER TABLE "Participant"
  ADD CONSTRAINT "Participant_roomId_fkey"
  FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MeetingLog"
  ADD CONSTRAINT "MeetingLog_roomId_fkey"
  FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Message"
  ADD CONSTRAINT "Message_roomId_fkey"
  FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MessageRead"
  ADD CONSTRAINT "MessageRead_messageId_fkey"
  FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MessageRead"
  ADD CONSTRAINT "MessageRead_roomId_fkey"
  FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ChatRoom"
  ADD CONSTRAINT "ChatRoom_createdBy_fkey"
  FOREIGN KEY ("createdBy") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ChatRoomMember"
  ADD CONSTRAINT "ChatRoomMember_roomId_fkey"
  FOREIGN KEY ("roomId") REFERENCES "ChatRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ChatRoomMember"
  ADD CONSTRAINT "ChatRoomMember_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ChatMessage"
  ADD CONSTRAINT "ChatMessage_roomId_fkey"
  FOREIGN KEY ("roomId") REFERENCES "ChatRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ChatMessage"
  ADD CONSTRAINT "ChatMessage_senderId_fkey"
  FOREIGN KEY ("senderId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
