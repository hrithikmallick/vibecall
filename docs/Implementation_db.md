# VibeCall Implementation Guide

## Purpose

Upgrade VibeCall into a stable 1-to-1 Meet-style WebRTC app using:

- React + Vite frontend
- Node.js + Express backend
- Socket.IO signaling
- WebRTC peer-to-peer media
- PostgreSQL + Prisma for room memory and meeting logs
- COTURN in Docker for local Windows development
- Strict max 2 participants per room
- No SFU for now
- No authentication for now

This document is written as an end-to-end implementation plan for Codex.

---

## 0. Important Decisions

### Build now

- 1-to-1 video calls only
- PostgreSQL persistence
- Meeting logs
- COTURN support
- Backend-controlled room capacity
- Room full blocking before camera permission
- WebRTC connection monitoring
- ICE restart on failed connection
- Socket cleanup on disconnect

### Do not build now

- JWT authentication
- Guest auth routes
- User accounts
- Google login
- Redis
- SFU
- LiveKit
- Mediasoup
- Recording
- Group calls

Authentication can be added later without changing the core WebRTC and room architecture.

---

## 1. Target Architecture

```txt
React + Vite Frontend
        |
        | REST + Socket.IO
        v
Node.js + Express + Socket.IO Backend
        |
        | Prisma
        v
PostgreSQL

WebRTC Media Path:
Browser A <------ P2P WebRTC ------> Browser B
       \                           /
        \                         /
         ------ STUN / TURN -------
                  |
                  v
              COTURN
```

The backend handles signaling only. Audio and video do not pass through the Node.js app unless TURN relay is needed, and then media goes through COTURN, not Express.

---

## 2. Final Development Order

```txt
1. Create implementation branch
2. Add COTURN Docker config
3. Add backend environment variables
4. Add PostgreSQL + Prisma
5. Add database schema
6. Add room service with strict max 2 participant logic
7. Add meeting log service
8. Add room REST routes
9. Add RTC config REST route
10. Refactor Socket.IO signaling
11. Add frontend API service
12. Add frontend socket service
13. Refactor WebRTC creation to use backend RTC config
14. Ensure camera is requested only after room join is accepted
15. Add room full UI
16. Add cleanup on leave/disconnect
17. Add connection state monitoring
18. Test 2 users + blocked 3rd user
19. Test TURN relay
20. Test local phone connection if needed
```

---

## 3. Branch Setup

```bash
git checkout -b upgrade-postgres-coturn-room-lock
```

Expected project structure:

```txt
project-root/
  frontend/
  backend/
```

Add:

```txt
project-root/
  coturn/
    turnserver.conf
  Implementation.md
```

---

## 4. COTURN Docker Setup for Windows Local Development

Only COTURN should run in Docker for now.

Frontend, backend, and PostgreSQL can run natively on Windows.

### 4.1 Create COTURN config

Create:

```txt
coturn/turnserver.conf
```

Add:

```ini
listening-port=3478

fingerprint
lt-cred-mech
realm=localhost

user=testuser:testpassword

min-port=10000
max-port=10100

total-quota=100
bps-capacity=0
stale-nonce

no-loopback-peers
no-multicast-peers
```

### 4.2 Run COTURN with Docker Desktop

PowerShell from project root:

```powershell
docker run -d `
  --name vibecall-coturn `
  -p 3478:3478 `
  -p 3478:3478/udp `
  -p 10000-10100:10000-10100/udp `
  -v ${PWD}/coturn/turnserver.conf:/etc/coturn/turnserver.conf `
  coturn/coturn `
  -c /etc/coturn/turnserver.conf
```

If the container already exists:

```powershell
docker rm -f vibecall-coturn
```

Then run the Docker command again.

### 4.3 Check COTURN logs

```powershell
docker logs -f vibecall-coturn
```

### 4.4 Windows firewall rules

Run PowerShell as Administrator if phone or another device cannot reach TURN:

```powershell
New-NetFirewallRule `
  -DisplayName "VibeCall Coturn UDP 3478" `
  -Direction Inbound `
  -Protocol UDP `
  -LocalPort 3478 `
  -Action Allow

New-NetFirewallRule `
  -DisplayName "VibeCall Coturn UDP Relay Ports" `
  -Direction Inbound `
  -Protocol UDP `
  -LocalPort 10000-10100 `
  -Action Allow
```

### 4.5 Find Windows local IP

```powershell
ipconfig
```

Use the `IPv4 Address` of your Wi-Fi adapter.

Example:

```txt
192.168.1.5
```

This IP will be used in `TURN_URL`.

Do not use `localhost` when testing from a phone. A phone sees `localhost` as itself, not your laptop.

---

## 5. Backend Dependencies

Inside `backend/`:

```bash
npm install dotenv cors helmet express-rate-limit zod prisma @prisma/client
npm install -D nodemon
```

Remove JWT dependencies if they were added earlier and are not used:

```bash
npm uninstall jsonwebtoken
```

---

## 6. Backend Environment

Create:

```txt
backend/.env
```

Add:

```env
PORT=5000

CLIENT_URL=https://localhost:5173

DATABASE_URL=postgresql://postgres:password@localhost:5432/vibecall

TURN_URL=turn:192.168.1.5:3478
TURN_USERNAME=testuser
TURN_PASSWORD=testpassword

