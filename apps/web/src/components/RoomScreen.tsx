import {
  ArrowLeft,
  Check,
  Clipboard,
  Crown,
  Crosshair,
  DoorOpen,
  FlaskConical,
  Ghost,
  Heart,
  Moon,
  PawPrint,
  Send,
  Shield,
  Skull,
  Sparkles,
  Sun,
  Users,
  Vote,
  WandSparkles,
  type LucideIcon
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ROLE_DEFINITIONS, type ChatChannel, type PlayerRole, type RoleDefinition, type RoleFaction } from "@werewolf/shared";
import type { useRoomGame } from "../hooks/useRoomGame";
import type { Theme } from "../hooks/useTheme";
import { RoleRevealAnimation } from "./RoleRevealAnimation";
import { RoleConfigurator } from "./RoleConfigurator";
import { VoteResultsPanel } from "./VoteResultsPanel";
import { GameTable } from "./GameTable";
import { GameAudioControls, GameAudioManager, useGameAudio } from "./GameAudioManager";
import { VoiceControlPanel } from "./VoiceControlPanel";
import { PersonalStatusOverlay } from "./PersonalStatusOverlay";

type GameSession = ReturnType<typeof useRoomGame>;

const roleIcons: Partial<Record<PlayerRole, LucideIcon>> = {
  villager: Users,
  wolf: Skull,
  seer: Moon,
  guard: Shield,
  witch: FlaskConical,
  hunter: Crosshair,
  cupid: Heart,
  cursed: WandSparkles,
  lycan: Moon,
  medium: Ghost,
  sick: Users,
  prince: Crown
};

function factionIcon(faction: RoleFaction): LucideIcon {
  if (faction === "wolves") return PawPrint;
  if (faction === "neutral") return Sparkles;
  return Users;
}

function getRoleInfo(role: PlayerRole): RoleDefinition & { icon: LucideIcon } {
  const definition = ROLE_DEFINITIONS.find((item) => item.id === role);
  if (!definition) throw new Error(`Missing public role definition for ${role}.`);
  return { ...definition, icon: roleIcons[role] ?? factionIcon(definition.faction) };
}

function phaseLabel(phase: string, day: number) {
  if (phase === "lobby") return "SẢNH CHỜ";
  if (phase === "night") return `ĐÊM ${day}`;
  if (phase === "day") return `NGÀY ${day}`;
  if (phase === "vote") return "BIỂU QUYẾT";
  if (phase === "hunter") return "LƯỢT THỢ SĂN";
  return "KẾT THÚC";
}

function chatChannel(room: NonNullable<GameSession["room"]>, alive: boolean): ChatChannel | null {
  if (room.phase === "lobby") return "lobby";
  if (room.phase === "night") {
    if (!alive) return "spirits";
    if (room.ownRole === "medium") return "spirits";
    if (room.ownRole === "wolf") return "wolves";
  }
  if (!alive) return "dead";
  if (room.phase === "day") return "public";
  return null;
}

function channelName(channel: ChatChannel) {
  if (channel === "wolves") return "Kênh Ma Sói";
  if (channel === "dead") return "Kênh người đã chết";
  if (channel === "spirits") return "Kênh linh hồn";
  return channel === "lobby" ? "Trò chuyện sảnh" : "Trò chuyện công khai";
}

function formatRole(role: PlayerRole) {
  return getRoleInfo(role).title;
}

export function RoomScreen({
  game,
  theme,
  onToggleTheme
}: {
  game: GameSession;
  theme: Theme;
  onToggleTheme: () => void;
}) {
  return (
    <GameAudioManager room={game.room} playerId={game.playerId}>
      <RoomScreenContent game={game} theme={theme} onToggleTheme={onToggleTheme} />
    </GameAudioManager>
  );
}

