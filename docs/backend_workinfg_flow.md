# Backend Working Flow

This document explains how the backend is set up, what each backend section does, how Prisma is used, and how VibeCall/VibeChat flows work end to end.

## Project Setup

Backend path:

```txt
backend/
```

Main runtime file:

```txt
backend/src/server.js
```

Local infrastructure:

```txt
docker-compose.yml
```

Services:

- PostgreSQL: `vibecall-postgres`, port `5432`
- COTURN: `vibecall-coturn`, ports `3478` TCP/UDP and `10000-10100` UDP

Start infrastructure:

```powershell
docker compose up -d
```

Install backend dependencies:

```powershell
cd backend
npm install
```

Apply database migrations:

```powershell
cd backend
npx prisma migrate dev
```

Generate Prisma Client:

```powershell
cd backend
npx prisma generate
```

Start backend:

```powershell
cd backend
npm run dev
```

Health check:

```txt
GET /health
```

API docs:

```txt
GET /openapi.json
GET /api-docs
```

## Environment

Backend `.env`:

```env
PORT=5000
CLIENT_URL=https://localhost:5173
DATABASE_URL=postgresql://postgres:password@localhost:5432/vibecall
TURN_URL=turn:127.0.0.1:3478
TURN_USERNAME=testuser
TURN_PASSWORD=testpassword
ICE_TRANSPORT_POLICY=all
JWT_SECRET=change-me-in-local-dev
```

For phone/LAN testing, `TURN_URL` must use the laptop LAN IP instead of `127.0.0.1`.

## Backend Sections

### `src/server.js`

Responsibilities:

- loads environment variables
- creates Express app
- configures security and CORS
- mounts REST routes
- serves OpenAPI docs
- creates HTTP server
- creates Socket.IO server
- configures Socket.IO ping interval/timeouts for faster zombie socket detection
- runs startup cleanup
- starts periodic zombie-user cleanup
- starts listening on `PORT`

Socket.IO timing:

```js
pingInterval: 10000
pingTimeout: 5000
```

This helps the backend detect closed sockets faster than Socket.IO defaults.

### `src/prisma.js`

Exports one shared Prisma Client.

All database services import this helper instead of creating their own Prisma Client.

### `src/routes`

REST routes:

- `auth.routes.js`: create-user, login, current user
- `room.routes.js`: VibeCall room creation, room lookup, logs, call-room messages
- `rtc.routes.js`: WebRTC ICE server config
- `users.routes.js`: company-scoped assignable users
- `chat.routes.js`: reusable assigned chat rooms, room-code lookup, and member management

### `src/services`

Business/database logic:

- `auth.service.js`: password hashing, user creation, login, JWT response shape
- `room.service.js`: VibeCall room creation, join transaction, leave cleanup, startup stale participant cleanup
- `call-room-chat.service.js`: VibeCall room-chat persistence/read receipts
- `user-chat.service.js`: reusable user chat rooms, membership, messages, room-code member management, zombie-user cleanup
- `log.service.js`: meeting log writes

### `src/socket`

Socket.IO namespaces:

- `signaling.js`: default namespace `/` for VibeCall
- `chat.js`: namespace `/chat` for authenticated reusable chat

### `src/utils`

Helpers:

- `token.js`: JWT sign/verify
- `roomCode.js`: room-code generation

### `src/docs`

OpenAPI definition:

```txt
src/docs/openapi.js
```

## Prisma Use Case Flow

Schema:

```txt
backend/prisma/schema.prisma
```

Migrations:

```txt
backend/prisma/migrations/
```

Prisma is used for:

- user persistence
- company isolation
- room persistence
- transaction-safe VibeCall joins
- participant cleanup
- meeting logs
- room chat messages/read receipts
- reusable chat rooms/members/messages
- online/offline user status

Important commands:

```powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate dev
npx prisma generate
```

### Important Tables

All application tables have `company_id`.

VibeCall:

- `Room`
- `Participant`
- `MeetingLog`
- `Message`
- `MessageRead`

Auth/VibeChat:

- `AppUser`
- `ChatRoom`
- `ChatRoomMember`
- `ChatMessage`

### Company Isolation Rule

The backend must use company id from authenticated context only:

```js
req.user.companyId
socket.data.user.companyId
```

Never trust company id from protected request bodies or socket payloads.

Unique constraints:

```txt
AppUser.company_id + AppUser.username
Room.company_id + Room.roomCode
```

This allows two companies to use the same username or room code without sharing data.

### Transaction Use Case: VibeCall Join

The most important Prisma flow is `joinRoomTransaction`.

File:

```txt
src/services/room.service.js
```

Why it exists:

- VibeCall allows max 2 active participants.
- Two users may join at nearly the same time.
- The backend must prevent race conditions.

Flow:

1. Start Prisma transaction.
2. Lock target room row with PostgreSQL `FOR UPDATE`.
3. Find room by `company_id + roomCode`.
4. Reject if room is missing or ended.
5. Check whether this authenticated user already has an active participant row.
6. If reconnecting, update the existing participant row with the new socket id.
7. Count active participants.
8. If count is already 2, write `ROOM_FULL_REJECTED` and reject.
9. Create new `Participant` with `company_id`.
10. Update room `participantCount` and `status`.
11. Write `USER_JOINED` meeting log.
12. Return room, participant, active count, and participant list.

## Startup Cleanup

On backend start:

1. Any `Participant` rows with `leftAt = null` are marked left.
2. Room participant counts are reset to 0.
3. Room status is reset to `WAITING`.
4. `STARTUP_CLEANUP` logs are written.
5. Users marked `ONLINE` are reset to `OFFLINE`.

Why:

- If backend restarts while sockets are connected, socket disconnect events may never run.
- Startup cleanup prevents zombie active rooms/users.

## Periodic Zombie Cleanup

The server runs:

```txt
cleanupZombieUsers({ olderThanMs: 45000 })
```

every 30 seconds.

VibeChat clients emit heartbeat every 30 seconds.

If a user is still `ONLINE` but `lastSeenAt` is older than 45 seconds, backend marks the user `OFFLINE`.

This is a fallback for missed socket disconnect events.

## Auth End-To-End Flow

Create user:

```txt
POST /api/auth/create-user
```

Payload:

```json
{
  "username": "alex",
  "password": "pass1234",
  "displayName": "Alex",
  "companyId": "1"
}
```

Backend:

1. Trims username/display name.
2. Validates username/password/company.
3. Hashes password with bcrypt.
4. Inserts `AppUser`.
5. Signs JWT containing user id, username, and company id.
6. Returns token and public user.

Login:

```txt
POST /api/auth/login
```

Backend:

1. Finds user by `company_id + username`.
2. Compares bcrypt password.
3. Marks user `ONLINE`.
4. Returns JWT and public user.

## VibeCall REST End-To-End Flow

### Create Room

Frontend calls:

```txt
POST /api/rooms
Authorization: Bearer <token>
```

Backend:

1. `authMiddleware` loads `req.user`.
2. `createRoom` uses `req.user.companyId`.
3. Room row is created with `company_id`.
4. `ROOM_CREATED` log is written.
5. Room is returned.

### Get Room

Frontend or debug tools call:

```txt
GET /api/rooms/:roomCode
```

Backend:

1. Uses token company id.
2. Looks up `Room` by `company_id + roomCode`.
3. Returns 404 for other-company room codes.
4. Returns room and active participants for same company.

### Room Chat History

```txt
GET /api/rooms/:roomCode/messages?socketId=:socketId
```

Backend:

1. Checks the socket is an active participant in that company room.
2. Returns saved messages and read receipts.

## VibeCall Socket End-To-End Flow

Namespace:

```txt
/
```

Client connects with:

```js
io(SOCKET_URL, {
  auth: { token }
})
```

### Connection

Backend:

1. Verifies JWT.
2. Loads user.
3. Stores user in `socket.data.user`.

### Join Room

Client emits:

```txt
join-room
```

Backend:

1. Validates payload.
2. Calls `joinRoomTransaction`.
3. Joins Socket.IO room named by `roomCode`.
4. Stores `roomCode`, `roomId`, and display name on `socket.data`.
5. Emits participant update/list.
6. Emits `peer-joined` to the other participant.

### Signaling

Events:

- `offer`
- `answer`
- `ice-candidate`
- `media-toggle`
- `connection-state`

Rule:

The socket must already be joined to that exact room code.

Backend writes compact meeting logs. It does not store full SDP.

### VibeCall Room Chat

Events:

- `message:send`
- `message:new`
- `message:saved`
- `message:failed`
- `typing:start`
- `typing:stop`
- `message:read`

Flow:

1. Validate socket is active participant.
2. Emit `message:new` immediately.
3. Save message async with `company_id`.
4. Emit `message:saved`.
5. On failure, emit `message:failed`.

### Leave Room

Client emits:

```txt
leave-room
```

Backend:

1. Cancels any pending disconnect cleanup for that user/room.
2. Marks participant `leftAt`.
3. Recalculates participant count.
4. Sets room status to `ACTIVE` or `WAITING`.
5. Emits `peer-left` and participant update.
6. Clears room data from the socket.

### Disconnect And Reconnect

If the socket closes without `leave-room`:

1. Backend writes `SOCKET_DISCONNECTED`.
2. Backend starts a 10 second grace timer.
3. If same user rejoins same room before timeout, timer is cancelled.
4. Existing participant row is updated to the new socket id.
5. If no reconnect occurs, participant is marked left after timeout.
6. Room count is recalculated.

Race protection:

- Pending disconnect timers are keyed by `userId + roomCode`.
- A newer timer cannot be deleted by an older timer.
- Cleanup checks the socket id before marking the participant left.

When both users leave or both sockets close:

- active participants become 0
- room `participantCount` becomes 0
- room returns to `WAITING`
- Socket.IO in-memory room becomes empty automatically

## VibeChat REST End-To-End Flow

### List Users

```txt
GET /api/users
```

Returns users from the current company only.

### Create Chat Room

```txt
POST /api/chat/rooms
```

Backend:

1. Validates room name and member ids.
2. Adds creator automatically.
3. Confirms every member belongs to current company.
4. Creates `ChatRoom` with `company_id` and generated `roomCode`.
5. Creates `ChatRoomMember` rows with `company_id`.

Current max:

```txt
50 memberIds + creator = 51 total users
```

### Room-Code Member Management

```txt
GET /api/chat/rooms/code/:roomCode
POST /api/chat/rooms/code/:roomCode/members
DELETE /api/chat/rooms/code/:roomCode/members/:userId
```

Flow:

1. Auth middleware identifies the caller and company.
2. Room lookup uses `company_id + roomCode`.
3. Add/remove requires the caller to be an active `ADMIN` member.
4. Added users must exist in the same company.
5. Removed users get `leftAt`, so history remains but access stops.

### List/Get Rooms

Backend filters by:

- `company_id`
- current user's active membership

### Messages

Backend checks membership and company before returning or saving messages.

## VibeChat Socket End-To-End Flow

Namespace:

```txt
/chat
```

Client connects with:

```js
io(`${SOCKET_URL}/chat`, {
  auth: { token }
})
```

### Connection

Backend:

1. Verifies JWT.
2. Loads user and company.
3. Adds socket id to an in-memory per-user socket set.
4. Cancels pending offline timer.
5. Marks user `ONLINE`.

### Join Chat Room

Client emits:

```txt
chat:join-room
```

Backend:

1. Validates room id.
2. Checks `ChatRoomMember` by room id, user id, and company id.
3. Joins Socket.IO room `chat:room:{roomId}`.

### Send Message

Client emits:

```txt
message:send
```

Backend:

1. Validates body and client message id.
2. Checks membership and company.
3. Emits `message:new`.
4. Upserts `ChatMessage` with `company_id`.
5. Emits `message:saved` or `message:failed`.

### Typing

Events:

- `typing:start`
- `typing:stop`

Backend checks membership/company before forwarding typing state.

### Heartbeat

Client emits:

```txt
heartbeat
```

Backend updates:

```txt
status = ONLINE
lastSeenAt = now
```

### Disconnect And Reconnect

Backend tracks active chat sockets by user id.

On disconnect:

1. Remove socket id from user socket set.
2. Prune socket ids no longer present in `/chat`.
3. If another active socket exists, keep user online and update `lastSeenAt`.
4. If no active sockets remain, start 10 second offline timer.
5. Reconnect cancels the offline timer.
6. If no reconnect occurs, user becomes `OFFLINE`.

Fallback:

- periodic zombie cleanup marks stale online users offline if heartbeat stops.

## RTC Config And COTURN

Endpoint:

```txt
GET /api/rtc/config
```

Returns:

- public STUN server
- configured TURN server
- ICE transport policy

Local TURN config:

```txt
coturn/turnserver.conf
```

Force TURN relay:

```env
ICE_TRANSPORT_POLICY=relay
```

