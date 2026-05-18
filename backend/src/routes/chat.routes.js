import express from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth.middleware.js";
import {
  addChatRoomMembersByCode,
  createChatRoom,
  getAssignedChatRoom,
  getAssignedChatRoomByCode,
  getChatMessages,
  listAssignedChatRooms,
  removeChatRoomMemberByCode,
} from "../services/user-chat.service.js";

const router = express.Router();

const createRoomSchema = z.object({
  name: z.string().min(1).max(120),
  memberIds: z.array(z.string().uuid()).min(1).max(50),
});

const roomParamsSchema = z.object({
  roomId: z.string().uuid(),
});

const roomCodeParamsSchema = z.object({
  roomCode: z.string().min(3).max(32).transform((value) => value.trim().toUpperCase()),
});

const removeMemberParamsSchema = roomCodeParamsSchema.extend({
  userId: z.string().uuid(),
});

const addMembersSchema = z.object({
  memberIds: z.array(z.string().uuid()).min(1).max(50),
});

const messagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  before: z.string().datetime().optional(),
});

router.use(authMiddleware);

router.get("/rooms", async (req, res) => {
  try {
    const rooms = await listAssignedChatRooms({
      userId: req.user.id,
      companyId: req.user.companyId,
    });
    res.json({ rooms });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to list chat rooms" });
  }
});

router.post("/rooms", async (req, res) => {
  const parsed = createRoomSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid chat room payload" });
  }

  try {
    const result = await createChatRoom({
      userId: req.user.id,
      companyId: req.user.companyId,
      name: parsed.data.name,
      memberIds: parsed.data.memberIds,
    });

    if (!result.ok) {
      if (result.reason === "ROOM_CODE_COLLISION") {
        return res.status(500).json({ message: "Failed to allocate chat room code" });
      }
      return res.status(400).json({ message: "Some users are invalid" });
    }

    res.status(201).json({ room: result.room });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to create chat room" });
  }
});

router.get("/rooms/code/:roomCode", async (req, res) => {
  const parsed = roomCodeParamsSchema.safeParse(req.params);

  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid room code" });
  }

  try {
    const room = await getAssignedChatRoomByCode({
      roomCode: parsed.data.roomCode,
      userId: req.user.id,
      companyId: req.user.companyId,
    });

    if (!room) {
      return res.status(403).json({ message: "Not allowed" });
    }

    res.json({ room });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to get chat room" });
  }
});

router.post("/rooms/code/:roomCode/members", async (req, res) => {
  const params = roomCodeParamsSchema.safeParse(req.params);
  const body = addMembersSchema.safeParse(req.body);

  if (!params.success || !body.success) {
    return res.status(400).json({ message: "Invalid member payload" });
  }

  try {
    const result = await addChatRoomMembersByCode({
      roomCode: params.data.roomCode,
      userId: req.user.id,
      companyId: req.user.companyId,
      memberIds: body.data.memberIds,
    });

    if (!result.ok) {
      const status = result.reason === "INVALID_MEMBERS" ? 400 : 403;
      return res.status(status).json({ message: result.reason });
    }

    res.json({ room: result.room });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to add chat room members" });
  }
});

router.delete("/rooms/code/:roomCode/members/:userId", async (req, res) => {
  const parsed = removeMemberParamsSchema.safeParse(req.params);

  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid remove member request" });
  }

  try {
    const result = await removeChatRoomMemberByCode({
      roomCode: parsed.data.roomCode,
      userId: req.user.id,
      companyId: req.user.companyId,
      memberId: parsed.data.userId,
    });

    if (!result.ok) {
      const badRequestReasons = new Set(["CANNOT_REMOVE_CREATOR", "LAST_MEMBER", "MEMBER_NOT_FOUND"]);
      const status = badRequestReasons.has(result.reason) ? 400 : 403;
      return res.status(status).json({ message: result.reason });
    }

    res.json({ room: result.room });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to remove chat room member" });
  }
});

router.get("/rooms/:roomId", async (req, res) => {
  const parsed = roomParamsSchema.safeParse(req.params);

  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid room id" });
  }

  try {
    const room = await getAssignedChatRoom({
      roomId: parsed.data.roomId,
      userId: req.user.id,
      companyId: req.user.companyId,
    });

    if (!room) {
      return res.status(403).json({ message: "Not allowed" });
    }

    res.json({ room });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to get chat room" });
  }
});

router.get("/rooms/:roomId/messages", async (req, res) => {
  const params = roomParamsSchema.safeParse(req.params);
  const query = messagesQuerySchema.safeParse(req.query);

  if (!params.success || !query.success) {
    return res.status(400).json({ message: "Invalid messages request" });
  }

  try {
    const result = await getChatMessages({
      roomId: params.data.roomId,
      userId: req.user.id,
      companyId: req.user.companyId,
      limit: query.data.limit,
      before: query.data.before,
    });

    if (!result.ok) {
      return res.status(403).json({ message: "Not allowed" });
    }

    res.json({ messages: result.messages });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to get messages" });
  }
});

export default router;
