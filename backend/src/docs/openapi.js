export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "VibeCall Backend API",
    version: "1.0.0",
    description:
      "REST API for company-isolated VibeCall rooms, reusable chat rooms, health checks, and WebRTC ICE server configuration.",
  },
  servers: [
    {
      url: "http://localhost:5000",
      description: "Local backend",
    },
    {
      url: "https://localhost:5173",
      description: "Local Vite HTTPS proxy",
    },
  ],
  tags: [
    { name: "Health", description: "Backend status checks" },
    { name: "Rooms", description: "Room creation, lookup, and development meeting logs" },
    { name: "RTC", description: "WebRTC ICE server configuration" },
    { name: "Auth", description: "User creation and login" },
    { name: "Users", description: "Authenticated user listing" },
    { name: "Chat", description: "Reusable authenticated company-isolated chat rooms" },
  ],
  paths: {
    "/health": {
      get: {
        tags: ["Health"],
        summary: "Check backend health",
        operationId: "getHealth",
        responses: {
          200: {
            description: "Backend is running",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/HealthResponse" },
                examples: { ok: { value: { ok: true } } },
              },
            },
          },
        },
      },
    },
    "/api/rooms": {
      post: {
        tags: ["Rooms"],
        summary: "Create a room",
        description: "Creates a reusable room for the authenticated user's company with a unique room code and zero active participants.",
        operationId: "createRoom",
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: "Room created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Room" },
              },
            },
          },
          500: { $ref: "#/components/responses/InternalServerError" },
        },
      },
    },
    "/api/rooms/{roomCode}": {
      get: {
        tags: ["Rooms"],
        summary: "Get room by code",
        operationId: "getRoomByCode",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/RoomCode" }],
        responses: {
          200: {
            description: "Room found",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/RoomWithParticipants" },
              },
            },
          },
          400: { $ref: "#/components/responses/InvalidRoomCode" },
          404: { $ref: "#/components/responses/RoomNotFound" },
          500: { $ref: "#/components/responses/InternalServerError" },
        },
      },
    },
    "/api/rooms/{roomCode}/logs": {
      get: {
        tags: ["Rooms"],
        summary: "Get room meeting logs",
        description:
          "Returns meeting logs for a room in the authenticated user's company.",
        operationId: "getRoomLogs",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/RoomCode" }],
        responses: {
          200: {
            description: "Meeting logs ordered by creation time",
            content: {
              "application/json": {
                schema: {
                  type: "array",
                  items: { $ref: "#/components/schemas/MeetingLog" },
                },
              },
            },
          },
          400: { $ref: "#/components/responses/InvalidRoomCode" },
          404: { $ref: "#/components/responses/RoomNotFound" },
          500: { $ref: "#/components/responses/InternalServerError" },
        },
      },
    },
    "/api/rooms/{roomCode}/messages": {
      get: {
        tags: ["Rooms"],
        summary: "Get room chat messages",
        description:
          "Returns the latest saved call-room chat messages for an active participant in the authenticated user's company.",
        operationId: "getRoomMessages",
        security: [{ bearerAuth: [] }],
        parameters: [
          { $ref: "#/components/parameters/RoomCode" },
          {
            name: "socketId",
            in: "query",
            required: true,
            schema: { type: "string" },
          },
          {
            name: "limit",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 1, maximum: 100, default: 50 },
          },
          {
            name: "before",
            in: "query",
            required: false,
            schema: { type: "string", format: "date-time" },
          },
        ],
        responses: {
          200: {
            description: "Saved messages ordered from oldest to newest",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["messages"],
                  properties: {
                    messages: {
                      type: "array",
                      items: { $ref: "#/components/schemas/Message" },
                    },
                  },
                },
              },
            },
          },
          400: { $ref: "#/components/responses/InvalidRoomCode" },
          403: {
            description: "Caller is not an active participant",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
                examples: { forbidden: { value: { message: "Not allowed" } } },
              },
            },
          },
          500: { $ref: "#/components/responses/InternalServerError" },
        },
      },
    },
    "/api/rtc/config": {
      get: {
        tags: ["RTC"],
        summary: "Get WebRTC ICE configuration",
        description: "Returns STUN and optional TURN servers. Static TURN credentials are for local development.",
        operationId: "getRtcConfig",
        responses: {
          200: {
            description: "RTC configuration",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/RtcConfig" },
              },
            },
          },
        },
      },
    },
    "/api/auth/create-user": {
      post: {
        tags: ["Auth"],
        summary: "Create user",
        description: "Creates a user inside one company. Valid company ids are 1 (wazo), 2 (vitwo), and test.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/AuthRequest" },
            },
          },
        },
        responses: {
          201: { description: "User created", content: { "application/json": { schema: { $ref: "#/components/schemas/AuthResponse" } } } },
          400: { $ref: "#/components/responses/InternalServerError" },
          409: { description: "Username already exists" },
        },
      },
    },
    "/api/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Login user",
        description: "Logs into a specific company. The same username may exist in different companies.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LoginRequest" },
            },
          },
        },
        responses: {
          200: { description: "Login success", content: { "application/json": { schema: { $ref: "#/components/schemas/AuthResponse" } } } },
          401: { description: "Invalid username or password" },
        },
      },
    },
    "/api/auth/me": {
      get: {
        tags: ["Auth"],
        summary: "Get current user",
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: "Current user", content: { "application/json": { schema: { type: "object", properties: { user: { $ref: "#/components/schemas/AppUser" } } } } } },
          401: { description: "Unauthorized" },
        },
      },
    },
    "/api/users": {
      get: {
        tags: ["Users"],
        summary: "List users for chat assignment",
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: "Users", content: { "application/json": { schema: { type: "object", properties: { users: { type: "array", items: { $ref: "#/components/schemas/AppUser" } } } } } } },
          401: { description: "Unauthorized" },
        },
      },
    },
    "/api/chat/rooms": {
      get: {
        tags: ["Chat"],
        summary: "List assigned chat rooms",
        operationId: "listChatRooms",
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: "Assigned rooms", content: { "application/json": { schema: { type: "object", properties: { rooms: { type: "array", items: { $ref: "#/components/schemas/ChatRoom" } } } } } } },
        },
      },
      post: {
        tags: ["Chat"],
        summary: "Create chat room with participants",
        description: "Creates a company-isolated reusable chat room, assigns the creator as admin, assigns participant user ids, and returns a roomCode for later member management.",
        operationId: "createChatRoom",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CreateChatRoomRequest" },
            },
          },
        },
        responses: {
          201: { description: "Created room", content: { "application/json": { schema: { type: "object", properties: { room: { $ref: "#/components/schemas/ChatRoom" } } } } } },
          400: { description: "Invalid room payload" },
        },
      },
    },
    "/api/chat/rooms/code/{roomCode}": {
      get: {
        tags: ["Chat"],
        summary: "Get assigned chat room by room code",
        operationId: "getChatRoomByCode",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ChatRoomCode" }],
        responses: {
          200: { description: "Room", content: { "application/json": { schema: { type: "object", properties: { room: { $ref: "#/components/schemas/ChatRoom" } } } } } },
          403: { description: "Not assigned to room" },
        },
      },
    },
    "/api/chat/rooms/code/{roomCode}/members": {
      post: {
        tags: ["Chat"],
        summary: "Add users to a chat room by room code",
        description: "Only an active admin member in the same company can add users. Users from other companies are rejected.",
        operationId: "addChatRoomMembersByCode",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ChatRoomCode" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/AddChatRoomMembersRequest" },
            },
          },
        },
        responses: {
          200: { description: "Updated room", content: { "application/json": { schema: { type: "object", properties: { room: { $ref: "#/components/schemas/ChatRoom" } } } } } },
          400: { description: "Invalid member payload" },
          403: { description: "Not a room admin or not assigned to room" },
        },
      },
    },
    "/api/chat/rooms/code/{roomCode}/members/{userId}": {
      delete: {
        tags: ["Chat"],
        summary: "Remove a user from a chat room by room code",
        description: "Only an active admin member in the same company can remove users. The creator cannot be removed.",
        operationId: "removeChatRoomMemberByCode",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ChatRoomCode" }, { $ref: "#/components/parameters/UserId" }],
        responses: {
          200: { description: "Updated room", content: { "application/json": { schema: { type: "object", properties: { room: { $ref: "#/components/schemas/ChatRoom" } } } } } },
          400: { description: "Invalid remove request or member cannot be removed" },
          403: { description: "Not a room admin or not assigned to room" },
        },
      },
    },
    "/api/chat/rooms/{roomId}": {
      get: {
        tags: ["Chat"],
        summary: "Get assigned chat room",
        operationId: "getChatRoom",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/UuidRoomId" }],
        responses: {
          200: { description: "Room", content: { "application/json": { schema: { type: "object", properties: { room: { $ref: "#/components/schemas/ChatRoom" } } } } } },
          403: { description: "Not assigned to room" },
        },
      },
    },
    "/api/chat/rooms/{roomId}/messages": {
      get: {
        tags: ["Chat"],
        summary: "Get assigned chat room messages",
        operationId: "getChatRoomMessages",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/UuidRoomId" }],
        responses: {
          200: { description: "Messages", content: { "application/json": { schema: { type: "object", properties: { messages: { type: "array", items: { $ref: "#/components/schemas/ChatMessage" } } } } } } },
          403: { description: "Not assigned to room" },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
    },
    parameters: {
      RoomCode: {
        name: "roomCode",
        in: "path",
        required: true,
        description: "Public room code generated by the backend.",
        schema: {
          type: "string",
          minLength: 3,
          maxLength: 32,
          example: "A1B2C3D4",
        },
      },
      UuidRoomId: {
        name: "roomId",
        in: "path",
        required: true,
        schema: { type: "string", format: "uuid" },
      },
      ChatRoomCode: {
        name: "roomCode",
        in: "path",
        required: true,
        description: "Reusable chat room code scoped to the authenticated user's company.",
        schema: {
          type: "string",
          minLength: 3,
          maxLength: 32,
          example: "C9D8E7F6",
        },
      },
      UserId: {
        name: "userId",
        in: "path",
        required: true,
        schema: { type: "string", format: "uuid" },
      },
    },
    responses: {
      InvalidRoomCode: {
        description: "Invalid room code",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/ErrorResponse" },
            examples: { invalid: { value: { message: "Invalid room code" } } },
          },
        },
      },
      RoomNotFound: {
        description: "Room not found",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/ErrorResponse" },
            examples: { notFound: { value: { message: "Room not found" } } },
          },
        },
      },
      InternalServerError: {
        description: "Internal server error",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/ErrorResponse" },
          },
        },
      },
    },
    schemas: {
      HealthResponse: {
        type: "object",
        required: ["ok"],
        properties: {
          ok: { type: "boolean", example: true },
        },
      },
      RoomStatus: {
        type: "string",
        enum: ["WAITING", "ACTIVE", "ENDED"],
      },
      MeetingEventType: {
        type: "string",
        enum: [
          "ROOM_CREATED",
          "USER_JOINED",
          "USER_LEFT",
          "ROOM_FULL_REJECTED",
          "OFFER_SENT",
          "ANSWER_SENT",
          "ICE_CANDIDATE_SENT",
          "MIC_TOGGLED",
          "CAMERA_TOGGLED",
          "CONNECTION_STATE_CHANGED",
          "SOCKET_DISCONNECTED",
          "SOCKET_RECONNECTED",
          "MESSAGE_SENT",
          "MESSAGE_SAVED",
          "MESSAGE_FAILED",
          "MESSAGE_READ",
          "ROOM_ENDED",
          "STARTUP_CLEANUP",
        ],
      },
      Room: {
        type: "object",
        required: ["id", "roomCode", "status", "participantCount", "createdAt"],
        properties: {
          id: { type: "string", format: "uuid" },
          companyId: { type: "string", enum: ["1", "2", "test"], example: "1" },
          roomCode: { type: "string", example: "A1B2C3D4" },
          status: { $ref: "#/components/schemas/RoomStatus" },
          participantCount: { type: "integer", minimum: 0, maximum: 2, example: 0 },
          createdAt: { type: "string", format: "date-time" },
          endedAt: { type: ["string", "null"], format: "date-time" },
        },
      },
      RoomWithParticipants: {
        allOf: [
          { $ref: "#/components/schemas/Room" },
          {
            type: "object",
            required: ["participants"],
            properties: {
              participants: {
                type: "array",
                items: { $ref: "#/components/schemas/Participant" },
              },
            },
          },
        ],
      },
      Participant: {
        type: "object",
        required: ["id", "companyId", "roomId", "socketId", "joinedAt"],
        properties: {
          id: { type: "string", format: "uuid" },
          companyId: { type: "string", enum: ["1", "2", "test"], example: "1" },
          roomId: { type: "string", format: "uuid" },
          socketId: { type: "string", example: "wM4E9F0oYj2G6yP_AAAB" },
          displayName: { type: ["string", "null"], example: "Guest" },
          joinedAt: { type: "string", format: "date-time" },
          leftAt: { type: ["string", "null"], format: "date-time" },
        },
      },
      MeetingLog: {
        type: "object",
        required: ["id", "companyId", "roomId", "eventType", "createdAt"],
        properties: {
          id: { type: "string", format: "uuid" },
          companyId: { type: "string", enum: ["1", "2", "test"], example: "1" },
          roomId: { type: "string", format: "uuid" },
          eventType: { $ref: "#/components/schemas/MeetingEventType" },
          payload: {
            type: ["object", "null"],
            additionalProperties: true,
            example: { activeCount: 1, displayName: "Guest" },
          },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Message: {
        type: "object",
        required: ["id", "companyId", "roomId", "senderSocketId", "clientMessageId", "body", "status", "createdAt"],
        properties: {
          id: { type: "string", format: "uuid" },
          companyId: { type: "string", enum: ["1", "2", "test"], example: "1" },
          roomId: { type: "string", format: "uuid" },
          senderSocketId: { type: "string" },
          senderName: { type: ["string", "null"], example: "Guest" },
          clientMessageId: { type: "string", example: "client-generated-id" },
          body: { type: "string", example: "Hello" },
          status: { type: "string", example: "saved" },
          createdAt: { type: "string", format: "date-time" },
          reads: {
            type: "array",
            items: {
              type: "object",
              required: ["readerSocketId", "readAt"],
              properties: {
                companyId: { type: "string", enum: ["1", "2", "test"], example: "1" },
                readerSocketId: { type: "string" },
                readAt: { type: "string", format: "date-time" },
              },
            },
          },
        },
      },
      IceServer: {
        type: "object",
        required: ["urls"],
        properties: {
          urls: {
            oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
            example: "stun:stun.l.google.com:19302",
          },
          username: { type: "string", example: "testuser" },
          credential: { type: "string", example: "testpassword" },
        },
      },
      RtcConfig: {
        type: "object",
        required: ["iceServers", "iceTransportPolicy"],
        properties: {
          iceServers: {
            type: "array",
            items: { $ref: "#/components/schemas/IceServer" },
          },
          iceTransportPolicy: {
            type: "string",
            enum: ["all", "relay"],
            example: "all",
          },
        },
      },
      ErrorResponse: {
        type: "object",
        required: ["message"],
        properties: {
          message: { type: "string", example: "Room not found" },
        },
      },
      AppUser: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          companyId: { type: "string", enum: ["1", "2", "test"], example: "1" },
          username: { type: "string" },
          displayName: { type: ["string", "null"] },
          status: { type: "string", enum: ["ONLINE", "OFFLINE"] },
          lastSeenAt: { type: ["string", "null"], format: "date-time" },
        },
      },
      AuthRequest: {
        type: "object",
        required: ["username", "password", "companyId"],
        properties: {
          username: { type: "string", example: "hrithik" },
          password: { type: "string", example: "pass1234" },
          displayName: { type: "string", example: "Hrithik" },
          companyId: { type: "string", enum: ["1", "2", "test"], example: "1" },
        },
      },
      LoginRequest: {
        type: "object",
        required: ["username", "password", "companyId"],
        properties: {
          username: { type: "string", example: "hrithik" },
          password: { type: "string", example: "pass1234" },
          companyId: { type: "string", enum: ["1", "2", "test"], example: "1" },
        },
      },
      AuthResponse: {
        type: "object",
        required: ["token", "user"],
        properties: {
          token: { type: "string" },
          user: { $ref: "#/components/schemas/AppUser" },
        },
      },
      CreateChatRoomRequest: {
        type: "object",
        required: ["name", "memberIds"],
        properties: {
          name: { type: "string", example: "Sales Team" },
          memberIds: { type: "array", items: { type: "string", format: "uuid" } },
        },
      },
      AddChatRoomMembersRequest: {
        type: "object",
        required: ["memberIds"],
        properties: {
          memberIds: {
            type: "array",
            minItems: 1,
            maxItems: 50,
            items: { type: "string", format: "uuid" },
          },
        },
      },
      ChatRoom: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          companyId: { type: "string", enum: ["1", "2", "test"], example: "1" },
          roomCode: { type: "string", example: "C9D8E7F6" },
          name: { type: "string" },
          type: { type: "string", enum: ["DIRECT", "GROUP"] },
          createdBy: { type: "string", format: "uuid" },
          members: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string", format: "uuid" },
                companyId: { type: "string", enum: ["1", "2", "test"], example: "1" },
                role: { type: "string", enum: ["ADMIN", "MEMBER"] },
                joinedAt: { type: "string", format: "date-time" },
                leftAt: { type: ["string", "null"], format: "date-time" },
                user: { $ref: "#/components/schemas/AppUser" },
              },
            },
          },
        },
      },
      ChatMessage: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          companyId: { type: "string", enum: ["1", "2", "test"], example: "1" },
          roomId: { type: "string", format: "uuid" },
          senderId: { type: "string", format: "uuid" },
          clientMessageId: { type: "string" },
          body: { type: "string" },
          status: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
    },
  },
  "x-socket-io-events": {
    authentication:
      "Default namespace and /chat namespace require Socket.IO auth.token with the same JWT returned by /api/auth/login or /api/auth/create-user. Room and chat membership are scoped to that token's companyId.",
    clientEmits: [
      "join-room",
      "leave-room",
      "offer",
      "answer",
      "ice-candidate",
      "media-toggle",
      "connection-state",
      "message:send",
      "typing:start",
      "typing:stop",
      "message:read",
    ],
    serverEmits: [
      "participant-update",
      "participant-list",
      "peer-joined",
      "peer-left",
      "room-error",
      "offer",
      "answer",
      "ice-candidate",
      "media-toggle",
      "message:new",
      "message:saved",
      "message:failed",
      "typing:start",
      "typing:stop",
      "message:read",
    ],
  },
};
