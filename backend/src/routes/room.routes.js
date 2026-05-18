import express from "express";
import { z } from "zod";
import { createRoom, getRoomByCode, getRoomLogs } from "../services/room.service.js";
import { getRoomMessages } from "../services/call-room-chat.service.js";
import { authMiddleware } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(authMiddleware);

const roomCodeSchema = z.object({
  roomCode: z.string().min(3).max(32),
});

const messageQuerySchema = z.object({
  socketId: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  before: z.string().datetime().optional(),
});

router.post("/", async (req, res) => {
  try {
    const room = await createRoom({ companyId: req.user.companyId });
    res.json(room);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to create room" });
  }
});

router.get("/:roomCode/logs", async (req, res) => {
  try {
    const parsed = roomCodeSchema.safeParse(req.params);

    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid room code" });
    }

    const logs = await getRoomLogs({
      roomCode: parsed.data.roomCode,
      companyId: req.user.companyId,
    });

    if (!logs) {
      return res.status(404).json({ message: "Room not found" });
    }

    res.json(logs);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to get room logs" });
  }
});

router.get("/:roomCode/messages", async (req, res) => {
  try {
    const params = roomCodeSchema.safeParse(req.params);
    const query = messageQuerySchema.safeParse(req.query);

    if (!params.success) {
      return res.status(400).json({ message: "Invalid room code" });
    }

    if (!query.success) {
      return res.status(400).json({ message: "Invalid message query" });
    }

    const result = await getRoomMessages({
      roomCode: params.data.roomCode,
      companyId: req.user.companyId,
      socketId: query.data.socketId,
      limit: query.data.limit,
      before: query.data.before,
    });

    if (!result.ok) {
      return res.status(403).json({ message: "Not allowed" });
    }

    res.json({ messages: result.messages });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to get room messages" });
  }
});

router.get("/:roomCode", async (req, res) => {
  try {
    const parsed = roomCodeSchema.safeParse(req.params);

    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid room code" });
    }

    const room = await getRoomByCode({
      roomCode: parsed.data.roomCode,
      companyId: req.user.companyId,
    });

    if (!room) {
      return res.status(404).json({ message: "Room not found" });
    }

    res.json(room);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to get room" });
  }
});

export default router;