ICE_TRANSPORT_POLICY=all
```

Replace `192.168.1.5` with your Windows local IPv4 address.

For TURN relay testing only, temporarily use:

```env
ICE_TRANSPORT_POLICY=relay
```

Then change it back:

```env
ICE_TRANSPORT_POLICY=all
```

---

## 7. PostgreSQL Setup

This guide assumes PostgreSQL is available at:

```txt
localhost:5432
```

Database:

```txt
vibecall
```

User:

```txt
postgres
```

Password:

```txt
password
```

Create the database if needed:

```sql
CREATE DATABASE vibecall;
```

---

## 8. Prisma Setup

Inside `backend/`:

```bash
npx prisma init
```

Replace `backend/prisma/schema.prisma` with:

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum RoomStatus {
  WAITING
  ACTIVE
  ENDED
}

enum MeetingEventType {
  ROOM_CREATED
  USER_JOINED
  USER_LEFT
  ROOM_FULL_REJECTED
  OFFER_SENT
  ANSWER_SENT
  ICE_CANDIDATE_SENT
  MIC_TOGGLED
  CAMERA_TOGGLED
  CONNECTION_STATE_CHANGED
  SOCKET_DISCONNECTED
  SOCKET_RECONNECTED
  ROOM_ENDED
  STARTUP_CLEANUP
}

model Room {
  id               String     @id @default(uuid())
  roomCode         String     @unique
  status           RoomStatus @default(WAITING)
  participantCount Int        @default(0)
  createdAt        DateTime   @default(now())
  endedAt          DateTime?

  participants Participant[]
  logs         MeetingLog[]

  @@index([roomCode])
  @@index([status])
  @@index([createdAt])
}

model Participant {
  id          String   @id @default(uuid())
  roomId      String
  socketId    String
  displayName String?
  joinedAt    DateTime @default(now())
  leftAt      DateTime?

  room Room @relation(fields: [roomId], references: [id], onDelete: Cascade)

  @@index([roomId])
  @@index([socketId])
  @@index([leftAt])
}

model MeetingLog {
  id        String           @id @default(uuid())
  roomId    String
  eventType MeetingEventType
  payload   Json?
  createdAt DateTime         @default(now())

  room Room @relation(fields: [roomId], references: [id], onDelete: Cascade)

  @@index([roomId])
  @@index([eventType])
  @@index([createdAt])
}
```

Run migration:

```bash
npx prisma migrate dev --name init_vibecall_no_auth
```

Generate Prisma client:

```bash
npx prisma generate
```

Optional database browser:

```bash
npx prisma studio
```

---

## 9. Backend Folder Structure

Create:

```txt
backend/src/
  server.js
  prisma.js
  routes/
    room.routes.js
    rtc.routes.js
  socket/
    signaling.js
  services/
    room.service.js
    log.service.js
  utils/
    roomCode.js
```

No auth files should be created for now.

Do not create:

```txt
auth.routes.js
auth.service.js
auth.middleware.js
```

---

## 10. Backend Package Scripts

Update `backend/package.json`:

```json
{
  "type": "module",
  "scripts": {
    "dev": "nodemon src/server.js",
    "start": "node src/server.js",
    "prisma:migrate": "prisma migrate dev",
    "prisma:studio": "prisma studio",
    "prisma:generate": "prisma generate"
  }
}
```

Keep existing dependencies and scripts if already present. Merge carefully.

---

## 11. Prisma Client

Create `backend/src/prisma.js`:

```js
import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();
```

---

## 12. Room Code Utility

Create `backend/src/utils/roomCode.js`:

```js
import crypto from "crypto";

export function generateRoomCode() {
  return crypto.randomBytes(4).toString("hex").toUpperCase();
}
```

Example room code:

```txt
A1B2C3D4
```

---

## 13. Meeting Log Service

Create `backend/src/services/log.service.js`:

```js
import { prisma } from "../prisma.js";

export async function logMeetingEvent({ roomId, eventType, payload = {} }) {
  if (!roomId || !eventType) return null;

  try {
    return await prisma.meetingLog.create({
      data: {
        roomId,
        eventType,
        payload,
      },
    });
  } catch (error) {
    console.error("Failed to write meeting log", error);
    return null;
  }
}
```

Do not store full SDP offer/answer payloads in logs. They are large and not useful for normal analytics.

Store metadata only.

---

## 14. Room Service

Create `backend/src/services/room.service.js`:

