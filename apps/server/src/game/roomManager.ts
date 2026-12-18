import { randomBytes, randomUUID } from "node:crypto";
import type {
  ChatChannel,
  ChatMessage,
  GameEvent,
  GamePhase,
  PlayerRole,
  RoomSnapshot,
  RoleCounts,
  RolePreset,
  RoomRules,
  VoiceDescription,
  VoiceIceCandidate,
  VoiceMicrophoneState,
  VoiceParticipantState,
  VoiceSignalPayload,
  PersonalStatusCause,
  VoteParticipant,
  VoteResult,
} from "@werewolf/shared";
import { ROLE_DEFINITIONS } from "@werewolf/shared";
import type { Server, Socket } from "socket.io";
import {
  areNightActionsComplete,
  currentWolfVictim,
  determineWinner,
  resolveDeathEffects,
  assignPlayerRoles,
} from "./engine.js";
import {
  DEFAULT_ROOM_RULES,
  defaultRoleCounts,
  isRolePreset,
  rolePresetCounts,
  validateCapacity,
  validateRoleCounts,
} from "./roles.js";
import type {
  DeathContinuation,
  PendingDeath,
  Player,
  ResumablePhase,
  Room,
  WitchAction,
} from "./model.js";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PHASE_DURATION_MS: Partial<Record<GamePhase, number>> = {
  night: 90_000,
  day: 900_000,
  vote: 30_000,
  hunter: 30_000,
};
const WOLF_ACTION_WINDOW_MS = 60_000;
const MEDIUM_REVIVAL_WINDOW_MS = 15_000;
const WITCH_ACTION_EMPTY: WitchAction = { save: false, poisonTargetId: null };
const WOLF_TEAM_ROLES = new Set<PlayerRole>(
  ROLE_DEFINITIONS.filter((role) => role.faction === "wolves").map((role) => role.id)
);

function isWolfTeamRole(role: PlayerRole | null): boolean {
  return role !== null && WOLF_TEAM_ROLES.has(role);
}

export interface RoomClock {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): ReturnType<typeof setTimeout>;
  clearTimeout(timer: ReturnType<typeof setTimeout>): void;
}

const systemClock: RoomClock = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (timer) => clearTimeout(timer),
};

