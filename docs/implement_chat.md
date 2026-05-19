SOLUTION
Node.js + Express + Socket.IO + PostgreSQL/MySQL
Do real-time emit immediately, and save messages in DB in parallel using an internal async queue.

1. Final MVP Architecture
Frontend
  |
Socket.IO
  |
Node.js Express Server
  |
  |-- Auth Middleware
  |-- Socket.IO Gateway
  |-- In-memory Message Queue
  |-- Dead Socket Cleanup
  |
Database
No Redis for MVP.
Limitation:
This works only with one Node.js server instance.
2. Database Tables
companies
CREATE TABLE companies (
 id BIGSERIAL PRIMARY KEY,
 name VARCHAR(255) NOT NULL,
 created_at TIMESTAMP DEFAULT NOW()
);
users
CREATE TABLE users (
 id BIGSERIAL PRIMARY KEY,
 company_id BIGINT NOT NULL REFERENCES companies(id),
 name VARCHAR(255) NOT NULL,
 email VARCHAR(255) NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 status VARCHAR(20) DEFAULT 'offline',
 last_seen_at TIMESTAMP NULL,
 created_at TIMESTAMP DEFAULT NOW()
);
rooms
Use this for both one-to-one and group chat.
CREATE TABLE rooms (
 id BIGSERIAL PRIMARY KEY,
 company_id BIGINT NOT NULL REFERENCES companies(id),
 type VARCHAR(20) NOT NULL CHECK (type IN ('direct', 'group')),
 name VARCHAR(255) NULL,
 created_by BIGINT NOT NULL REFERENCES users(id),
 created_at TIMESTAMP DEFAULT NOW()
);
room_members
CREATE TABLE room_members (
 id BIGSERIAL PRIMARY KEY,
 company_id BIGINT NOT NULL,
 room_id BIGINT NOT NULL REFERENCES rooms(id),
 user_id BIGINT NOT NULL REFERENCES users(id),
 role VARCHAR(20) DEFAULT 'member',
 joined_at TIMESTAMP DEFAULT NOW(),
 left_at TIMESTAMP NULL,
 UNIQUE(room_id, user_id)
);
messages
CREATE TABLE messages (
 id BIGSERIAL PRIMARY KEY,
 company_id BIGINT NOT NULL,
 room_id BIGINT NOT NULL REFERENCES rooms(id),
 sender_id BIGINT NOT NULL REFERENCES users(id),
 client_message_id VARCHAR(100) NOT NULL,
 body TEXT NOT NULL,
 status VARCHAR(20) DEFAULT 'saved',
 created_at TIMESTAMP DEFAULT NOW(),
 UNIQUE(sender_id, client_message_id)
);
socket_sessions
CREATE TABLE socket_sessions (
 id BIGSERIAL PRIMARY KEY,
 user_id BIGINT NOT NULL,
 company_id BIGINT NOT NULL,
 socket_id VARCHAR(255) NOT NULL,
 is_active BOOLEAN DEFAULT TRUE,
 connected_at TIMESTAMP DEFAULT NOW(),
 last_seen_at TIMESTAMP DEFAULT NOW(),
 disconnected_at TIMESTAMP NULL
);

3. Socket.IO Server Setup
const express = require("express");
const http = require("http");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");

const app = express();
app.use(express.json());

const server = http.createServer(app);

const io = new Server(server, {
 cors: {
   origin: "*"
 },
 pingInterval: 25000,
 pingTimeout: 20000
});

server.listen(3000, () => {
 console.log("Server running on port 3000");
});

4. Socket Authentication
Frontend sends JWT during socket connection.
const socket = io("http://localhost:3000", {
 auth: {
   token: localStorage.getItem("token")
 }
});
Backend verifies token.
io.use(async (socket, next) => {
 try {
   const token = socket.handshake.auth.token;

   if (!token) {
     return next(new Error("Unauthorized"));
   }

   const decoded = jwt.verify(token, process.env.JWT_SECRET);

   socket.user = {
     id: decoded.userId,
     companyId: decoded.companyId
   };

   next();
 } catch (error) {
   next(new Error("Unauthorized"));
 }
});
Important:
Never accept companyId from frontend payload.
Always take companyId from JWT.