```js
import { prisma } from "../prisma.js";
import { generateRoomCode } from "../utils/roomCode.js";
import { logMeetingEvent } from "./log.service.js";

const MAX_PARTICIPANTS = 2;

export async function createRoom() {
  for (let i = 0; i < 5; i += 1) {
    const roomCode = generateRoomCode();

    try {
      const room = await prisma.room.create({
        data: {
          roomCode,
          status: "WAITING",
          participantCount: 0,
        },
      });

      await logMeetingEvent({
        roomId: room.id,
        eventType: "ROOM_CREATED",
        payload: { roomCode },
      });

      return room;
    } catch (error) {
      // Retry on rare roomCode collision.
      if (i === 4) throw error;
    }
  }

  throw new Error("Failed to create unique room code");
}

export async function getRoomByCode(roomCode) {
  return prisma.room.findUnique({
    where: { roomCode },
    include: {
      participants: {
        where: { leftAt: null },
        orderBy: { joinedAt: "asc" },
      },
    },
  });
}

export async function getRoomLogs(roomCode) {
  const room = await prisma.room.findUnique({
    where: { roomCode },
    select: { id: true },
  });

  if (!room) return null;

  return prisma.meetingLog.findMany({
    where: { roomId: room.id },
    orderBy: { createdAt: "asc" },
  });
}

export async function joinRoomTransaction({ roomCode, socketId, displayName }) {
  if (!roomCode || !socketId) {
    return { ok: false, reason: "INVALID_PAYLOAD" };
  }

  return prisma.$transaction(async (tx) => {
    // PostgreSQL row lock. This prevents two simultaneous joins from both seeing count < 2.
    const lockedRooms = await tx.$queryRaw`
      SELECT id
      FROM "Room"
      WHERE "roomCode" = ${roomCode}
      FOR UPDATE
    `;

    if (!lockedRooms.length) {
      return { ok: false, reason: "ROOM_NOT_FOUND" };
    }

    const room = await tx.room.findUnique({
      where: { roomCode },
    });

    if (!room || room.status === "ENDED") {
      return { ok: false, reason: "ROOM_NOT_FOUND" };
    }

    const existingParticipant = await tx.participant.findFirst({
      where: {
        roomId: room.id,
        socketId,
        leftAt: null,
      },
    });

    if (existingParticipant) {
      const activeCount = await tx.participant.count({
        where: {
          roomId: room.id,
          leftAt: null,
        },
      });

      return {
        ok: true,
        room,
        participant: existingParticipant,
        activeCount,
        alreadyJoined: true,
      };
    }

    const activeCount = await tx.participant.count({
      where: {
        roomId: room.id,
        leftAt: null,
      },
    });

    if (activeCount >= MAX_PARTICIPANTS) {
      await tx.meetingLog.create({
        data: {
          roomId: room.id,
          eventType: "ROOM_FULL_REJECTED",
          payload: {
            socketId,
            displayName: displayName || "Guest",
            activeCount,
          },
        },
      });

      return {
        ok: false,
        reason: "ROOM_FULL",
        room,
        activeCount,
      };
    }

    const participant = await tx.participant.create({
      data: {
        roomId: room.id,
        socketId,
        displayName: displayName || "Guest",
      },
    });

    const nextCount = activeCount + 1;

    const updatedRoom = await tx.room.update({
      where: { id: room.id },
      data: {
        participantCount: nextCount,
        status: nextCount >= MAX_PARTICIPANTS ? "ACTIVE" : "WAITING",
        endedAt: null,
      },
    });

    await tx.meetingLog.create({
      data: {
        roomId: room.id,
        eventType: "USER_JOINED",
        payload: {
          socketId,
          displayName: displayName || "Guest",
          activeCount: nextCount,
        },
      },
    });

    return {
      ok: true,
      room: updatedRoom,
      participant,
      activeCount: nextCount,
    };
  });
}

export async function leaveRoomBySocket(socketId, reason = "disconnect") {
  if (!socketId) return null;

  const participant = await prisma.participant.findFirst({
    where: {
      socketId,
      leftAt: null,
    },
    include: {
      room: true,
    },
  });

  if (!participant) return null;

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT id
      FROM "Room"
      WHERE id = ${participant.roomId}
      FOR UPDATE
    `;

    const updatedParticipant = await tx.participant.update({
      where: { id: participant.id },
      data: {
        leftAt: new Date(),
      },
    });

    const activeCount = await tx.participant.count({
      where: {
        roomId: participant.roomId,
        leftAt: null,
      },
    });

    const updatedRoom = await tx.room.update({
      where: { id: participant.roomId },
      data: {
        participantCount: activeCount,
        status: activeCount >= MAX_PARTICIPANTS ? "ACTIVE" : "WAITING",
      },
    });

    await tx.meetingLog.create({
      data: {
        roomId: participant.roomId,
        eventType: "USER_LEFT",
        payload: {
          socketId,
          displayName: participant.displayName,
          activeCount,
          reason,
        },
      },
    });

    return {
      participant: updatedParticipant,
      room: updatedRoom,
      activeCount,
    };
  });
}

export async function cleanupStaleActiveParticipantsOnStartup() {
  const activeParticipants = await prisma.participant.findMany({
    where: { leftAt: null },
    select: {
      id: true,
      roomId: true,
      socketId: true,
    },
  });

  if (!activeParticipants.length) return;

  await prisma.$transaction(async (tx) => {
    await tx.participant.updateMany({
      where: { leftAt: null },
      data: { leftAt: new Date() },
    });

    await tx.room.updateMany({
      data: {
        participantCount: 0,
        status: "WAITING",
      },
    });

    const uniqueRoomIds = [...new Set(activeParticipants.map((p) => p.roomId))];

    for (const roomId of uniqueRoomIds) {
      await tx.meetingLog.create({
        data: {
          roomId,
          eventType: "STARTUP_CLEANUP",
          payload: {
            message: "Marked stale active participants as left after backend restart.",
          },
        },
      });
    }
  });
}
```

Important behavior:

- The room is not automatically marked `ENDED` when empty.
- Empty rooms remain reusable for development and accidental refresh recovery.
- Later, add a scheduled cleanup job to end old empty rooms after a TTL.

---

## 15. Room REST Routes

Create `backend/src/routes/room.routes.js`:

```js
import express from "express";
import { z } from "zod";
import { createRoom, getRoomByCode, getRoomLogs } from "../services/room.service.js";

const router = express.Router();

const roomCodeSchema = z.object({
  roomCode: z.string().min(3).max(32),
});

router.post("/", async (req, res) => {
  try {
    const room = await createRoom();
    res.json(room);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to create room" });
  }
});

router.get("/:roomCode", async (req, res) => {
  try {
    const parsed = roomCodeSchema.safeParse(req.params);

    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid room code" });
    }

    const room = await getRoomByCode(parsed.data.roomCode);

    if (!room) {
      return res.status(404).json({ message: "Room not found" });
    }

    res.json(room);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to get room" });
  }
});

// Development-only convenience endpoint.
// Do not expose meeting logs publicly in production until auth is added.
router.get("/:roomCode/logs", async (req, res) => {
  try {
    const parsed = roomCodeSchema.safeParse(req.params);

    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid room code" });
    }

    const logs = await getRoomLogs(parsed.data.roomCode);

    if (!logs) {
      return res.status(404).json({ message: "Room not found" });
    }

    res.json(logs);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to get room logs" });
  }
});

export default router;
```

---

## 16. RTC Config Route

Create `backend/src/routes/rtc.routes.js`:

```js
import express from "express";

const router = express.Router();

