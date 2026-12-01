export type GamePhase = "lobby" | "night" | "day" | "vote" | "hunter" | "ended";
export type PlayerRole = "villager" | "wolf" | "seer" | "guard" | "witch" | "hunter" | "cupid" | "cursed";
export type ChatChannel = "lobby" | "public" | "wolves" | "dead";
export type RolePreset = "basic" | "balanced" | "skills" | "custom";
export type RoleCounts = Record<PlayerRole, number>;

export interface RoomRules {
  witchCanUseBothPotions: boolean;
  cupidCanChooseSelf: boolean;
  hunterMaySkipShot: boolean;
}

export interface WitchPrivateState {
  healAvailable: boolean;
  poisonAvailable: boolean;
  wolfVictimPlayerId: string | null;
  canUseBothPotions: boolean;
}

export interface PlayerView {
  id: string;
  name: string;
  avatar: string;
  online: boolean;
  ready: boolean;
  alive: boolean;
  isHost: boolean;
  revealedRole?: PlayerRole;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  name: string;
  avatar: string;
  text: string;
  channel: ChatChannel;
  sentAt: number;
}

export interface GameEvent {
  id: string;
  text: string;
  createdAt: number;
}

export interface RoomSnapshot {
  code: string;
  name: string;
  capacity: number;
  hostPlayerId: string;
  players: PlayerView[];
  phase: GamePhase;
  day: number;
  phaseEndsAt: number | null;
  serverTime: number;
  winner: "village" | "wolves" | "lovers" | null;
  roleCounts: RoleCounts;
  rolePreset: RolePreset;
  rules: RoomRules;
  configuredRoleTotal: number;
  ownRole: PlayerRole | null;
  ownLastProtectedPlayerId?: string;
  wolfVoteTargetPlayerId?: string;
  ownLoverPlayerId?: string;
  wolfTeammateIds?: string[];
  ownActionComplete: boolean;
  ownWitchState?: WitchPrivateState;
  ownHunterActionPending: boolean;
  ownHunterMaySkip: boolean;
  ownCupidActionAvailable: boolean;
  ownVote: string | null;
  ownHasVoted: boolean;
  votesReceived: Record<string, number>;
  ownReturned: boolean;
  returnedCount: number;
  returnRequired: number;
  messages: ChatMessage[];
  events: GameEvent[];
}

export type CommandResult<T = void> =
  | { ok: true; value?: T }
  | { ok: false; error: string };

export interface ClientToServerEvents {
  "connection:ping": (
    payload: { sentAt: number },
    acknowledge: (response: { receivedAt: number; echoedAt: number }) => void
  ) => void;
  "room:create": (
    payload: { name: string; capacity: number; playerName: string },
    acknowledge: (result: CommandResult<{ room: RoomSnapshot; token: string; playerId: string }>) => void
  ) => void;
  "room:join": (
    payload: { code: string; playerName: string },
    acknowledge: (result: CommandResult<{ room: RoomSnapshot; token: string; playerId: string }>) => void
  ) => void;
  "session:resume": (
    payload: { code: string; token: string },
    acknowledge: (result: CommandResult<{ room: RoomSnapshot; playerId: string }>) => void
  ) => void;
  "room:update-settings": (
    payload: { capacity: number; roleCounts: RoleCounts; rolePreset: RolePreset; rules: RoomRules },
    acknowledge: (result: CommandResult) => void
  ) => void;
  "room:leave": (acknowledge: (result: CommandResult) => void) => void;
  "player:ready": (payload: { ready: boolean }, acknowledge: (result: CommandResult) => void) => void;
  "chat:send": (
    payload: { text: string; channel: ChatChannel },
    acknowledge: (result: CommandResult) => void
  ) => void;
  "game:start": (acknowledge: (result: CommandResult) => void) => void;
  "game:night-action": (
    payload: { targetPlayerId: string },
    acknowledge: (result: CommandResult) => void
  ) => void;
  "game:witch-action": (
    payload: { save: boolean; poisonTargetPlayerId: string | null },
    acknowledge: (result: CommandResult) => void
  ) => void;
  "game:cupid-pair": (
    payload: { firstPlayerId: string; secondPlayerId: string },
    acknowledge: (result: CommandResult) => void
  ) => void;
  "game:hunter-action": (
    payload: { targetPlayerId: string | null },
    acknowledge: (result: CommandResult) => void
  ) => void;
  "game:advance": (acknowledge: (result: CommandResult) => void) => void;
  "game:vote": (
    payload: { targetPlayerId: string | null },
    acknowledge: (result: CommandResult) => void
  ) => void;
  "game:return-lobby": (acknowledge: (result: CommandResult) => void) => void;
}

export interface ServerToClientEvents {
  "room:state": (room: RoomSnapshot) => void;
  "chat:message": (message: ChatMessage) => void;
  "game:private": (payload: { message: string }) => void;
}
