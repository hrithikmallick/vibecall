# VibeCall

VibeCall is a 1-to-1 WebRTC video calling app with a React + Vite frontend, Node.js + Express backend, Socket.IO signaling, PostgreSQL room memory, Prisma migrations, and COTURN support for local TURN testing.

The backend is the source of truth for room capacity. A room allows a maximum of 2 active participants. A third participant is rejected before camera or microphone permission is requested.

## Features

- 1-to-1 WebRTC audio/video calls
- Socket.IO signaling for offers, answers, and ICE candidates
- Backend-controlled room creation and room joining
- Strict max 2 participants per room
- Room full UI before media permission
- PostgreSQL persistence with Prisma
- Meeting logs for room, participant, signaling, media, connection, and cleanup events
- Persisted room chat with real-time send, saved/failed status, typing indicators, and read receipts
- Login and create-user flow with JWT-backed protected APIs and company isolation
- `company_id` stored on every application table for auditable isolation
- VibeChat dashboard for assigned chat rooms
- Zombie user cleanup plus reconnect grace for chat users and call participants
- COTURN Docker config for local TURN relay testing
- Camera, microphone, leave, copy link, and participant list UI

## Tech Stack

Frontend:

- React + Vite
- React Router
- Socket.IO Client
- Lucide React icons
- Vanilla CSS

Backend:

- Node.js
- Express
- Socket.IO
- Prisma
- PostgreSQL
- Zod
- Helmet
- Express Rate Limit
- JSON Web Token auth
- Bcrypt password hashing

Infrastructure:

- Docker PostgreSQL
- Docker COTURN

## Project Structure

```txt
webRtc_learn/
  backend/
    prisma/
      schema.prisma
      migrations/
    src/
      routes/
      services/
      socket/
      utils/
      server.js
  frontend/
    src/
      hooks/
      services/
      Home.jsx
      Room.jsx
  coturn/
    turnserver.conf
  docker-compose.yml
  docs/
    ACTIVITY.md
    backend_workinfg_flow.md
    coturn_test.md
    DB_DESIGN.md
    frontend_working_flow.md
    Implementation_db.md
    implement_chat.md
    implement_flutter.md
  oneDb.sql
  README.MD
```

## Environment Files

Backend: `backend/.env`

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

Frontend: `frontend/.env`

```env
VITE_API_URL=
VITE_SOCKET_URL=
VITE_PROXY_TARGET=http://localhost:5000
```

Empty `VITE_API_URL` and `VITE_SOCKET_URL` make the browser call the same Vite origin, for example `https://192.168.1.8:5173/api/...`. Vite then proxies `/api` and `/socket.io` to `VITE_PROXY_TARGET`. This is the recommended local setup when opening the app from another device on the same Wi-Fi.

For a deployed frontend or direct backend access, set:

```env
VITE_API_URL=https://your-backend.example.com
VITE_SOCKET_URL=https://your-backend.example.com
```

For phone testing on the same Wi-Fi, replace `TURN_URL=turn:127.0.0.1:3478` with your Windows LAN IP, for example:

```env
TURN_URL=turn:192.168.1.5:3478
```

## First-Time Setup

Install backend dependencies:

```powershell
cd backend
npm install
```

Install frontend dependencies:

```powershell
cd frontend
npm install
```

Create PostgreSQL and COTURN in Docker Compose:

```powershell
docker compose up -d
```

If `vibecall-postgres` was already created manually, switch it to Compose without deleting data:

```powershell
docker stop vibecall-postgres
docker rm vibecall-postgres
docker compose up -d postgres
```

The Compose file uses the same named volume, `vibecall-postgres-data`.

Or create PostgreSQL manually:

```powershell
docker run -d --name vibecall-postgres -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=password -e POSTGRES_DB=vibecall -p 5432:5432 -v vibecall-postgres-data:/var/lib/postgresql/data postgres:16-alpine
```

Create COTURN manually:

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

Apply the database migration:

```powershell
cd backend
npx prisma migrate dev
```

Generate Prisma client if needed:

```powershell
cd backend
npx prisma generate
```

## Start The App

Start PostgreSQL:

```powershell
docker compose up -d postgres
```

Start COTURN:

```powershell
docker compose up -d coturn
```

Start backend:

```powershell
cd backend
npm run dev
```

Check backend health:

```powershell
Invoke-RestMethod http://localhost:5000/health
```

Expected:

```json
{ "ok": true }
```

Start frontend:

```powershell
cd frontend
npm run dev
```

Open:

```txt
https://localhost:5173
```

The app starts at `/login`. Create a user or login, choose a company (`wazo` = `1`, `vitwo` = `2`, or `test`), then choose `VibeCall` or `VibeChat` from the dashboard. VibeCall shows only create-room and join-by-room-id actions; the participant display name comes from the logged-in user. The frontend uses HTTPS through Vite basic SSL so browser camera and microphone permissions work in local development.