router.get("/config", (req, res) => {
  const iceServers = [
    {
      urls: "stun:stun.l.google.com:19302",
    },
  ];

  if (process.env.TURN_URL && process.env.TURN_USERNAME && process.env.TURN_PASSWORD) {
    iceServers.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_PASSWORD,
    });
  }

  res.json({
    iceServers,
    iceTransportPolicy: process.env.ICE_TRANSPORT_POLICY || "all",
  });
});

export default router;
```

For now this endpoint is public because auth is intentionally removed.

Before public production, replace static TURN credentials with short-lived TURN credentials.

---

## 17. Socket.IO Signaling

Create `backend/src/socket/signaling.js`:

```js
import { z } from "zod";
import { joinRoomTransaction, leaveRoomBySocket } from "../services/room.service.js";
import { logMeetingEvent } from "../services/log.service.js";

const joinRoomSchema = z.object({
  roomCode: z.string().min(3).max(32),
  displayName: z.string().min(1).max(80).optional(),
});

const roomCodeOnlySchema = z.object({
  roomCode: z.string().min(3).max(32),
});

const mediaToggleSchema = z.object({
  roomCode: z.string().min(3).max(32),
  type: z.enum(["mic", "camera"]),
  enabled: z.boolean(),
});

const connectionStateSchema = z.object({
  roomCode: z.string().min(3).max(32).optional(),
  state: z.string().max(40),
});

function safeCallback(callback, payload) {
  if (typeof callback === "function") {
    callback(payload);
  }
}

export function setupSignaling(io) {
  io.on("connection", (socket) => {
    console.log("Socket connected", socket.id);

    socket.on("join-room", async (payload, callback) => {
      try {
        const parsed = joinRoomSchema.safeParse(payload);

        if (!parsed.success) {
          safeCallback(callback, { ok: false, reason: "INVALID_PAYLOAD" });
          socket.emit("room-error", { reason: "INVALID_PAYLOAD" });
          return;
        }

        const { roomCode, displayName } = parsed.data;

        const result = await joinRoomTransaction({
          roomCode,
          socketId: socket.id,
          displayName: displayName || "Guest",
        });

        if (!result.ok) {
          safeCallback(callback, {
            ok: false,
            reason: result.reason,
            activeCount: result.activeCount || 0,
          });

          socket.emit("room-error", {
            reason: result.reason,
            activeCount: result.activeCount || 0,
          });

          return;
        }

        socket.join(roomCode);
        socket.data.roomCode = roomCode;
        socket.data.roomId = result.room.id;
        socket.data.displayName = displayName || "Guest";

        safeCallback(callback, {
          ok: true,
          room: result.room,
          participant: result.participant,
          activeCount: result.activeCount,
        });

        socket.to(roomCode).emit("peer-joined", {
          socketId: socket.id,
          displayName: displayName || "Guest",
        });

        io.to(roomCode).emit("participant-update", {
          activeCount: result.activeCount,
        });
      } catch (error) {
        console.error("join-room failed", error);
        safeCallback(callback, { ok: false, reason: "JOIN_FAILED" });
        socket.emit("room-error", { reason: "JOIN_FAILED" });
      }
    });

    socket.on("offer", async (payload) => {
      try {
        const parsed = roomCodeOnlySchema.safeParse({ roomCode: payload?.roomCode });
        if (!parsed.success) return;

        socket.to(parsed.data.roomCode).emit("offer", {
          offer: payload.offer,
          from: socket.id,
        });

        await logMeetingEvent({
          roomId: socket.data.roomId,
          eventType: "OFFER_SENT",
          payload: {
            socketId: socket.id,
            hasOffer: Boolean(payload.offer),
          },
        });
      } catch (error) {
        console.error("offer failed", error);
      }
    });

    socket.on("answer", async (payload) => {
      try {
        const parsed = roomCodeOnlySchema.safeParse({ roomCode: payload?.roomCode });
        if (!parsed.success) return;

        socket.to(parsed.data.roomCode).emit("answer", {
          answer: payload.answer,
          from: socket.id,
        });

        await logMeetingEvent({
          roomId: socket.data.roomId,
          eventType: "ANSWER_SENT",
          payload: {
            socketId: socket.id,
            hasAnswer: Boolean(payload.answer),
          },
        });
      } catch (error) {
        console.error("answer failed", error);
      }
    });

    socket.on("ice-candidate", async (payload) => {
      try {
        const parsed = roomCodeOnlySchema.safeParse({ roomCode: payload?.roomCode });
        if (!parsed.success) return;

        socket.to(parsed.data.roomCode).emit("ice-candidate", {
          candidate: payload.candidate,
          from: socket.id,
        });

        await logMeetingEvent({
          roomId: socket.data.roomId,
          eventType: "ICE_CANDIDATE_SENT",
          payload: {
            socketId: socket.id,
            hasCandidate: Boolean(payload.candidate),
          },
        });
      } catch (error) {
        console.error("ice-candidate failed", error);
      }
    });

    socket.on("media-toggle", async (payload) => {
      try {
        const parsed = mediaToggleSchema.safeParse(payload);
        if (!parsed.success) return;

        socket.to(parsed.data.roomCode).emit("peer-media-toggle", {
          socketId: socket.id,
          type: parsed.data.type,
          enabled: parsed.data.enabled,
        });

        await logMeetingEvent({
          roomId: socket.data.roomId,
          eventType: parsed.data.type === "mic" ? "MIC_TOGGLED" : "CAMERA_TOGGLED",
          payload: {
            socketId: socket.id,
            enabled: parsed.data.enabled,
          },
        });
      } catch (error) {
        console.error("media-toggle failed", error);
      }
    });

    socket.on("connection-state", async (payload) => {
      try {
        const parsed = connectionStateSchema.safeParse(payload);
        if (!parsed.success) return;

        await logMeetingEvent({
          roomId: socket.data.roomId,
          eventType: "CONNECTION_STATE_CHANGED",
          payload: {
            socketId: socket.id,
            state: parsed.data.state,
          },
        });
      } catch (error) {
        console.error("connection-state failed", error);
      }
    });

    socket.on("leave-room", async (payload, callback) => {
      try {
        const roomCode = socket.data.roomCode || payload?.roomCode;
        const result = await leaveRoomBySocket(socket.id, "manual_leave");

        if (roomCode) {
          socket.leave(roomCode);

          socket.to(roomCode).emit("peer-left", {
            socketId: socket.id,
          });

          io.to(roomCode).emit("participant-update", {
            activeCount: result?.activeCount || 0,
          });
        }

        safeCallback(callback, { ok: true });
      } catch (error) {
        console.error("leave-room failed", error);
        safeCallback(callback, { ok: false });
      }
    });

    socket.on("disconnect", async (reason) => {
      try {
        console.log("Socket disconnected", socket.id, reason);

        const roomCode = socket.data.roomCode;
        const result = await leaveRoomBySocket(socket.id, reason || "disconnect");

        if (socket.data.roomId) {
          await logMeetingEvent({
            roomId: socket.data.roomId,
            eventType: "SOCKET_DISCONNECTED",
            payload: {
              socketId: socket.id,
              reason,
            },
          });
        }

        if (roomCode) {
          socket.to(roomCode).emit("peer-left", {
            socketId: socket.id,
          });

          io.to(roomCode).emit("participant-update", {
            activeCount: result?.activeCount || 0,
          });
        }
      } catch (error) {
        console.error("disconnect cleanup failed", error);
      }
    });
  });
}
```

Important:

- Third users must receive `ROOM_FULL`.
- Third users must not be placed into the Socket.IO room.
- Third users must not receive peer signaling events.
- Frontend must not request camera until `join-room` returns `ok: true`.

---

## 18. Backend Server

Create `backend/src/server.js`:

```js
import "dotenv/config";
import express from "express";
import http from "http";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { Server } from "socket.io";

