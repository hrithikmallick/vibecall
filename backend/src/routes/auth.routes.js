import express from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { createUser, loginUser } from "../services/auth.service.js";
import { authMiddleware } from "../middleware/auth.middleware.js";

const router = express.Router();

const trimInput = (schema) => z.preprocess((value) => (typeof value === "string" ? value.trim() : value), schema);

const authSchema = z.object({
  username: trimInput(z.string().min(3).max(40).regex(/^[a-zA-Z0-9_.-]+$/)),
  password: z.string().min(4).max(100),
  displayName: trimInput(z.string().min(1).max(80)).optional(),
  companyId: z.enum(["1", "2", "test"]),
});

router.post("/create-user", async (req, res) => {
  const parsed = authSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid user details. Username must be 3-40 letters, numbers, underscore, dot, or dash; password must be at least 4 characters; company is required.",
    });
  }

  try {
    const result = await createUser(parsed.data);
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ message: "Username already exists" });
    }

    console.error(error);
    res.status(500).json({ message: "Failed to create user" });
  }
});

router.post("/login", async (req, res) => {
  const parsed = authSchema.pick({ username: true, password: true, companyId: true }).safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid login details. Username must be 3-40 letters, numbers, underscore, dot, or dash; password must be at least 4 characters; company is required.",
    });
  }

  try {
    const result = await loginUser(parsed.data);

    if (!result) {
      return res.status(401).json({ message: "Invalid username or password" });
    }

    res.json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to login" });
  }
});

router.get("/me", authMiddleware, (req, res) => {
  res.json({ user: req.user });
});

export default router;
