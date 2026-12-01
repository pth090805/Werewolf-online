import { useEffect, useRef, useState } from "react";
import { Manager, Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@werewolf/shared";

export type RealtimeStatus = "connecting" | "online" | "offline";

const socketUrl = import.meta.env.VITE_SOCKET_URL || window.location.origin;

export function useRealtime() {
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  const [latency, setLatency] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);
  const socketRef = useRef<Socket<ServerToClientEvents, ClientToServerEvents> | null>(null);

  useEffect(() => {
    const socket = new Socket<ServerToClientEvents, ClientToServerEvents>(
      new Manager(socketUrl, { autoConnect: false }),
      "/"
    );
    socketRef.current = socket;

    socket.on("connect", () => setStatus("online"));
    socket.on("disconnect", () => {
      setStatus("offline");
      setLatency(null);
    });
    socket.on("connect_error", () => setStatus("offline"));
    socket.connect();

    return () => {
      socketRef.current = null;
      socket.disconnect();
    };
  }, []);

  const checkConnection = () => {
    const socket = socketRef.current;
    if (!socket?.connected) {
      setCheckMessage("Máy chủ chưa kết nối. Hãy thử lại sau.");
      return;
    }

    setChecking(true);
    setCheckMessage(null);
    const sentAt = Date.now();

    socket.timeout(4000).emit("connection:ping", { sentAt }, (error, response) => {
      setChecking(false);
      if (error || !response || response.echoedAt !== sentAt) {
        setCheckMessage("Chưa nhận được phản hồi từ máy chủ.");
        return;
      }

      setLatency(Date.now() - sentAt);
      setCheckMessage("Kết nối realtime hoạt động tốt.");
    });
  };

  return { status, latency, checking, checkMessage, checkConnection };
}