5. Socket Connection Flow
io.on("connection", async (socket) => {
 const userId = socket.user.id;
 const companyId = socket.user.companyId;

 socket.join(`company:${companyId}`);
 socket.join(`user:${userId}`);

 await db.query(
   `INSERT INTO socket_sessions
    (user_id, company_id, socket_id, is_active, connected_at, last_seen_at)
    VALUES ($1, $2, $3, true, NOW(), NOW())`,
   [userId, companyId, socket.id]
 );

 await db.query(
   `UPDATE users
    SET status = 'online', last_seen_at = NOW()
    WHERE id = $1 AND company_id = $2`,
   [userId, companyId]
 );

 const rooms = await db.query(
   `SELECT room_id
    FROM room_members
    WHERE user_id = $1
    AND company_id = $2
    AND left_at IS NULL`,
   [userId, companyId]
 );

 for (const room of rooms.rows) {
   socket.join(`room:${room.room_id}`);
 }

 io.to(`company:${companyId}`).emit("user:online", {
   userId
 });

 socket.on("message:send", (payload, callback) => {
   handleSendMessage(socket, payload, callback);
 });

 socket.on("heartbeat", async () => {
   await updateSocketHeartbeat(socket.id);
 });

 socket.on("disconnect", async () => {
   await handleDisconnect(socket);
 });
});

6. One-to-One Chat Creation
API:
POST /chats/direct
Body:
{
 "targetUserId": 15
}
Backend logic:
app.post("/chats/direct", authMiddleware, async (req, res) => {
 const userId = req.user.id;
 const companyId = req.user.companyId;
 const { targetUserId } = req.body;

 const target = await db.query(
   `SELECT id FROM users WHERE id = $1 AND company_id = $2`,
   [targetUserId, companyId]
 );

 if (target.rowCount === 0) {
   return res.status(403).json({
     message: "Target user not found in same company"
   });
 }

 const existing = await db.query(
   `
   SELECT r.id
   FROM rooms r
   JOIN room_members rm1 ON rm1.room_id = r.id
   JOIN room_members rm2 ON rm2.room_id = r.id
   WHERE r.company_id = $1
   AND r.type = 'direct'
   AND rm1.user_id = $2
   AND rm2.user_id = $3
   LIMIT 1
   `,
   [companyId, userId, targetUserId]
 );

 if (existing.rowCount > 0) {
   return res.json({
     roomId: existing.rows[0].id
   });
 }

 const room = await db.query(
   `INSERT INTO rooms (company_id, type, name, created_by)
    VALUES ($1, 'direct', NULL, $2)
    RETURNING id`,
   [companyId, userId]
 );

 const roomId = room.rows[0].id;

 await db.query(
   `INSERT INTO room_members (company_id, room_id, user_id, role)
    VALUES
    ($1, $2, $3, 'member'),
    ($1, $2, $4, 'member')`,
   [companyId, roomId, userId, targetUserId]
 );

 res.json({ roomId });
});

7. Group Room Creation
API:
POST /rooms
Body:
{
 "name": "Sales Team",
 "memberIds": [15, 20, 25]
}
Backend:
app.post("/rooms", authMiddleware, async (req, res) => {
 const userId = req.user.id;
 const companyId = req.user.companyId;
 const { name, memberIds } = req.body;

 const uniqueMemberIds = [...new Set([userId, ...memberIds])];

 const users = await db.query(
   `SELECT id FROM users
    WHERE company_id = $1
    AND id = ANY($2::bigint[])`,
   [companyId, uniqueMemberIds]
 );

 if (users.rowCount !== uniqueMemberIds.length) {
   return res.status(400).json({
     message: "Some users are invalid or outside company"
   });
 }

 const room = await db.query(
   `INSERT INTO rooms (company_id, type, name, created_by)
    VALUES ($1, 'group', $2, $3)
    RETURNING id`,
   [companyId, name, userId]
 );

 const roomId = room.rows[0].id;

 for (const memberId of uniqueMemberIds) {
   await db.query(
     `INSERT INTO room_members (company_id, room_id, user_id, role)
      VALUES ($1, $2, $3, $4)`,
     [
       companyId,
       roomId,
       memberId,
       memberId === userId ? "admin" : "member"
     ]
   );

   io.to(`user:${memberId}`).socketsJoin(`room:${roomId}`);
 }

 io.to(`room:${roomId}`).emit("room:created", {
   roomId,
   name,
   type: "group"
 });

 res.json({ roomId });
});

