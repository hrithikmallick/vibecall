function normalizeBaseUrl(value) {
  return (value || "").replace(/\/+$/, "");
}

const API_URL = normalizeBaseUrl(import.meta.env.VITE_API_URL);

export const TOKEN_STORAGE_KEY = "vibecall_auth_token";
export const USER_STORAGE_KEY = "vibecall_auth_user";

export function getToken() {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function getStoredUser() {
  const raw = localStorage.getItem(USER_STORAGE_KEY);
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveAuth({ token, user }) {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(USER_STORAGE_KEY);
}

async function request(path, options = {}) {
  const token = getToken();
  const response = await fetch(`${API_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(data?.message || "Request failed");
  }

  return data;
}

export function createRoom() {
  return request("/api/rooms", {
    method: "POST",
  });
}

export function getRoom(roomCode) {
  return request(`/api/rooms/${roomCode}`);
}

export function getRtcConfig() {
  return request("/api/rtc/config");
}

export function getRoomMessages({ roomCode, socketId, limit = 50 }) {
  const params = new URLSearchParams({
    socketId,
    limit: String(limit),
  });

  return request(`/api/rooms/${roomCode}/messages?${params.toString()}`);
}

export function createUser(payload) {
  return request("/api/auth/create-user", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function loginUser(payload) {
  return request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getMe() {
  return request("/api/auth/me");
}

export function listUsers() {
  return request("/api/users");
}

export function listChatRooms() {
  return request("/api/chat/rooms");
}

export function createChatRoom(payload) {
  return request("/api/chat/rooms", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getChatRoom(roomId) {
  return request(`/api/chat/rooms/${roomId}`);
}

export function getChatRoomByCode(roomCode) {
  return request(`/api/chat/rooms/code/${encodeURIComponent(roomCode)}`);
}

export function addChatRoomMembersByCode({ roomCode, memberIds }) {
  return request(`/api/chat/rooms/code/${encodeURIComponent(roomCode)}/members`, {
    method: "POST",
    body: JSON.stringify({ memberIds }),
  });
}

export function removeChatRoomMemberByCode({ roomCode, userId }) {
  return request(`/api/chat/rooms/code/${encodeURIComponent(roomCode)}/members/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
}

export function getChatMessages({ roomId, limit = 50 }) {
  const params = new URLSearchParams({
    limit: String(limit),
  });

  return request(`/api/chat/rooms/${roomId}/messages?${params.toString()}`);
}