import roomRoutes from "./routes/room.routes.js";
import rtcRoutes from "./routes/rtc.routes.js";
import { setupSignaling } from "./socket/signaling.js";
import { cleanupStaleActiveParticipantsOnStartup } from "./services/room.service.js";

const app = express();
const server = http.createServer(app);

const port = process.env.PORT || 5000;
const clientUrl = process.env.CLIENT_URL || "https://localhost:5173";

app.use(helmet());
app.use(express.json({ limit: "1mb" }));

app.use(
  cors({
    origin: clientUrl,
    credentials: true,
  })
);

app.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: 240,
  })
);

app.use("/api/rooms", roomRoutes);
app.use("/api/rtc", rtcRoutes);

app.get("/health", (req, res) => {
  res.json({ ok: true });
});

const io = new Server(server, {
  cors: {
    origin: clientUrl,
    credentials: true,
  },
  transports: ["websocket", "polling"],
});

setupSignaling(io);

await cleanupStaleActiveParticipantsOnStartup();

server.listen(port, () => {
  console.log(`VibeCall backend running on port ${port}`);
});
```

Run backend:

```bash
cd backend
npm run dev
```

---

## 19. Frontend Environment

Create or update:

```txt
frontend/.env
```

Add:

```env
VITE_API_URL=http://localhost:5000
VITE_SOCKET_URL=http://localhost:5000
```

For local phone testing, `localhost` will not work from the phone.

Use your Windows local IP:

```env
VITE_API_URL=http://192.168.1.5:5000
VITE_SOCKET_URL=http://192.168.1.5:5000
```

Important: if the frontend is served over HTTPS on a phone and the backend is HTTP, the browser may block mixed content. For phone testing, the clean solution is to proxy backend and Socket.IO through the HTTPS Vite dev server or run the backend with HTTPS locally.

For desktop local testing, `localhost` is usually enough.

---

## 20. Frontend API Service

Create or update:

```txt
frontend/src/services/api.js
```

Add:

```js
const API_URL = import.meta.env.VITE_API_URL;

export async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });

  if (!response.ok) {
    let message = `API request failed: ${response.status}`;

    try {
      const data = await response.json();
      message = data.message || message;
    } catch {
      // Ignore JSON parse failure.
    }

    throw new Error(message);
  }

  return response.json();
}

export function createRoom() {
  return apiRequest("/api/rooms", {
    method: "POST",
  });
}

export function getRoom(roomCode) {
  return apiRequest(`/api/rooms/${roomCode}`);
}

export function getRoomLogs(roomCode) {
  return apiRequest(`/api/rooms/${roomCode}/logs`);
}

export function getRtcConfig() {
  return apiRequest("/api/rtc/config");
}
```

Do not add token logic now.

---

## 21. Frontend Socket Service

Create or update:

```txt
frontend/src/services/socket.js
```

Add:

```js
import { io } from "socket.io-client";

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL;

export function createSocket() {
  return io(SOCKET_URL, {
    transports: ["websocket"],
    autoConnect: true,
  });
}
```

No JWT auth for now.

---

## 22. Frontend WebRTC Hook

Create or refactor:

```txt
frontend/src/hooks/useWebRTC.js
```

The exact integration may depend on your existing UI, but the logic should follow this file.

```js
import { useRef, useState } from "react";
import { getRtcConfig } from "../services/api";

