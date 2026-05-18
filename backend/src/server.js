import "dotenv/config";
import express from "express";
import http from "http";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { Server } from "socket.io";
import swaggerUi from "swagger-ui-express";
import roomRoutes from "./routes/room.routes.js";
import rtcRoutes from "./routes/rtc.routes.js";
import authRoutes from "./routes/auth.routes.js";
import usersRoutes from "./routes/users.routes.js";
import chatRoutes from "./routes/chat.routes.js";
import { openApiSpec } from "./docs/openapi.js";
import { setupSignaling } from "./socket/signaling.js";
import { setupChatNamespace } from "./socket/chat.js";
import { cleanupStaleActiveParticipantsOnStartup } from "./services/room.service.js";
import { cleanupOnlineUsersOnStartup, cleanupZombieUsers } from "./services/user-chat.service.js";
import { prisma } from "./prisma.js";

const app = express();
const clientUrl = process.env.CLIENT_URL || "https://localhost:5173";

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'", "'unsafe-inline'"],
        "style-src": ["'self'", "'unsafe-inline'"],
        "img-src": ["'self'", "data:"],
      },
    },
  }),
);
app.use(cors({ origin: clientUrl, credentials: true }));
app.use(express.json());
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

app.get("/health", (req, res) => {
  res.json({ ok: true });
});

app.get("/openapi.json", (req, res) => {
  res.json(openApiSpec);
});

app.use(
  "/api-docs",
  swaggerUi.serve,
  swaggerUi.setup(openApiSpec, {
    customSiteTitle: "VibeCall API Docs",
    swaggerOptions: {
      displayRequestDuration: true,
      persistAuthorization: true,
    },
  }),
);

app.use("/api/rooms", roomRoutes);
app.use("/api/rtc", rtcRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/vibechat", chatRoutes);

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: clientUrl,
    methods: ["GET", "POST"],
    credentials: true,
  },
  pingInterval: 10000,
  pingTimeout: 5000,
});

setupSignaling(io);
setupChatNamespace(io);

const PORT = process.env.PORT || 5000;

async function start() {
  try {
    await cleanupStaleActiveParticipantsOnStartup();
    await cleanupOnlineUsersOnStartup();
    setInterval(() => {
      cleanupZombieUsers({ olderThanMs: 45000 }).catch((error) => console.error("Zombie user cleanup failed", error));
    }, 30 * 1000);
    server.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Failed to start server", error);
    await prisma.$disconnect();
    process.exit(1);
  }
}

process.on("SIGINT", async () => {
  await prisma.$disconnect();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  await prisma.$disconnect();
  process.exit(0);
});

start();
