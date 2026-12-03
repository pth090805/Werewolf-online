import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "@werewolf/shared";
import { config } from "../config.js";
import { RoomManager, type RoomClock } from "../game/roomManager.js";

export function attachRealtime(httpServer: HttpServer, clock?: RoomClock) {
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin || config.allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }

        callback(new Error("Origin is not allowed by CORS."));
      }
    }
  });

  const rooms = new RoomManager(io, clock);

  io.on("connection", (socket) => {
    socket.on("connection:ping", (payload, acknowledge) => {
      if (!Number.isFinite(payload?.sentAt) || typeof acknowledge !== "function") {
        return;
      }

      acknowledge({
        receivedAt: Date.now(),
        echoedAt: payload.sentAt
      });
    });

    socket.on("room:create", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(
        rooms.create(
          socket,
          payload?.playerName,
          payload?.capacity,
          payload?.name,
        ),
      );
    });

    socket.on("room:join", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.join(socket, payload?.code, payload?.playerName));
    });

    socket.on("session:resume", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.resume(socket, payload?.code, payload?.token));
    });

    socket.on("room:update-settings", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.updateSettings(socket, payload));
    });

    socket.on("room:leave", (acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.leave(socket));
    });

    socket.on("player:ready", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.setReady(socket, payload?.ready));
    });

    socket.on("chat:send", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.sendChat(socket, payload?.channel, payload?.text));
    });

    socket.on("game:start", (acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.start(socket));
    });

    socket.on("game:night-action", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.nightAction(socket, payload?.targetPlayerId));
    });

    socket.on("game:medium-revive", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.mediumRevive(socket, payload?.targetPlayerId));
    });

    socket.on("game:witch-action", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.witchAction(socket, payload?.save, payload?.poisonTargetPlayerId));
    });

    socket.on("game:cupid-pair", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.cupidAction(socket, payload?.firstPlayerId, payload?.secondPlayerId));
    });

    socket.on("game:hunter-action", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.hunterAction(socket, payload?.targetPlayerId));
    });

    socket.on("game:advance", (acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.advance(socket));
    });

    socket.on("game:vote", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.vote(socket, payload?.targetPlayerId));
    });

    socket.on("game:return-lobby", (acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.returnToLobby(socket));
    });

    socket.on("voice:signal", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.relayVoiceSignal(socket, payload));
    });

    socket.on("voice:state", (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      acknowledge(rooms.updateVoiceState(socket, payload?.microphone, payload?.speaking));
    });

    socket.on("disconnect", () => {
      rooms.disconnect(socket);
    });
  });

  return io;
}
