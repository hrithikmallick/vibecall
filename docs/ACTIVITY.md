# Activity Log

## 2026-05-16 PostgreSQL Docker Setup And End-to-End Test

PostgreSQL Docker create command:

```powershell
docker run -d --name vibecall-postgres -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=password -e POSTGRES_DB=vibecall -p 5432:5432 -v vibecall-postgres-data:/var/lib/postgresql/data postgres:16-alpine
```

PostgreSQL restart command:

```powershell
docker start vibecall-postgres
```

COTURN restart command:

```powershell
docker start vibecall-coturn
```

Migration command:

```powershell
cd backend
npx prisma migrate dev
```

Backend command:

```powershell
cd backend
npm run dev
```

Frontend command:

```powershell
cd frontend
npm run dev
```

Checks completed:

- Docker PostgreSQL container `vibecall-postgres` created and running on `localhost:5432`.
- Prisma migration applied to `vibecall`.
- Tables verified: `Room`, `Participant`, `MeetingLog`, `_prisma_migrations`.
- Backend `/health` returned `{ "ok": true }`.
- Backend `/api/rtc/config` returned STUN plus TURN config.
- End-to-end Socket.IO flow passed: first join accepted, second join accepted, third join rejected with `ROOM_FULL`.
- Signaling forwarding passed for offer, answer, and ICE candidate.
- Logs verified for room creation, joins, full-room rejection, signaling, media toggle, connection state, leave, and disconnect.
- Cleanup verified: final `participantCount` was `0` and active participants count was `0`.
- Final checks passed: frontend lint, frontend build, Prisma validate, backend test.

## 2026-05-16 Documentation Update

- Replaced the old README with the current app architecture, setup, Docker, migration, run, and testing instructions.
- Added `DB_DESIGN.md` with the PostgreSQL/Prisma entity design, join transaction rules, cleanup behavior, and useful SQL queries.

## 2026-05-16 LAN Frontend API Fix

- Changed `frontend/.env` and `frontend/.env.example` to use empty `VITE_API_URL` and `VITE_SOCKET_URL`.
- This makes LAN browser sessions call the Vite HTTPS origin and use the configured Vite proxy for `/api` and `/socket.io`.
- Fixes room creation from `https://192.168.1.8:5173`, where `http://localhost:5000` would point to the client device instead of the laptop backend.
- Verified `POST https://localhost:5173/api/rooms` and `POST https://192.168.1.8:5173/api/rooms` both returned HTTP 200 through the Vite proxy.
- Re-ran frontend lint and build successfully.

## 2026-05-16 OpenAPI Documentation

- Added `backend/src/docs/openapi.js` with an OpenAPI 3.1 spec for health, room, room log, and RTC config endpoints.
- Added Swagger UI at `/api-docs` and raw OpenAPI JSON at `/openapi.json`.
- Updated README with the API docs URLs.
- Verified `/openapi.json` returns HTTP 200 and `/api-docs/` serves Swagger UI HTML.

## 2026-05-16 Room Chat Implementation

- Implemented `implement_chat.md` for the current anonymous VibeCall room model without adding auth or changing WebRTC room capacity behavior.
- Added persisted messages, read receipts, real-time `message:new`, async save with `message:saved`/`message:failed`, typing events, and message history.
- Added Prisma migration `add_room_chat` and updated Prisma Client.
- Updated README, DB design, OpenAPI docs, AGENTS log, and activity log.
- Verified Prisma schema and migration status.
- Verified frontend lint and production build.
- Verified backend syntax checks and backend test command.
- Ran end-to-end chat test: two sockets joined, third socket rejected with `ROOM_FULL`, message emitted instantly, message saved, history returned the saved message, typing event emitted, read receipt saved, and meeting logs included message events.
- Ran WebRTC signaling regression test: offer, answer, and ICE candidate forwarding still works.
- Verified `/openapi.json` returns HTTP 200 after chat documentation updates.

## 2026-05-16 Login And Authenticated VibeChat

