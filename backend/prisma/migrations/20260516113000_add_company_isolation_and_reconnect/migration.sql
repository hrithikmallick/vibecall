ALTER TABLE "Room" ADD COLUMN "company_id" TEXT NOT NULL DEFAULT 'test';
ALTER TABLE "Participant" ADD COLUMN "userId" TEXT;
ALTER TABLE "AppUser" ADD COLUMN "company_id" TEXT NOT NULL DEFAULT 'test';
ALTER TABLE "ChatRoom" ADD COLUMN "company_id" TEXT NOT NULL DEFAULT 'test';

UPDATE "ChatRoom"
SET "company_id" = "AppUser"."company_id"
FROM "AppUser"
WHERE "ChatRoom"."createdBy" = "AppUser"."id";

ALTER TABLE "Room" ALTER COLUMN "company_id" DROP DEFAULT;
ALTER TABLE "AppUser" ALTER COLUMN "company_id" DROP DEFAULT;
ALTER TABLE "ChatRoom" ALTER COLUMN "company_id" DROP DEFAULT;

DROP INDEX IF EXISTS "Room_roomCode_key";
DROP INDEX IF EXISTS "AppUser_username_key";

CREATE UNIQUE INDEX "Room_company_id_roomCode_key" ON "Room"("company_id", "roomCode");
CREATE INDEX "Room_company_id_idx" ON "Room"("company_id");
CREATE INDEX "Participant_userId_idx" ON "Participant"("userId");
CREATE UNIQUE INDEX "AppUser_company_id_username_key" ON "AppUser"("company_id", "username");
CREATE INDEX "AppUser_company_id_idx" ON "AppUser"("company_id");
CREATE INDEX "ChatRoom_company_id_idx" ON "ChatRoom"("company_id");
