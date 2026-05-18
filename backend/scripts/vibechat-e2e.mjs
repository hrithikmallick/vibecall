import { io } from "socket.io-client";
import fs from "fs";

const API = "http://127.0.0.1:5000";
const suffix = Date.now();
const progressFile = new URL("./vibechat-e2e.progress.log", import.meta.url);

function progress(message) {
  fs.writeFileSync(progressFile, `${message}\n`, { flag: "a" });
}

async function api(path, options = {}, token) {
  const response = await fetch(`${API}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...options,
  });
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const error = new Error(data?.message || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }

  return data;
}

function waitForConnect(socket) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("connect timeout")), 8000);
    socket.on("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.on("connect_error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function waitForEvent(socket, event, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`${event} timeout`));
    }, 8000);

    function handler(payload) {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }

    socket.on(event, handler);
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (response) => resolve(response));
  });
}

const alice = await api("/api/auth/create-user", {
  method: "POST",
  body: JSON.stringify({
    username: `alice_${suffix}`,
    password: "pass1234",
    displayName: "Alice Test",
    companyId: "1",
  }),
});
progress("users-created");

const bob = await api("/api/auth/create-user", {
  method: "POST",
  body: JSON.stringify({
    username: `bob_${suffix}`,
    password: "pass1234",
    displayName: "Bob Test",
    companyId: "1",
  }),
});

const charlie = await api("/api/auth/create-user", {
  method: "POST",
  body: JSON.stringify({
    username: `charlie_${suffix}`,
    password: "pass1234",
    displayName: "Charlie Test",
    companyId: "1",
  }),
});

const login = await api("/api/auth/login", {
  method: "POST",
  body: JSON.stringify({
    username: `alice_${suffix}`,
    password: "pass1234",
    companyId: "1",
  }),
});

if (!login.token) {
  throw new Error("Login did not return token");
}
progress("login-ok");

const roomResult = await api(
  "/api/chat/rooms",
  {
    method: "POST",
    body: JSON.stringify({
      name: "Scripted Auth Chat",
      memberIds: [bob.user.id],
    }),
  },
  alice.token,
);

const roomId = roomResult.room.id;
const roomCode = roomResult.room.roomCode;
if (!roomCode) {
  throw new Error("Chat room did not return roomCode");
}
progress("room-created");

let blockedUnassignedUser = false;
try {
  await api(`/api/chat/rooms/${roomId}`, {}, charlie.token);
} catch (error) {
  blockedUnassignedUser = error.status === 403;
}

if (!blockedUnassignedUser) {
  throw new Error("Unassigned user was not blocked");
}
progress("unassigned-blocked");

const addMemberResult = await api(
  `/api/chat/rooms/code/${roomCode}/members`,
  {
    method: "POST",
    body: JSON.stringify({ memberIds: [charlie.user.id] }),
  },
  alice.token,
);

if (!addMemberResult.room?.members?.some((member) => member.user?.id === charlie.user.id)) {
  throw new Error("Room-code member add failed");
}

await api(`/api/chat/rooms/code/${roomCode}`, {}, charlie.token);
progress("room-code-add-ok");

const removeMemberResult = await api(
  `/api/chat/rooms/code/${roomCode}/members/${charlie.user.id}`,
  { method: "DELETE" },
  alice.token,
);

if (removeMemberResult.room?.members?.some((member) => member.user?.id === charlie.user.id)) {
  throw new Error("Room-code member remove failed");
}

let blockedRemovedUser = false;
try {
  await api(`/api/chat/rooms/${roomId}`, {}, charlie.token);
} catch (error) {
  blockedRemovedUser = error.status === 403;
}

if (!blockedRemovedUser) {
  throw new Error("Removed user was not blocked");
}
progress("room-code-remove-ok");

const aliceSocket = io(`${API}/chat`, {
  transports: ["polling", "websocket"],
  auth: { token: alice.token },
  forceNew: true,
});
const bobSocket = io(`${API}/chat`, {
  transports: ["polling", "websocket"],
  auth: { token: bob.token },
  forceNew: true,
});

await Promise.all([waitForConnect(aliceSocket), waitForConnect(bobSocket)]);
progress("sockets-connected");

const aliceJoin = await emitAck(aliceSocket, "chat:join-room", { roomId });
const bobJoin = await emitAck(bobSocket, "chat:join-room", { roomId });

if (!aliceJoin.ok || !bobJoin.ok) {
  throw new Error("Socket room join failed");
}
progress("sockets-joined");

const clientMessageId = `auth-chat-${suffix}`;
const newMessageSeen = waitForEvent(
  bobSocket,
  "message:new",
  (message) => message.clientMessageId === clientMessageId,
);
const savedMessageSeen = waitForEvent(
  aliceSocket,
  "message:saved",
  (message) => message.clientMessageId === clientMessageId,
);

const sendAck = await emitAck(aliceSocket, "message:send", {
  roomId,
  body: "hello protected vibechat",
  clientMessageId,
});

if (!sendAck.success) {
  throw new Error("Message send ack failed");
}

await newMessageSeen;
const saved = await savedMessageSeen;
progress("message-saved");

if (!saved.messageId) {
  throw new Error("Saved message did not include messageId");
}

const history = await api(`/api/chat/rooms/${roomId}/messages`, {}, bob.token);

if (!history.messages.some((message) => message.clientMessageId === clientMessageId)) {
  throw new Error("Saved message missing from history");
}
progress("history-ok");

aliceSocket.disconnect();
bobSocket.disconnect();
fs.rmSync(progressFile, { force: true });

console.log(
  JSON.stringify(
    {
      ok: true,
      roomId,
      roomCode,
      blockedUnassignedUser,
      blockedRemovedUser,
      messageId: saved.messageId,
      historyCount: history.messages.length,
    },
    null,
    2,
  ),
);

process.exit(0);