Then restart backend and inspect selected WebRTC candidate type in browser tools.

## Testing Checklist

Backend checks:

```powershell
cd backend
npm test
npx prisma validate
npx prisma migrate status
```

VibeChat e2e:

```powershell
cd backend
npm run test:vibechat
```

Manual VibeCall checks:

1. Create users in same company.
2. Create room.
3. Join two users.
4. Confirm third same-company user gets `ROOM_FULL`.
5. Confirm other-company user cannot read/join that room.
6. Disconnect one user and reconnect within 10 seconds.
7. Confirm participant count stays correct.
8. Leave both users.
9. Confirm participant count is 0.

## Important Backend Rules

- Company id must come from JWT-authenticated context.
- Every application row must store `company_id`.
- Every room/chat/member/message query must include company isolation.
- VibeCall capacity must stay inside the locked DB transaction.
- Media permissions happen on frontend only after backend join success.
- Do not store SDP bodies or full ICE candidate details in logs.
- Keep socket cleanup idempotent; duplicate leave/disconnect events should not corrupt room count.

## External Auth And JWT Integration Guide

Use this section when this backend is integrated with another service that owns users or JWTs.

### Current Auth Files

| File | Purpose |
| --- | --- |
| `backend/src/utils/token.js` | Signs and verifies local JWTs. |
| `backend/src/services/auth.service.js` | Creates local users, checks passwords, returns `{ token, user }`. |
| `backend/src/routes/auth.routes.js` | Exposes `/api/auth/create-user`, `/api/auth/login`, and `/api/auth/me`. |
| `backend/src/middleware/auth.middleware.js` | Reads `Authorization: Bearer <token>`, verifies token, loads `AppUser`, sets `req.user`. |
| `backend/src/socket/signaling.js` | Verifies JWT for VibeCall Socket.IO default namespace. |
| `backend/src/socket/chat.js` | Verifies JWT for `/chat` Socket.IO namespace. |

### If Only The JWT Secret Changes

Change:

```txt
backend/.env
JWT_SECRET=<new-secret>
```

Functions affected:

- `signUserToken(user)` in `backend/src/utils/token.js`
- `verifyUserToken(token)` in `backend/src/utils/token.js`

No route code needs to change if the token payload still has:

```json
{
  "userId": "app-user-id",
  "companyId": "1",
  "username": "hr_wazo"
}
```

### If The JWT Payload Shape Changes

Change these places:

1. `backend/src/utils/token.js`
   - Update `verifyUserToken(token)` if algorithm, issuer, audience, public key, or payload parsing changes.
   - Update `signUserToken(user)` only if this backend still creates tokens.
2. `backend/src/middleware/auth.middleware.js`
   - Change how `decoded.userId` and `decoded.companyId` are read.
   - If external token uses `sub`, map `decoded.sub` to the local user id or external user id.
3. `backend/src/socket/signaling.js`
   - In the `io.use(...)` block, change token verification and user lookup the same way as REST auth.
4. `backend/src/socket/chat.js`
   - In the `chat.use(...)` block, change token verification and user lookup the same way as REST auth.

Current user lookup:

```js
const decoded = verifyUserToken(token);
const user = await prisma.appUser.findUnique({
  where: { id: decoded.userId },
  select: { id: true, companyId: true, username: true, displayName: true }
});
```

Common external-token mapping:

```js
const decoded = verifyExternalToken(token);
const user = await prisma.appUser.findFirst({
  where: {
    externalUserId: decoded.sub,
    companyId: decoded.companyId
  }
});
```

If the external service owns the user table completely, replace the Prisma user lookup with an adapter that returns the same internal shape:

```js
{
  id: "stable-user-id",
  companyId: "1",
  username: "hr_wazo",
  displayName: "HR Wazo"
}
```

The rest of the backend expects that shape in `req.user` and `socket.data.user`.

### If Another Service Creates Users

You have two options.

Option A: keep a local `AppUser` shadow table.

- External service creates users.
- This backend syncs or upserts `AppUser`.
- JWT maps to local `AppUser.id`.
- Existing room/chat membership logic works with no major changes.

Files to change:

- `backend/prisma/schema.prisma`: add `externalUserId` to `AppUser`.
- Add migration for `externalUserId`.
- `backend/src/middleware/auth.middleware.js`: lookup by external id.
- `backend/src/socket/signaling.js`: lookup by external id.
- `backend/src/socket/chat.js`: lookup by external id.
- `backend/src/routes/auth.routes.js`: optionally remove local create/login APIs.
- `backend/src/services/auth.service.js`: optionally remove local password logic.

