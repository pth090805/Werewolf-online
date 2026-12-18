export type GamePhase = "lobby" | "night" | "day" | "vote" | "hunter" | "ended";

export const ROLE_DEFINITIONS = [
  {
    id: "wolf",
    title: "Ma Sói",
    englishName: "Werewolf",
    faction: "wolves",
    factionName: "Phe Sói",
    description: "Ma Sói bí mật săn dân làng mỗi đêm và tìm cách chiếm ưu thế vào ban ngày.",
    ability: "Cùng những Sói còn sống chọn một mục tiêu để tấn công trong đêm.",
    instructions: "Trong đêm, chọn một người còn sống không thuộc phe Sói. Nếu Sói chọn các mục tiêu khác nhau, server chọn ngẫu nhiên một mục tiêu.",
    maximum: 12,
    illustration: "characters/wolf.svg"
  },
  {
    id: "villager",
    title: "Dân làng",
    englishName: "Villager",
    faction: "village",
    factionName: "Phe Dân",
    description: "Người dân bình thường, dựa vào quan sát và suy luận để tìm ra Sói.",
    ability: "Không có kỹ năng ban đêm; tham gia thảo luận và biểu quyết.",
    instructions: "Lắng nghe thông tin, trao đổi với mọi người vào ban ngày và bỏ phiếu tìm Ma Sói.",
    maximum: 12,
    illustration: "characters/villager.svg"
  },
  {
    id: "seer",
    title: "Tiên tri",
    englishName: "Seer",
    faction: "village",
    factionName: "Phe Dân",
    description: "Nhà tiên tri có thể điều tra một người trong mỗi đêm.",
    ability: "Biết mục tiêu có thuộc phe Sói hay không; kết quả chỉ mình Tiên tri nhận được.",
    instructions: "Mỗi đêm chọn một người còn sống để điều tra. Dùng kết quả kín đáo để dẫn dắt cuộc thảo luận.",
    maximum: 1,
    illustration: "characters/seer.svg"
  },
  {
    id: "guard",
    title: "Bảo vệ",
    englishName: "Bodyguard",
    faction: "village",
    factionName: "Phe Dân",
    description: "Người canh gác bảo vệ một người khỏi đòn tấn công của Sói.",
    ability: "Bảo vệ một người mỗi đêm, có thể chọn chính mình; không được chọn cùng mục tiêu hai đêm liên tiếp.",
    instructions: "Chọn một người còn sống rồi xác nhận. Mục tiêu đêm trước không thể được chọn lại.",
    maximum: 1,
    illustration: "characters/guard.svg"
  },
  {
    id: "witch",
    title: "Phù thủy",
    englishName: "Witch",
    faction: "village",
    factionName: "Phe Dân",
    description: "Người giữ hai bình thuốc quyền năng, mỗi bình chỉ dùng một lần trong ván.",
    ability: "Bình cứu ngăn mục tiêu Sói cắn chết; bình độc loại một người. Luật phòng quyết định có thể dùng cả hai cùng đêm hay không.",
    instructions: "Chọn thuốc muốn dùng rồi xác nhận trước khi đêm kết thúc. Danh tính mục tiêu Sói được giữ kín.",
    maximum: 1,
    illustration: "characters/witch.svg"
  },
  {
    id: "hunter",
    title: "Thợ săn",
    englishName: "Hunter",
    faction: "village",
    factionName: "Phe Dân",
    description: "Thợ săn có thể kéo theo một người bằng phát bắn cuối cùng khi chết.",
    ability: "Khi bị loại, được chọn một người còn sống để bắn; luật phòng có thể cho phép bỏ lượt.",
    instructions: "Khi lượt Thợ săn xuất hiện, chọn mục tiêu còn sống và xác nhận phát bắn hoặc bỏ lượt nếu được phép.",
    maximum: 1,
    illustration: "characters/hunter.svg"
  },
  {
    id: "cupid",
    title: "Cupid",
    englishName: "Cupid",
    faction: "village",
    factionName: "Phe Dân",
    description: "Thần tình yêu kết nối hai người chơi trong đêm đầu tiên.",
    ability: "Chọn hai người thành đôi. Nếu họ thuộc hai phe khác nhau, cặp đôi có thể thắng khi là hai người sống cuối cùng.",
    instructions: "Trong đêm đầu, chọn hai người khác nhau và xác nhận ghép đôi theo luật phòng.",
    maximum: 1,
    illustration: "characters/cupid.svg"
  },
  {
    id: "cursed",
    title: "Dân làng bị nguyền",
    englishName: "Cursed Villager",
    faction: "village",
    factionName: "Phe Dân",
    description: "Dân làng mang lời nguyền có thể thức tỉnh khi bị Sói tấn công.",
    ability: "Nếu đòn cắn không bị chặn hoặc cứu, người bị nguyền hóa thành Sói thay vì chết.",
    instructions: "Không có hành động chủ động. Vai trò và phe hiện tại chỉ được xác nhận riêng cho chính bạn.",
    maximum: 1,
    illustration: "characters/cursed.svg"
  },
  {
    id: "lycan",
    title: "Người hóa sói",
    englishName: "Lycan",
    faction: "village",
    factionName: "Phe Dân",
    description: "Người hóa sói vẫn trung thành với dân làng, dù phép soi của Tiên tri nhận diện họ là Ma Sói.",
    ability: "Không có kỹ năng chủ động. Luôn thuộc phe Dân làng và không được Ma Sói xem là đồng đội.",
    instructions: "Tiên tri sẽ nhận kết quả Ma Sói khi soi bạn. Bạn vẫn thắng cùng dân làng, không chat hoặc phối hợp với Ma Sói.",
    maximum: 1,
    illustration: "characters/lycan.svg"
  },
  {
    id: "medium",
    title: "Thầy đồng",
    englishName: "Medium",
    faction: "village",
    factionName: "Phe Dân",
    description: "Người kết nối với linh hồn người đã khuất để tìm cách cứu ngôi làng.",
    ability: "Mỗi đêm trò chuyện riêng với người đã chết. Một lần mỗi ván, hồi sinh một người chết sau khi đêm được phân giải.",
    instructions: "Kênh linh hồn chỉ dành cho bạn và người chết vào ban đêm. Khi server mở cơ hội hồi sinh, chọn người chết và xác nhận trước khi hết giờ.",
    maximum: 1,
    illustration: "characters/medium.svg"
  },
  {
    id: "sick",
    title: "Người bệnh",
    englishName: "Sick Villager",
    faction: "village",
    factionName: "Phe Dân",
    description: "Người dân có sức khỏe yếu; nếu bị Ma Sói cắn chết, Sói mất lượt cắn đêm tiếp theo.",
    ability: "Bị động. Chỉ khi thực sự chết vì đòn cắn của Ma Sói, tất cả Ma Sói mất lượt cắn trong đêm tiếp theo.",
    instructions: "Không có hành động chủ động. Hiệu ứng không kích hoạt nếu bạn được cứu, chết do nguyên nhân khác hoặc bị hồi sinh.",
    maximum: 12,
    illustration: "characters/sick.svg"
  },
  {
    id: "prince",
    title: "Hoàng tử",
    englishName: "Prince",
    faction: "village",
    factionName: "Phe Dân",
    description: "Người hoàng tộc có một lần miễn nhiễm trước biểu quyết treo cổ.",
    ability: "Lần đầu nhận nhiều phiếu treo cổ nhất, Hoàng tử sống sót và thân phận được công khai.",
    instructions: "Kỹ năng chỉ áp dụng với biểu quyết ban ngày và chỉ dùng một lần trong ván.",
    maximum: 1,
    illustration: "characters/prince.svg"
  }
] as const;

