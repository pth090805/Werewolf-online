import type { CSSProperties } from "react";
import { Crown, Heart, Mic, PawPrint, Skull, Target, Vote } from "lucide-react";
import type { PlayerView } from "@werewolf/shared";

export interface PlayerSeatProps {
  player: PlayerView;
  seatNumber: number;
  isSelf: boolean;
  isWolfTeammate: boolean;
  isWolfTarget: boolean;
  isOwnVoteSelection: boolean;
  isOwnLover: boolean;
  isNewlyDead: boolean;
  isSpeaking?: boolean;
  style: CSSProperties;
}

export function PlayerSeat({
  player,
  seatNumber,
  isSelf,
  isWolfTeammate,
  isWolfTarget,
  isOwnVoteSelection,
  isOwnLover,
  isNewlyDead,
  isSpeaking = false,
  style
}: PlayerSeatProps) {
  const classes = [
    "game-player-seat",
    player.alive ? "is-alive" : "is-dead",
    isSelf ? "is-self" : "",
    isWolfTarget && player.alive ? "is-wolf-target" : "",
    isOwnVoteSelection && player.alive ? "is-own-vote-selection" : "",
    isOwnLover && player.alive ? "is-own-lover" : "",
    isNewlyDead ? "is-newly-dead" : "",
    isSpeaking ? "is-speaking" : ""
  ].filter(Boolean).join(" ");

  return (
    <article
      className={classes}
      style={style}
      aria-label={`Ghế ${seatNumber}: ${player.name}, ${player.alive ? "còn sống" : "đã chết"}`}
    >
      <span className="game-seat-number">GHẾ {String(seatNumber).padStart(2, "0")}</span>
      <span className="game-seat-avatar">
        {player.avatar}
        {!player.alive && <span className="game-seat-skull"><Skull size={15} /></span>}
        {player.isHost && <span className="game-seat-host" aria-label="Chủ phòng"><Crown size={12} /></span>}
        {isSpeaking && <span className="game-seat-microphone" aria-label="Đang nói" title="Đang nói"><Mic size={12} /></span>}
      </span>
      <strong className="game-seat-name" title={player.name}>{player.name}</strong>
      <span className="game-seat-status">{player.alive ? "CÒN SỐNG" : "ĐÃ CHẾT"}</span>
      {isWolfTeammate && player.alive && (
        <span className="game-seat-badge is-wolf-teammate"><PawPrint size={12} /> ĐỒNG ĐỘI</span>
      )}
      {isWolfTarget && player.alive && (
        <span className="game-seat-badge is-wolf-target-badge"><Target size={12} /> BỊ NHẮM</span>
      )}
      {isOwnVoteSelection && player.alive && (
        <span className="game-seat-badge is-vote-selection"><Vote size={12} /> PHIẾU CỦA BẠN</span>
      )}
      {isOwnLover && player.alive && (
        <span className="game-seat-heart" aria-label="Người thương"><Heart size={13} fill="currentColor" /></span>
      )}
    </article>
  );
}