Option B: no local user table.

- More invasive.
- Replace `AppUser` foreign keys or keep stable external ids in `createdBy`, `userId`, and `senderId`.
- Update Prisma relations and every chat/member query.

For this MVP, Option A is safer.

### If Local Login Must Be Removed

Remove or disable:

- `POST /api/auth/create-user` in `backend/src/routes/auth.routes.js`
- `POST /api/auth/login` in `backend/src/routes/auth.routes.js`
- password hashing/checking in `backend/src/services/auth.service.js`

Keep:

- `GET /api/auth/me`, but make it return the externally authenticated user from `authMiddleware`.
- `authMiddleware`, because every protected REST API depends on `req.user`.
- Socket auth in `signaling.js` and `chat.js`.

Also update:

- frontend login screen
- API documentation
- OpenAPI docs
- e2e scripts that create/login users

### Auth Must Preserve Company Isolation

Every protected route and socket event depends on:

```js
req.user.companyId
socket.data.user.companyId
```

If external auth does not provide company id, add a lookup step before `next()`:

```js
const companyId = await getCompanyForExternalUser(decoded.sub);
```

Never trust `companyId` from request body for protected room/chat APIs.

## Backend API Dependency Map

### REST Routes

| API | Route file | Middleware | Service/function dependencies | Main tables |
| --- | --- | --- | --- | --- |
| `GET /health` | `server.js` | none | inline handler | none |
| `GET /openapi.json` | `server.js` | none | `openApiSpec` from `docs/openapi.js` | none |
| `GET /api-docs/` | `server.js` | none | `swaggerUi.setup(openApiSpec)` | none |
| `POST /api/auth/create-user` | `routes/auth.routes.js` | none | `createUser()` -> `signUserToken()` | `AppUser` |
| `POST /api/auth/login` | `routes/auth.routes.js` | none | `loginUser()` -> bcrypt compare -> `signUserToken()` | `AppUser` |
| `GET /api/auth/me` | `routes/auth.routes.js` | `authMiddleware` | `verifyUserToken()` and Prisma user lookup | `AppUser` |
| `GET /api/users` | `routes/users.routes.js` | `authMiddleware` | `listUsers()` | `AppUser` |
| `POST /api/rooms` | `routes/room.routes.js` | `authMiddleware` | `createRoom()` -> `generateRoomCode()` -> `logMeetingEvent()` | `Room`, `MeetingLog` |
| `GET /api/rooms/:roomCode` | `routes/room.routes.js` | `authMiddleware` | `getRoomByCode()` | `Room`, `Participant` |
| `GET /api/rooms/:roomCode/logs` | `routes/room.routes.js` | `authMiddleware` | `getRoomLogs()` | `Room`, `MeetingLog` |
| `GET /api/rooms/:roomCode/messages` | `routes/room.routes.js` | `authMiddleware` | `getRoomMessages()` -> `getActiveParticipantByRoomCode()` -> `serializeMessage()` | `Room`, `Participant`, `Message`, `MessageRead` |
| `GET /api/rtc/config` | `routes/rtc.routes.js` | none | reads `TURN_URL`, `TURN_USERNAME`, `TURN_PASSWORD`, `ICE_TRANSPORT_POLICY` | none |
| `GET /api/chat/rooms` | `routes/chat.routes.js` | `authMiddleware` | `listAssignedChatRooms()` -> `serializeChatRoom()` | `ChatRoom`, `ChatRoomMember`, `ChatMessage`, `AppUser` |
| `POST /api/chat/rooms` | `routes/chat.routes.js` | `authMiddleware` | `createChatRoom()` -> `generateRoomCode()` -> `serializeChatRoom()` | `ChatRoom`, `ChatRoomMember`, `AppUser` |
| `GET /api/chat/rooms/code/:roomCode` | `routes/chat.routes.js` | `authMiddleware` | `getAssignedChatRoomByCode()` | `ChatRoom`, `ChatRoomMember`, `AppUser`, `ChatMessage` |
| `POST /api/chat/rooms/code/:roomCode/members` | `routes/chat.routes.js` | `authMiddleware` | `addChatRoomMembersByCode()` -> `getManageableChatRoomByCode()` | `ChatRoom`, `ChatRoomMember`, `AppUser` |
| `DELETE /api/chat/rooms/code/:roomCode/members/:userId` | `routes/chat.routes.js` | `authMiddleware` | `removeChatRoomMemberByCode()` -> `getManageableChatRoomByCode()` | `ChatRoom`, `ChatRoomMember` |
| `GET /api/chat/rooms/:roomId` | `routes/chat.routes.js` | `authMiddleware` | `getAssignedChatRoom()` | `ChatRoom`, `ChatRoomMember`, `AppUser`, `ChatMessage` |
| `GET /api/chat/rooms/:roomId/messages` | `routes/chat.routes.js` | `authMiddleware` | `getChatMessages()` -> `isChatRoomMember()` -> `serializeChatMessage()` | `ChatRoom`, `ChatRoomMember`, `ChatMessage`, `AppUser` |