export type PlayerRole = (typeof ROLE_DEFINITIONS)[number]["id"];
export type RoleDefinition = (typeof ROLE_DEFINITIONS)[number];
export type RoleFaction = RoleDefinition["faction"] | "neutral";
export type ChatChannel = "lobby" | "public" | "wolves" | "dead" | "spirits";
export type RolePreset = "classic" | "balanced" | "special" | "custom";
export type RoleCounts = Record<PlayerRole, number>;

export interface RoomRules {
  witchCanUseBothPotions: boolean;
  cupidCanChooseSelf: boolean;
  hunterMaySkipShot: boolean;
}

export interface WitchPrivateState {
  healAvailable: boolean;
  poisonAvailable: boolean;
  wolfAttackPending: boolean;
  wolfVictimName: string | null;
  canUseBothPotions: boolean;
}

export type VoiceMicrophoneState = "off" | "on" | "blocked" | "error";

export interface VoiceParticipantState {
  playerId: string;
  microphone: VoiceMicrophoneState;
  speaking: boolean;
}

export interface VoiceDescription {
  type: "offer" | "answer";
  sdp: string;
}

export interface VoiceIceCandidate {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export type VoiceSignalPayload = {
  targetPlayerId: string;
} & (
  | { description: VoiceDescription; candidate?: never }
  | { candidate: VoiceIceCandidate; description?: never }
);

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

export type PersonalStatusCause = "wolf" | "vote" | "poison" | "special";
export interface PersonalStatusEvent {
  id: string;
  kind: "death" | "revival";
  cause: PersonalStatusCause | null;
  roleTitle: string;
  createdAt: number;
}

export interface VoteParticipant {
  playerId: string;
  name: string;
  avatar: string;
}

export interface VoteTallyEntry extends VoteParticipant {
  votes: number;
}

export interface VoteResult {
  day: number;
  startedAt: number;
  resolvedAt: number;
  totals: VoteTallyEntry[];
  noVotes: VoteParticipant[];
  abstained: VoteParticipant[];
  highestVotes: number;
  eligibleVoterCount: number;
  requiredVotes: number;
  tied: boolean;
  eliminatedPlayerId: string | null;
  princeImmunityUsedPlayerId?: string;
}

export interface RoomSnapshot {
  code: string;
  name: string;
  capacity: number;
  hostPlayerId: string;
  players: PlayerView[];
  voiceParticipants: VoiceParticipantState[];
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
  wolfTargetPlayerId?: string;
  ownLoverPlayerId?: string;
  ownLover?: { playerId: string; name: string; avatar: string; role: PlayerRole };
  wolfTeammateIds?: string[];
  ownActionComplete: boolean;
  nightActionsClosed: boolean;
  ownMediumRevivalOpen: boolean;
  ownMediumRevivalUsed?: boolean;
  ownPrinceImmunityUsed?: boolean;
  ownWolfAttackSkipped?: boolean;
  ownWolfActionClosed?: boolean;
  ownWitchState?: WitchPrivateState;
  ownHunterActionPending: boolean;
  ownHunterMaySkip: boolean;
  ownCupidActionAvailable: boolean;
  ownVote: string | null;
  ownHasVoted: boolean;
  voteHistory: VoteResult[];
  ownReturned: boolean;
  returnedCount: number;
  returnRequired: number;
  messages: ChatMessage[];
  events: GameEvent[];
  dayAnnouncement: string | null;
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
  "game:medium-revive": (
    payload: { targetPlayerId: string | null },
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
  "voice:signal": (
    payload: VoiceSignalPayload,
    acknowledge: (result: CommandResult) => void
  ) => void;
  "voice:state": (
    payload: { microphone: VoiceMicrophoneState; speaking: boolean },
    acknowledge: (result: CommandResult) => void
  ) => void;
}

export interface ServerToClientEvents {
  "room:state": (room: RoomSnapshot) => void;
  "chat:message": (message: ChatMessage) => void;
  "game:private": (payload: { message: string }) => void;
  "game:personal-status": (payload: PersonalStatusEvent) => void;
  "voice:signal": (payload: VoiceSignalPayload & { fromPlayerId: string }) => void;
  "voice:state": (state: VoiceParticipantState) => void;
}
