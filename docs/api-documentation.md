# API Documentation

Base backend URL:

```txt
http://localhost:5000
```

For protected REST APIs, send:

```http
Authorization: Bearer <jwt>
Content-Type: application/json
```

Current company isolation rule:

- `companyId` is selected during user creation/login.
- After login, every protected API reads `companyId` from the JWT-authenticated user.
- Clients must not send `companyId` to protected room/chat APIs.

## Common Error Responses

Unauthorized:

```json
{ "message": "Unauthorized" }
```

Validation error:

```json
{ "message": "Invalid request" }
```

Not allowed:

```json
{ "message": "Not allowed" }
```

Server error:

```json
{ "message": "Internal server error" }
```

## Health And Docs

### `GET /health`

Auth: none.

Response:

```json
{ "ok": true }
```

### `GET /openapi.json`

Auth: none.

Response: OpenAPI JSON document generated from `backend/src/docs/openapi.js`.

### `GET /api-docs/`

Auth: none.

Response: Swagger UI HTML page.

## Auth APIs

### `POST /api/auth/create-user`

Creates a user inside one company and returns a JWT.

Payload:

```json
{
  "username": "hr_wazo",
  "password": "9999",
  "displayName": "HR Wazo",
  "companyId": "1"
}
```

Rules:

- `username`: 3-40 characters, letters/numbers/underscore/dot/dash.
- `password`: 4-100 characters.
- `companyId`: `1`, `2`, or `test`.
- `displayName` is optional.

Success response `201`:

```json
{
  "token": "<jwt>",
  "user": {
    "id": "user-uuid",
    "companyId": "1",
    "username": "hr_wazo",
    "displayName": "HR Wazo",
    "status": "OFFLINE",
    "lastSeenAt": null,
    "createdAt": "2026-05-19T10:00:00.000Z"
  }
}
```

Errors:

- `400`: invalid user details.
- `409`: username already exists in the selected company.

### `POST /api/auth/login`

Logs into one company and returns a JWT.

Payload:

```json
{
  "username": "hr_wazo",
  "password": "9999",
  "companyId": "1"
}
```

Success response `200`:

```json
{
  "token": "<jwt>",
  "user": {
    "id": "user-uuid",
    "companyId": "1",
    "username": "hr_wazo",
    "displayName": "HR Wazo",
    "status": "ONLINE",
    "lastSeenAt": "2026-05-19T10:00:00.000Z",
    "createdAt": "2026-05-19T09:00:00.000Z"
  }
}
```

Errors:

- `400`: invalid login details.
- `401`: invalid username or password.

### `GET /api/auth/me`

Auth: Bearer JWT.

Response:

```json
{
  "user": {
    "id": "user-uuid",
    "companyId": "1",
    "username": "hr_wazo",
    "displayName": "HR Wazo",
    "status": "ONLINE",
    "lastSeenAt": "2026-05-19T10:00:00.000Z",
    "createdAt": "2026-05-19T09:00:00.000Z"
  }
}
```

## Users API

### `GET /api/users`

Auth: Bearer JWT.

Returns same-company users except the current user. Used for chat room member selection.

Response:

```json
{
  "users": [
    {
      "id": "user-uuid",
      "companyId": "1",
      "username": "agent_1",
      "displayName": "Agent One",
      "status": "OFFLINE",
      "lastSeenAt": null
    }
  ]
}
```

## VibeCall Meet REST APIs

VibeCall is the 1-to-1 meet/call flow. REST creates/reads rooms; Socket.IO handles live join, signaling, participant cleanup, and call-room chat.

### `POST /api/rooms`

Auth: Bearer JWT.

Creates a company-isolated VibeCall room.

Payload: none.

Success response `200`:

```json
{
  "id": "room-uuid",
  "roomCode": "A1B2C3D4",
  "companyId": "1",
  "status": "WAITING",
  "participantCount": 0,
  "createdAt": "2026-05-19T10:00:00.000Z",
  "endedAt": null
}
```

### `GET /api/rooms/:roomCode`

Auth: Bearer JWT.

Looks up one VibeCall room inside the authenticated user's company.

Path:

```txt
roomCode=A1B2C3D4
```

Success response `200`:

```json
{
  "id": "room-uuid",
  "roomCode": "A1B2C3D4",
  "companyId": "1",
  "status": "WAITING",
  "participantCount": 1,
  "createdAt": "2026-05-19T10:00:00.000Z",
  "endedAt": null,
  "participants": [
    {
      "id": "participant-uuid",
      "companyId": "1",
      "roomId": "room-uuid",
      "userId": "user-uuid",
      "socketId": "socket-id",
      "displayName": "HR Wazo",
      "joinedAt": "2026-05-19T10:01:00.000Z",
      "leftAt": null
    }
  ]
}
```

Errors:

- `400`: invalid room code.
- `404`: room not found in this company.

### `GET /api/rooms/:roomCode/logs`

Auth: Bearer JWT.

Returns development/debug meeting logs for one room in the current company.

Response:

```json
[
  {
    "id": "log-uuid",
    "companyId": "1",
    "roomId": "room-uuid",
    "eventType": "USER_JOINED",
    "payload": {
      "socketId": "socket-id",
      "userId": "user-uuid",
      "displayName": "HR Wazo",
      "activeCount": 1
    },
    "createdAt": "2026-05-19T10:01:00.000Z"
  }
]
```

### `GET /api/rooms/:roomCode/messages?socketId=:socketId&limit=50&before=:date`

Auth: Bearer JWT.

Returns saved VibeCall call-room chat messages. The `socketId` must belong to an active participant in that room.

Query:

- `socketId`: required Socket.IO socket id.
- `limit`: optional, 1-100, default 50.
- `before`: optional ISO date-time cursor.

Response:

```json
{
  "messages": [
    {
      "id": "message-uuid",
      "companyId": "1",
      "roomId": "room-uuid",
      "senderSocketId": "socket-id",
      "senderName": "HR Wazo",
      "clientMessageId": "client-generated-id",
      "body": "Hello from call room",
      "status": "saved",
      "createdAt": "2026-05-19T10:02:00.000Z",
      "reads": [
        {
          "readerSocketId": "reader-socket-id",
          "companyId": "1",
          "readAt": "2026-05-19T10:03:00.000Z"
        }
      ]
    }
  ]
}
```

Errors:

- `400`: invalid room code or query.
- `403`: socket is not an active participant.

## RTC API

### `GET /api/rtc/config`

Auth: none.

Returns STUN/TURN configuration for WebRTC.

Response:

```json
{
  "iceServers": [
    {
      "urls": "stun:stun.l.google.com:19302"
    },
    {
      "urls": "turn:127.0.0.1:3478",
      "username": "testuser",
      "credential": "testpassword"
    }
  ],
  "iceTransportPolicy": "all"
}
```

TURN server is included only when `TURN_URL`, `TURN_USERNAME`, and `TURN_PASSWORD` are set in backend env.

## Reusable Chat REST APIs

Primary path: `/api/chat`.

Compatibility alias: `/api/vibechat` points to the same router for older clients.

### `GET /api/chat/rooms`

Auth: Bearer JWT.

Lists chat rooms where the current user is an active member.

Response:

```json
{
  "rooms": [
    {
      "id": "chat-room-uuid",
      "companyId": "1",
      "roomCode": "C9D8E7F6",
      "name": "Support Team",
      "type": "GROUP",
      "createdBy": "creator-user-uuid",
      "createdAt": "2026-05-19T10:00:00.000Z",
      "updatedAt": "2026-05-19T10:05:00.000Z",
      "members": [],
      "lastMessage": null
    }
  ]
}
```

### `POST /api/chat/rooms`

Auth: Bearer JWT.

Creates a chat room with participants. The creator is automatically added as `ADMIN`.

Payload:

```json
{
  "name": "Support Team",
  "memberIds": ["user-uuid-1", "user-uuid-2"]
}
```

Rules:

- `name`: 1-120 characters.
- `memberIds`: 1-50 UUIDs.
- All member ids must belong to the current company.
- Response includes generated `roomCode`.

Success response `201`:

```json
{
  "room": {
    "id": "chat-room-uuid",
    "companyId": "1",
    "roomCode": "C9D8E7F6",
    "name": "Support Team",
    "type": "GROUP",
    "createdBy": "creator-user-uuid",
    "createdAt": "2026-05-19T10:00:00.000Z",
    "updatedAt": "2026-05-19T10:00:00.000Z",
    "members": [
      {
        "id": "member-row-uuid",
        "companyId": "1",
        "role": "ADMIN",
        "joinedAt": "2026-05-19T10:00:00.000Z",
        "leftAt": null,
        "user": {
          "id": "creator-user-uuid",
          "companyId": "1",
          "username": "hr_wazo",
          "displayName": "HR Wazo",
          "status": "ONLINE",
          "lastSeenAt": "2026-05-19T10:00:00.000Z"
        }
      }
    ],
    "lastMessage": null
  }
}
```

Errors:

- `400`: invalid payload or user ids.
- `500`: room-code allocation failed or server error.

### `GET /api/chat/rooms/code/:roomCode`

Auth: Bearer JWT.

Gets a chat room by public room code. The current user must be an active member.

Response:

```json
{
  "room": {
    "id": "chat-room-uuid",
    "companyId": "1",
    "roomCode": "C9D8E7F6",
    "name": "Support Team",
    "type": "GROUP",
    "createdBy": "creator-user-uuid",
    "createdAt": "2026-05-19T10:00:00.000Z",
    "updatedAt": "2026-05-19T10:00:00.000Z",
    "members": [],
    "lastMessage": null
  }
}
```

Errors:

- `400`: invalid room code.
- `403`: current user is not an active member.

### `POST /api/chat/rooms/code/:roomCode/members`

Auth: Bearer JWT.

Adds users to a chat room by room code. The current user must be an active `ADMIN` member.

Payload:

```json
{
  "memberIds": ["user-uuid-3", "user-uuid-4"]
}
```

Rules:

- `memberIds`: 1-50 UUIDs.
- Users must belong to the current company.
- Existing removed members are reactivated with `leftAt: null`.

Success response:

```json
{
  "room": {
    "id": "chat-room-uuid",
    "companyId": "1",
    "roomCode": "C9D8E7F6",
    "name": "Support Team",
    "members": []
  }
}
```

Errors:

- `400`: invalid payload or invalid users.
- `403`: current user is not an active admin member.

### `DELETE /api/chat/rooms/code/:roomCode/members/:userId`

Auth: Bearer JWT.

Removes one user from a chat room by setting `leftAt`. The current user must be an active `ADMIN` member.

Rules:

- The room creator cannot be removed.
- The target user must be an active member.
- Removed users lose access to room detail, history, and socket send/join.

Success response:

```json
{
  "room": {
    "id": "chat-room-uuid",
    "companyId": "1",
    "roomCode": "C9D8E7F6",
    "name": "Support Team",
    "members": []
  }
}
```

Errors:

- `400`: creator cannot be removed, last member, or member not found.
- `403`: current user is not an active admin member.

### `GET /api/chat/rooms/:roomId`

Auth: Bearer JWT.

Gets a chat room by UUID. The current user must be an active member.

Response:

```json
{
  "room": {
    "id": "chat-room-uuid",
    "companyId": "1",
    "roomCode": "C9D8E7F6",
    "name": "Support Team",
    "type": "GROUP",
    "createdBy": "creator-user-uuid",
    "members": [],
    "lastMessage": null
  }
}
```

Errors:

- `400`: invalid room id.
- `403`: not an active member.

### `GET /api/chat/rooms/:roomId/messages?limit=50&before=:date`

Auth: Bearer JWT.

Returns saved reusable chat messages for one assigned chat room.

Query:

- `limit`: optional, 1-100, default 50.
- `before`: optional ISO date-time cursor.

Response:

```json
{
  "messages": [
    {
      "id": "chat-message-uuid",
      "companyId": "1",
      "roomId": "chat-room-uuid",
      "senderId": "sender-user-uuid",
      "sender": {
        "id": "sender-user-uuid",
        "companyId": "1",
        "username": "agent_1",
        "displayName": "Agent One",
        "status": "ONLINE",
        "lastSeenAt": "2026-05-19T10:00:00.000Z"
      },
      "clientMessageId": "client-generated-id",
      "body": "Hello from reusable chat",
      "status": "saved",
      "createdAt": "2026-05-19T10:05:00.000Z"
    }
  ]
}
```

Errors:

- `400`: invalid room id or query.
- `403`: not an active member.

## VibeCall Meet Socket.IO

Namespace:

```txt
/
```

Connection auth:

```js
io(SOCKET_URL, {
  auth: { token: "<jwt>" },
  transports: ["websocket", "polling"]
})
```

The backend verifies the JWT and loads the user before accepting the socket.

### Client Emits `join-room`

Payload:

```json
{
  "roomCode": "A1B2C3D4",
  "displayName": "HR Wazo"
}
```

Ack success:

```json
{
  "ok": true,
  "room": {
    "id": "room-uuid",
    "roomCode": "A1B2C3D4",
    "companyId": "1",
    "status": "WAITING",
    "participantCount": 1
  },
  "participant": {
    "id": "socket-id",
    "socketId": "socket-id",
    "name": "HR Wazo",
    "displayName": "HR Wazo",
    "joinedAt": "2026-05-19T10:01:00.000Z"
  },
  "activeCount": 1,
  "participants": []
}
```

Ack failure:

```json
{
  "ok": false,
  "reason": "ROOM_FULL",
  "activeCount": 2
}
```

Possible failure reasons:

- `INVALID_PAYLOAD`
- `ROOM_NOT_FOUND`
- `ROOM_FULL`
- `JOIN_FAILED`

Server emits after join:

- `participant-update`
- `participant-list`
- `peer-joined`
- `room-error` on failure

### Client Emits `leave-room`

Payload:

```json
{ "roomCode": "A1B2C3D4" }
```

Ack:

```json
{ "ok": true }
```

Server emits:

- `peer-left`
- `participant-update`
- `participant-list`

### Client Emits `offer`

Payload:

```json
{
  "roomCode": "A1B2C3D4",
  "offer": {
    "type": "offer",
    "sdp": "..."
  }
}
```

Server emits to other participant:

```json
{
  "offer": {
    "type": "offer",
    "sdp": "..."
  },
  "from": "socket-id"
}
```

### Client Emits `answer`

Payload:

```json
{
  "roomCode": "A1B2C3D4",
  "answer": {
    "type": "answer",
    "sdp": "..."
  }
}
```

Server emits:

```json
{
  "answer": {
    "type": "answer",
    "sdp": "..."
  },
  "from": "socket-id"
}
```

### Client Emits `ice-candidate`

Payload:

```json
{
  "roomCode": "A1B2C3D4",
  "candidate": {
    "candidate": "...",
    "sdpMid": "0",
    "sdpMLineIndex": 0,
    "type": "host",
    "protocol": "udp"
  }
}
```

Server emits:

```json
{
  "candidate": {
    "candidate": "...",
    "sdpMid": "0",
    "sdpMLineIndex": 0
  },
  "from": "socket-id"
}
```

### Client Emits `media-toggle`

Payload:

```json
{
  "roomCode": "A1B2C3D4",
  "type": "mic",
  "enabled": false
}
```

`type` can be `mic` or `camera`.

Server emits:

```json
{
  "socketId": "socket-id",
  "type": "mic",
  "enabled": false
}
```

### Client Emits `connection-state`

Payload:

```json
{
  "roomCode": "A1B2C3D4",
  "state": "connected"
}
```

Response: no ack. Backend logs the state.

### Client Emits `message:send`

Call-room chat message.

Payload:

```json
{
  "roomCode": "A1B2C3D4",
  "body": "Hello",
  "clientMessageId": "client-generated-id"
}
```

Ack:

```json
{
  "success": true,
  "tempId": "client-generated-id",
  "status": "sent_to_realtime"
}
```

Server emits `message:new`:

```json
{
  "tempId": "client-generated-id",
  "clientMessageId": "client-generated-id",
  "roomCode": "A1B2C3D4",
  "roomId": "room-uuid",
  "companyId": "1",
  "senderSocketId": "socket-id",
  "senderName": "HR Wazo",
  "body": "Hello",
  "createdAt": "2026-05-19T10:02:00.000Z",
  "status": "sending"
}
```

Server emits `message:saved` after database save:

```json
{
  "clientMessageId": "client-generated-id",
  "messageId": "message-uuid",
  "roomCode": "A1B2C3D4",
  "roomId": "room-uuid",
  "status": "saved",
  "savedAt": "2026-05-19T10:02:00.000Z"
}
```

Server emits `message:failed` if save fails.

### Client Emits `typing:start`

