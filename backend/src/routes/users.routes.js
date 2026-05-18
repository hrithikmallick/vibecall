import express from "express";
import { authMiddleware } from "../middleware/auth.middleware.js";
import { listUsers } from "../services/user-chat.service.js";

const router = express.Router();

router.get("/", authMiddleware, async (req, res) => {
  try {
    const users = await listUsers({
      currentUserId: req.user.id,
      companyId: req.user.companyId,
    });
    res.json({ users });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to list users" });
  }
});

export default router;