- Added simple login/create-user flow with username and password.
- Added JWT auth for protected REST APIs.
- Added AppUser, ChatRoom, ChatRoomMember, and ChatMessage models.
- Added VibeChat assigned-room APIs and authenticated `/chat` Socket.IO namespace.
- Added dashboard with VibeCall and VibeChat options.
- Added VibeChat room creation UI with assignable users and protected chat-room UI.
- Added `npm run test:vibechat` end-to-end script.
- Applied Prisma migration `add_auth_vibechat`.
- Verified frontend lint/build, backend syntax checks, Prisma validate, migrate status, backend test, OpenAPI JSON, and `npm run test:vibechat`.
- Verified PostgreSQL has AppUser, ChatRoom, ChatRoomMember, and ChatMessage rows after the e2e test.

## 2026-05-16 Company Isolation And Reconnect Cleanup

- Added `company_id` to `AppUser`, `Room`, and `ChatRoom`.
- Company choices are `wazo` = `1`, `vitwo` = `2`, and `test`.
- Usernames are now unique per company, and room codes are unique per company.
- Create-user and login now require company selection.
- Protected VibeCall room REST APIs with JWT auth and scoped room lookup, logs, and room chat history to `req.user.companyId`.
- Protected default VibeCall Socket.IO namespace with JWT auth and scoped join/signaling/message/typing/read events to the socket user's company.
- Scoped VibeChat user listing, room creation, room listing, room detail, history, socket joins, typing, and message saves to the authenticated company.
- Added reconnect grace for VibeCall participants: a short disconnect can replace the active participant socket instead of creating a stale participant or false room-full state.
- Added VibeChat user zombie cleanup: startup marks old online users offline, heartbeat keeps users fresh, and periodic cleanup marks stale online users offline.
- Updated OpenAPI docs for company fields, room auth, login/create-user company payloads, and socket auth requirements.
- Updated README, DB design, and AGENTS log.
- Applied migration `20260516113000_add_company_isolation_and_reconnect` and regenerated Prisma Client.
- Verified backend syntax checks, `npm test`, `npx prisma validate`, `npx prisma migrate status`, frontend lint, frontend build, `/health`, `/openapi.json`, `npm run test:vibechat`, and a cross-company room isolation check.

## 2026-05-16 All-Table Company ID And UI Cleanup

- Added `company_id` to every remaining application table: `Participant`, `MeetingLog`, `Message`, `MessageRead`, `ChatRoomMember`, and `ChatMessage`.
- Added migration `20260516124500_add_company_id_to_all_child_tables` and backfilled company ids from parent `Room` and `ChatRoom` rows.
- Updated services to write `company_id` directly when creating participants, meeting logs, call messages, read receipts, chat members, and chat messages.
- Updated query filters/serializers so company data is present in API responses where those rows are returned.
- Simplified the VibeCall home UI to only create a room or join by room id. Display name now comes from the logged-in user.
- Improved chat UI so messages show sender labels and dates, room header shows who the chat is with, and assigned chat cards show members plus last-message/created time.
- Updated OpenAPI, README, DB design, and AGENTS log.
- Verified `npx prisma validate`, `npx prisma migrate status`, Prisma Client generation, backend syntax checks, `npm test`, frontend lint, frontend build, `/health`, `/openapi.json`, `npm run test:vibechat`, all-table `company_id` presence, and cross-company room blocking.
- Cleared all local app table data after validation: `AppUser`, `Room`, `Participant`, `MeetingLog`, `Message`, `MessageRead`, `ChatRoom`, `ChatRoomMember`, and `ChatMessage` are now at 0 rows.

## 2026-05-16 Final Handoff Docs And COTURN Test