## Useful Commands

Check Docker containers:

```powershell
docker compose ps
```

View PostgreSQL logs:

```powershell
docker logs vibecall-postgres
```

View COTURN logs:

```powershell
docker logs vibecall-coturn
```

Open Prisma Studio:

```powershell
cd backend
npx prisma studio
```

Check migration status:

```powershell
cd backend
npx prisma migrate status
```

## Testing

Frontend lint:

```powershell
cd frontend
npm run lint
```

Frontend production build:

```powershell
cd frontend
npm run build
```

Backend test command:

```powershell
cd backend
npm test
```

Authenticated VibeChat end-to-end script:

```powershell
cd backend
npm run test:vibechat
```

Prisma schema validation:

```powershell
cd backend
npx prisma validate
```

Manual room test:

1. Open `https://localhost:5173`.
2. Enter a display name.
3. Create a new room.
4. Open the same room URL in a second browser or incognito window.
5. Confirm both users can join and see participant count `2/2`.
6. Open the same room URL in a third browser.
7. Confirm the third user sees the room-full message and is not asked for camera permission.

## TURN Relay Test

Set backend `.env`:

```env
ICE_TRANSPORT_POLICY=relay
```

Restart backend:

```powershell
cd backend
npm run dev
```

Start a call again. In Chrome, open:

```txt
chrome://webrtc-internals
```

Confirm the selected candidate type is `relay`. Then restore:

```env
ICE_TRANSPORT_POLICY=all
```

## API Endpoints

Health:

```txt
GET /health
```

Rooms:

```txt
POST /api/rooms
GET /api/rooms/:roomCode
GET /api/rooms/:roomCode/logs
GET /api/rooms/:roomCode/messages?socketId=:socketId
```

Room endpoints require a bearer token. Rooms, call chat history, and meeting logs are scoped to the authenticated user's `companyId`.

Auth:

```txt
POST /api/auth/create-user
POST /api/auth/login
GET /api/auth/me
```

`create-user` and `login` require `companyId`. Valid values are `1` (`wazo`), `2` (`vitwo`), and `test`.

Users:

```txt
GET /api/users
```

Reusable chat service:

```txt
GET /api/chat/rooms
POST /api/chat/rooms
GET /api/chat/rooms/code/:roomCode
POST /api/chat/rooms/code/:roomCode/members
DELETE /api/chat/rooms/code/:roomCode/members/:userId
GET /api/chat/rooms/:roomId
GET /api/chat/rooms/:roomId/messages
```

`/api/vibechat/*` remains mounted as a compatibility alias for older clients.

RTC config:

```txt
GET /api/rtc/config
```

OpenAPI documentation:

```txt
GET /openapi.json
GET /api-docs
```

Open Swagger UI:

```txt
http://localhost:5000/api-docs
```

## Socket Events

Video room namespace: default `/`.

The default namespace requires `auth.token` with the JWT returned by login/create-user. Joins, signaling, room chat, typing, and read events are restricted to rooms in the token user's company.

Client emits:

- `join-room`
- `leave-room`
- `offer`
- `answer`
- `ice-candidate`
- `media-toggle`
- `message:send`
- `typing:start`
- `typing:stop`
- `message:read`

VibeChat namespace: `/chat`.

The `/chat` namespace also requires `auth.token`. User lists, assigned rooms, room membership, and message saves are company-scoped.

Client emits:

- `chat:join-room`
- `message:send`
- `typing:start`
- `typing:stop`
- `heartbeat`

Server emits:

- `chat:user-joined`
- `message:new`
- `message:saved`
- `message:failed`
- `typing:start`
- `typing:stop`
- `connection-state`

Server emits:

- `participant-update`
- `participant-list`
- `peer-joined`
- `peer-left`
- `room-error`
- `offer`
- `answer`
- `ice-candidate`
- `media-toggle`
- `message:new`
- `message:saved`
- `message:failed`
- `typing:start`
- `typing:stop`
- `message:read`

## Current MVP Limits

- VibeChat has simple username/password auth, but no password reset or production account management yet
- No SFU
- No Redis
- No recording
- Maximum 2 active participants per room
- TURN credentials are static for local development

Note: VibeCall and VibeChat are now authenticated and company-isolated. Existing users created before company isolation were migrated to company `test`.

See [DB_DESIGN.md](./docs/DB_DESIGN.md) for the database design.

Additional handoff files:

- [oneDb.sql](./oneDb.sql): final PostgreSQL schema snapshot
- [backend_workinfg_flow.md](./docs/backend_workinfg_flow.md): backend request/socket flow
- [frontend_working_flow.md](./docs/frontend_working_flow.md): frontend screen and state flow
- [implement_flutter.md](./docs/implement_flutter.md): Flutter implementation guide
- [coturn_test.md](./docs/coturn_test.md): COTURN verification and relay test notes
