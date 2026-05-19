# Database Design

VibeCall uses PostgreSQL with Prisma. The database stores company-isolated users, reusable room records, active and historical participant sessions, chat rooms, messages, and meeting event logs.

## Connection

Default local Docker connection:

```env
DATABASE_URL=postgresql://postgres:password@localhost:5432/vibecall
```

Docker command:

```powershell
docker run -d --name vibecall-postgres -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=password -e POSTGRES_DB=vibecall -p 5432:5432 -v vibecall-postgres-data:/var/lib/postgresql/data postgres:16-alpine
```

## Entity Overview

```txt
Room 1 --- * Participant
Room 1 --- * MeetingLog
Room 1 --- * Message
Message 1 --- * MessageRead
AppUser 1 --- * ChatRoomMember
AppUser 1 --- * ChatMessage
ChatRoom 1 --- * ChatRoomMember
ChatRoom 1 --- * ChatMessage
```

A `Room` can have many `Participant` records over time. Only participants with `leftAt = null` are active.

A `Room` can have many `MeetingLog` records for audit/debug history.

## Room

Stores room identity and current capacity state.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String UUID | Primary key |
| `company_id` | String | Company boundary for room isolation |
| `roomCode` | String | Public room code, unique inside a company |
| `status` | RoomStatus | `WAITING`, `ACTIVE`, or `ENDED` |
| `participantCount` | Int | Current active participant count |
| `createdAt` | DateTime | Creation timestamp |
| `endedAt` | DateTime? | Optional future room end timestamp |

Indexes:

- `roomCode`
- `company_id`
- `status`
- `createdAt`

Rules:

- `company_id + roomCode` is unique.
- `participantCount` is updated by backend transactions.
- Empty rooms stay reusable during MVP development.
- REST room lookups, Socket.IO room joins, room messages, and logs must match the authenticated user's company.

## Participant

Stores socket-based participant sessions.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String UUID | Primary key |
| `company_id` | String | Company boundary copied from `Room.company_id` |
| `roomId` | String | Foreign key to `Room.id` |
| `userId` | String? | Authenticated user id for reconnect matching |
| `socketId` | String | Temporary participant identity |
| `displayName` | String? | Optional display name |
| `joinedAt` | DateTime | Join timestamp |
| `leftAt` | DateTime? | Null while active |

Indexes:

- `roomId`
- `userId`
- `socketId`
- `leftAt`

Rules:

- Active participant means `leftAt IS NULL`.
- `company_id` is stored directly on the participant row so isolation can be checked without relying only on joins.
- Strict max 2 active participants is enforced by the backend using a PostgreSQL transaction and row lock on the `Room` row.
- Short disconnects get a grace window. If the same user reconnects to the same room, the active participant row gets the new socket id instead of creating a zombie or falsely filling the room.
- On explicit leave or disconnect timeout, `leftAt` is set and the room count is recalculated.

## MeetingLog

Stores room event history without storing full SDP bodies.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String UUID | Primary key |
| `company_id` | String | Company boundary copied from `Room.company_id` |
| `roomId` | String | Foreign key to `Room.id` |
| `eventType` | MeetingEventType | Event category |
| `payload` | Json? | Small metadata only |
| `createdAt` | DateTime | Event timestamp |

Indexes:

- `roomId`
- `eventType`
- `createdAt`

Important:

- Full SDP offers and answers are not stored.
- ICE logs store metadata such as candidate type/protocol, not full candidate details.
- Every log row stores `company_id` directly.

## Message

Stores saved chat messages for a video room.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String UUID | Primary key |
| `company_id` | String | Company boundary copied from `Room.company_id` |
| `roomId` | String | Foreign key to `Room.id` |
| `senderSocketId` | String | Anonymous sender identity for this MVP |
| `senderName` | String? | Display name at send time |
| `clientMessageId` | String | Client-generated id for idempotency |
| `body` | String | Message text |
| `status` | String | Saved as `saved` after persistence |
| `createdAt` | DateTime | Server save timestamp |

Indexes:

- `roomId`
- `createdAt`

Unique constraints:

- `senderSocketId + clientMessageId`

Rules:

- The socket emits `message:new` immediately after membership validation.
- The server saves the message asynchronously after real-time emit.
- The server emits `message:saved` after persistence or `message:failed` if persistence fails.
- Every call-room message and read receipt row stores `company_id` directly.

## MessageRead

Stores read receipts for saved messages.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String UUID | Primary key |
| `company_id` | String | Company boundary copied from `Room.company_id` |
| `messageId` | String | Foreign key to `Message.id` |
| `roomId` | String | Foreign key to `Room.id` |
| `readerSocketId` | String | Socket that marked the message read |
| `readAt` | DateTime | Read timestamp |

Indexes:

- `roomId`
- `readerSocketId`

Unique constraints:

- `messageId + readerSocketId`

## Enums

`RoomStatus`:

```txt
WAITING
ACTIVE
ENDED
```

`MeetingEventType`:

```txt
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
MESSAGE_SENT
MESSAGE_SAVED
MESSAGE_FAILED
MESSAGE_READ
ROOM_ENDED
STARTUP_CLEANUP
```

## Join Transaction

Room joining is transaction-safe:

1. Lock the target `Room` row using `FOR UPDATE`.
2. Count active participants where `leftAt = null`.
3. If count is already 2, reject join and write `ROOM_FULL_REJECTED`.
4. Otherwise insert `Participant`.
5. Update `Room.participantCount`.
6. Set room status to `ACTIVE` when count reaches 2, otherwise `WAITING`.
7. Write `USER_JOINED`.

This prevents simultaneous join requests from exceeding the 2-participant limit.

## Cleanup Behavior

On leave:

1. Find active participant by `socketId`.
2. Set `leftAt`.
3. Recount active participants.
4. Update room count/status.
5. Write `USER_LEFT`.

On socket disconnect:

1. Write `SOCKET_DISCONNECTED`.
2. Run the same leave cleanup with reason `disconnect`.
3. Notify remaining peer with `peer-left`.

On backend startup:

1. Any stale active participant records are marked as left.
2. Room participant counts are reset.
3. `STARTUP_CLEANUP` is logged.

## Useful SQL

## AppUser

Stores users for login and VibeChat access.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String UUID | Primary key |
| `company_id` | String | `1` for wazo, `2` for vitwo, or `test` |
| `username` | String | Login username, unique inside a company |
| `passwordHash` | String | Bcrypt password hash |
| `displayName` | String? | UI display name |
| `status` | UserStatus | `ONLINE` or `OFFLINE` |
| `lastSeenAt` | DateTime? | Updated by login/chat socket heartbeat |
| `createdAt` | DateTime | Creation timestamp |

## ChatRoom

Stores reusable authenticated chat rooms.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String UUID | Primary key |
| `company_id` | String | Company boundary for chat isolation |
| `roomCode` | String | Public room code, unique inside a company |
| `type` | ChatRoomType | `DIRECT` or `GROUP` |
| `name` | String | Chat room name |
| `createdBy` | String | Creator user id |
| `createdAt` | DateTime | Creation timestamp |
| `updatedAt` | DateTime | Updated after saved messages |

## ChatRoomMember

Sub-table that controls which users are assigned to a chat room.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String UUID | Primary key |
| `company_id` | String | Company boundary copied from `ChatRoom.company_id` |
| `roomId` | String | Foreign key to `ChatRoom.id` |
| `userId` | String | Foreign key to `AppUser.id` |
| `role` | ChatMemberRole | `ADMIN` or `MEMBER` |
| `joinedAt` | DateTime | Assignment timestamp |
| `leftAt` | DateTime? | Null while assigned |

Rules:

- Only users with a `ChatRoomMember` row and `leftAt IS NULL` can list, enter, load, or send messages in a VibeChat room.
- The user's `company_id` must match the `ChatRoom.company_id` for every VibeChat REST and Socket.IO action.
- `ChatRoom.company_id + ChatRoom.roomCode` is unique and is used by the generic chat member add/remove APIs.
- Active room admins can add same-company users by room code and remove non-creator users by room code.
- Chat members and chat messages store `company_id` directly.
- Startup marks previously online users offline, and a periodic cleanup marks users offline when their heartbeat becomes stale.
- The creator is added as `ADMIN`.
- Selected users are added as `MEMBER`.

## ChatMessage

Stores authenticated VibeChat messages.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String UUID | Primary key |
| `company_id` | String | Company boundary copied from `ChatRoom.company_id` |
| `roomId` | String | Foreign key to `ChatRoom.id` |
| `senderId` | String | Foreign key to `AppUser.id` |
| `clientMessageId` | String | Client-generated id for idempotency |
| `body` | String | Message text |
| `status` | String | Saved as `saved` |
| `createdAt` | DateTime | Server save timestamp |

Unique constraints:

- `senderId + clientMessageId`

Check rooms:

```sql
SELECT "roomCode", status, "participantCount", "createdAt"
FROM "Room"
ORDER BY "createdAt" DESC;
```

Check active participants:

```sql
SELECT *
FROM "Participant"
WHERE "leftAt" IS NULL;
```

Check logs:

```sql
SELECT "eventType", payload, "createdAt"
FROM "MeetingLog"
ORDER BY "createdAt" DESC;
```

Check messages:

```sql
SELECT "senderName", body, status, "createdAt"
FROM "Message"
ORDER BY "createdAt" DESC;
```

Check read receipts:

```sql
SELECT "messageId", "readerSocketId", "readAt"
FROM "MessageRead"
ORDER BY "readAt" DESC;
```

Count logs by type:

```sql
SELECT "eventType", count(*)
FROM "MeetingLog"
GROUP BY "eventType"
ORDER BY "eventType";
```
