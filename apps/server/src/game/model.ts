import type {
  ChatMessage,
  GameEvent,
  GamePhase,
  PlayerRole,
  RoleCounts,
  RolePreset,
  RoomRules,
  VoiceParticipantState,
  VoteResult
} from "@werewolf/shared";

export interface Player {
  id: string;
  token: string;
  displayName: string;
  avatar: string;
  socketId: string;
  online: boolean;
  ready: boolean;
  alive: boolean;
  role: PlayerRole | null;
  witchHealAvailable: boolean;
  witchPoisonAvailable: boolean;
  hunterShotUsed: boolean;
  hunterShotPending: boolean;
  mediumRevivalUsed: boolean;
  princeImmunityUsed: boolean;
  returnedAfterGame: boolean;
  lastProtectedPlayerId?: string;
}

export interface WitchAction {
  save: boolean;
  poisonTargetId: string | null;
}

export interface PendingDeath {
  playerId: string;
  cause: string;
}

export type DeathContinuation = "finish-night" | "begin-night" | "resume-phase";
export type ResumablePhase = "night" | "day" | "vote";

export interface Room {
  code: string;
  name: string;
  capacity: number;
  hostPlayerId: string;
  players: Map<string, Player>;
  voiceParticipants: Map<string, VoiceParticipantState>;
  voiceLastUpdatedAt: Map<string, number>;
  phase: GamePhase;
  day: number;
  nightStartedAt: number | null;
  wolfActionsClosed: boolean;
  phaseEndsAt: number | null;
  winner: "village" | "wolves" | "lovers" | null;
  roleCounts: RoleCounts;
  rolePreset: RolePreset;
  rules: RoomRules;
  nightActions: Map<string, string>;
  witchActions: Map<string, WitchAction>;
  votes: Map<string, string | null>;
  voteStartedAt: number | null;
  voteHistory: VoteResult[];
  wolfTargetPlayerId: string | null;
  wolfVictimPlayerId: string | null;
  mediumRevivalOpen: boolean;
  wolfSkipNextNight: boolean;
  sickPendingNightAttackIds: Set<string>;
  cursedConversionPlayerIds: Set<string>;
  lovers: [string, string] | null;
  loversAreDifferentTeams: boolean;
  deathQueue: PendingDeath[];
  hunterQueue: string[];
  activeHunterPlayerId: string | null;
  deathContinuation: DeathContinuation | null;
  resumePhase: ResumablePhase | null;
  resumeRemainingMs: number | null;
  returnedPlayerIds: Set<string>;
  messages: ChatMessage[];
  events: GameEvent[];
  dayAnnouncement: string | null;
  timer: ReturnType<typeof setTimeout> | null;
}