function RoomScreenContent({
  game,
  theme,
  onToggleTheme
}: {
  game: GameSession;
  theme: Theme;
  onToggleTheme: () => void;
}) {
  const { playCue, newlyDeadPlayerIds } = useGameAudio();
  const { room, playerId } = game;
  const [now, setNow] = useState(performance.now());
  const [showDiscussionEnded, setShowDiscussionEnded] = useState(false);
  const previousPhase = useRef<string | null>(null);
  const [message, setMessage] = useState("");
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);
  const [selectedVoteTarget, setSelectedVoteTarget] = useState<string | null | undefined>(undefined);
  const [voteSubmitting, setVoteSubmitting] = useState(false);
  const [voteReceipt, setVoteReceipt] = useState<{ avatar: string; name: string | null } | null>(null);
  const [witchSave, setWitchSave] = useState(false);
  const [witchPoisonTarget, setWitchPoisonTarget] = useState<string | null>(null);
  const [cupidFirst, setCupidFirst] = useState("");
  const [cupidSecond, setCupidSecond] = useState("");
  const [mediumRevivalTarget, setMediumRevivalTarget] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [showRoleReveal, setShowRoleReveal] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!game.personalStatus) return;
    playCue(game.personalStatus.kind === "revival" ? "phase" : "death");
  }, [game.personalStatus, playCue]);

  useEffect(() => {
    setWitchSave(false);
    setWitchPoisonTarget(null);
    setSelectedPlayer(null);
    setMediumRevivalTarget(null);
  }, [room?.code, room?.day, room?.phase]);

  useEffect(() => {
    if (room?.phase === "vote") {
      setSelectedVoteTarget(room.ownHasVoted ? room.ownVote : undefined);
      setVoteSubmitting(false);
    } else {
      setSelectedVoteTarget(undefined);
    }
  }, [room?.code, room?.phase, room?.ownVote, room?.ownHasVoted]);

  useEffect(() => {
    if (!voteReceipt) return;
    const timer = window.setTimeout(() => setVoteReceipt(null), 2200);
    return () => window.clearTimeout(timer);
  }, [voteReceipt]);

  useEffect(() => {
    if (!room?.code || !playerId) return;
    const revealKey = `werewolf.role-reveal.v1:${room.code}:${playerId}`;
    if (room.phase === "lobby") {
      sessionStorage.removeItem(revealKey);
      setShowRoleReveal(false);
      return;
    }
    if (!room.ownRole) return;
    setShowRoleReveal(sessionStorage.getItem(revealKey) !== "acknowledged");
  }, [room?.code, room?.phase, room?.ownRole, playerId]);

  const me = room?.players.find((player) => player.id === playerId);
  const channel = room && me ? chatChannel(room, me.alive) : null;
  const secondsLeft = useMemo(() => {
    if (!room?.phaseEndsAt) return null;
    const elapsedSinceSnapshot = game.roomReceivedAt === null ? 0 : now - game.roomReceivedAt;
    return Math.max(0, Math.ceil((room.phaseEndsAt - room.serverTime - elapsedSinceSnapshot) / 1000));
  }, [room?.phaseEndsAt, room?.serverTime, game.roomReceivedAt, now]);

  useEffect(() => {
    const previous = previousPhase.current;
    previousPhase.current = room?.phase ?? null;
    if (previous !== "day" || room?.phase !== "vote") return;
    setShowDiscussionEnded(true);
    const timer = window.setTimeout(() => setShowDiscussionEnded(false), 3500);
    return () => window.clearTimeout(timer);
  }, [room?.phase]);

  if (!room || !me) {
    return (
      <main className="room-loading">
        <span className="button-spinner" />
        <p>{game.connected ? "Đang khôi phục phòng chơi..." : "Đang kết nối lại với máy chủ..."}</p>
        {game.error && <p className="form-error">{game.error}</p>}
        <button className="button button-outline" type="button" onClick={game.leaveRoom}>Về trang chủ</button>
      </main>
    );
  }

  const role = room.ownRole ? getRoleInfo(room.ownRole) : null;
  const voteHistory = Array.isArray(room.voteHistory) ? room.voteHistory : [];
  const latestVoteResult = voteHistory[voteHistory.length - 1] ?? null;
  const isHost = me.id === room.hostPlayerId;
  const readyCount = room.players.filter((player) => player.ready && player.online).length;
  const alivePlayers = room.players.filter((player) => player.alive);
  const availableTargets = alivePlayers.filter((player) => player.id !== me.id);
  const guardPreviousTarget = room.ownRole === "guard" ? room.ownLastProtectedPlayerId : undefined;

  const handleChat = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!message.trim() || !channel) return;
    const sent = await game.sendChat(message, channel);
    if (sent) setMessage("");
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopyError(false);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopyError(true);
    }
  };

  const selectTarget = async (targetId: string) => {
    setSelectedPlayer(targetId);
    if (room.phase === "night" && room.ownRole && ["wolf", "seer"].includes(room.ownRole)) {
      await game.nightAction(targetId);
    }
  };

  const confirmVote = async () => {
    if (selectedVoteTarget === undefined || voteSubmitting || secondsLeft === 0) return;
    setVoteSubmitting(true);
    const accepted = await game.vote(selectedVoteTarget);
    setVoteSubmitting(false);
    if (!accepted) return;
    playCue("vote");
    const target = alivePlayers.find((player) => player.id === selectedVoteTarget);
    setVoteReceipt({ avatar: target?.avatar ?? "—", name: target?.name ?? null });
  };

  const confirmMediumRevival = async () => {
    if (!mediumRevivalTarget) return;
    if (await game.mediumRevive(mediumRevivalTarget)) setMediumRevivalTarget(null);
  };

  const skipMediumRevival = async () => {
    if (await game.mediumRevive(null)) setMediumRevivalTarget(null);
  };

  return (
    <main className="room-page">
      <header className="room-topbar">
        <a className="brand" href="#top" onClick={(event) => {
          event.preventDefault();
          void game.leaveRoom();
        }}>
          <span className="brand-mark"><Moon size={18} /></span>
          <span className="brand-name">WEREWOLF<span>ONLINE</span></span>
        </a>
        <div className="room-top-actions">
          <GameAudioControls />
          <button
            className="theme-toggle"
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
          >
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            <span>{theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}</span>
          </button>
          <span className={`service-status service-status--${game.connected ? "online" : "offline"}`}>
            <span className="status-dot" />{game.connected ? "Đã kết nối" : "Mất kết nối"}
          </span>
          <button className="leave-button" type="button" onClick={() => void game.leaveRoom()}>
            <DoorOpen size={15} /> Rời phòng
          </button>
        </div>
      </header>

      <div className="room-layout">
        <section className="room-main">
          <div className="room-titlebar">
            <div>
              <p className="section-kicker">{phaseLabel(room.phase, room.day)}</p>
              <h1>{room.name}</h1>
              <p className="room-subtitle">{room.players.length}/{room.capacity} người chơi · Bạn là {me.name}</p>
            </div>
            <div className="room-code-box">
              <span>MÃ PHÒNG</span>
              <strong>{room.code}</strong>
              <button type="button" onClick={() => void copyCode()} aria-label="Sao chép mã phòng">
                {copied ? <Check size={15} /> : <Clipboard size={15} />}
                {copied ? "Đã chép" : "Sao chép"}
              </button>
              {copyError && <small role="status">Không thể sao chép, hãy chọn mã để chép thủ công.</small>}
            </div>
          </div>

          {game.error && <p className="room-alert" role="alert">{game.error}</p>}
          {!game.connected && <p className="room-alert" role="status">Mất kết nối. Đang thử kết nối lại; đừng đóng trang này.</p>}
          {voteReceipt && (
            <div className="vote-receipt-toast" role="status">
              <span className="vote-receipt-icon"><Vote size={17} /></span>
              <span><strong>BẠN ĐÃ BỎ PHIẾU</strong><small>{voteReceipt.name ? `Lá phiếu đã được gửi đến ${voteReceipt.name}` : "Bạn đã chọn bỏ phiếu trắng"}</small></span>
              <span className="vote-receipt-destination">{voteReceipt.avatar}</span>
            </div>
          )}

          {room.phase === "lobby" ? (
            <section className="room-panel lobby-panel">
              <div className="panel-heading">
                <div>
                  <h2>Người chơi</h2>
                  <p>{readyCount}/{room.players.length} đã sẵn sàng</p>
                </div>
                <span className="lobby-count">{room.players.length} / {room.capacity}</span>
              </div>
              <div className="players-grid">
                {room.players.map((player) => (
                  <article className={`player-card ${player.online ? "" : "is-offline"}`} key={player.id}>
                    <span className="player-avatar">{player.avatar}</span>
                    <span className="player-name">{player.name}{player.id === me.id ? " (bạn)" : ""}</span>
                    {player.isHost && <span className="player-tag host-tag"><Crown size={11} /> Chủ phòng</span>}
                    <span className={`player-tag ${player.ready ? "ready-tag" : "waiting-tag"}`}>
                      {player.online ? player.ready ? "Sẵn sàng" : "Đang chờ" : "Mất kết nối"}
                    </span>
                  </article>
                ))}
                {Array.from({ length: Math.max(0, room.capacity - room.players.length) }, (_, index) => (
                  <div className="player-card player-slot" key={`empty-${index}`}>
                    <span className="player-avatar">?</span>
                    <span className="player-name">Đang chờ đồng đội</span>
                  </div>
                ))}
              </div>
              <RoleConfigurator room={room} isHost={isHost} onUpdate={game.updateSettings} />
              <div className="lobby-actions">
                <button className="button button-outline" type="button" onClick={() => void game.setReady(!me.ready)}>
                  {me.ready ? "Hủy sẵn sàng" : "Tôi đã sẵn sàng"}
                </button>
                {isHost && (
                  <button
                    className="button button-primary"
                    disabled={
                      room.players.length !== room.capacity ||
                      room.configuredRoleTotal !== room.capacity ||
                      readyCount !== room.capacity
                    }
                    type="button"
                    onClick={() => void game.startGame()}
                  >
                    <Moon size={16} /> Bắt đầu ván
                  </button>
                )}
              </div>
              {room.players.length < room.capacity && <p className="lobby-hint">Cần thêm {room.capacity - room.players.length} người để đủ đội hình.</p>}
              {room.configuredRoleTotal !== room.capacity && <p className="lobby-hint">Phân đủ chính xác {room.capacity} vai trò trước khi bắt đầu.</p>}
            </section>
          ) : room.phase === "ended" ? (
            <section className="room-panel result-panel">
              <span className="result-icon">{room.winner === "village" ? <Sun size={28} /> : <Skull size={28} />}</span>
              <p className="section-kicker">VÁN CHƠI ĐÃ KHÉP LẠI</p>
              <h2>{room.winner === "village" ? "Dân làng chiến thắng" : room.winner === "lovers" ? "Cặp đôi chiến thắng" : "Ma Sói chiến thắng"}</h2>
              <p>Tất cả vai trò đã được hé lộ.</p>
              {latestVoteResult && <VoteResultsPanel result={latestVoteResult} />}
              <div className="revealed-roles">
                {room.players.map((player) => (
                  <div className="revealed-player" key={player.id}>
                    <span>{player.avatar}</span>
                    <strong>{player.name}</strong>
                    <em>{player.revealedRole ? formatRole(player.revealedRole) : "—"}</em>
                    <span className={player.alive ? "alive-mark" : "dead-mark"}>{player.alive ? "Sống" : "Đã chết"}</span>
                  </div>
                ))}
              </div>
              {room.ownReturned ? (
                <p className="rematch-waiting" role="status">
                  Đã đăng ký chơi lại. Đang chờ {Math.max(0, room.returnRequired - room.returnedCount)} người còn lại...
                </p>
              ) : (
                <button className="button button-primary" type="button" onClick={() => void game.returnToLobby()}>
                  <Users size={15} /> Quay lại sảnh ({room.returnedCount}/{room.returnRequired})
                </button>
              )}
              <button className="button button-outline" type="button" onClick={() => void game.leaveRoom()}>
                <ArrowLeft size={15} /> Rời phòng
              </button>
            </section>
          ) : (
            <>
              <section className={`game-status-panel ${room.phase}`}>
                <div className="phase-icon">{room.phase === "night" ? <Moon size={20} /> : room.phase === "vote" || room.phase === "hunter" ? <Vote size={20} /> : <Sun size={20} />}</div>
                <div className="phase-copy">
                  <span>{phaseLabel(room.phase, room.day)}</span>
                  <strong>
                    {room.phase === "night" ? "Đêm xuống. Những vai trò đặc biệt hãy hành động." :
                      room.phase === "day" ? "Mặt trời lên. Cùng thảo luận và tìm Ma Sói." :
                        room.phase === "vote" ? "Hãy chọn một người để treo cổ." :
                          "Thợ săn đang xử lý hiệu ứng sau khi bị loại."}
                  </strong>
                </div>
                {secondsLeft !== null && (
                  <span className={`phase-clock ${room.phase === "day" && secondsLeft < 30 ? "is-warning" : ""}`}>
                    {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
                  </span>
                )}
              </section>
              {(showDiscussionEnded || (room.phase === "day" && secondsLeft === 0)) && (
                <p className="discussion-ended" role="status">THỜI GIAN THẢO LUẬN ĐÃ KẾT THÚC</p>
              )}

              <GameTable
                players={room.players}
                phase={room.phase}
                selfPlayerId={me.id}
                wolfTeammateIds={room.wolfTeammateIds}
                wolfTargetPlayerId={room.wolfTargetPlayerId}
                ownVoteSelection={room.phase === "vote" && typeof selectedVoteTarget === "string" ? selectedVoteTarget : undefined}
                ownLoverPlayerId={room.ownLoverPlayerId}
                speakingPlayerIds={Object.values(game.voice.participantStates)
                  .filter((state) => state.speaking && state.microphone === "on")
                  .map((state) => state.playerId)}
                newlyDeadPlayerIds={newlyDeadPlayerIds}
              />

              {room.dayAnnouncement && (
                <div className="day-announcement" role="status" aria-live="assertive">
                  <span className="day-announcement-label">THÔNG BÁO BUỔI SÁNG</span>
                  <strong>{room.dayAnnouncement}</strong>
                </div>
              )}

              {role && (
                <section className="role-card">
                  <div className="role-card-icon"><role.icon size={22} /></div>
                  <div>
                    <span>{role.factionName.toLocaleUpperCase("vi")}</span>
                    <h2>Vai trò của bạn: {role.title}</h2>
                    <p>{role.description}</p>
                    {room.ownRole === "medium" && (
                      <p className="medium-revival-status" role="status">
                        Kỹ năng hồi sinh: {!me.alive
                          ? "không thể sử dụng khi bạn đã chết"
                          : room.ownMediumRevivalUsed ? "đã sử dụng" : "chưa sử dụng"}
                      </p>
                    )}
                    {room.ownRole === "prince" && (
                      <p className="medium-revival-status" role="status">
                        Miễn nhiễm treo cổ: {!me.alive
                          ? "không thể kích hoạt khi đã chết"
                          : room.ownPrinceImmunityUsed ? "đã sử dụng" : "chưa sử dụng"}
                      </p>
                    )}
                    {room.ownLoverPlayerId && (
                      <p className="lover-note">
                        Người thương của bạn: {room.players.find((player) => player.id === room.ownLoverPlayerId)?.name ?? "đang kết nối lại"}
                      </p>
                    )}
                  </div>
                  {room.phase === "night" && room.ownActionComplete && (
                    <span className="action-done"><Check size={14} /> Đã hành động</span>
                  )}
                </section>
              )}

              {room.ownLover && (() => {
                const partner = room.ownLover;
                const partnerRole = getRoleInfo(partner.role);
                return (
                  <section className="room-panel lover-information" aria-label="Thông tin người yêu">
                    <h2><Heart size={20} /> THÔNG TIN NGƯỜI YÊU</h2>
                    <div className="lover-connection" aria-hidden="true"><span>{me.avatar}</span><Heart size={22} /><span>{partner.avatar}</span></div>
                    <h3>{partner.name} · {partnerRole.title}</h3>
                    <p><strong>{partnerRole.factionName}</strong></p>
                    <p>{partnerRole.description}</p>
                    <p><strong>Kỹ năng:</strong> {partnerRole.ability}</p>
                    <p>{partnerRole.instructions}</p>
                  </section>
                );
              })()}

              {game.privateNotice && (
                <div className="private-notice" role="status">
                  <Shield size={16} /><span>{game.privateNotice}</span>
                  <button type="button" aria-label="Đóng thông báo" onClick={game.dismissPrivateNotice}>×</button>
                </div>
              )}

              {room.phase === "night" && !room.nightActionsClosed && me.alive && role && ["wolf", "seer", "guard"].includes(room.ownRole ?? "") && !(room.ownRole === "wolf" && (room.ownWolfAttackSkipped || room.ownWolfActionClosed)) && (
                <section className="room-panel action-panel">
                  <div className="panel-heading">
                    <div><h2>{room.ownRole === "wolf" ? "Chọn nạn nhân" : room.ownRole === "seer" ? "Chọn người điều tra" : "Chọn người bảo vệ"}</h2>
                      <p>{room.ownRole === "wolf"
                        ? room.ownWolfAttackSkipped
                          ? "Ma Sói mất lượt cắn trong đêm này."
                          : "Mục tiêu đồng bộ riêng giữa các Sói; bạn có thể đổi khi đêm vẫn đang diễn ra."
                        : "Chỉ bạn nhìn thấy lựa chọn này."}</p></div>
                  </div>
                  <div className="action-targets">
                    {(room.ownRole === "guard" ? alivePlayers : availableTargets).map((player) => {
                      const wasProtectedLastNight = room.ownRole === "guard" && player.id === guardPreviousTarget;
                      return (
                        <button
                          className={`target-card ${selectedPlayer === player.id ? "is-selected" : ""} ${room.ownRole === "wolf" && room.wolfTargetPlayerId === player.id ? "is-wolf-target" : ""} ${wasProtectedLastNight ? "is-disabled" : ""}`}
                          disabled={(room.ownActionComplete && room.ownRole !== "wolf") || wasProtectedLastNight}
                          key={player.id}
                          type="button"
                          onClick={() => void selectTarget(player.id)}
                        >
                          <span>{player.avatar}</span><strong>{player.name}</strong>
                          {selectedPlayer === player.id && <Check size={14} />}
                          {room.ownRole === "wolf" && room.wolfTargetPlayerId === player.id && <span className="wolf-vote-marker"><PawPrint size={13} /> Sói đang nhắm</span>}
                          {wasProtectedLastNight && <small>Không thể bảo vệ người này vì đã được bảo vệ ở đêm trước</small>}
                        </button>
                      );
                    })}
                  </div>
                  {room.ownRole === "guard" && (
                    <button
                      className="button button-primary"
                      disabled={room.ownActionComplete || !selectedPlayer || selectedPlayer === guardPreviousTarget}
                      type="button"
                      onClick={() => selectedPlayer && void game.nightAction(selectedPlayer)}
                    >Xác nhận bảo vệ</button>
                  )}
                  {room.phase === "night" && room.ownRole === "wolf" && me.alive && room.ownWolfActionClosed && !room.ownWolfAttackSkipped && (
                    <p className="lobby-hint">Thời gian hành động của Ma Sói đã kết thúc.</p>
                  )}
                  {!room.ownActionComplete && <p className="lobby-hint">{room.ownRole === "guard" ? "Bạn có thể chọn chính mình. Mục tiêu đêm trước không thể được chọn lại." : "Chọn một người để hoàn tất hành động của bạn."}</p>}
                </section>
              )}

              {room.phase === "night" && !room.nightActionsClosed && me.alive && room.ownRole === "witch" && room.ownWitchState && (
                <section className="room-panel action-panel special-action-panel">
                  <div className="panel-heading">
                    <div><h2>Dùng thuốc</h2><p>
                      {room.ownWitchState.wolfAttackPending
                        ? `Người bị Sói cắn: ${room.ownWitchState.wolfVictimName ?? "chưa xác định"}.`
                        : "Đang chờ Ma Sói thống nhất mục tiêu."}
                    </p></div>
                    {room.ownActionComplete && <span className="action-done"><Check size={14} /> Đã chọn</span>}
                  </div>
                  <label className="special-choice">
                    <input
                      checked={witchSave}
                      disabled={!room.ownWitchState.healAvailable || !room.ownWitchState.wolfAttackPending || room.ownActionComplete}
                      type="checkbox"
                      onChange={(event) => setWitchSave(event.target.checked)}
                    />
                    Dùng bình cứu
                    {room.ownWitchState.wolfVictimName && (
                      <strong className="witch-victim-name">{room.ownWitchState.wolfVictimName}</strong>
                    )}
                  </label>
                  <label className="special-choice special-select">
                    <span>Dùng bình độc</span>
                    <select
                      disabled={!room.ownWitchState.poisonAvailable || room.ownActionComplete || (witchSave && !room.ownWitchState.canUseBothPotions)}
                      value={witchPoisonTarget ?? ""}
                      onChange={(event) => setWitchPoisonTarget(event.target.value || null)}
                    >
                      <option value="">Không dùng</option>
                      {availableTargets.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
                    </select>
                  </label>
                  <button
                    className="button button-primary"
                    disabled={room.ownActionComplete || (witchSave && !room.ownWitchState.canUseBothPotions && !!witchPoisonTarget)}
                    type="button"
                    onClick={() => void game.witchAction(witchSave, witchPoisonTarget)}
                  >Xác nhận lựa chọn</button>
                </section>
              )}

              {room.phase === "night" && !room.nightActionsClosed && room.ownCupidActionAvailable && (
                <section className="room-panel action-panel special-action-panel">
                  <div className="panel-heading"><div><h2>Ghép đôi</h2><p>Chọn hai người sẽ cùng chia sẻ vận mệnh.</p></div></div>
                  <label className="special-select"><span>Người thứ nhất</span>
                    <select value={cupidFirst} onChange={(event) => {
                      setCupidFirst(event.target.value);
                      if (event.target.value === cupidSecond) setCupidSecond("");
                    }}>
                      <option value="">Chọn người chơi</option>
                      {alivePlayers.filter((player) => room.rules.cupidCanChooseSelf || player.id !== me.id).map((player) =>
                        <option key={player.id} value={player.id}>{player.name}</option>
                      )}
                    </select>
                  </label>
                  <label className="special-select"><span>Người thứ hai</span>
                    <select value={cupidSecond} onChange={(event) => setCupidSecond(event.target.value)}>
                      <option value="">Chọn người chơi</option>
                      {alivePlayers.filter((player) => player.id !== cupidFirst && (room.rules.cupidCanChooseSelf || player.id !== me.id)).map((player) =>
                        <option key={player.id} value={player.id}>{player.name}</option>
                      )}
                    </select>
                  </label>
                  <button
                    className="button button-primary"
                    disabled={!cupidFirst || !cupidSecond || cupidFirst === cupidSecond}
                    type="button"
                    onClick={() => void game.cupidPair(cupidFirst, cupidSecond)}
                  >Xác nhận cặp đôi</button>
                </section>
              )}

              {room.phase === "night" && room.ownMediumRevivalOpen && me.alive && (
                <section className="room-panel action-panel special-action-panel medium-revival-panel">
                  <div className="panel-heading">
                    <div><h2>Hồi sinh một người</h2><p>Chọn người đã chết. Kỹ năng chỉ dùng được một lần trong ván.</p></div>
                    {secondsLeft !== null && <span className="lobby-count">Còn {secondsLeft} giây</span>}
                  </div>
                  <div className="action-targets">
                    {room.players.filter((player) => !player.alive).map((player) => (
                      <button
                        className={`target-card ${mediumRevivalTarget === player.id ? "is-selected" : ""}`}
                        key={player.id}
                        type="button"
                        onClick={() => setMediumRevivalTarget(player.id)}
                      >
                        <span>{player.avatar}</span><strong>{player.name}</strong>
                        {mediumRevivalTarget === player.id && <Check size={14} />}
                        <small>{player.revealedRole ? formatRole(player.revealedRole) : "Đã chết"}</small>
                      </button>
                    ))}
                  </div>
                  <div className="hunter-actions">
                    {mediumRevivalTarget && (
                      <>
                        <button className="button button-outline" type="button" onClick={() => setMediumRevivalTarget(null)}>
                          Hủy lựa chọn
                        </button>
                        <button className="button button-primary" type="button" onClick={() => void confirmMediumRevival()}>
                          Xác nhận hồi sinh
                        </button>
                      </>
                    )}
                    <button className="button button-outline" type="button" onClick={() => void skipMediumRevival()}>
                      Không hồi sinh đêm nay
                    </button>
                  </div>
                </section>
              )}

              {room.phase === "hunter" && room.ownHunterActionPending && (
                <section className="room-panel action-panel special-action-panel">
                  <div className="panel-heading"><div><h2>Phát bắn cuối cùng</h2><p>Chọn một người còn sống. Mục tiêu không thể là chính bạn.</p></div></div>
                  <div className="action-targets">
                    {alivePlayers.map((player) => (
                      <button
                        className={`target-card ${selectedPlayer === player.id ? "is-selected" : ""}`}
                        key={player.id}
                        type="button"
                        onClick={() => setSelectedPlayer(player.id)}
                      ><span>{player.avatar}</span><strong>{player.name}</strong>{selectedPlayer === player.id && <Check size={14} />}</button>
                    ))}
                  </div>
                  <div className="hunter-actions">
                    <button className="button button-primary" disabled={!selectedPlayer} type="button" onClick={() => void game.hunterAction(selectedPlayer)}>
                      <Crosshair size={15} /> Bắn mục tiêu
                    </button>
                    {room.ownHunterMaySkip && <button className="button button-outline" type="button" onClick={() => void game.hunterAction(null)}>Bỏ lượt bắn</button>}
                  </div>
                </section>
              )}

              {room.phase === "vote" && me.alive && (
                <section className="room-panel vote-panel">
                  <header className="vote-panel-heading">
                    <div>
                      <p className="section-kicker">NGÀY {room.day} · DÂN LÀNG QUYẾT ĐỊNH</p>
                      <h2>THỜI GIAN BIỂU QUYẾT</h2>
                      <p>Chọn một người còn sống để treo cổ. Phiếu của bạn được giữ kín; vòng sẽ kết thúc khi mọi người đã bỏ phiếu hoặc hết giờ.</p>
                    </div>
                    <div className="vote-live-stats">
                      <span className={`vote-countdown ${secondsLeft !== null && secondsLeft <= 10 ? "is-urgent" : ""}`}>
                        <small>CÒN LẠI</small>
                        <strong>{secondsLeft === null ? "--:--" : `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`}</strong>
                      </span>
                      <span className="vote-alive-count"><Users size={15} /><strong>{alivePlayers.length}</strong><small>còn sống</small></span>
                    </div>
                  </header>
                  <div className="vote-private-status" role="status">
                    <Shield size={16} />
                    <span>{room.ownHasVoted ? "BẠN ĐÃ BỎ PHIẾU" : "LÁ PHIẾU RIÊNG TƯ"}</span>
                    <small>{room.ownHasVoted ? "Có thể cập nhật đến hết giờ." : "Chưa ai thấy bạn đã chọn ai."}</small>
                  </div>
                  <div className="vote-player-grid">
                    {alivePlayers.map((player, index) => {
                      const isMe = player.id === me.id;
                      const isSelected = selectedVoteTarget === player.id;
                      return (
                        <button
                          className={`vote-player-card ${isSelected ? "is-selected" : ""} ${isMe ? "is-self" : ""}`}
                          disabled={isMe || secondsLeft === 0 || !game.connected}
                          key={player.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => setSelectedVoteTarget(player.id)}
                        >
                          <span className="vote-player-number">{String(index + 1).padStart(2, "0")}</span>
                          <span className="vote-player-avatar">{player.avatar}</span>
                          <strong>{player.name}{isMe && <small>CHÍNH BẠN</small>}</strong>
                          <span className={`vote-player-state ${isMe ? "" : "is-alive"}`}>{isMe ? "Không thể tự chọn" : "ĐANG SỐNG"}</span>
                          {isSelected && <span className="vote-player-selected"><Vote size={17} /> ĐANG CHỌN</span>}
                        </button>
                      );
                    })}
                  </div>
                  <div className="vote-controls">
                    <button
                      className={`vote-abstain ${selectedVoteTarget === null ? "is-selected" : ""}`}
                      disabled={secondsLeft === 0 || !game.connected}
                      type="button"
                      aria-pressed={selectedVoteTarget === null}
                      onClick={() => setSelectedVoteTarget(null)}
                    >Bỏ phiếu trắng</button>
                    <div className="vote-confirm-actions">
                      {selectedVoteTarget !== undefined && (
                        <button
                          className="button button-outline vote-cancel"
                          disabled={voteSubmitting}
                          type="button"
                          onClick={() => setSelectedVoteTarget(room.ownHasVoted ? room.ownVote : undefined)}
                        >HỦY LỰA CHỌN</button>
                      )}
                      <button
                        className="button button-primary vote-confirm"
                        disabled={
                          selectedVoteTarget === undefined ||
                          voteSubmitting ||
                          secondsLeft === 0 ||
                          (room.ownHasVoted && room.ownVote === selectedVoteTarget) ||
                          !game.connected
                        }
                        type="button"
                        onClick={() => void confirmVote()}
                      >
                        <Vote size={17} /> {voteSubmitting ? "ĐANG GỬI..." : room.ownHasVoted ? "CẬP NHẬT PHIẾU" : "XÁC NHẬN BỎ PHIẾU"}
                      </button>
                    </div>
                  </div>
                </section>
              )}
              {room.phase !== "vote" && latestVoteResult && <VoteResultsPanel result={latestVoteResult} />}

              {room.phase === "day" && isHost && (
                <div className="advance-row">
                  <p>Chủ phòng có thể kết thúc thảo luận để mở biểu quyết.</p>
                  <button className="button button-primary" type="button" onClick={() => void game.advance()}>
                    <Vote size={16} /> Bắt đầu biểu quyết
                  </button>
                </div>
              )}

            </>
          )}

          <section className="room-panel event-panel">
            <h2>Diễn biến</h2>
            {room.events.length === 0 ? <p>Chưa có diễn biến nào.</p> : (
              <ol>{room.events.slice(-6).reverse().map((event) => <li key={event.id}>{event.text}</li>)}</ol>
            )}
          </section>
        </section>

        <aside className="room-sidebar">
          <section className="room-panel chat-panel">
            <div className="panel-heading"><div><h2>{channel ? channelName(channel) : "Trò chuyện"}</h2><p>
              {room.phase === "night" ? "Kênh trò chuyện riêng theo vai trò" : "Tin nhắn chỉ hiển thị với đúng nhóm"}
            </p></div></div>
            <div className="chat-messages" aria-live="polite">
              {room.messages.length === 0 && <p className="chat-empty">Chưa có tin nhắn. Hãy bắt đầu câu chuyện.</p>}
              {room.messages.map((item) => (
                <article className={`chat-message ${item.playerId === me.id ? "own-message" : ""}`} key={item.id}>
                  <span className="chat-avatar">{item.avatar}</span>
                  <div><div className="chat-meta"><strong>{item.name}</strong><time>{new Date(item.sentAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</time></div>
                    <p>{item.text}</p></div>
                </article>
              ))}
            </div>
            {channel ? (
              <form className="chat-form" onSubmit={(event) => void handleChat(event)}>
                <input maxLength={500} placeholder="Nhập tin nhắn..." value={message} onChange={(event) => setMessage(event.target.value)} />
                <button type="submit" disabled={!message.trim()} aria-label="Gửi tin nhắn"><Send size={16} /></button>
              </form>
            ) : <p className="chat-locked">Kênh trò chuyện chưa mở ở giai đoạn này.</p>}
          </section>
      <VoiceControlPanel
        players={room.players}
        playerId={me.id}
        connected={game.connected}
        voice={game.voice}
      />
        </aside>
      </div>
      {showRoleReveal && role && room.phase !== "lobby" && (
        <RoleRevealAnimation
          role={role}
          onConfirm={() => {
            sessionStorage.setItem(`werewolf.role-reveal.v1:${room.code}:${me.id}`, "acknowledged");
            setShowRoleReveal(false);
          }}
        />
      )}
      <PersonalStatusOverlay
        status={game.personalStatus}
        onClose={game.dismissPersonalStatus}
      />
    </main>
  );
}
