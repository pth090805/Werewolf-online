import type { CSSProperties } from "react";
import { Moon, Sparkles } from "lucide-react";
import type { GamePhase, PlayerView } from "@werewolf/shared";
import { PlayerSeat } from "./PlayerSeat";

export interface GameTableProps {
  players: PlayerView[];
  phase: GamePhase;
  selfPlayerId: string;
  wolfTeammateIds?: string[];
  wolfTargetPlayerId?: string;
  ownVoteSelection?: string | null;
  ownLoverPlayerId?: string;
  speakingPlayerIds?: string[];
  newlyDeadPlayerIds: string[];
}

export function GameTable({
  players,
  phase,
  selfPlayerId,
  wolfTeammateIds = [],
  wolfTargetPlayerId,
  ownVoteSelection,
  ownLoverPlayerId,
  speakingPlayerIds = [],
  newlyDeadPlayerIds
}: GameTableProps) {
  const seatCount = players.length;
  const radiusX = seatCount > 8 ? 39 : 42;
  const radiusY = 41;

  return (
    <section className={`game-table-scene ${seatCount > 8 ? "has-many-seats" : ""}`} data-phase={phase} aria-label="Bàn chơi">
      <div className="game-table-surface" aria-hidden="true">
        <div className="game-table-rune game-table-rune-outer" />
        <div className="game-table-rune game-table-rune-inner" />
        <span className="game-table-center-mark"><Moon size={24} /><Sparkles size={12} /></span>
        <span className="game-table-caption">VÒNG TRÒN CỦA NGÔI LÀNG</span>
      </div>
      {players.map((player, index) => {
        const angle = -Math.PI / 2 + (index * Math.PI * 2) / Math.max(seatCount, 1);
        const seatStyle = {
          left: `${50 + Math.cos(angle) * radiusX}%`,
          top: `${50 + Math.sin(angle) * radiusY}%`
        } satisfies CSSProperties;

        return (
          <PlayerSeat
            key={player.id}
            player={player}
            seatNumber={index + 1}
            isSelf={player.id === selfPlayerId}
            isWolfTeammate={wolfTeammateIds.includes(player.id)}
            isWolfTarget={player.alive && player.id === wolfTargetPlayerId}
            isOwnVoteSelection={player.alive && player.id === ownVoteSelection}
            isOwnLover={player.alive && (player.id === ownLoverPlayerId || (player.id === selfPlayerId && !!ownLoverPlayerId))}
            isNewlyDead={newlyDeadPlayerIds.includes(player.id)}
            isSpeaking={speakingPlayerIds.includes(player.id)}
            style={seatStyle}
          />
        );
      })}
    </section>
  );
}
