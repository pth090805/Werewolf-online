import {
  ArrowDown,
  ArrowLeft,
  Check,
  Clipboard,
  Crown,
  Crosshair,
  DoorOpen,
  FlaskConical,
  Heart,
  Moon,
  Send,
  Shield,
  Skull,
  Sun,
  Users,
  Vote,
  WandSparkles,
  type LucideIcon
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChatChannel, PlayerRole } from "@werewolf/shared";
import type { useRoomGame } from "../hooks/useRoomGame";
import type { Theme } from "../hooks/useTheme";
import { RoleConfigurator } from "./RoleConfigurator";

type GameSession = ReturnType<typeof useRoomGame>;

const roleInfo: Record<PlayerRole, { title: string; team: string; description: string; icon: LucideIcon }> = {
  villager: {
    title: "Dân làng",
    team: "PHE DÂN",
    description: "Không có kỹ năng ban đêm. Dùng suy luận và lá phiếu để tìm Ma Sói.",
    icon: Users
  },
  wolf: {
    title: "Ma Sói",
    team: "PHE SÓI",
    description: "Ban đêm, cùng Sói chọn một người để cắn. Ban ngày hãy hòa vào dân làng.",
    icon: Skull
  },
  seer: {
    title: "Tiên tri",
    team: "PHE DÂN",
    description: "Mỗi đêm chọn một người để điều tra. Kết quả chỉ mình bạn nhìn thấy.",
    icon: Moon
  },
  guard: {
    title: "Bảo vệ",
    team: "PHE DÂN",
    description: "Mỗi đêm bảo vệ một người khỏi Sói. Không thể bảo vệ cùng một người hai đêm liên tiếp.",
    icon: Shield
  },
  witch: {
    title: "Phù thủy",
    team: "PHE DÂN",
    description: "Có một bình cứu và một bình độc, mỗi bình chỉ dùng một lần trong ván.",
    icon: FlaskConical
  },
  hunter: {
    title: "Thợ săn",
    team: "PHE DÂN",
    description: "Khi chết, được chọn một người còn sống để bắn.",
    icon: Crosshair
  },
  cupid: {
    title: "Cupid",
    team: "PHE DÂN",
    description: "Đêm đầu tiên ghép đôi hai người; nếu khác phe, họ cùng thắng khi là hai người cuối.",
    icon: Heart
  },
  cursed: {
    title: "Dân làng bị nguyền",
    team: "PHE DÂN",
    description: "Nếu bị Sói tấn công, hóa thành Ma Sói thay vì chết.",
    icon: WandSparkles
  }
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
  if (!alive) return "dead";
  if (room.phase === "night" && room.ownRole === "wolf") return "wolves";
  if (room.phase === "day") return "public";
  return null;
}

function channelName(channel: ChatChannel) {
  if (channel === "wolves") return "Kênh Ma Sói";
  if (channel === "dead") return "Kênh người đã chết";
  return channel === "lobby" ? "Trò chuyện sảnh" : "Trò chuyện công khai";
}