`/api/vibechat/*` is a compatibility alias mounted to the same `chatRoutes` router in `backend/src/server.js`.

### VibeCall Socket Dependencies

Namespace `/` is configured by `setupSignaling(io)` in `backend/src/socket/signaling.js`.

| Event | Direction | Handler dependencies | Main tables |
| --- | --- | --- | --- |
| socket connect | client -> server | `verifyUserToken()`, Prisma `AppUser.findUnique()` | `AppUser` |
| `join-room` | client -> server | `joinRoomTransaction()`, `clearPendingLeave()`, `emitParticipantUpdate()`, `logMeetingEvent()` | `Room`, `Participant`, `MeetingLog` |
| `leave-room` | client -> server | `leaveRoomBySocket()`, `clearPendingLeave()`, `emitParticipantUpdate()` | `Participant`, `Room`, `MeetingLog` |
| disconnect | client -> server | `schedulePendingLeave()`, `leaveRoomIfSocketStillActive()`, `logMeetingEvent()` | `Participant`, `Room`, `MeetingLog` |
| `offer` | client -> server -> peer | `isCurrentRoom()`, `logMeetingEvent()` | `MeetingLog` |
| `answer` | client -> server -> peer | `isCurrentRoom()`, `logMeetingEvent()` | `MeetingLog` |
| `ice-candidate` | client -> server -> peer | `isCurrentRoom()`, `logMeetingEvent()` | `MeetingLog` |
| `media-toggle` | client -> server -> peer | `isCurrentRoom()`, `logMeetingEvent()` | `MeetingLog` |
| `connection-state` | client -> server | `isCurrentRoom()`, `logMeetingEvent()` | `MeetingLog` |
| `message:send` | client -> server -> room | `getActiveParticipant()`, `saveMessage()`, `logMeetingEvent()` | `Participant`, `Message`, `MeetingLog` |
| `typing:start` | client -> server -> peer | `getActiveParticipant()` | `Participant` |
| `typing:stop` | client -> server -> peer | `getActiveParticipant()` | `Participant` |
| `message:read` | client -> server -> peer | `markMessageRead()` -> `getActiveParticipant()` | `Participant`, `Message`, `MessageRead`, `MeetingLog` |

### Reusable Chat Socket Dependencies

Namespace `/chat` is configured by `setupChatNamespace(io)` in `backend/src/socket/chat.js`.

| Event | Direction | Handler dependencies | Main tables |
| --- | --- | --- | --- |
| socket connect | client -> server | `verifyUserToken()`, Prisma `AppUser.findUnique()` | `AppUser` |
| `chat:join-room` | client -> server | `isChatRoomMember()` | `ChatRoomMember`, `ChatRoom` |
| `message:send` | client -> server -> room | `isChatRoomMember()`, `saveChatMessage()` | `ChatRoomMember`, `ChatMessage`, `ChatRoom` |
| `typing:start` | client -> server -> room | `isChatRoomMember()` | `ChatRoomMember`, `ChatRoom` |
| `typing:stop` | client -> server -> room | `isChatRoomMember()` | `ChatRoomMember`, `ChatRoom` |
| `heartbeat` | client -> server | Prisma `AppUser.update()` | `AppUser` |
| disconnect | client -> server | `pruneActiveSockets()`, `scheduleOffline()` | `AppUser` |

## Human API Reference

The single human-readable API and socket contract is maintained at:

```txt
docs/api-documentation.md
```

The machine-readable OpenAPI source remains:

```txt
backend/src/docs/openapi.js
```