Payload:

```json
{ "roomCode": "A1B2C3D4" }
```

Server emits to other participant:

```json
{
  "roomCode": "A1B2C3D4",
  "roomId": "room-uuid",
  "socketId": "socket-id",
  "displayName": "HR Wazo"
}
```

### Client Emits `typing:stop`

Payload:

```json
{ "roomCode": "A1B2C3D4" }
```

Server emits:

```json
{
  "roomCode": "A1B2C3D4",
  "roomId": "room-uuid",
  "socketId": "socket-id"
}
```

### Client Emits `message:read`

Payload:

```json
{
  "roomCode": "A1B2C3D4",
  "messageId": "message-uuid"
}
```

Server emits:

```json
{
  "roomCode": "A1B2C3D4",
  "roomId": "room-uuid",
  "messageId": "message-uuid",
  "socketId": "socket-id",
  "readAt": "2026-05-19T10:03:00.000Z"
}
```

### Server Emits `disconnect`

Socket.IO disconnect is automatic. Backend waits 10 seconds before marking the participant left, allowing short reconnects.

## Reusable Chat Socket.IO

Namespace:

```txt
/chat
```

Connection auth:

```js
io(`${SOCKET_URL}/chat`, {
  auth: { token: "<jwt>" },
  transports: ["polling", "websocket"]
})
```

### Client Emits `chat:join-room`

Payload:

```json
{ "roomId": "chat-room-uuid" }
```

Ack success:

```json
{ "ok": true }
```

Ack failure:

```json
{
  "ok": false,
  "reason": "NOT_ALLOWED"
}
```

Server emits to other members:

```json
{
  "roomId": "chat-room-uuid",
  "user": {
    "id": "user-uuid",
    "companyId": "1",
    "username": "agent_1",
    "displayName": "Agent One"
  }
}
```

### Client Emits `message:send`

Payload:

```json
{
  "roomId": "chat-room-uuid",
  "body": "Hello",
  "clientMessageId": "client-generated-id"
}
```

Ack success:

```json
{
  "success": true,
  "tempId": "client-generated-id",
  "status": "sent_to_realtime"
}
```

Ack failure:

```json
{
  "success": false,
  "error": "NOT_ALLOWED"
}
```

Server emits `message:new`:

```json
{
  "tempId": "client-generated-id",
  "clientMessageId": "client-generated-id",
  "roomId": "chat-room-uuid",
  "senderId": "user-uuid",
  "sender": {
    "id": "user-uuid",
    "companyId": "1",
    "username": "agent_1",
    "displayName": "Agent One"
  },
  "body": "Hello",
  "createdAt": "2026-05-19T10:05:00.000Z",
  "status": "sending"
}
```

Server emits `message:saved`:

```json
{
  "clientMessageId": "client-generated-id",
  "messageId": "chat-message-uuid",
  "roomId": "chat-room-uuid",
  "status": "saved",
  "savedAt": "2026-05-19T10:05:00.000Z"
}
```

Server emits `message:failed` if save fails.

### Client Emits `typing:start`

Payload:

```json
{ "roomId": "chat-room-uuid" }
```

Server emits:

```json
{
  "roomId": "chat-room-uuid",
  "user": {
    "id": "user-uuid",
    "companyId": "1",
    "username": "agent_1",
    "displayName": "Agent One"
  }
}
```

### Client Emits `typing:stop`

Payload:

```json
{ "roomId": "chat-room-uuid" }
```

Server emits:

```json
{
  "roomId": "chat-room-uuid",
  "userId": "user-uuid"
}
```

### Client Emits `heartbeat`

Payload: none.

Response: no ack. Backend updates user `lastSeenAt` and keeps status `ONLINE`.

### Socket Disconnect

Backend waits 10 seconds before marking user `OFFLINE`. If another active socket for the same user exists, the user stays online.

## API Removal Or Deprecation Notes

Current compatibility alias:

```txt
/api/vibechat/*
```

This alias uses the same router as `/api/chat/*`. To remove the old API later:

1. Update frontend and external clients to use `/api/chat/*`.
2. Remove `app.use("/api/vibechat", chatRoutes)` from `backend/src/server.js`.
3. Remove old README/docs references.
4. Re-run frontend build, backend tests, OpenAPI check, and chat e2e.
