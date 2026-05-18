import { io } from "socket.io-client";
import { getToken } from "./api";

function normalizeBaseUrl(value) {
  return (value || "").replace(/\/+$/, "");
}

const SOCKET_URL = normalizeBaseUrl(import.meta.env.VITE_SOCKET_URL);

export function createSocket() {
  return io(SOCKET_URL, {
    autoConnect: false,
    transports: ["websocket", "polling"],
    auth: {
      token: getToken(),
    },
  });
}

export function createChatSocket() {
  return io(`${SOCKET_URL}/chat`, {
    autoConnect: false,
    transports: ["polling", "websocket"],
    auth: {
      token: getToken(),
    },
  });
}
