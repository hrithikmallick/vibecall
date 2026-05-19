# Flutter Implementation Guide

This guide maps the current React frontend behavior to a future Flutter app. Keep the backend unchanged and follow the same auth, company isolation, Socket.IO, and WebRTC order.

## Recommended Packages

Use stable Flutter packages for the core protocols:

```yaml
dependencies:
  flutter:
    sdk: flutter
  http: ^1.2.0
  socket_io_client: ^3.0.0
  flutter_webrtc: ^0.11.0
  shared_preferences: ^2.2.0
```

If the app needs stronger token storage, replace `shared_preferences` with secure storage.

## Environment

For Android emulator:

```txt
API_BASE_URL=http://10.0.2.2:5000
SOCKET_URL=http://10.0.2.2:5000
```

For real phone on LAN:

```txt
API_BASE_URL=http://YOUR_LAPTOP_LAN_IP:5000
SOCKET_URL=http://YOUR_LAPTOP_LAN_IP:5000
```

For production, use HTTPS/WSS.

## Auth Model

Login/create-user payload:

```json
{
  "username": "alex",
  "password": "pass1234",
  "displayName": "Alex",
  "companyId": "1"
}
```

Company options:

- wazo: `1`
- vitwo: `2`
- test: `test`

Store:

- JWT token
- user object

Every protected REST call must include:

```txt
Authorization: Bearer <token>
```

Do not send company id to authorize protected actions. Backend uses the token user's company.

## REST Service Shape

Create an API service with methods:

```dart
Future<AuthResult> createUser(AuthPayload payload)
Future<AuthResult> login(AuthPayload payload)
Future<User> me()
Future<Room> createCallRoom()
Future<Room> getCallRoom(String roomCode)
Future<RtcConfig> getRtcConfig()
Future<List<CallMessage>> getCallMessages(String roomCode, String socketId)
Future<List<AppUser>> listUsers()
Future<List<ChatRoom>> listChatRooms()
Future<ChatRoom> createChatRoom(String name, List<String> memberIds)
Future<ChatRoom> getChatRoom(String roomId)
Future<List<ChatMessage>> getChatMessages(String roomId)
```

Use one request helper that adds JSON headers and bearer token.

## Navigation

Suggested screens:

- `LoginScreen`
- `DashboardScreen`
- `VibeCallHomeScreen`
- `CallRoomScreen`
- `VibeChatListScreen`
- `VibeChatRoomScreen`

Protected routing rule:

```txt
if token missing -> LoginScreen
else -> DashboardScreen
```

## VibeCall Home

Match the current UI:

- Create room
- Join by room id

Display name comes from stored user:

```dart
user.displayName ?? user.username ?? 'Guest'
```

Create room flow:

1. Call `POST /api/rooms`.
2. Navigate to `CallRoomScreen(roomCode)`.

Join flow:

1. User enters room code.
2. Navigate to `CallRoomScreen(roomCode)`.
3. Backend enforces company access during socket join.

## VibeCall Socket

Connect default namespace:

```dart
final socket = IO.io(
  socketUrl,
  IO.OptionBuilder()
    .setTransports(['websocket', 'polling'])
    .disableAutoConnect()
    .setAuth({'token': token})
    .build(),
);
```

Join:

```dart
socket.emitWithAck('join-room', {
  'roomCode': roomCode,
  'displayName': displayName,
}, ack: (response) {
  // if response.ok true, initialize media
});
```

Important order:

1. Connect socket.
2. Join room.
3. If join accepted, request camera/microphone.
4. Create peer connection.
5. Handle offer/answer/ICE.

This prevents camera permission prompts when the room is full or blocked by company isolation.

## Flutter WebRTC Flow

Use `flutter_webrtc`.

After join accepted:

1. Fetch `/api/rtc/config`.
2. Convert ICE servers to `RTCPeerConnection` config.
3. Call `navigator.mediaDevices.getUserMedia`.
4. Add local tracks to peer connection.
5. Display local stream in `RTCVideoRenderer`.
6. Display remote stream from `onTrack`.

Offer event:

```txt
peer-joined -> create offer -> emit offer
```

Answer event:

```txt
offer received -> set remote -> create answer -> emit answer
```

ICE event:

```txt
onIceCandidate -> emit ice-candidate
ice-candidate received -> addCandidate
```

Disconnect/leave:

1. Emit `leave-room`.
2. Disconnect socket.
3. Stop local tracks.
4. Dispose renderers.
5. Close peer connection.

## VibeCall Chat

Use the same call socket.

Send:

```dart
socket.emitWithAck('message:send', {
  'roomCode': roomCode,
  'body': body,
  'clientMessageId': uuid,
});
```

Listen:

- `message:new`
- `message:saved`
- `message:failed`
- `typing:start`
- `typing:stop`
- `message:read`

Message UI should show:

- sender name
- body
- date/time
- status

## VibeChat Socket

Connect namespace `/chat`:

```dart
final chatSocket = IO.io(
  '$socketUrl/chat',
  IO.OptionBuilder()
    .setTransports(['polling', 'websocket'])
    .disableAutoConnect()
    .setAuth({'token': token})
    .build(),
);
```

Join room:

```dart
chatSocket.emitWithAck('chat:join-room', {'roomId': roomId});
```

Send message:

```dart
chatSocket.emitWithAck('message:send', {
  'roomId': roomId,
  'body': body,
  'clientMessageId': uuid,
});
```

Heartbeat:

```dart
Timer.periodic(Duration(seconds: 30), (_) {
  if (chatSocket.connected) chatSocket.emit('heartbeat');
});
```

Listen:

- `message:new`
- `message:saved`
- `message:failed`
- `typing:start`
- `typing:stop`
- `chat:user-joined`

## TURN/COTURN In Flutter

The Flutter app should not hardcode TURN credentials. Always call:

```txt
GET /api/rtc/config
```

The backend returns:

```json
{
  "iceServers": [
    { "urls": "stun:stun.l.google.com:19302" },
    {
      "urls": "turn:127.0.0.1:3478",
      "username": "testuser",
      "credential": "testpassword"
    }
  ],
  "iceTransportPolicy": "all"
}
```

For real device LAN testing, backend `TURN_URL` must use the laptop LAN IP:

```env
TURN_URL=turn:192.168.1.8:3478
```

For forced TURN relay testing:

```env
ICE_TRANSPORT_POLICY=relay
```

Then restart backend and make a call. If relay works, WebRTC selected candidate should be `relay`.

## Company Isolation Checklist

Flutter must:

- send company id only during create-user/login
- store returned JWT
- use bearer token for REST
- use socket `auth.token`
- never use client-side company id to bypass backend rules
- show blocked/error states when backend rejects cross-company room/chat access

## Minimum Flutter Test Plan

1. Create user in company `1`.
2. Create user with same username in company `2`.
3. Login as company `1` user.
4. Create VibeCall room.
5. Login as company `2` user.
6. Try to join company `1` room and confirm backend blocks.
7. Create two users in company `1`.
8. Create VibeChat room and send message.
9. Confirm messages show sender and date.
10. Force `ICE_TRANSPORT_POLICY=relay` and confirm call still connects through TURN.