8. Real-Time Message Send With Parallel Save
For MVP without Redis, use an in-memory queue.
const saveQueue = [];
let isProcessingQueue = false;
Message handler:
async function handleSendMessage(socket, payload, callback) {
 try {
   const userId = socket.user.id;
   const companyId = socket.user.companyId;

   const { roomId, body, clientMessageId } = payload;

   if (!roomId || !body || !clientMessageId) {
     return callback?.({
       success: false,
       error: "roomId, body and clientMessageId are required"
     });
   }

   const member = await db.query(
     `SELECT id
      FROM room_members
      WHERE room_id = $1
      AND user_id = $2
      AND company_id = $3
      AND left_at IS NULL`,
     [roomId, userId, companyId]
   );

   if (member.rowCount === 0) {
     return callback?.({
       success: false,
       error: "Not allowed to send message in this room"
     });
   }

   const eventPayload = {
     tempId: clientMessageId,
     clientMessageId,
     roomId,
     senderId: userId,
     body,
     createdAt: new Date().toISOString(),
     status: "sending"
   };

   io.to(`room:${roomId}`).emit("message:new", eventPayload);

   saveQueue.push({
     companyId,
     roomId,
     senderId: userId,
     body,
     clientMessageId
   });

   processSaveQueue();

   callback?.({
     success: true,
     tempId: clientMessageId,
     status: "queued"
   });
 } catch (error) {
   callback?.({
     success: false,
     error: "Message send failed"
   });
 }
}

9. In-Memory Queue Processor
async function processSaveQueue() {
 if (isProcessingQueue) return;

 isProcessingQueue = true;

 while (saveQueue.length > 0) {
   const job = saveQueue.shift();

   try {
     const saved = await db.query(
       `INSERT INTO messages
        (company_id, room_id, sender_id, client_message_id, body, status)
        VALUES ($1, $2, $3, $4, $5, 'saved')
        ON CONFLICT (sender_id, client_message_id)
        DO UPDATE SET body = EXCLUDED.body
        RETURNING id, created_at`,
       [
         job.companyId,
         job.roomId,
         job.senderId,
         job.clientMessageId,
         job.body
       ]
     );

     const message = saved.rows[0];

     io.to(`room:${job.roomId}`).emit("message:saved", {
       clientMessageId: job.clientMessageId,
       messageId: message.id,
       roomId: job.roomId,
       status: "saved",
       savedAt: message.created_at
     });
   } catch (error) {
     io.to(`user:${job.senderId}`).emit("message:failed", {
       clientMessageId: job.clientMessageId,
       roomId: job.roomId,
       status: "failed"
     });
   }
 }

 isProcessingQueue = false;
}
Important limitation:
In-memory queue can lose unsaved messages if the Node.js process crashes.
For MVP it is acceptable only if you understand this risk.
Safer MVP alternative:
Emit instantly, then save immediately in async function.
This still gives real-time feel, but is not crash-safe.