export function useWebRTC({ socket, roomCode }) {
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);

  const [connectionState, setConnectionState] = useState("new");
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);

  async function initLocalMedia() {
    if (localStreamRef.current) {
      return localStreamRef.current;
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    localStreamRef.current = stream;

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }

    return stream;
  }

  async function createPeerConnection() {
    if (pcRef.current) {
      return pcRef.current;
    }

    const rtcConfig = await getRtcConfig();
    const pc = new RTCPeerConnection(rtcConfig);
    pcRef.current = pc;

    const localStream = await initLocalMedia();

    localStream.getTracks().forEach((track) => {
      pc.addTrack(track, localStream);
    });

    remoteStreamRef.current = new MediaStream();

    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }

    pc.ontrack = (event) => {
      event.streams[0]?.getTracks().forEach((track) => {
        remoteStreamRef.current.addTrack(track);
      });
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && socket) {
        socket.emit("ice-candidate", {
          roomCode,
          candidate: event.candidate,
        });
      }
    };

    pc.onconnectionstatechange = () => {
      setConnectionState(pc.connectionState);

      socket?.emit("connection-state", {
        roomCode,
        state: pc.connectionState,
      });

      if (pc.connectionState === "failed") {
        try {
          pc.restartIce();
        } catch (error) {
          console.error("ICE restart failed", error);
        }
      }
    };

    return pc;
  }

  async function createOffer() {
    const pc = await createPeerConnection();
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    socket.emit("offer", {
      roomCode,
      offer,
    });
  }

  async function handleOffer(offer) {
    const pc = await createPeerConnection();
    await pc.setRemoteDescription(new RTCSessionDescription(offer));

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    socket.emit("answer", {
      roomCode,
      answer,
    });
  }

  async function handleAnswer(answer) {
    const pc = pcRef.current;
    if (!pc) return;

    if (pc.signalingState === "stable") {
      return;
    }

    await pc.setRemoteDescription(new RTCSessionDescription(answer));
  }

  async function handleIceCandidate(candidate) {
    const pc = pcRef.current;
    if (!pc || !candidate) return;

    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (error) {
      console.error("Failed to add ICE candidate", error);
    }
  }

  function toggleMic() {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return micEnabled;

    track.enabled = !track.enabled;
    setMicEnabled(track.enabled);

    socket?.emit("media-toggle", {
      roomCode,
      type: "mic",
      enabled: track.enabled,
    });

    return track.enabled;
  }

  function toggleCamera() {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (!track) return cameraEnabled;

    track.enabled = !track.enabled;
    setCameraEnabled(track.enabled);

    socket?.emit("media-toggle", {
      roomCode,
      type: "camera",
      enabled: track.enabled,
    });

    return track.enabled;
  }

  function cleanup() {
    try {
      pcRef.current?.close();
    } catch {
      // Ignore close errors.
    }

    pcRef.current = null;

    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;

    remoteStreamRef.current?.getTracks().forEach((track) => track.stop());
    remoteStreamRef.current = null;
  }

  return {
    localVideoRef,
    remoteVideoRef,
    connectionState,
    micEnabled,
    cameraEnabled,
    initLocalMedia,
    createPeerConnection,
    createOffer,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    toggleMic,
    toggleCamera,
    cleanup,
  };
}
```

Critical rule:

Do not call `initLocalMedia()` until after the backend confirms room join success.

This prevents the third user from being asked for camera permission when the room is already full.

---

## 23. Room Page Integration

Update the existing room page. It may be named one of these:

```txt
frontend/src/pages/Room.jsx
frontend/src/pages/RoomPage.jsx
frontend/src/components/VideoCall.jsx
```

Search for:

```txt
new RTCPeerConnection
socket.emit("join-room"
navigator.mediaDevices.getUserMedia
```

Replace frontend-only room limit logic with backend-controlled join logic.

Expected flow:

```txt
1. Create socket
2. Emit join-room
3. Wait for callback
4. If ROOM_FULL, show room full UI and do not request camera
5. If success, initialize local media
6. Wait for peer or create offer when peer joins
7. Exchange offer/answer/ICE
8. Cleanup on leave/unmount
```

Example integration pattern:

```js
import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { createSocket } from "../services/socket";
import { useWebRTC } from "../hooks/useWebRTC";

export default function Room() {
  const { roomCode } = useParams();
  const navigate = useNavigate();

  const [joinStatus, setJoinStatus] = useState("joining");
  const [errorReason, setErrorReason] = useState(null);
  const [activeCount, setActiveCount] = useState(0);

  const socket = useMemo(() => createSocket(), []);

  const {
    localVideoRef,
    remoteVideoRef,
    connectionState,
    initLocalMedia,
    createOffer,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    toggleMic,
    toggleCamera,
    cleanup,
  } = useWebRTC({ socket, roomCode });

  useEffect(() => {
    let mounted = true;

    socket.on("connect", () => {
      socket.emit(
        "join-room",
        {
          roomCode,
          displayName: "Guest",
        },
        async (response) => {
          if (!mounted) return;

          if (!response?.ok) {
            setJoinStatus("error");
            setErrorReason(response?.reason || "JOIN_FAILED");
            return;
          }

          setJoinStatus("joined");
          setActiveCount(response.activeCount || 1);

          // Request camera only after successful backend join.
          await initLocalMedia();
        }
      );
    });

    socket.on("room-error", ({ reason }) => {
      setJoinStatus("error");
      setErrorReason(reason);
    });

    socket.on("participant-update", ({ activeCount }) => {
      setActiveCount(activeCount);
    });

    socket.on("peer-joined", async () => {
      await createOffer();
    });

    socket.on("offer", async ({ offer }) => {
      await handleOffer(offer);
    });

    socket.on("answer", async ({ answer }) => {
      await handleAnswer(answer);
    });

    socket.on("ice-candidate", async ({ candidate }) => {
      await handleIceCandidate(candidate);
    });

    socket.on("peer-left", () => {
      // Optional: show waiting UI or clear remote video.
    });

    return () => {
      mounted = false;

      socket.emit("leave-room", { roomCode });
      socket.removeAllListeners();
      socket.disconnect();
      cleanup();
    };
  }, [
    socket,
    roomCode,
    initLocalMedia,
    createOffer,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    cleanup,
  ]);

  if (joinStatus === "joining") {
    return <div>Joining room...</div>;
  }

  if (joinStatus === "error") {
    return (
      <div>
        <h2>Unable to join room</h2>
        <p>{errorReason === "ROOM_FULL" ? "This room already has 2 participants." : errorReason}</p>
        <button onClick={() => navigate("/")}>Go Home</button>
      </div>
    );
  }

  return (
    <div>
      <div>
        <p>Participants: {activeCount}/2</p>
        <p>Connection: {connectionState}</p>
      </div>

      <video ref={localVideoRef} autoPlay playsInline muted />
      <video ref={remoteVideoRef} autoPlay playsInline />

      <button onClick={toggleMic}>Toggle Mic</button>
      <button onClick={toggleCamera}>Toggle Camera</button>
      <button onClick={() => navigate("/")}>Leave</button>
    </div>
  );
}
```

Do not replace the full UI if the app already has good styling. Codex should merge this logic into the existing glassmorphism UI.

---

## 24. Home Page Integration

Update existing home page.

Expected actions:

```txt
1. Create room
2. Navigate to /room/:roomCode
3. Join existing room by code
```

Example pattern:

```js
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { createRoom } from "../services/api";

export default function Home() {
  const navigate = useNavigate();
  const [roomCode, setRoomCode] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleCreateRoom() {
    setLoading(true);

    try {
      const room = await createRoom();
      navigate(`/room/${room.roomCode}`);
    } finally {
      setLoading(false);
    }
  }

  function handleJoinRoom() {
    const normalized = roomCode.trim().toUpperCase();
    if (!normalized) return;
    navigate(`/room/${normalized}`);
  }

  return (
    <div>
      <button disabled={loading} onClick={handleCreateRoom}>
        Create Room
      </button>

      <input
        value={roomCode}
        onChange={(event) => setRoomCode(event.target.value)}
        placeholder="Enter room code"
      />

      <button onClick={handleJoinRoom}>Join Room</button>
    </div>
  );
}
```

Preserve the current UI styling.

---

## 25. Routing

Expected routes:

```txt
/              -> Home page
/room/:roomCode -> Room page
```

React Router example:

```js
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import Room from "./pages/Room";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/room/:roomCode" element={<Room />} />
      </Routes>
    </BrowserRouter>
  );
}
```

---

## 26. Important WebRTC Rules

### Rule 1: Only create peer connection after room join success

Bad:

```js
await navigator.mediaDevices.getUserMedia(...);
socket.emit("join-room", ...);
```

Good:

```js
socket.emit("join-room", payload, async (response) => {
  if (response.ok) {
    await initLocalMedia();
  }
});
```

### Rule 2: Backend is source of truth for room capacity

Do not decide room capacity only in frontend state.

### Rule 3: Do not log full SDP

Do not store full `offer`, `answer`, or raw candidate strings in PostgreSQL unless debugging a specific issue.

### Rule 4: TURN credentials are visible to frontend

Static TURN credentials returned from `/api/rtc/config` are acceptable for local development.

Before public production, replace them with short-lived TURN REST credentials.

---

## 27. Optional Vite Proxy for Cleaner Local Development

If you want frontend calls to use relative URLs:

```js
fetch("/api/rtc/config")
```

configure Vite proxy.

Example `frontend/vite.config.js`:

```js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";

