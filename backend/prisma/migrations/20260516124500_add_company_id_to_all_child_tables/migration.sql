ALTER TABLE "Participant" ADD COLUMN "company_id" TEXT;
ALTER TABLE "MeetingLog" ADD COLUMN "company_id" TEXT;
ALTER TABLE "Message" ADD COLUMN "company_id" TEXT;
ALTER TABLE "MessageRead" ADD COLUMN "company_id" TEXT;
ALTER TABLE "ChatRoomMember" ADD COLUMN "company_id" TEXT;
ALTER TABLE "ChatMessage" ADD COLUMN "company_id" TEXT;

UPDATE "Participant"
SET "company_id" = "Room"."company_id"
FROM "Room"
WHERE "Participant"."roomId" = "Room"."id";

UPDATE "MeetingLog"
SET "company_id" = "Room"."company_id"
FROM "Room"
WHERE "MeetingLog"."roomId" = "Room"."id";

UPDATE "Message"
SET "company_id" = "Room"."company_id"
FROM "Room"
WHERE "Message"."roomId" = "Room"."id";

UPDATE "MessageRead"
SET "company_id" = "Room"."company_id"
FROM "Room"
WHERE "MessageRead"."roomId" = "Room"."id";

UPDATE "ChatRoomMember"
SET "company_id" = "ChatRoom"."company_id"
FROM "ChatRoom"
WHERE "ChatRoomMember"."roomId" = "ChatRoom"."id";

UPDATE "ChatMessage"
SET "company_id" = "ChatRoom"."company_id"
FROM "ChatRoom"
WHERE "ChatMessage"."roomId" = "ChatRoom"."id";

ALTER TABLE "Participant" ALTER COLUMN "company_id" SET NOT NULL;
ALTER TABLE "MeetingLog" ALTER COLUMN "company_id" SET NOT NULL;
ALTER TABLE "Message" ALTER COLUMN "company_id" SET NOT NULL;
ALTER TABLE "MessageRead" ALTER COLUMN "company_id" SET NOT NULL;
ALTER TABLE "ChatRoomMember" ALTER COLUMN "company_id" SET NOT NULL;
ALTER TABLE "ChatMessage" ALTER COLUMN "company_id" SET NOT NULL;

CREATE INDEX "Participant_company_id_idx" ON "Participant"("company_id");
CREATE INDEX "MeetingLog_company_id_idx" ON "MeetingLog"("company_id");
CREATE INDEX "Message_company_id_idx" ON "Message"("company_id");
CREATE INDEX "MessageRead_company_id_idx" ON "MessageRead"("company_id");
CREATE INDEX "ChatRoomMember_company_id_idx" ON "ChatRoomMember"("company_id");
CREATE INDEX "ChatMessage_company_id_idx" ON "ChatMessage"("company_id");