10. Safer MVP Message Handler
Recommended MVP version:
async function handleSendMessage(socket, payload, callback) {
 const userId = socket.user.id;
 const companyId = socket.user.companyId;

 const { roomId, body, clientMessageId } = payload;

 const member = await db.query(
   `SELECT id
    FROM room_members
    WHERE room_id = $1
    AND user_id = $2
    AND company_id = $3
    AND left_at IS NULL`,
   [roomId, userId, companyId]
 );

 if (member.rowCount === 0) {
   return callback?.({
     success: false,
     error: "Not allowed"
   });
 }

 io.to(`room:${roomId}`).emit("message:new", {
   tempId: clientMessageId,
   clientMessageId,
   roomId,
   senderId: userId,
   body,
   createdAt: new Date().toISOString(),
   status: "sending"
 });

 callback?.({
   success: true,
   status: "sent_to_realtime"
 });

 saveMessageAsync({
   companyId,
   roomId,
   senderId: userId,
   body,
   clientMessageId
 });
}
Async save:
async function saveMessageAsync(data) {
 try {
   const saved = await db.query(
     `INSERT INTO messages
      (company_id, room_id, sender_id, client_message_id, body, status)
      VALUES ($1, $2, $3, $4, $5, 'saved')
      ON CONFLICT (sender_id, client_message_id)
      DO NOTHING
      RETURNING id, created_at`,
     [
       data.companyId,
       data.roomId,
       data.senderId,
       data.clientMessageId,
       data.body
     ]
   );

   if (saved.rowCount > 0) {
     io.to(`room:${data.roomId}`).emit("message:saved", {
       clientMessageId: data.clientMessageId,
       messageId: saved.rows[0].id,
       roomId: data.roomId,
       status: "saved",
       savedAt: saved.rows[0].created_at
     });
   }
 } catch (error) {
   io.to(`user:${data.senderId}`).emit("message:failed", {
     clientMessageId: data.clientMessageId,
     roomId: data.roomId,
     status: "failed"
   });
 }
}
For your MVP, I recommend this safer version over a custom in-memory queue.

11. Fetch Chat History
API:
GET /rooms/:roomId/messages?limit=50&before=messageId
Backend:
app.get("/rooms/:roomId/messages", authMiddleware, async (req, res) => {
 const userId = req.user.id;
 const companyId = req.user.companyId;
 const roomId = req.params.roomId;
 const limit = Number(req.query.limit || 50);

 const member = await db.query(
   `SELECT id FROM room_members
    WHERE room_id = $1
    AND user_id = $2
    AND company_id = $3
    AND left_at IS NULL`,
   [roomId, userId, companyId]
 );

 if (member.rowCount === 0) {
   return res.status(403).json({
     message: "Not allowed"
   });
 }

 const messages = await db.query(
   `SELECT id, room_id, sender_id, body, created_at
    FROM messages
    WHERE room_id = $1
    AND company_id = $2
    ORDER BY id DESC
    LIMIT $3`,
   [roomId, companyId, limit]
 );

 res.json({
   messages: messages.rows.reverse()
 });
});

12. Typing Indicator
Frontend:
socket.emit("typing:start", {
 roomId
});
Backend:
socket.on("typing:start", async ({ roomId }) => {
 const userId = socket.user.id;
 const companyId = socket.user.companyId;

 const member = await isRoomMember(roomId, userId, companyId);

 if (!member) return;

 socket.to(`room:${roomId}`).emit("typing:start", {
   roomId,
   userId
 });
});
Stop typing:
socket.on("typing:stop", async ({ roomId }) => {
 const userId = socket.user.id;
 const companyId = socket.user.companyId;

 const member = await isRoomMember(roomId, userId, companyId);

 if (!member) return;

 socket.to(`room:${roomId}`).emit("typing:stop", {
   roomId,
   userId
 });
});

13. Read Receipt
Add table:
CREATE TABLE message_reads (
 id BIGSERIAL PRIMARY KEY,
 message_id BIGINT NOT NULL REFERENCES messages(id),
 room_id BIGINT NOT NULL,
 user_id BIGINT NOT NULL,
 read_at TIMESTAMP DEFAULT NOW(),
 UNIQUE(message_id, user_id)
);
Socket event:
socket.on("message:read", async ({ roomId, messageId }) => {
 const userId = socket.user.id;
 const companyId = socket.user.companyId;

 const member = await isRoomMember(roomId, userId, companyId);

 if (!member) return;

 await db.query(
   `INSERT INTO message_reads (message_id, room_id, user_id, read_at)
    VALUES ($1, $2, $3, NOW())
    ON CONFLICT (message_id, user_id)
    DO UPDATE SET read_at = NOW()`,
   [messageId, roomId, userId]
 );

 socket.to(`room:${roomId}`).emit("message:read", {
   roomId,
   messageId,
   userId,
   readAt: new Date().toISOString()
 });
});