export default defineConfig({
  plugins: [react(), basicSsl()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:5000",
        changeOrigin: true,
        secure: false,
      },
      "/socket.io": {
        target: "http://localhost:5000",
        ws: true,
        changeOrigin: true,
        secure: false,
      },
    },
  },
});
```

Then frontend env can be:

```env
VITE_API_URL=
VITE_SOCKET_URL=
```

But if your existing app already uses full backend URLs, keep that approach.

---

## 28. Local Testing Checklist

### 28.1 Start COTURN

```powershell
docker start vibecall-coturn
```

or recreate it using the command from section 4.

### 28.2 Start PostgreSQL

Confirm database is running:

```bash
psql -U postgres -d vibecall
```

### 28.3 Start backend

```bash
cd backend
npm run dev
```

Check:

```txt
http://localhost:5000/health
```

Expected:

```json
{ "ok": true }
```

### 28.4 Start frontend

```bash
cd frontend
npm run dev
```

Open:

```txt
https://localhost:5173
```

---

## 29. Functional Test Cases

### Test 1: Create room

Steps:

```txt
1. Open app
2. Click Create Room
3. Confirm URL changes to /room/:roomCode
4. Confirm local camera appears
```

Expected:

```txt
Room created in PostgreSQL
Participant inserted after socket join
ROOM_CREATED and USER_JOINED logs exist
```

### Test 2: Join as second user

Steps:

```txt
1. Open second browser tab or incognito window
2. Navigate to same room URL
3. Allow camera
```

Expected:

```txt
Both users see each other
participantCount = 2
Room status = ACTIVE
Offer/answer/ICE logs exist
```

### Test 3: Block third user

Steps:

```txt
1. Open third browser tab or another incognito profile
2. Navigate to same room URL
```

Expected:

```txt
Third user sees room full UI
Third user is not asked for camera permission
Third user is not added to Socket.IO room
Third user is not added as active participant
ROOM_FULL_REJECTED log exists
```

### Test 4: Leave cleanup

Steps:

```txt
1. Close one active tab
2. Check remaining tab
3. Check database
```

Expected:

```txt
Participant leftAt is set
participantCount decreases
USER_LEFT log exists
Remaining user receives peer-left
```

### Test 5: TURN relay

Set backend `.env`:

```env
ICE_TRANSPORT_POLICY=relay
```

Restart backend.

Start call again.

Expected:

```txt
Call still connects
chrome://webrtc-internals shows candidateType: relay
COTURN logs show allocation activity
```

Then restore:

```env
ICE_TRANSPORT_POLICY=all
```

### Test 6: Mobile local network

Steps:

```txt
1. Phone and laptop on same Wi-Fi
2. Vite server host must be 0.0.0.0
3. Open https://YOUR_WINDOWS_IP:5173 on phone
4. Accept self-signed cert warning
5. Join room
```

If API or socket fails from phone, use Vite proxy or run backend HTTPS locally to avoid mixed content problems.

---

## 30. Database Inspection Queries

Check rooms:

```sql
SELECT * FROM "Room" ORDER BY "createdAt" DESC;
```

Check active participants:

```sql
SELECT * FROM "Participant" WHERE "leftAt" IS NULL;
```

Check logs:

```sql
SELECT "eventType", "payload", "createdAt"
FROM "MeetingLog"
ORDER BY "createdAt" DESC;
```

---

## 31. Codex Implementation Prompt

Paste this into Codex with the repository open:

```txt
You are upgrading my VibeCall WebRTC app.

