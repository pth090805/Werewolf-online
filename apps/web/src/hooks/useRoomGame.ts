import { useCallback, useEffect, useRef, useState } from "react";
import { Manager, Socket } from "socket.io-client";
import type {
  ChatChannel,
  ClientToServerEvents,
  CommandResult,
  PersonalStatusEvent,
  RoleCounts,
  RolePreset,
  RoomRules,
  RoomSnapshot,
  ServerToClientEvents
} from "@werewolf/shared";
import { useRoomVoice } from "./useRoomVoice";

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type SessionInfo = { code: string; token: string; playerId: string };
const SESSION_KEY = "werewolf.session.v1";
const socketUrl = import.meta.env.VITE_SOCKET_URL || window.location.origin;

export function useRoomGame() {
  const socketRef = useRef<GameSocket | null>(null);
  const [socketInstance, setSocketInstance] = useState<GameSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [roomReceivedAt, setRoomReceivedAt] = useState<number | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [privateNotice, setPrivateNotice] = useState<string | null>(null);
  const [personalStatus, setPersonalStatus] = useState<PersonalStatusEvent | null>(null);

  const acceptRoom = useCallback((snapshot: RoomSnapshot) => {
    setRoom(snapshot);
    setRoomReceivedAt(performance.now());
  }, []);

  useEffect(() => {
    const socket = new Socket<ServerToClientEvents, ClientToServerEvents>(
      new Manager(socketUrl, { autoConnect: false }),
      "/"
    );
    socketRef.current = socket;
    setSocketInstance(socket);
    socket.on("connect", () => {
      setConnected(true);
      try {
        const saved = sessionStorage.getItem(SESSION_KEY);
        if (!saved) return;
        const session = JSON.parse(saved) as SessionInfo;
        socket.timeout(5000).emit(
          "session:resume",
          { code: session.code, token: session.token },
          (timeoutError, result) => {
            if (timeoutError || !result?.ok || !result.value) {
              sessionStorage.removeItem(SESSION_KEY);
              setRoom(null);
              setRoomReceivedAt(null);
              setPlayerId(null);
              setError(result && !result.ok ? result.error : "Phòng chơi không còn tồn tại. Hãy tạo hoặc tham gia phòng mới.");
              return;
            }
            setPlayerId(result.value.playerId);
            acceptRoom(result.value.room);
          }
        );
      } catch {
        sessionStorage.removeItem(SESSION_KEY);
        setRoom(null);
        setRoomReceivedAt(null);
        setPlayerId(null);
        setError("Không thể khôi phục phiên chơi. Hãy tham gia phòng mới.");
      }
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("room:state", acceptRoom);
    socket.on("game:private", ({ message }) => {
      setPrivateNotice(message);
    });
    socket.on("game:personal-status", (status) => {
      setPersonalStatus(status);
    });
    socket.on("chat:message", (message) => {
      setRoom((current) => {
        if (!current || current.messages.some((item) => item.id === message.id)) return current;
        return { ...current, messages: [...current.messages, message].slice(-100) };
      });
    });
    socket.connect();

    return () => {
      socketRef.current = null;
      setSocketInstance(null);
      socket.disconnect();
    };
  }, [acceptRoom]);

  const request = useCallback(
    <T,>(
      send: (socket: GameSocket, acknowledge: (error: Error | null, result: CommandResult<T>) => void) => void
    ) =>
      new Promise<CommandResult<T>>((resolve) => {
        const socket = socketRef.current;
        if (!socket?.connected) {
          resolve({ ok: false, error: "Chưa kết nối được máy chủ." });
          return;
        }
        send(socket, (timeoutError, result) => {
          if (timeoutError) {
            resolve({ ok: false, error: "Máy chủ chưa phản hồi. Hãy thử lại." });
            return;
          }
          resolve(result);
        });
      }),
    []
  );

  const storeSession = (code: string, token: string, id: string) => {
    const session: SessionInfo = { code, token, playerId: id };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    setPlayerId(id);
  };

  const createRoom = async (payload: { name: string; capacity: number; playerName: string }) => {
    setError(null);
    const result = await request<{ room: RoomSnapshot; token: string; playerId: string }>(
      (socket, acknowledge) =>
        socket.timeout(5000).emit("room:create", payload, (timeoutError, response) => {
          acknowledge(timeoutError, response);
        })
    );
    if (!result.ok || !result.value) {
      if (!result.ok) setError(result.error);
      return false;
    }
    storeSession(result.value.room.code, result.value.token, result.value.playerId);
    acceptRoom(result.value.room);
    return true;
  };

  const joinRoom = async (payload: { code: string; playerName: string }) => {
    setError(null);
    const result = await request<{ room: RoomSnapshot; token: string; playerId: string }>(
      (socket, acknowledge) =>
        socket.timeout(5000).emit("room:join", payload, (timeoutError, response) => {
          acknowledge(timeoutError, response);
        })
    );
    if (!result.ok || !result.value) {
      if (!result.ok) setError(result.error);
      return false;
    }
    storeSession(result.value.room.code, result.value.token, result.value.playerId);
    acceptRoom(result.value.room);
    return true;
  };

  const leaveRoom = async () => {
    await request<void>((socket, acknowledge) =>
      socket.timeout(5000).emit("room:leave", (timeoutError, response) => acknowledge(timeoutError, response))
    );
    sessionStorage.removeItem(SESSION_KEY);
    setRoom(null);
    setRoomReceivedAt(null);
    setPlayerId(null);
    setError(null);
    setPrivateNotice(null);
    setPersonalStatus(null);
  };

  const runCommand = async (
    send: (socket: GameSocket, acknowledge: (error: Error | null, result: CommandResult) => void) => void
  ) => {
    setError(null);
    const result = await request(send);
    if (!result.ok) setError(result.error);
    return result.ok;
  };

  const setReady = (ready: boolean) =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit("player:ready", { ready }, (error, result) => acknowledge(error, result))
    );
  const updateSettings = (payload: {
    capacity: number;
    roleCounts: RoleCounts;
    rolePreset: RolePreset;
    rules: RoomRules;
  }) =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit("room:update-settings", payload, (error, result) => acknowledge(error, result))
    );
  const startGame = () =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit("game:start", (error, result) => acknowledge(error, result))
    );
  const nightAction = (targetPlayerId: string) =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit(
        "game:night-action",
        { targetPlayerId },
        (error, result) => acknowledge(error, result)
      )
    );
  const mediumRevive = (targetPlayerId: string | null) =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit(
        "game:medium-revive",
        { targetPlayerId },
        (error, result) => acknowledge(error, result)
      )
    );
  const witchAction = (save: boolean, poisonTargetPlayerId: string | null) =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit(
        "game:witch-action",
        { save, poisonTargetPlayerId },
        (error, result) => acknowledge(error, result)
      )
    );
  const cupidPair = (firstPlayerId: string, secondPlayerId: string) =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit(
        "game:cupid-pair",
        { firstPlayerId, secondPlayerId },
        (error, result) => acknowledge(error, result)
      )
    );
  const hunterAction = (targetPlayerId: string | null) =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit(
        "game:hunter-action",
        { targetPlayerId },
        (error, result) => acknowledge(error, result)
      )
    );
  const advance = () =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit("game:advance", (error, result) => acknowledge(error, result))
    );
  const vote = (targetPlayerId: string | null) =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit("game:vote", { targetPlayerId }, (error, result) => acknowledge(error, result))
    );
  const sendChat = (text: string, channel: ChatChannel) =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit("chat:send", { text, channel }, (error, result) => acknowledge(error, result))
    );
  const returnToLobby = () =>
    runCommand((socket, acknowledge) =>
      socket.timeout(5000).emit("game:return-lobby", (error, result) => acknowledge(error, result))
    );
  const dismissPrivateNotice = () => setPrivateNotice(null);
  const dismissPersonalStatus = () => setPersonalStatus(null);
  const voice = useRoomVoice(socketInstance, room, playerId, connected);

  return {
    connected,
    room,
    roomReceivedAt,
    playerId,
    error,
    privateNotice,
    personalStatus,
    voice,
    createRoom,
    joinRoom,
    leaveRoom,
    setReady,
    updateSettings,
    startGame,
    nightAction,
    mediumRevive,
    witchAction,
    cupidPair,
    hunterAction,
    advance,
    vote,
    returnToLobby,
    sendChat,
    dismissPrivateNotice,
    dismissPersonalStatus
  };
}
