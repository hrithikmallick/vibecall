ALTER TABLE "ChatRoom" ADD COLUMN "roomCode" TEXT;

UPDATE "ChatRoom"
SET "roomCode" = upper(substr(md5(random()::text || clock_timestamp()::text || id), 1, 8))
WHERE "roomCode" IS NULL;

ALTER TABLE "ChatRoom" ALTER COLUMN "roomCode" SET NOT NULL;

CREATE UNIQUE INDEX "ChatRoom_company_id_roomCode_key" ON "ChatRoom"("company_id", "roomCode");
CREATE INDEX "ChatRoom_roomCode_idx" ON "ChatRoom"("roomCode");