function makeRoomCode(): string {
  const bytes = randomBytes(6);
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

function sameRoleCounts(left: RoleCounts, right: RoleCounts): boolean {
  return (Object.keys(left) as (keyof RoleCounts)[]).every((role) => left[role] === right[role]);
}

function isRoomRules(value: unknown): value is RoomRules {
  if (!value || typeof value !== "object") return false;
  const rules = value as Record<string, unknown>;
  return (
    typeof rules.witchCanUseBothPotions === "boolean" &&
    typeof rules.cupidCanChooseSelf === "boolean" &&
    typeof rules.hunterMaySkipShot === "boolean"
  );
}

function isResumablePhase(phase: GamePhase): phase is ResumablePhase {
  return phase === "night" || phase === "day" || phase === "vote";
}

function makePlayer(socket: Socket, displayName: string, token: string): Player {
  return {
    id: randomUUID(),
    socketId: socket.id,
    token,
    displayName,
    avatar: displayName.trim().charAt(0).toUpperCase() || "?",
    online: true,
    ready: false,
    role: null,
    alive: true,
    witchHealAvailable: false,
    witchPoisonAvailable: false,
    hunterShotUsed: false,
    hunterShotPending: false,
    mediumRevivalUsed: false,
    princeImmunityUsed: false,
    returnedAfterGame: false,
  };
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly playerRooms = new Map<string, string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly wolfActionTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly io: Server, private readonly clock: RoomClock = systemClock) {}

  create(socket: Socket, displayName: unknown, capacity: unknown, roomName: unknown) {
    if (this.findPlayer(socket)) return { ok: false as const, error: "Rời phòng hiện tại trước khi tạo phòng mới." };
    const capacityErrors = validateCapacity(capacity);
    if (capacityErrors.length) return { ok: false as const, error: capacityErrors[0] };
    const roomCapacity = capacity as number;
    if (typeof displayName !== "string" || !this.validDisplayName(displayName)) {
      return { ok: false as const, error: "Tên hiển thị phải có từ 2 đến 24 ký tự." };
    }

    let code = makeRoomCode();
    while (this.rooms.has(code)) code = makeRoomCode();
    const token = randomBytes(24).toString("base64url");
    const player = makePlayer(socket, displayName.trim(), token);
    const room: Room = {
      code,
      name: (typeof roomName === "string" ? roomName.trim().slice(0, 40) : "") || `Phòng ${code}`,
      capacity: roomCapacity,
      hostPlayerId: player.id,
      players: new Map([[player.id, player]]),
      voiceParticipants: new Map(),
      voiceLastUpdatedAt: new Map(),
      phase: "lobby",
      day: 0,
      nightStartedAt: null,
      wolfActionsClosed: false,
      rolePreset: "classic",
      roleCounts: defaultRoleCounts(roomCapacity),
      rules: { ...DEFAULT_ROOM_RULES },
      messages: [],
      events: [],
      dayAnnouncement: null,
      nightActions: new Map(),
      witchActions: new Map(),
      votes: new Map(),
      voteStartedAt: null,
      voteHistory: [],
      wolfTargetPlayerId: null,
      wolfVictimPlayerId: null,
      mediumRevivalOpen: false,
      wolfSkipNextNight: false,
      sickPendingNightAttackIds: new Set(),
      cursedConversionPlayerIds: new Set(),
      lovers: null,
      loversAreDifferentTeams: false,
      deathQueue: [],
      hunterQueue: [],
      activeHunterPlayerId: null,
      deathContinuation: null,
      resumePhase: null,
      resumeRemainingMs: null,
      returnedPlayerIds: new Set(),
      phaseEndsAt: null,
      winner: null,
      timer: null,
    };

    this.rooms.set(code, room);
    this.attachPlayer(socket, room, player);
    return {
      ok: true as const,
      value: { room: this.snapshot(room, player), token, playerId: player.id },
    };
  }

  join(socket: Socket, codeInput: unknown, displayName: unknown) {
    if (this.findPlayer(socket)) return { ok: false as const, error: "Rời phòng hiện tại trước khi tham gia phòng khác." };
    if (typeof codeInput !== "string" || typeof displayName !== "string") {
      return { ok: false as const, error: "Thông tin tham gia phòng không hợp lệ." };
    }
    const code = codeInput.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false as const, error: "Không tìm thấy phòng với mã này." };
    if (room.phase !== "lobby") return { ok: false as const, error: "Ván chơi đã bắt đầu." };
    if (room.players.size >= room.capacity) {
      return { ok: false as const, error: "Phòng đã đủ số người chơi." };
    }
    if (!this.validDisplayName(displayName)) {
      return { ok: false as const, error: "Tên hiển thị phải có từ 2 đến 24 ký tự." };
    }
    if (
      [...room.players.values()].some(
        (player) => player.displayName.toLocaleLowerCase() === displayName.trim().toLocaleLowerCase(),
      )
    ) {
      return { ok: false as const, error: "Tên này đã được sử dụng trong phòng." };
    }

    const token = randomBytes(24).toString("base64url");
    const player = makePlayer(socket, displayName.trim(), token);
    room.players.set(player.id, player);
    this.attachPlayer(socket, room, player);
    this.addEvent(room, `${player.displayName} đã tham gia phòng.`);
    this.broadcastRoom(room);
    return {
      ok: true as const,
      value: { room: this.snapshot(room, player), token, playerId: player.id },
    };
  }

  resume(socket: Socket, codeInput: unknown, token: unknown) {
    if (typeof codeInput !== "string" || typeof token !== "string") {
      return { ok: false as const, error: "Phiên chơi không còn hợp lệ." };
    }
    const code = codeInput.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false as const, error: "Phòng chơi không còn tồn tại." };
    const player = room && [...room.players.values()].find((candidate) => candidate.token === token);
    if (!player) return { ok: false as const, error: "Phiên chơi không còn hợp lệ." };

    if (player.online && player.socketId !== socket.id) {
      const oldSocket = this.io.sockets.sockets.get(player.socketId);
      if (oldSocket) {
        this.playerRooms.delete(oldSocket.id);
        oldSocket.data.roomCode = undefined;
        oldSocket.data.playerId = undefined;
        oldSocket.disconnect(true);
      }
    }
    player.socketId = socket.id;
    player.online = true;
    this.attachPlayer(socket, room, player);
    this.addEvent(room, `${player.displayName} đã kết nối lại.`);
    this.broadcastRoom(room);
    return {
      ok: true as const,
      value: { room: this.snapshot(room, player), playerId: player.id },
    };
  }

  setReady(socket: Socket, ready: unknown) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    if (found.room.phase !== "lobby") return this.failure("Không thể đổi trạng thái sẵn sàng lúc này.");
    if (typeof ready !== "boolean") return this.failure("Trạng thái sẵn sàng không hợp lệ.");
    found.player.ready = ready;
    this.broadcastRoom(found.room);
    return { ok: true as const };
  }

  updateSettings(socket: Socket, input: unknown) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    const { room, player } = found;
    if (room.phase !== "lobby") return this.failure("Chỉ có thể đổi cấu hình trong sảnh chờ.");
    if (player.id !== room.hostPlayerId) return this.failure("Chỉ HOST mới có thể đổi cấu hình.");
    if (!input || typeof input !== "object") {
      return this.failure("Cấu hình phòng không hợp lệ.");
    }
    const settings = input as {
      capacity?: unknown;
      rolePreset?: unknown;
      roleCounts?: unknown;
      rules?: unknown;
    };
    const rawRules = settings.rules;
    if (
      !settings.roleCounts ||
      typeof settings.roleCounts !== "object" ||
      Array.isArray(settings.roleCounts) ||
      !isRoomRules(rawRules) ||
      !isRolePreset(settings.rolePreset)
    ) {
      return this.failure("Cấu hình phòng không hợp lệ.");
    }
    const rolePreset = settings.rolePreset;

    const errors = validateCapacity(settings.capacity);
    if (typeof settings.capacity !== "number") return this.failure(errors[0] ?? "Sức chứa không hợp lệ.");
    if (room.players.size > settings.capacity) errors.push("Số người hiện tại vượt quá sức chứa mới.");
    const rawCounts = settings.roleCounts as Partial<RoleCounts>;
    const roleCounts: RoleCounts = {
      villager: rawCounts.villager === undefined ? 0 : rawCounts.villager,
      wolf: rawCounts.wolf === undefined ? 0 : rawCounts.wolf,
      seer: rawCounts.seer === undefined ? 0 : rawCounts.seer,
      guard: rawCounts.guard === undefined ? 0 : rawCounts.guard,
      witch: rawCounts.witch === undefined ? 0 : rawCounts.witch,
      hunter: rawCounts.hunter === undefined ? 0 : rawCounts.hunter,
      cupid: rawCounts.cupid === undefined ? 0 : rawCounts.cupid,
      cursed: rawCounts.cursed === undefined ? 0 : rawCounts.cursed,
      lycan: rawCounts.lycan === undefined ? 0 : rawCounts.lycan,
      medium: rawCounts.medium === undefined ? 0 : rawCounts.medium,
      sick: rawCounts.sick === undefined ? 0 : rawCounts.sick,
      prince: rawCounts.prince === undefined ? 0 : rawCounts.prince,
    };
    errors.push(...validateRoleCounts(roleCounts, settings.capacity, false));
    if (rolePreset !== "custom") {
      const expectedCounts = rolePresetCounts(settings.capacity, rolePreset);
      if (!sameRoleCounts(roleCounts, expectedCounts)) {
        errors.push("Số lượng vai trò không khớp với bộ vai trò đã chọn.");
      }
    }
    if (errors.length) return this.failure(errors[0]);

    const rules: RoomRules = {
      witchCanUseBothPotions: rawRules.witchCanUseBothPotions,
      cupidCanChooseSelf: rawRules.cupidCanChooseSelf,
      hunterMaySkipShot: rawRules.hunterMaySkipShot,
    };
    const changed =
      room.capacity !== settings.capacity ||
      room.rolePreset !== rolePreset ||
      !sameRoleCounts(room.roleCounts, roleCounts) ||
      room.rules.witchCanUseBothPotions !== rules.witchCanUseBothPotions ||
      room.rules.cupidCanChooseSelf !== rules.cupidCanChooseSelf ||
      room.rules.hunterMaySkipShot !== rules.hunterMaySkipShot;
    if (changed) {
      room.capacity = settings.capacity;
      room.rolePreset = rolePreset;
      room.roleCounts = roleCounts;
      room.rules = rules;
      for (const member of room.players.values()) member.ready = false;
      this.addEvent(room, "HOST đã cập nhật cấu hình phòng.");
      this.broadcastRoom(room);
    }
    return { ok: true as const };
  }

  start(socket: Socket) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    const { room, player } = found;
    if (player.id !== room.hostPlayerId) return this.failure("Chỉ HOST mới có thể bắt đầu.");
    if (room.phase !== "lobby") return this.failure("Ván chơi đã bắt đầu.");
    if (room.players.size !== room.capacity) {
      return this.failure(`Cần đủ chính xác ${room.capacity} người chơi để bắt đầu.`);
    }
    if ([...room.players.values()].some((member) => !member.online || !member.ready)) {
      return this.failure("Tất cả người chơi phải đang trực tuyến và sẵn sàng.");
    }
    const roleErrors = validateRoleCounts(room.roleCounts, room.capacity, true);
    if (roleErrors.length) return this.failure(roleErrors[0]);

    assignPlayerRoles([...room.players.values()], room.roleCounts);
    for (const member of room.players.values()) member.lastProtectedPlayerId = undefined;
    room.day = 0;
    room.phase = "night";
    room.nightStartedAt = this.clock.now();
    room.wolfActionsClosed = false;
    room.winner = null;
    room.nightActions.clear();
    room.witchActions.clear();
    room.votes.clear();
    room.voteStartedAt = null;
    room.voteHistory = [];
    room.wolfTargetPlayerId = null;
    room.wolfVictimPlayerId = null;
    room.mediumRevivalOpen = false;
    room.wolfSkipNextNight = false;
    room.sickPendingNightAttackIds.clear();
    room.lovers = null;
    room.loversAreDifferentTeams = false;
    room.deathQueue = [];
    room.hunterQueue = [];
    room.activeHunterPlayerId = null;
    room.deathContinuation = null;
    room.resumePhase = null;
    room.returnedPlayerIds.clear();
    room.events = [];
    for (const member of room.players.values()) {
      member.returnedAfterGame = false;
    }
    this.addEvent(room, "Đêm đầu tiên bắt đầu.");
    this.schedule(room, PHASE_DURATION_MS.night!, () => this.resolveNight(room));
    this.scheduleWolfActionClose(room);
    this.broadcastRoom(room);
    return { ok: true as const };
  }

  nightAction(socket: Socket, targetPlayerId: unknown) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    const { room, player } = found;
    if (room.phase !== "night") return this.failure("Hiện không phải ban đêm.");
    if (room.mediumRevivalOpen) return this.failure("Lượt hành động ban đêm đã kết thúc.");
    if (!player.alive) return this.failure("Người đã chết không thể dùng kỹ năng.");
    if (!["wolf", "seer", "guard"].includes(player.role ?? "")) {
      return this.failure("Vai trò của bạn không có hành động này.");
    }
    if (player.role === "wolf" && room.wolfSkipNextNight) {
      return this.failure("Ma Sói mất lượt cắn trong đêm này.");
    }
    if (player.role === "wolf" && this.wolfActionWindowExpired(room)) {
      this.closeWolfActions(room);
      return this.failure("Thời gian hành động của Ma Sói đã kết thúc.");
    }
    if (room.nightActions.has(player.id) && player.role !== "wolf") {
      return this.failure("Bạn đã chọn hành động trong đêm này.");
    }
    if (typeof targetPlayerId !== "string") return this.failure("Mục tiêu không hợp lệ.");

    const target = room.players.get(targetPlayerId);
    if (!target?.alive || (target.id === player.id && player.role !== "guard")) {
      return this.failure("Mục tiêu không hợp lệ.");
    }
    if (isWolfTeamRole(player.role) && isWolfTeamRole(target.role)) {
      return this.failure("Ma sói không thể chọn một người thuộc phe Sói.");
    }
    if (player.role === "guard" && player.lastProtectedPlayerId === target.id) {
      return this.failure("Bảo vệ không thể chọn cùng một người trong hai đêm liên tiếp.");
    }

    room.nightActions.set(player.id, target.id);
    if (player.role === "guard") player.lastProtectedPlayerId = target.id;
    if (player.role === "wolf") {
      room.wolfTargetPlayerId = currentWolfVictim(room);
      if (this.allLivingWolvesActed(room)) {
        room.wolfVictimPlayerId = room.wolfTargetPlayerId;
      }
    }
    if (player.role === "seer") {
      const result = target.role === "wolf" || target.role === "lycan"
        ? "thuộc phe Sói"
        : "không thuộc phe Sói";
      this.io.to(player.socketId).emit("game:private", {
        message: `${target.displayName} ${result}.`,
      });
    }
    this.broadcastRoom(room);
    if (areNightActionsComplete(room)) this.resolveNight(room);
    return { ok: true as const };
  }

  mediumRevive(socket: Socket, targetPlayerId: unknown) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    const { room, player } = found;
    if (!player.alive || player.role !== "medium") {
      return this.failure("Chỉ Thầy đồng còn sống mới có thể hồi sinh.");
    }
    if (player.mediumRevivalUsed) return this.failure("Bạn đã sử dụng kỹ năng hồi sinh trong ván này.");
    if (room.phase !== "night" || !room.mediumRevivalOpen) {
      return this.failure("Hiện chưa đến lượt hồi sinh của Thầy đồng.");
    }

    if (targetPlayerId === null) {
      room.mediumRevivalOpen = false;
      this.clearTimer(room.code);
      this.completeNight(room);
      return { ok: true as const };
    }
    if (typeof targetPlayerId !== "string") return this.failure("Người chơi cần hồi sinh không hợp lệ.");
    const target = room.players.get(targetPlayerId);
    if (!target || target.alive) return this.failure("Chỉ có thể hồi sinh người chơi đã chết.");

    target.alive = true;
    player.mediumRevivalUsed = true;
    room.mediumRevivalOpen = false;
    this.clearTimer(room.code);
    this.addEvent(room, `${target.displayName} đã được hồi sinh.`);
    this.emitPersonalStatus(room, target, "revival", null);
    this.completeNight(room);
    return { ok: true as const };
  }

  witchAction(socket: Socket, save: unknown, poisonTargetId: unknown) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    const { room, player } = found;
    if (room.phase !== "night") return this.failure("Hiện không phải ban đêm.");
    if (room.mediumRevivalOpen) return this.failure("Lượt hành động ban đêm đã kết thúc.");
    if (!player.alive || player.role !== "witch") {
      return this.failure("Chỉ Phù thủy còn sống mới có thể dùng thuốc.");
    }
    if (room.witchActions.has(player.id)) return this.failure("Bạn đã chọn hành động trong đêm này.");
    if (typeof save !== "boolean" || (poisonTargetId !== null && typeof poisonTargetId !== "string")) {
      return this.failure("Lựa chọn thuốc không hợp lệ.");
    }
    const poisonId = poisonTargetId as string | null;
    if (save && (!player.witchHealAvailable || !room.wolfVictimPlayerId)) {
      return this.failure("Bình cứu không khả dụng hoặc chưa có mục tiêu bị Sói chọn.");
    }
    if (poisonId && !player.witchPoisonAvailable) {
      return this.failure("Bình độc đã được sử dụng.");
    }
    if (save && poisonId && !room.rules.witchCanUseBothPotions) {
      return this.failure("Luật phòng không cho dùng cả hai bình trong cùng một đêm.");
    }
    if (poisonId) {
      const target = room.players.get(poisonId);
      if (!target?.alive || target.id === player.id) return this.failure("Mục tiêu dùng độc không hợp lệ.");
    }

    room.witchActions.set(player.id, { save, poisonTargetId: poisonId });
    this.broadcastRoom(room);
    if (areNightActionsComplete(room)) this.resolveNight(room);
    return { ok: true as const };
  }

  cupidAction(socket: Socket, firstPlayerId: unknown, secondPlayerId: unknown) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    const { room, player } = found;
    if (room.mediumRevivalOpen) return this.failure("Lượt hành động ban đêm đã kết thúc.");
    if (room.phase !== "night" || room.day !== 0) {
      return this.failure("Cupid chỉ có thể ghép đôi trong đêm đầu tiên.");
    }
    if (!player.alive || player.role !== "cupid" || room.lovers) {
      return this.failure("Bạn không thể thực hiện hành động Cupid lúc này.");
    }
    if (typeof firstPlayerId !== "string" || typeof secondPlayerId !== "string") {
      return this.failure("Hãy chọn hai người khác nhau.");
    }
    if (firstPlayerId === secondPlayerId) return this.failure("Hãy chọn hai người khác nhau.");
    const first = room.players.get(firstPlayerId);
    const second = room.players.get(secondPlayerId);
    if (!first?.alive || !second?.alive) return this.failure("Cả hai người được chọn phải còn sống.");
    if (!room.rules.cupidCanChooseSelf && (first.id === player.id || second.id === player.id)) {
      return this.failure("Luật phòng không cho Cupid tự ghép đôi với mình.");
    }

    room.lovers = [first.id, second.id];
    room.loversAreDifferentTeams = (first.role === "wolf") !== (second.role === "wolf");
    this.io.to(first.socketId).emit("game:private", {
      message: `Cupid đã ghép bạn với ${second.displayName}.`,
    });
    this.io.to(second.socketId).emit("game:private", {
      message: `Cupid đã ghép bạn với ${first.displayName}.`,
    });
    this.addEvent(room, "Cupid đã hoàn thành việc ghép đôi.");
    this.broadcastRoom(room);
    if (areNightActionsComplete(room)) this.resolveNight(room);
    return { ok: true as const };
  }

  hunterAction(socket: Socket, targetPlayerId: unknown) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    const { room, player } = found;
    if (room.phase !== "hunter" || room.activeHunterPlayerId !== player.id) {
      return this.failure("Bạn hiện không có lượt bắn.");
    }
    if (targetPlayerId !== null && typeof targetPlayerId !== "string") {
      return this.failure("Mục tiêu bắn không hợp lệ.");
    }
    const targetId = targetPlayerId as string | null;
    if (targetId === null && !room.rules.hunterMaySkipShot) {
      return this.failure("Luật phòng yêu cầu Thợ săn phải chọn mục tiêu.");
    }
    if (targetId !== null) {
      const target = room.players.get(targetId);
      if (!target?.alive || target.id === player.id) return this.failure("Mục tiêu bắn không hợp lệ.");
    }
    this.finishHunterAction(room, player, targetId, false);
    return { ok: true as const };
  }

  vote(socket: Socket, targetPlayerId: unknown) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    const { room, player } = found;
    if (room.phase !== "vote") return this.failure("Hiện không trong thời gian biểu quyết.");
    if (room.phaseEndsAt === null || this.clock.now() >= room.phaseEndsAt) {
      this.resolveVote(room);
      return this.failure("Thời gian biểu quyết đã kết thúc.");
    }
    if (!player.alive) return this.failure("Người đã chết không thể bỏ phiếu.");
    if (targetPlayerId !== null && typeof targetPlayerId !== "string") {
      return this.failure("Lá phiếu không hợp lệ.");
    }
    const targetId = targetPlayerId as string | null;
    if (targetId !== null) {
      const target = room.players.get(targetId);
      if (!target?.alive || target.id === player.id) return this.failure("Lá phiếu không hợp lệ.");
    }
    room.votes.set(player.id, targetId);
    this.broadcastRoom(room);
    if ([...room.players.values()].filter((member) => member.alive).every((member) => room.votes.has(member.id))) {
      this.resolveVote(room);
    }
    return { ok: true as const };
  }

  updateVoiceState(socket: Socket, microphoneInput: unknown, speakingInput: unknown) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    if (
      !["off", "on", "blocked", "error"].includes(microphoneInput as string) ||
      typeof speakingInput !== "boolean"
    ) {
      return this.failure("Trạng thái micro không hợp lệ.");
    }

    const { room, player } = found;
    const microphone = microphoneInput as VoiceMicrophoneState;
    const speaking = microphone === "on" && speakingInput;
    const current = room.voiceParticipants.get(player.id);
    if (current?.microphone === microphone && current.speaking === speaking) return { ok: true as const };

    const now = this.clock.now();
    const previousUpdateAt = room.voiceLastUpdatedAt.get(player.id);
    if (previousUpdateAt !== undefined && now - previousUpdateAt < 60) {
      return this.failure("Hãy đợi trước khi cập nhật trạng thái voice tiếp theo.");
    }
    const state: VoiceParticipantState = { playerId: player.id, microphone, speaking };
    room.voiceParticipants.set(player.id, state);
    room.voiceLastUpdatedAt.set(player.id, now);
    this.io.to(room.code).emit("voice:state", state);
    return { ok: true as const };
  }

  relayVoiceSignal(socket: Socket, payload: unknown) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    if (!payload || typeof payload !== "object") return this.failure("Dữ liệu kết nối voice không hợp lệ.");

    const value = payload as Record<string, unknown>;
    if (typeof value.targetPlayerId !== "string" || value.targetPlayerId === found.player.id) {
      return this.failure("Người nhận voice không hợp lệ.");
    }
    const target = found.room.players.get(value.targetPlayerId);
    if (!target?.online) return this.failure("Người chơi không còn kết nối trong phòng.");

    const hasDescription = value.description !== undefined;
    const hasCandidate = value.candidate !== undefined;
    if (hasDescription === hasCandidate) return this.failure("Tín hiệu voice không hợp lệ.");

    let signal: VoiceSignalPayload;
    if (hasDescription) {
      const description = value.description as Record<string, unknown> | null;
      if (
        !description ||
        (description.type !== "offer" && description.type !== "answer") ||
        typeof description.sdp !== "string" ||
        description.sdp.length === 0 ||
        description.sdp.length > 16_000
      ) {
        return this.failure("Mô tả kết nối voice không hợp lệ.");
      }
      signal = {
        targetPlayerId: target.id,
        description: { type: description.type, sdp: description.sdp } as VoiceDescription,
      };
    } else {
      const candidate = value.candidate as Record<string, unknown> | null;
      if (
        !candidate ||
        typeof candidate.candidate !== "string" ||
        candidate.candidate.length > 2_048 ||
        (candidate.sdpMid !== undefined &&
          candidate.sdpMid !== null &&
          (typeof candidate.sdpMid !== "string" || candidate.sdpMid.length > 256)) ||
        (candidate.sdpMLineIndex !== undefined &&
          candidate.sdpMLineIndex !== null &&
          (!Number.isInteger(candidate.sdpMLineIndex) || (candidate.sdpMLineIndex as number) < 0)) ||
        (candidate.usernameFragment !== undefined &&
          candidate.usernameFragment !== null &&
          (typeof candidate.usernameFragment !== "string" || candidate.usernameFragment.length > 256))
      ) {
        return this.failure("Ứng viên kết nối voice không hợp lệ.");
      }
      signal = {
        targetPlayerId: target.id,
        candidate: {
          candidate: candidate.candidate,
          ...(candidate.sdpMid === undefined ? {} : { sdpMid: candidate.sdpMid as string | null }),
          ...(candidate.sdpMLineIndex === undefined
            ? {}
            : { sdpMLineIndex: candidate.sdpMLineIndex as number | null }),
          ...(candidate.usernameFragment === undefined
            ? {}
            : { usernameFragment: candidate.usernameFragment as string | null }),
        } as VoiceIceCandidate,
      };
    }

    const targetSocket = this.io.sockets.sockets.get(target.socketId);
    if (!targetSocket?.connected) return this.failure("Người chơi không còn kết nối voice.");
    targetSocket.emit("voice:signal", {
      ...signal,
      fromPlayerId: found.player.id,
    });
    return { ok: true as const };
  }

  sendChat(socket: Socket, channel: unknown, text: unknown) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    const { room, player } = found;
    if (!["lobby", "public", "wolves", "dead", "spirits"].includes(channel as string) || typeof text !== "string") {
      return this.failure("Tin nhắn không hợp lệ.");
    }
    const chatChannel = channel as ChatChannel;
    const content = text.trim().slice(0, 500);
    if (!content) return this.failure("Tin nhắn không được để trống.");
    if (!this.canChat(room, player, chatChannel)) return this.failure("Bạn không thể gửi tin nhắn ở kênh này.");

    const message: ChatMessage = {
      id: randomUUID(),
      playerId: player.id,
      name: player.displayName,
      avatar: player.avatar,
      channel: chatChannel,
      text: content,
      sentAt: Date.now(),
    };
    room.messages.push(message);
    if (room.messages.length > 200) room.messages.splice(0, room.messages.length - 200);
    for (const recipient of room.players.values()) {
      if (!recipient.online || !this.canSeeMessage(room, recipient, message)) continue;
      this.io.sockets.sockets.get(recipient.socketId)?.emit("chat:message", message);
    }
    this.broadcastRoom(room);
    return { ok: true as const };
  }

  advance(socket: Socket) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    const { room, player } = found;
    if (player.id !== room.hostPlayerId) return this.failure("Chỉ HOST mới có thể chuyển giai đoạn.");
    if (room.phase === "day") {
      this.beginVote(room);
      return { ok: true as const };
    }
    if (room.phase === "vote") {
      this.resolveVote(room);
      return { ok: true as const };
    }
    return this.failure("Không thể chuyển giai đoạn lúc này.");
  }

  returnToLobby(socket: Socket) {
    const found = this.findPlayer(socket);
    if (!found) return this.failure("Bạn chưa ở trong phòng.");
    const { room, player } = found;
    if (room.phase !== "ended") return this.failure("Chỉ có thể quay lại sảnh sau khi ván kết thúc.");
    if (player.returnedAfterGame) return { ok: true as const };

    player.returnedAfterGame = true;
    room.returnedPlayerIds.add(player.id);
    this.addEvent(room, `${player.displayName} đã sẵn sàng chơi lại.`);
    if (room.returnedPlayerIds.size === room.players.size) {
      this.resetToLobby(room);
    } else {
      this.broadcastRoom(room);
    }
    return { ok: true as const };
  }

  leave(socket: Socket) {
    const found = this.findPlayer(socket);
    if (!found) return { ok: true as const };
    const { room, player } = found;
    this.clearVoiceState(room, player.id);
    socket.leave(room.code);
    this.playerRooms.delete(socket.id);
    socket.data.roomCode = undefined;
    socket.data.playerId = undefined;

    if (room.phase === "ended" || room.phase === "lobby") {
      room.players.delete(player.id);
      room.voiceParticipants.delete(player.id);
      room.voiceLastUpdatedAt.delete(player.id);
      room.returnedPlayerIds.delete(player.id);
      this.transferHostIfNeeded(room);
      if (room.players.size === 0) {
        this.deleteRoom(room);
      } else if (room.phase === "ended" && room.returnedPlayerIds.size === room.players.size) {
        this.resetToLobby(room);
      } else {
        this.broadcastRoom(room);
      }
      return { ok: true as const };
    }

    player.online = false;
    this.transferHostIfNeeded(room);
    if (room.phase === "hunter" && room.activeHunterPlayerId === player.id) {
      this.finishHunterAction(room, player, null, true);
      return { ok: true as const };
    }
    if (room.phase === "hunter") {
      this.resolveDeathDuringHunter(room, player, "left the game");
      return { ok: true as const };
    }
    const previousPhase = room.phase;
    if (!isResumablePhase(previousPhase)) return this.failure("Không thể rời phòng ở giai đoạn này.");
    const remaining = this.remainingPhaseTime(room);
    this.beginDeathResolution(
      room,
      [{ playerId: player.id, cause: "left the game" }],
      "resume-phase",
      previousPhase,
      remaining,
    );
    return { ok: true as const };
  }

  disconnect(socket: Socket) {
    const found = this.findPlayer(socket);
    if (!found) return;
    const { room, player } = found;
    this.clearVoiceState(room, player.id);
    player.online = false;
    this.playerRooms.delete(socket.id);
    socket.data.roomCode = undefined;
    socket.data.playerId = undefined;
    this.transferHostIfNeeded(room);
    this.broadcastRoom(room);
  }

  private resolveNight(room: Room) {
    if (room.phase !== "night") return;
    this.clearTimer(room.code);
    const victimId = room.wolfSkipNextNight ? null : (room.wolfVictimPlayerId ?? currentWolfVictim(room));
    const guardTargetId =
      [...room.nightActions.entries()].find(([playerId]) => room.players.get(playerId)?.role === "guard")?.[1] ??
      null;
    const witch = this.findLivingRole(room, "witch");
    const witchAction = witch ? room.witchActions.get(witch.id) ?? WITCH_ACTION_EMPTY : WITCH_ACTION_EMPTY;
    const poisonTarget = witchAction.poisonTargetId ? room.players.get(witchAction.poisonTargetId) : null;
    const victim = victimId ? room.players.get(victimId) : null;
    const wolfAttackStopped =
      !!victim &&
      (victim.id === guardTargetId || (witchAction.save && !!witch && witch.witchHealAvailable));
    const deaths: PendingDeath[] = [];

    if (witch && witchAction.save && victim && witch.witchHealAvailable) {
      witch.witchHealAvailable = false;
    }
    if (witch && poisonTarget && poisonTarget.alive && witch.witchPoisonAvailable) {
      witch.witchPoisonAvailable = false;
    }

    if (victim?.alive && !wolfAttackStopped) {
      if (victim.role === "cursed") {
        if (poisonTarget?.id !== victim.id) {
          victim.role = "wolf";
          room.cursedConversionPlayerIds.add(victim.id);
          this.io.to(victim.socketId).emit("game:private", {
            message: "Lời nguyền của bạn đã thức tỉnh: bạn thuộc phe Sói.",
          });
        }
      } else {
        deaths.push({ playerId: victim.id, cause: "night attack" });
        if (victim.role === "sick" && poisonTarget?.id !== victim.id) {
          room.sickPendingNightAttackIds.add(victim.id);
        }
      }
    }
    if (poisonTarget?.alive && !deaths.some((death) => death.playerId === poisonTarget.id)) {
      deaths.push({ playerId: poisonTarget.id, cause: "witch poison" });
    }

    room.nightActions.clear();
    room.witchActions.clear();
    room.wolfVictimPlayerId = null;
    room.wolfSkipNextNight = false;
    this.beginDeathResolution(room, deaths, "finish-night");
  }

  private resolveVote(room: Room) {
    if (room.phase !== "vote") return;
    this.clearTimer(room.code);
    const counts = new Map<string, number>();
    for (const [voterId, targetId] of room.votes) {
      if (!room.players.get(voterId)?.alive || !targetId || !room.players.get(targetId)?.alive) continue;
      counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
    }
    const eligibleVoters = [...room.players.values()].filter((player) => player.alive);
    const eligibleVoterCount = eligibleVoters.length;
    const requiredVotes = Math.floor(eligibleVoterCount / 2) + 1;
    const highest = Math.max(0, ...counts.values());
    const leaders = [...counts.entries()].filter(([, count]) => count === highest);
    const hasMajority = highest >= requiredVotes;
    let eliminatedId = hasMajority && leaders.length === 1 ? leaders[0][0] : null;
    let princeImmunityUsedPlayerId: string | null = null;
    if (eliminatedId) {
      const eliminated = room.players.get(eliminatedId);
      if (eliminated?.alive && eliminated.role === "prince" && !eliminated.princeImmunityUsed) {
        eliminated.princeImmunityUsed = true;
        princeImmunityUsedPlayerId = eliminated.id;
        eliminatedId = null;
        this.addEvent(room, `${eliminated.displayName} đã công khai thân phận Hoàng tử và miễn nhiễm lần treo cổ đầu tiên.`);
        this.broadcastRoom(room);
      }
    }
    const participant = ({ id, displayName, avatar }: Player): VoteParticipant => ({
      playerId: id,
      name: displayName,
      avatar
    });
    const totals = eligibleVoters
      .map((player) => ({
        ...participant(player),
        votes: counts.get(player.id) ?? 0
      }))
      .sort((left, right) => right.votes - left.votes);
    const noVotes = eligibleVoters.filter((player) => !room.votes.has(player.id)).map(participant);
    const abstained = eligibleVoters
      .filter((player) => room.votes.has(player.id) && room.votes.get(player.id) === null)
      .map(participant);
    const result: VoteResult = {
      day: room.day,
      startedAt: room.voteStartedAt ?? this.clock.now(),
      resolvedAt: this.clock.now(),
      totals,
      noVotes,
      abstained,
      highestVotes: highest,
      eligibleVoterCount,
      requiredVotes,
      tied: highest > 0 && leaders.length > 1,
      eliminatedPlayerId: eliminatedId,
      ...(princeImmunityUsedPlayerId ? { princeImmunityUsedPlayerId } : {})
    };
    room.voteHistory.push(result);
    if (room.voteHistory.length > 50) room.voteHistory.splice(0, room.voteHistory.length - 50);
    room.voteStartedAt = null;
    room.votes.clear();
    if (eliminatedId) {
      const eliminated = room.players.get(eliminatedId);
      if (eliminated) this.addEvent(room, `${eliminated.displayName} đã bị loại.`);
      this.beginDeathResolution(room, [{ playerId: eliminatedId, cause: "vote" }], "begin-night");
    } else if (princeImmunityUsedPlayerId) {
      this.addEvent(room, "Hoàng tử đã dùng kỹ năng miễn nhiễm treo cổ.");
      this.beginDeathResolution(room, [], "begin-night");
    } else {
      this.addEvent(room, "Cuộc biểu quyết hòa hoặc không có phiếu hợp lệ.");
      this.beginDeathResolution(room, [], "begin-night");
    }
  }

  private beginVote(room: Room) {
    if (room.phase !== "day") return;
    this.clearTimer(room.code);
    room.phase = "vote";
    room.dayAnnouncement = null;
    room.votes.clear();
    room.voteStartedAt = this.clock.now();
    this.addEvent(room, "Thời gian biểu quyết bắt đầu.");
    this.schedule(room, PHASE_DURATION_MS.vote!, () => this.resolveVote(room));
    this.broadcastRoom(room);
  }

  private beginDeathResolution(
    room: Room,
    deaths: PendingDeath[],
    continuation: DeathContinuation,
    resumePhase: ResumablePhase | null = null,
    resumeRemainingMs: number | null = null,
  ) {
    room.deathQueue.push(...deaths);
    room.deathContinuation = continuation;
    room.resumePhase = resumePhase;
    room.resumeRemainingMs = resumeRemainingMs;
    this.drainDeathQueue(room);
  }

  private resolveDeathDuringHunter(room: Room, player: Player, cause: string) {
    const result = resolveDeathEffects(room, [{ playerId: player.id, cause }]);
    for (const { player: deadPlayer } of result.deaths) {
      this.addEvent(room, `${deadPlayer.displayName} đã chết.`);
      this.emitPersonalStatus(room, deadPlayer, "death", this.personalDeathCause(cause));
    }
    room.hunterQueue.push(...result.hunters.map((hunter) => hunter.id));
    if (!room.activeHunterPlayerId && room.hunterQueue.length) {
      this.launchNextHunter(room);
    } else {
      this.broadcastRoom(room);
    }
  }

  private drainDeathQueue(room: Room) {
    const result = resolveDeathEffects(room, room.deathQueue.splice(0));
    for (const { player, cause } of result.deaths) {
      this.addEvent(room, `${player.displayName} đã chết.`);
      this.emitPersonalStatus(room, player, "death", this.personalDeathCause(cause));
    }
    room.hunterQueue.push(...result.hunters.map((hunter) => hunter.id));
    if (room.hunterQueue.length) {
      this.launchNextHunter(room);
      return;
    }
    this.finishDeathResolution(room);
  }

  private launchNextHunter(room: Room) {
    while (room.hunterQueue.length) {
      const hunter = room.players.get(room.hunterQueue.shift()!);
      if (!hunter || !hunter.hunterShotPending || hunter.hunterShotUsed) continue;
      room.activeHunterPlayerId = hunter.id;
      room.phase = "hunter";
      this.addEvent(room, "Một hành động đặc biệt đang chờ được xử lý.");
      this.schedule(room, PHASE_DURATION_MS.hunter!, () => {
        if (room.activeHunterPlayerId === hunter.id) this.finishHunterAction(room, hunter, null, true);
      });
      this.broadcastRoom(room);
      return;
    }
    this.finishDeathResolution(room);
  }

  private finishHunterAction(
    room: Room,
    hunter: Player,
    targetPlayerId: string | null,
    timedOut: boolean,
  ) {
    if (room.activeHunterPlayerId !== hunter.id) return;
    this.clearTimer(room.code);
    room.activeHunterPlayerId = null;
    hunter.hunterShotPending = false;
    hunter.hunterShotUsed = true;
    if (targetPlayerId) {
      room.deathQueue.push({ playerId: targetPlayerId, cause: "hunter shot" });
    }
    if (timedOut) this.addEvent(room, "Thời gian hành động đặc biệt đã hết.");
    this.broadcastRoom(room);
    this.drainDeathQueue(room);
  }

  private finishDeathResolution(room: Room) {
    const continuation = room.deathContinuation;
    const resumePhase = room.resumePhase;
    const resumeRemainingMs = room.resumeRemainingMs;
    room.deathContinuation = null;
    room.resumePhase = null;
    room.resumeRemainingMs = null;

    if (continuation === "finish-night") {
      const medium = this.findLivingRole(room, "medium");
      const hasDeadPlayers = [...room.players.values()].some((player) => !player.alive);
      if (medium && !medium.mediumRevivalUsed && hasDeadPlayers) {
        room.phase = "night";
        room.mediumRevivalOpen = true;
        room.wolfTargetPlayerId = null;
        room.wolfVictimPlayerId = null;
        this.schedule(room, MEDIUM_REVIVAL_WINDOW_MS, () => {
          if (!room.mediumRevivalOpen) return;
          room.mediumRevivalOpen = false;
          this.completeNight(room);
        });
        this.broadcastRoom(room);
        return;
      }
      this.completeNight(room);
      return;
    }

    const winner = determineWinner(room);
    if (winner) {
      this.endGame(room, winner);
      return;
    }

    if (continuation === "begin-night") {
      this.beginNight(room);
      return;
    }
    if (continuation === "resume-phase" && resumePhase) {
      room.phase = resumePhase;
      this.resumePhaseTimer(room, resumePhase, resumeRemainingMs);
      this.broadcastRoom(room);
    }
  }

  private completeNight(room: Room) {
    room.mediumRevivalOpen = false;
    for (const playerId of room.sickPendingNightAttackIds) {
      const player = room.players.get(playerId);
      if (player && !player.alive) room.wolfSkipNextNight = true;
    }
    room.sickPendingNightAttackIds.clear();
    const winner = determineWinner(room);
    if (winner) {
      this.endGame(room, winner);
      return;
    }
    room.phase = "day";
    room.day += 1;
    room.wolfTargetPlayerId = null;
    room.wolfVictimPlayerId = null;
    const convertedPlayers = [...room.cursedConversionPlayerIds]
      .map((playerId) => room.players.get(playerId))
      .filter((player): player is Player => !!player);
    if (convertedPlayers.length) {
      room.dayAnnouncement = "Đêm qua, một kẻ bị nguyền đã hóa thành Ma Sói.";
      this.addEvent(room, room.dayAnnouncement);
      room.cursedConversionPlayerIds.clear();
    }
    this.addEvent(room, `Ngày ${room.day} bắt đầu.`);
    this.schedule(room, PHASE_DURATION_MS.day!, () => this.beginVote(room));
    this.broadcastRoom(room);
  }

  private resumePhaseTimer(room: Room, phase: GamePhase, remainingMs: number | null) {
    if (phase === "ended" || phase === "lobby" || phase === "hunter") return;
    const duration = Math.max(1_000, remainingMs ?? PHASE_DURATION_MS[phase] ?? 60_000);
    if (phase === "night") {
      this.schedule(room, duration, () => this.resolveNight(room));
    } else if (phase === "day") {
      this.schedule(room, duration, () => this.beginVote(room));
    } else if (phase === "vote") {
      this.schedule(room, duration, () => this.resolveVote(room));
    }
  }

  private beginNight(room: Room) {
    room.phase = "night";
    room.nightStartedAt = this.clock.now();
    room.wolfActionsClosed = false;
    room.mediumRevivalOpen = false;
    room.messages = room.messages.filter((message) => message.channel !== "spirits");
    room.nightActions.clear();
    room.witchActions.clear();
    room.votes.clear();
    room.voteStartedAt = null;
    room.wolfTargetPlayerId = null;
    room.wolfVictimPlayerId = null;
    this.addEvent(room, `Đêm ${room.day} bắt đầu.`);
    this.schedule(room, PHASE_DURATION_MS.night!, () => this.resolveNight(room));
    this.scheduleWolfActionClose(room);
    this.broadcastRoom(room);
  }

  private scheduleWolfActionClose(room: Room) {
    this.clearWolfActionTimer(room.code);
    const timer = this.clock.setTimeout(() => {
      if (room.phase === "night" && !room.wolfActionsClosed) this.closeWolfActions(room);
    }, WOLF_ACTION_WINDOW_MS);
    timer.unref?.();
    this.wolfActionTimers.set(room.code, timer);
  }

  private wolfActionWindowExpired(room: Room) {
    return room.nightStartedAt !== null
      && this.clock.now() >= room.nightStartedAt + WOLF_ACTION_WINDOW_MS;
  }

  private closeWolfActions(room: Room) {
    if (room.phase !== "night" || room.wolfActionsClosed) return;
    room.wolfActionsClosed = true;
    room.wolfVictimPlayerId = room.wolfSkipNextNight ? null : currentWolfVictim(room);
    room.wolfTargetPlayerId = room.wolfVictimPlayerId;
    this.clearWolfActionTimer(room.code);
    this.broadcastRoom(room);
    if (areNightActionsComplete(room)) this.resolveNight(room);
  }

  private clearWolfActionTimer(code: string) {
    const timer = this.wolfActionTimers.get(code);
    if (timer) this.clock.clearTimeout(timer);
    this.wolfActionTimers.delete(code);
  }

  private endGame(room: Room, winner: "village" | "wolves" | "lovers") {
    this.clearTimer(room.code);
    room.phase = "ended";
    room.mediumRevivalOpen = false;
    room.winner = winner;
    room.phaseEndsAt = null;
    room.wolfTargetPlayerId = null;
    room.wolfVictimPlayerId = null;
    room.activeHunterPlayerId = null;
    room.returnedPlayerIds.clear();
    for (const player of room.players.values()) player.returnedAfterGame = false;
    const label = winner === "village" ? "Dân làng" : winner === "wolves" ? "Ma sói" : "Cặp đôi";
    this.addEvent(room, `Phe ${label} đã chiến thắng.`);
    this.broadcastRoom(room);
  }

  private resetToLobby(room: Room) {
    this.clearTimer(room.code);
    room.phase = "lobby";
    room.day = 0;
    room.phaseEndsAt = null;
    room.winner = null;
    room.nightActions.clear();
    room.witchActions.clear();
    room.votes.clear();
    room.wolfTargetPlayerId = null;
    room.wolfVictimPlayerId = null;
    room.mediumRevivalOpen = false;
    room.wolfSkipNextNight = false;
    room.sickPendingNightAttackIds.clear();
    room.cursedConversionPlayerIds.clear();
    room.lovers = null;
    room.loversAreDifferentTeams = false;
    room.deathQueue = [];
    room.hunterQueue = [];
    room.activeHunterPlayerId = null;
    room.deathContinuation = null;
    room.resumePhase = null;
    room.resumeRemainingMs = null;
    room.returnedPlayerIds.clear();
    room.events = [];
    room.messages = room.messages.filter((message) => message.channel === "lobby");
    for (const player of room.players.values()) {
      player.role = null;
      player.alive = true;
      player.ready = false;
      player.witchHealAvailable = false;
      player.witchPoisonAvailable = false;
      player.hunterShotUsed = false;
      player.hunterShotPending = false;
      player.mediumRevivalUsed = false;
      player.princeImmunityUsed = false;
      player.returnedAfterGame = false;
    }
    this.addEvent(room, "Mọi người đã quay lại sảnh. Có thể chuẩn bị ván mới.");
    this.broadcastRoom(room);
  }

  private attachPlayer(socket: Socket, room: Room, player: Player) {
    player.socketId = socket.id;
    player.online = true;
    room.voiceParticipants.set(player.id, { playerId: player.id, microphone: "off", speaking: false });
    room.voiceLastUpdatedAt.delete(player.id);
    this.playerRooms.set(socket.id, room.code);
    socket.data.roomCode = room.code;
    socket.data.playerId = player.id;
    void socket.join(room.code);
    this.broadcastRoom(room);
  }

  private clearVoiceState(room: Room, playerId: string) {
    const state: VoiceParticipantState = { playerId, microphone: "off", speaking: false };
    room.voiceParticipants.set(playerId, state);
    room.voiceLastUpdatedAt.delete(playerId);
    this.io.to(room.code).emit("voice:state", state);
  }

  private findPlayer(socket: Socket): { room: Room; player: Player } | null {
    const code = this.playerRooms.get(socket.id) ?? socket.data.roomCode;
    const playerId = socket.data.playerId;
    if (!code || !playerId) return null;
    const room = this.rooms.get(code);
    const player = room?.players.get(playerId);
    return room && player ? { room, player } : null;
  }

  private transferHostIfNeeded(room: Room) {
    const host = room.players.get(room.hostPlayerId);
    if (host?.online) return;
    const successor =
      [...room.players.values()].find((player) => player.online && player.ready) ??
      [...room.players.values()].find((player) => player.online);
    if (successor) {
      room.hostPlayerId = successor.id;
      this.addEvent(room, `${successor.displayName} hiện là HOST.`);
    }
  }

  private allLivingWolvesActed(room: Room): boolean {
    const wolves = [...room.players.values()].filter((player) => player.alive && player.role === "wolf");
    return wolves.length > 0 && wolves.every((wolf) => room.nightActions.has(wolf.id));
  }

  private personalDeathCause(cause: string): PersonalStatusCause {
    if (cause === "night attack") return "wolf";
    if (cause === "vote") return "vote";
    if (cause === "witch poison") return "poison";
    return "special";
  }

  private emitPersonalStatus(
    room: Room,
    player: Player,
    kind: "death" | "revival",
    cause: PersonalStatusCause | null,
  ) {
    const roleTitle = player.role
      ? ROLE_DEFINITIONS.find((definition) => definition.id === player.role)?.title ?? "Vai trò bí mật"
      : "Vai trò bí mật";
    if (!player.online || !player.socketId) return;
    this.io.to(player.socketId).emit("game:personal-status", {
      id: `${room.code}-${kind}-${player.id}-${this.clock.now()}`,
      kind,
      cause,
      roleTitle,
      createdAt: this.clock.now(),
    });
  }

  private findLivingRole(room: Room, role: PlayerRole): Player | undefined {
    return [...room.players.values()].find((player) => player.alive && player.role === role);
  }

  private canChat(room: Room, player: Player, channel: ChatChannel): boolean {
    if (channel === "lobby") return room.phase === "lobby";
    if (channel === "dead") return !player.alive || room.phase === "ended";
    if (channel === "spirits") {
      return room.phase === "night" && (!player.alive || player.role === "medium");
    }
    if (channel === "wolves") {
      return room.phase === "night" && player.alive && player.role === "wolf";
    }
    return player.alive && room.phase === "day" && room.phaseEndsAt !== null && this.clock.now() < room.phaseEndsAt;
  }

  private canSeeMessage(room: Room, player: Player, message: ChatMessage): boolean {
    if (message.channel === "lobby") return room.phase === "lobby";
    if (message.channel === "dead") return !player.alive || room.phase === "ended";
    if (message.channel === "spirits") {
      return room.phase === "night" && (!player.alive || player.role === "medium");
    }
    if (message.channel === "wolves") {
      return room.phase === "ended" || (player.alive && player.role === "wolf");
    }
    return true;
  }

  private broadcastRoom(room: Room) {
    for (const player of room.players.values()) {
      if (!player.online) continue;
      const socket = this.io.sockets.sockets.get(player.socketId);
      if (!socket) continue;
      socket.emit("room:state", this.snapshot(room, player));
    }
  }

  private snapshot(room: Room, viewer: Player): RoomSnapshot {
    const playerList = [...room.players.values()];
    const visibleMessages = room.messages.filter((message) => this.canSeeMessage(room, viewer, message));
    const ownLoverPlayerId = room.lovers?.find((playerId) => playerId !== viewer.id);
    const lover = room.lovers?.includes(viewer.id) && ownLoverPlayerId
      ? room.players.get(ownLoverPlayerId) : undefined;
    const wolfVictim = room.wolfVictimPlayerId ? room.players.get(room.wolfVictimPlayerId) : undefined;
    const state: RoomSnapshot = {
      code: room.code,
      name: room.name,
      capacity: room.capacity,
      hostPlayerId: room.hostPlayerId,
      voiceParticipants: [...room.voiceParticipants.values()],
      phase: room.phase,
      day: room.day,
      serverTime: this.clock.now(),
      rolePreset: room.rolePreset,
      roleCounts: { ...room.roleCounts },
      rules: { ...room.rules },
      configuredRoleTotal: Object.values(room.roleCounts).reduce((total, count) => total + count, 0),
      nightActionsClosed: room.mediumRevivalOpen,
      ownMediumRevivalOpen: room.mediumRevivalOpen && viewer.alive && viewer.role === "medium",
      ...(viewer.role === "medium" ? { ownMediumRevivalUsed: viewer.mediumRevivalUsed } : {}),
      ...(viewer.role === "prince" ? { ownPrinceImmunityUsed: viewer.princeImmunityUsed } : {}),
      ...(viewer.role === "wolf" && viewer.alive && room.wolfSkipNextNight
        ? { ownWolfAttackSkipped: true }
        : {}),
      ...(viewer.role === "wolf" && viewer.alive && room.phase === "night"
        ? { ownWolfActionClosed: room.wolfActionsClosed || this.wolfActionWindowExpired(room) }
        : {}),
      players: playerList.map((player) => ({
        id: player.id,
        name: player.displayName,
        avatar: player.avatar,
        online: player.online,
        ready: player.ready,
        alive: player.alive,
        isHost: player.id === room.hostPlayerId,
        ...(room.phase === "ended" && player.role
          ? { revealedRole: player.role }
          : player.role === "prince" && player.princeImmunityUsed
            ? { revealedRole: "prince" as const }
            : {}),
      })),
      ownRole: viewer.role,
      ...(viewer.role === "guard" && viewer.lastProtectedPlayerId
        ? { ownLastProtectedPlayerId: viewer.lastProtectedPlayerId }
        : {}),
      ...(isWolfTeamRole(viewer.role) && viewer.alive && room.phase === "night" && room.wolfTargetPlayerId
        ? { wolfTargetPlayerId: room.wolfTargetPlayerId }
        : {}),
      ...(ownLoverPlayerId && room.lovers?.includes(viewer.id) ? { ownLoverPlayerId } : {}),
      ...(lover?.role ? { ownLover: {
        playerId: lover.id, name: lover.displayName, avatar: lover.avatar, role: lover.role
      } } : {}),
      ownActionComplete:
        (viewer.role === "wolf" || viewer.role === "seer" || viewer.role === "guard")
          ? room.nightActions.has(viewer.id)
          : viewer.role === "witch"
            ? room.witchActions.has(viewer.id)
            : viewer.role === "cupid"
              ? room.lovers !== null
              : false,
      ...(viewer.role === "witch"
        ? {
              ownWitchState: {
                healAvailable: viewer.witchHealAvailable,
                poisonAvailable: viewer.witchPoisonAvailable,
                wolfAttackPending: room.phase === "night" && room.wolfVictimPlayerId !== null,
                wolfVictimName: room.phase === "night" ? wolfVictim?.displayName ?? null : null,
                canUseBothPotions: room.rules.witchCanUseBothPotions,
              },
          }
        : {}),
      ownCupidActionAvailable:
        viewer.role === "cupid" && viewer.alive && room.phase === "night" && room.day === 0 && !room.lovers,
      ownHunterActionPending: room.activeHunterPlayerId === viewer.id,
      ownHunterMaySkip: room.rules.hunterMaySkipShot,
      ownReturned: viewer.returnedAfterGame,
      returnedCount: room.returnedPlayerIds.size,
      returnRequired: room.players.size,
      ...(isWolfTeamRole(viewer.role) && viewer.alive && room.phase !== "ended"
        ? { wolfTeammateIds: playerList.filter((player) => player.alive && isWolfTeamRole(player.role)).map((player) => player.id) }
        : {}),
      ownVote: room.votes.get(viewer.id) ?? null,
      ownHasVoted: room.votes.has(viewer.id),
      voteHistory: room.voteHistory.map((result) => ({
        ...result,
        totals: result.totals.map((entry) => ({ ...entry })),
        noVotes: result.noVotes.map((entry) => ({ ...entry })),
        abstained: result.abstained.map((entry) => ({ ...entry }))
      })),
      messages: visibleMessages,
      events: [...room.events],
      dayAnnouncement: room.phase === "day" ? room.dayAnnouncement : null,
      phaseEndsAt: room.mediumRevivalOpen && viewer.role !== "medium" ? null : room.phaseEndsAt,
      winner: room.winner,
    };
    return state;
  }

  private addEvent(room: Room, text: string) {
    const event: GameEvent = { id: randomUUID(), text, createdAt: Date.now() };
    room.events.push(event);
    if (room.events.length > 100) room.events.splice(0, room.events.length - 100);
  }

  private schedule(room: Room, delayMs: number, callback: () => void) {
    this.clearTimer(room.code);
    room.phaseEndsAt = this.clock.now() + delayMs;
    const timer = this.clock.setTimeout(callback, delayMs);
    timer.unref?.();
    this.timers.set(room.code, timer);
  }

  private remainingPhaseTime(room: Room): number | null {
    if (!room.phaseEndsAt) return null;
    return Math.max(0, room.phaseEndsAt - this.clock.now());
  }

  private clearTimer(code: string) {
    const timer = this.timers.get(code);
    if (timer) this.clock.clearTimeout(timer);
    this.timers.delete(code);
    this.clearWolfActionTimer(code);
  }

  private deleteRoom(room: Room) {
    this.clearTimer(room.code);
    this.rooms.delete(room.code);
  }

  private validDisplayName(name: string): boolean {
    const length = name.trim().length;
    return length >= 2 && length <= 24;
  }

  private failure(error: string) {
    return { ok: false as const, error };
  }
}