- Added `oneDb.sql` as the final executable PostgreSQL schema snapshot for the current database design.
- Verified `oneDb.sql` by applying it to a temporary PostgreSQL database `vibecall_onedb_check` and dropping the temp database afterward.
- Added `backend_workinfg_flow.md` with backend startup, auth, company isolation, VibeCall REST/socket, VibeChat REST/socket, RTC config, and backend rules.
- Added `frontend_working_flow.md` with frontend login, protected routing, dashboard, VibeCall, VibeChat, socket, media, and cleanup flows.
- Added `implement_flutter.md` with future Flutter package choices, auth, REST, Socket.IO, WebRTC, TURN, company isolation, and test-plan guidance.
- Added `coturn_test.md` with COTURN command notes and relay-test instructions.
- Verified COTURN container is running with `3478` TCP/UDP and `10000-10100` UDP published.
- Verified backend `/api/rtc/config` returns STUN plus TURN config.
- Verified TURN allocation using `turnutils_uclient -v -u testuser -w testpassword -Y alloc -m 1 -n 1 127.0.0.1`; output showed successful allocation and relay address assignment.
- Updated README with the new handoff files.

## 2026-05-16 Create User Validation And End-to-End Retest

- Fixed create-user/login validation friction by trimming `username` and `displayName` before backend validation.
- Updated frontend login/create-user submit to trim `username` and `displayName` before sending.
- Replaced generic invalid auth validation responses with clearer messages explaining username, password, and company requirements.
- Verified create-user succeeds with leading/trailing spaces and stores trimmed values.
- Re-ran `npm run test:vibechat` successfully.
- Ran VibeCall REST plus Socket.IO e2e: create room, cross-company room block, first and second join accepted, third join rejected with `ROOM_FULL`, offer/answer/ICE forwarding, room chat send/save/history.
- Re-ran frontend lint/build and backend test successfully.
- Cleaned local app test data after validation.

## 2026-05-18 Docker Compose Check

- Scanned Docker-related project files and found there was no reusable `docker-compose.yml`; PostgreSQL and COTURN were only documented as manual `docker run` commands.
- Confirmed the full project is under `D:\workspace\vibe`; `D:\workspace\webRtc_learn` currently only contains an incomplete `coturn` directory.
- Added root `docker-compose.yml` with `postgres` and `coturn` services.
- PostgreSQL service uses `postgres:16-alpine`, container `vibecall-postgres`, port `5432`, named volume `vibecall-postgres-data`, and `pg_isready` healthcheck.
- Set the Compose volume name to exactly `vibecall-postgres-data` so the existing manual Docker volume can be reused after removing/recreating the manual container through Compose.
- COTURN service uses `coturn/coturn:latest`, container `vibecall-coturn`, ports `3478` TCP/UDP plus `10000-10100` UDP, read-only mount for `coturn/turnserver.conf`, and a `turnutils_uclient` allocation healthcheck.
- Validated compose syntax with `docker compose config`.
- Current PostgreSQL container is running and accepting connections.
- Started COTURN with `docker compose up -d coturn`; COTURN reached `healthy`.
- Verified TURN allocation with `turnutils_uclient`; a relay address was assigned.
- Updated README Docker setup commands and fixed handoff doc links to the `docs/` folder.

## 2026-05-18 Zombie Cleanup And Backend Flow Doc

- Reviewed VibeCall room disconnect/reconnect cleanup and found a pending-timer race where an older timer could delete a newer pending timer for the same user/room key.
- Added guarded VibeCall disconnect scheduling so only the current timer can delete itself and explicit `leave-room` cancels pending disconnect cleanup.
- Cleared VibeCall socket room metadata after explicit leave so later socket close cannot schedule stale cleanup for an already-left room.
- Reviewed VibeChat user presence/reconnect cleanup and replaced the numeric active-socket count with a per-user socket id set.
- Added `/chat` namespace stale-socket pruning before deciding whether a user is still online.
- Shortened Socket.IO server ping detection to `pingInterval=10000` and `pingTimeout=5000`.
- Changed periodic zombie-user cleanup to run every 30 seconds with a 45 second stale threshold, matching the 30 second frontend heartbeat.
- Expanded `docs/backend_workinfg_flow.md` with project setup, environment, backend sections, Prisma use cases, company isolation, startup cleanup, zombie cleanup, auth flow, VibeCall REST/socket end-to-end flow, VibeChat REST/socket end-to-end flow, RTC/COTURN notes, and test checklist.
- Verified backend syntax checks, `npm test`, `npx prisma validate`, `npx prisma migrate status`, targeted reconnect/both-left/both-disconnect/chat-presence behavior, `npm run test:vibechat`, and `/health`.
- Cleaned local app table data after validation.
- During final Docker status check, COTURN was running but marked unhealthy because the healthcheck command could exit non-zero despite successful allocation.
- Updated the COTURN Compose healthcheck to grep for `Received relay addr` from `turnutils_uclient`.
- Recreated only the COTURN service and verified it is now healthy with successful relay allocation.