14. Dead Socket Connection Mechanism
Socket.IO already removes dead sockets using:
pingInterval: 25000,
pingTimeout: 20000
Add manual heartbeat also.
Frontend:
setInterval(() => {
 if (socket.connected) {
   socket.emit("heartbeat");
 }
}, 30000);
Backend:
async function updateSocketHeartbeat(socketId) {
 await db.query(
   `UPDATE socket_sessions
    SET last_seen_at = NOW()
    WHERE socket_id = $1
    AND is_active = true`,
   [socketId]
 );
}
Disconnect handler:
async function handleDisconnect(socket) {
 const userId = socket.user.id;
 const companyId = socket.user.companyId;

 await db.query(
   `UPDATE socket_sessions
    SET is_active = false,
        disconnected_at = NOW()
    WHERE socket_id = $1`,
   [socket.id]
 );

 const activeSockets = await db.query(
   `SELECT id FROM socket_sessions
    WHERE user_id = $1
    AND company_id = $2
    AND is_active = true
    LIMIT 1`,
   [userId, companyId]
 );

 if (activeSockets.rowCount === 0) {
   await db.query(
     `UPDATE users
      SET status = 'offline',
          last_seen_at = NOW()
      WHERE id = $1
      AND company_id = $2`,
     [userId, companyId]
   );

   io.to(`company:${companyId}`).emit("user:offline", {
     userId
   });
 }
}
Cleanup job:
setInterval(async () => {
 await db.query(
   `UPDATE socket_sessions
    SET is_active = false,
        disconnected_at = NOW()
    WHERE is_active = true
    AND last_seen_at < NOW() - INTERVAL '90 seconds'`
 );
}, 60000);

15. Required Helper Function
async function isRoomMember(roomId, userId, companyId) {
 const result = await db.query(
   `SELECT id FROM room_members
    WHERE room_id = $1
    AND user_id = $2
    AND company_id = $3
    AND left_at IS NULL`,
   [roomId, userId, companyId]
 );

 return result.rowCount > 0;
}

16. Frontend Message Flow
const clientMessageId = crypto.randomUUID();

socket.emit("message:send", {
 roomId,
 body: messageText,
 clientMessageId
});
Listen:
socket.on("message:new", (message) => {
 addMessageToUI(message);
});

socket.on("message:saved", (data) => {
 updateMessageStatus(data.clientMessageId, "saved", data.messageId);
});

socket.on("message:failed", (data) => {
 updateMessageStatus(data.clientMessageId, "failed");
});
UI statuses:
sending
saved
failed
delivered
seen

17. MVP Rules
Follow these rules strictly:
1. One Node.js server only.
2. No Redis yet.
3. Company ID must come from JWT only.
4. Every room action must verify room membership.
5. Every message must have clientMessageId.
6. Save message after real-time emit.
7. Use Socket.IO ping/pong plus manual heartbeat.
8. Use DB status for last_seen and online/offline.
9. Use rooms table for direct and group chat.
10. Add Redis later before horizontal scaling.

18. Final Technical Flow
User logs in
  |
Receives JWT
  |
Connects Socket.IO with JWT
  |
Server authenticates socket
  |
Socket joins:
  - company:{companyId}
  - user:{userId}
  - room:{roomId}
  |
User sends message
  |
Server validates room membership
  |
Server emits message instantly
  |
Server saves message asynchronously
  |
Server emits saved/failed status
  |
Recipient receives message in real time

19. Final Recommendation
For MVP, use:
Express REST APIs for login, room creation, message history
Socket.IO for real-time message, typing, read receipt, online/offline
Database for users, rooms, members, messages, socket sessions
Async DB save after real-time emit
No Redis until multi-server scaling
This is the cleanest MVP design for your use case.