function formatRole(role: PlayerRole) {
  return roleInfo[role].title;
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
  const { room, playerId } = game;
  const [now, setNow] = useState(performance.now());
  const [showDiscussionEnded, setShowDiscussionEnded] = useState(false);
  const previousPhase = useRef<string | null>(null);
  const [message, setMessage] = useState("");
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);
  const [witchSave, setWitchSave] = useState(false);
  const [witchPoisonTarget, setWitchPoisonTarget] = useState<string | null>(null);
  const [cupidFirst, setCupidFirst] = useState("");
  const [cupidSecond, setCupidSecond] = useState("");
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setWitchSave(false);
    setWitchPoisonTarget(null);
  }, [room?.code, room?.day, room?.phase]);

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

  const role = room.ownRole ? roleInfo[room.ownRole] : null;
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
    } else if (room.phase === "vote") {
      await game.vote(targetId);
    }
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

              {role && (
                <section className="role-card">
                  <div className="role-card-icon"><role.icon size={22} /></div>
                  <div>
                    <span>{role.team}</span>
                    <h2>Vai trò của bạn: {role.title}</h2>
                    <p>{role.description}</p>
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

              {game.privateNotice && (
                <div className="private-notice" role="status">
                  <Shield size={16} /><span>{game.privateNotice}</span>
                  <button type="button" aria-label="Đóng thông báo" onClick={game.dismissPrivateNotice}>×</button>
                </div>
              )}

              {room.phase === "night" && me.alive && role && ["wolf", "seer", "guard"].includes(room.ownRole ?? "") && (
                <section className="room-panel action-panel">
                  <div className="panel-heading">
                    <div><h2>{room.ownRole === "wolf" ? "Chọn nạn nhân" : room.ownRole === "seer" ? "Chọn người điều tra" : "Chọn người bảo vệ"}</h2>
                      <p>Chỉ bạn nhìn thấy lựa chọn này.</p></div>
                  </div>
                  <div className="action-targets">
                    {(room.ownRole === "guard" ? alivePlayers : availableTargets).map((player) => {
                      const wasProtectedLastNight = room.ownRole === "guard" && player.id === guardPreviousTarget;
                      return (
                        <button
                          className={`target-card ${selectedPlayer === player.id ? "is-selected" : ""} ${wasProtectedLastNight ? "is-disabled" : ""}`}
                          disabled={room.ownActionComplete || wasProtectedLastNight}
                          key={player.id}
                          type="button"
                          onClick={() => void selectTarget(player.id)}
                        >
                          <span>{player.avatar}</span><strong>{player.name}</strong>
                          {selectedPlayer === player.id && <Check size={14} />}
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
                  {!room.ownActionComplete && <p className="lobby-hint">{room.ownRole === "guard" ? "Bạn có thể chọn chính mình. Mục tiêu đêm trước không thể được chọn lại." : "Chọn một người để hoàn tất hành động của bạn."}</p>}
                </section>
              )}

              {room.phase === "night" && me.alive && room.ownRole === "witch" && room.ownWitchState && (
                <section className="room-panel action-panel special-action-panel">
                  <div className="panel-heading">
                    <div><h2>Dùng thuốc</h2><p>
                      {room.ownWitchState.wolfVictimPlayerId
                        ? `Sói nhắm vào ${room.players.find((player) => player.id === room.ownWitchState?.wolfVictimPlayerId)?.name ?? "một người"}.`
                        : "Đang chờ Ma Sói chọn mục tiêu."}
                    </p></div>
                    {room.ownActionComplete && <span className="action-done"><Check size={14} /> Đã chọn</span>}
                  </div>
                  <label className="special-choice">
                    <input
                      checked={witchSave}
                      disabled={!room.ownWitchState.healAvailable || !room.ownWitchState.wolfVictimPlayerId || room.ownActionComplete}
                      type="checkbox"
                      onChange={(event) => setWitchSave(event.target.checked)}
                    />
                    Dùng bình cứu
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

              {room.phase === "night" && room.ownCupidActionAvailable && (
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
                <section className="room-panel action-panel">
                  <div className="panel-heading"><div><h2>Bỏ phiếu treo cổ</h2><p>Lá phiếu của bạn được giữ kín.</p></div>
                    {room.ownHasVoted && <span className="action-done"><Check size={14} /> Đã bỏ phiếu</span>}
                  </div>
                  <div className="action-targets">
                    {availableTargets.map((player) => (
                      <button className={`target-card ${room.ownVote === player.id ? "is-selected" : ""}`} key={player.id} type="button" onClick={() => void game.vote(player.id)}>
                        <span>{player.avatar}</span><strong>{player.name}<small>{room.votesReceived[player.id] ?? 0} phiếu</small></strong>
                        {room.ownRole === "wolf" && room.wolfVoteTargetPlayerId === player.id && (
                          <span className="wolf-vote-marker" title="Mục tiêu Sói chọn đêm qua" aria-label="Mục tiêu Sói chọn đêm qua">
                            <ArrowDown size={16} aria-hidden="true" />
                          </span>
                        )}
                        {room.ownVote === player.id && <Check size={14} />}
                      </button>
                    ))}
                  </div>
                  <button className="abstain-button" type="button" onClick={() => void game.vote(null)}>Bỏ phiếu trắng</button>
                </section>
              )}

              {room.phase === "day" && isHost && (
                <div className="advance-row">
                  <p>Chủ phòng có thể kết thúc thảo luận để mở biểu quyết.</p>
                  <button className="button button-primary" type="button" onClick={() => void game.advance()}>
                    <Vote size={16} /> Bắt đầu biểu quyết
                  </button>
                </div>
              )}

              <section className="room-panel players-panel">
                <div className="panel-heading"><div><h2>Dân làng</h2><p>{alivePlayers.length} còn sống</p></div></div>
                <div className="players-grid game-players-grid">
                  {room.players.map((player) => (
                    <article className={`player-card ${player.alive ? "" : "is-dead"}`} key={player.id}>
                      <span className="player-avatar">{player.alive ? player.avatar : <Skull size={17} />}</span>
                      <span className="player-name">{player.name}{player.id === me.id ? " (bạn)" : ""}</span>
                      {player.id === room.hostPlayerId && <span className="player-tag host-tag"><Crown size={11} /> Chủ phòng</span>}
                      {room.wolfTeammateIds?.includes(player.id) && <span className="player-tag waiting-tag">Đồng đội Sói</span>}
                      {!player.alive && player.revealedRole && <span className="player-tag waiting-tag">{formatRole(player.revealedRole)}</span>}
                    </article>
                  ))}
                </div>
              </section>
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
        </aside>
      </div>
    </main>
  );
}