Current stack:
- frontend: React + Vite
- backend: Node.js + Express + Socket.IO
- WebRTC P2P
- existing CSS/UI should be preserved

Implement the upgrade from Implementation.md.

Main requirements:
1. Keep the app 1-to-1 only.
2. Do not add SFU.
3. Do not add LiveKit or Mediasoup.
4. Do not add Redis yet.
5. Do not add authentication yet.
6. Do not add JWT.
7. Do not create auth routes, auth service, or auth middleware.
8. Use anonymous socket sessions for now.
9. Use socket.id as the temporary participant identity.
10. Add PostgreSQL with Prisma.
11. Add Room, Participant, and MeetingLog models.
12. Add meeting logs for room created, user joined, user left, room full rejected, offer, answer, ICE candidate, media toggles, connection state changes, disconnects, and startup cleanup.
13. Add backend /api/rtc/config route that returns STUN/TURN config from environment variables.
14. Add COTURN support through RTCPeerConnection config fetched from backend.
15. Add strict max 2 participant room logic.
16. Use PostgreSQL row locking or equivalent transaction-safe logic so simultaneous joins cannot exceed 2 active participants.
17. If a third user joins, emit room-error with reason ROOM_FULL.
18. Third user must not be added to the Socket.IO room.
19. Third user must not be asked for camera permission.
20. Refactor Socket.IO signaling into backend/src/socket/signaling.js.
21. Refactor backend into routes/services/utils structure.
22. Add frontend services/api.js.
23. Add frontend services/socket.js.
24. Add or refactor frontend hooks/useWebRTC.js.
25. Search the existing code for new RTCPeerConnection(). Replace hardcoded RTC config with config fetched from /api/rtc/config.
26. Search existing join-room logic. Replace frontend-only room capacity logic with backend-controlled capacity.
27. Keep the existing glassmorphism UI intact as much as possible.
28. Add cleanup on page leave, socket disconnect, and component unmount.
29. Add connection state monitoring.
30. Restart ICE when RTCPeerConnection connectionState becomes failed.
31. Do not log full SDP payloads to PostgreSQL.
32. Make the implementation runnable locally.

Expected backend env:
PORT=5000
CLIENT_URL=https://localhost:5173
DATABASE_URL=postgresql://postgres:password@localhost:5432/vibecall
TURN_URL=turn:192.168.1.5:3478
TURN_USERNAME=testuser
TURN_PASSWORD=testpassword
ICE_TRANSPORT_POLICY=all

Expected frontend env:
VITE_API_URL=http://localhost:5000
VITE_SOCKET_URL=http://localhost:5000

For local Windows development:
- Only COTURN runs in Docker.
- Frontend/backend run natively.
- PostgreSQL may run natively.

After implementing, provide:
1. List of changed files
2. How to run backend
3. How to run frontend
4. How to run COTURN
5. How to test third-user blocking
6. How to test TURN relay
```

---

## 32. Production Notes for Later

Do not implement these now unless explicitly requested.

### Add auth later

Later add:

```txt
Guest JWT
User accounts
Google login
Private rooms
Protected meeting logs
```

### Add TURN REST credentials later

Static TURN credentials can be abused if exposed publicly.

Later replace:

```txt
TURN_USERNAME=testuser
TURN_PASSWORD=testpassword
```

with temporary HMAC-based credentials generated by the backend.

### Add Redis later

Only needed when backend has multiple Node.js instances.

Use:

```txt
Socket.IO Redis Adapter
```

### Add SFU later

Only needed for:

```txt
group calls
recording
webinars
large meetings
```

Do not add SFU for 1-to-1 MVP.

---

## 33. Definition of Done

The implementation is complete when:

```txt
1. Backend starts without errors.
2. Prisma migration runs successfully.
3. Room creation works.
4. First participant joins successfully.
5. Second participant joins successfully.
6. WebRTC video/audio works both ways.
7. Third participant is blocked before camera permission.
8. Participant count updates correctly.
9. Meeting logs are written to PostgreSQL.
10. Disconnect updates leftAt.
11. Room capacity never exceeds 2 active participants.
12. TURN config is fetched from backend.
13. Forced relay mode works with COTURN.
14. Existing UI remains mostly intact.
```

---

## 34. Known MVP Limitations

Because authentication is intentionally removed for now:

```txt
Anyone with a room code can join if space is available.
Meeting logs should not be publicly exposed in production.
TURN credentials returned by /api/rtc/config can be seen by clients.
Room identity is based on socket.id only.
User names are optional and not trusted.
```

These are acceptable for a fast MVP, but should be fixed before a serious public launch.

---

## 35. Final Implementation Summary

Build this now:

```txt
React + Vite
Node.js + Express
Socket.IO signaling
WebRTC P2P
PostgreSQL + Prisma
COTURN Docker for Windows local dev
Strict 2-user room locking
Meeting logs
No auth
No SFU
No Redis
```

This gives VibeCall a clean, reliable MVP foundation without adding heavy infrastructure too early.
