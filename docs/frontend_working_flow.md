# Frontend Working Flow

The frontend is a React + Vite app. It talks to the backend through same-origin Vite proxy by default.

## Environment

Frontend `.env`:

```env
VITE_API_URL=
VITE_SOCKET_URL=
VITE_PROXY_TARGET=http://localhost:5000
```

Empty values mean browser calls use the current HTTPS Vite origin:

```txt
https://localhost:5173/api/...
https://localhost:5173/socket.io/...
```

Vite proxies those to:

```txt
VITE_PROXY_TARGET
```

This also supports LAN testing, for example:

```txt
https://192.168.1.8:5173
```

For direct backend calls, set `VITE_API_URL` and `VITE_SOCKET_URL` to the backend origin. The frontend normalizes trailing slashes, so both `http://localhost:5000` and `http://localhost:5000/` are accepted.

## Login Flow

Screen:

```txt
frontend/src/Login.jsx
```

The user selects:

- username
- password
- company

Company options:

- wazo: `1`
- vitwo: `2`
- test: `test`

Create-user and login responses are saved in local storage:

```txt
vibecall_auth_token
vibecall_auth_user
```

The saved token is used by:

- REST requests
- VibeCall Socket.IO
- VibeChat Socket.IO

## Protected Routing

Protected route component:

```txt
frontend/src/ProtectedRoute.jsx
```

If no token exists, the user is sent to `/login`.

Protected pages:

- `/dashboard`
- `/vibecall`
- `/room/:roomCode`
- `/vibechat`
- `/vibechat/:roomId`

## Dashboard Flow

Screen:

```txt
frontend/src/Dashboard.jsx
```

User chooses:

- VibeCall
- VibeChat
- Logout

Logout clears token and user from local storage.

## VibeCall Home Flow

Screen:

```txt
frontend/src/Home.jsx
```

The UI has only:

- Create New Room
- Join Room by room id

Display name comes from the logged-in user:

```txt
displayName || username || Guest
```

Create room:

1. `POST /api/rooms`
2. Backend creates room inside the user's company.
3. Frontend navigates to `/room/:roomCode`.

Join room:

1. User enters room id.
2. Frontend navigates to `/room/:roomCode`.
3. Company rule is enforced by backend during room lookup/socket join.

## VibeCall Room Flow

Screen:

```txt
frontend/src/Room.jsx
```

Hook:

```txt
frontend/src/hooks/useWebRTC.js
```

Socket:

```txt
frontend/src/services/socket.js
```

Join order:

1. Create Socket.IO default namespace socket with JWT token.
2. Connect.
3. Emit `join-room`.
4. Backend validates token, company, room, and capacity.
5. Only after successful join, request camera/microphone.
6. Fetch room chat history.
7. Start WebRTC offer/answer/ICE flow when peer joins.

If room is full or belongs to another company:

- Backend rejects before media permission.
- UI shows an error.

Leave flow:

1. Emit `leave-room`.
2. Disconnect socket.
3. Stop local media tracks.
4. Close peer connection.

## VibeCall Chat UI

Room chat messages show:

- sender label
- message body
- date/time
- status/read action

Messages are sent over the room socket:

```txt
message:send
```

The backend emits:

- `message:new`
- `message:saved`
- `message:failed`

## VibeChat List Flow

Screen:

```txt
frontend/src/VibeChat.jsx
```

On load:

1. `GET /api/chat/rooms`
2. `GET /api/users`

Both endpoints return only data in the logged-in user's company.

Create chat:

1. User enters chat room name.
2. User selects assignable users from same company.
3. `POST /api/chat/rooms`
4. Navigate to `/vibechat/:roomId`.

Assigned chat cards show:

- room name
- room code
- assigned members
- last-message date or created date

## VibeChat Room Flow

Screen:

```txt
frontend/src/VibeChatRoom.jsx
```

On load:

1. Fetch room detail.
2. Fetch messages.
3. Connect `/chat` namespace with JWT token.
4. Emit `chat:join-room`.

Header shows:

- room name
- who the chat is with
- room code
- connection status

Messages show:

- `You` or sender display name
- message body
- date/time
- sent/saved/received status

Admin member management:

1. Active admin sees same-company users who are not already assigned.
2. Add users calls `POST /api/chat/rooms/code/:roomCode/members`.
3. Remove users calls `DELETE /api/chat/rooms/code/:roomCode/members/:userId`.
4. The creator cannot be removed from the room.

Heartbeat:

```txt
heartbeat every 30 seconds
```

This keeps the user online and helps zombie-user cleanup.

## Frontend Rules

- Never send company id for protected authorization.
- Always use the stored JWT token.
- Let backend reject cross-company data.
- Request VibeCall media only after join success.
- Keep socket cleanup and media cleanup in `useEffect` return handlers.