## 2026-05-18 Login And End-to-End Flow Check

- Investigated login failure for `hr_wazo` in company `wazo` (`companyId=1`) with password `9999`.
- Confirmed backend was healthy and login payload shape was correct.
- Found the database did not contain `hr_wazo` because prior validation cleanup left app tables empty.
- Created `hr_wazo` in company `1` with password `9999`.
- Verified exact login succeeds through `/api/auth/login`.
- Ran `npm run test:vibechat` successfully.
- Ran VibeCall REST/Socket.IO e2e using `hr_wazo`: room creation, cross-company block, first/second joins, third `ROOM_FULL`, offer/answer/ICE forwarding, call-room chat save/history, and explicit leave cleanup.
- Ran frontend lint/build, backend test, OpenAPI JSON check, and Prisma migrate status successfully.
- Cleaned temporary e2e users/rooms/messages while preserving `hr_wazo`.

## 2026-05-18 Generic Chat Service Room-Code APIs

- Added `ChatRoom.roomCode` as a generated reusable room code with a unique `company_id + roomCode` database constraint.
- Added migration `20260518123000_add_chat_room_code` and regenerated Prisma Client.
- Renamed backend chat implementation files to generic names: `chat.routes.js`, `user-chat.service.js`, and `socket/chat.js`.
- Renamed VibeCall room chat persistence to `call-room-chat.service.js` so call-room chat and reusable user chat are separate.
- Mounted generic chat REST APIs under `/api/chat` and kept `/api/vibechat` as a compatibility alias.
- Added APIs to get a chat room by room code, add same-company members by room code, and remove non-creator members by room code.
- Updated OpenAPI, README, DB design, oneDb.sql, backend flow docs, and frontend flow docs.
- Updated the chat UI to show room codes on lists and room headers, plus admin controls for adding/removing room members.
- Verified `npx prisma validate`, `npx prisma migrate deploy`, `npx prisma generate`, `npx prisma migrate status`, backend syntax checks, `npm test`, frontend lint/build, `/health`, `/openapi.json`, `npm run test:vibechat`, `/api/vibechat` compatibility alias, and VibeCall REST/Socket.IO room chat e2e.
- Cleaned temporary e2e data after validation while preserving `hr_wazo`.

## 2026-05-18 Frontend Backend URL Env Control And Docs Check

- Confirmed raw OpenAPI JSON works at `/openapi.json`.
- Confirmed Swagger UI returns HTTP 200 at `/api-docs/`.
- Added `VITE_PROXY_TARGET` so the Vite dev proxy backend target is controlled by frontend env instead of being fixed in `vite.config.js`.
- Kept `VITE_API_URL` and `VITE_SOCKET_URL` for direct deployed/backend-origin calls.
- Normalized frontend API and socket base URLs so trailing slashes in env values do not create double-slash paths.
- Updated frontend env examples and docs.
- Verified frontend lint and build.

## 2026-05-19 API Documentation And Auth Integration Guide

- Added `docs/api-documentation.md` with every REST API and Socket.IO event for health, docs, auth, users, VibeCall meet, RTC, reusable chat, and compatibility/removal notes.
- Documented endpoint payloads, responses, query/path params, auth needs, and common errors.
- Expanded `docs/backend_workinfg_flow.md` with external auth/JWT integration guidance, including which files/functions to change when token secret, payload, user ownership, or local login changes.
- Added REST and Socket.IO dependency maps showing each endpoint/event, route/socket file, middleware, service functions, helpers, and main Prisma tables.
