import { Eye, FlaskConical, Heart, Moon, PawPrint, Shield, Skull, Sun, Vote } from "lucide-react";
import type { GamePhase, PlayerRole } from "@werewolf/shared";

export interface PhaseAnnouncement {
  id: string;
  kind: GamePhase | "death";
  names?: string[];
}

interface PhaseTransitionProps {
  phase: GamePhase;
  ownRole: PlayerRole | null;
  playerAlive: boolean;
  ownActionComplete: boolean;
  ownWitchActionAvailable: boolean;
  ownCupidActionAvailable: boolean;
  announcements: PhaseAnnouncement[];
}

function actionCue(
  role: PlayerRole | null,
  phase: GamePhase,
  alive: boolean,
  actionComplete: boolean,
  witchAvailable: boolean,
  cupidAvailable: boolean
) {
  if (phase !== "night" || !alive || !role) return null;
  if (role === "wolf") return { label: "MA SÓI THỨC DẬY", icon: PawPrint };
  if (actionComplete) return null;
  if (role === "seer") return { label: "TIÊN TRI ĐANG THỨC", icon: Eye };
  if (role === "guard") return { label: "BẢO VỆ ĐANG CANH GÁC", icon: Shield };
  if (role === "witch" && witchAvailable) return { label: "PHÙ THỦY ĐANG PHA CHẾ", icon: FlaskConical };
  if (role === "cupid" && cupidAvailable) return { label: "CUPID ĐANG GHÉP ĐÔI", icon: Heart };
  return null;
}

function announcementCopy(announcement: PhaseAnnouncement) {
  if (announcement.kind === "death") {
    const names = announcement.names ?? [];
    return {
      title: names.length === 1 ? `${names[0]} ĐÃ CHẾT` : `${names.length} NGƯỜI ĐÃ CHẾT`,
      subtitle: names.length > 1 ? names.join(" · ") : "Dân làng sẽ nhớ đến họ.",
      icon: Skull
    };
  }
  if (announcement.kind === "night") return { title: "ĐÊM XUỐNG", subtitle: "Ngôi làng chìm vào bóng tối.", icon: Moon };
  if (announcement.kind === "day") return { title: "TRỜI ĐÃ SÁNG", subtitle: "Dân làng thức dậy sau một đêm dài.", icon: Sun };
  if (announcement.kind === "vote") return { title: "THỜI GIAN BIỂU QUYẾT", subtitle: "Mỗi lá phiếu sẽ quyết định số phận của ngôi làng.", icon: Vote };
  if (announcement.kind === "hunter") return { title: "THỢ SĂN ĐANG HÀNH ĐỘNG", subtitle: "Phát bắn cuối cùng đang được xử lý.", icon: Eye };
  return { title: "GIAI ĐOẠN MỚI", subtitle: "Trạng thái ván chơi đã được máy chủ cập nhật.", icon: Moon };
}

export function PhaseTransition({
  phase,
  ownRole,
  playerAlive,
  ownActionComplete,
  ownWitchActionAvailable,
  ownCupidActionAvailable,
  announcements
}: PhaseTransitionProps) {
  const cue = actionCue(
    ownRole,
    phase,
    playerAlive,
    ownActionComplete,
    ownWitchActionAvailable,
    ownCupidActionAvailable
  );

  return (
    <>
      <div className={`game-world-sky phase-${phase}`} aria-hidden="true">
        <div className="game-world-stars" />
        <div className="game-world-moon" />
        <div className="game-world-sun" />
        <div className="game-world-cloud game-world-cloud-one" />
        <div className="game-world-cloud game-world-cloud-two" />
        <div className="game-world-mist game-world-mist-one" />
        <div className="game-world-mist game-world-mist-two" />
        <span className="game-world-candle game-world-candle-left"><i /></span>
        <span className="game-world-candle game-world-candle-right"><i /></span>
        {phase === "night" && ownRole === "wolf" && playerAlive && (
          <span className="game-world-wolf-eyes"><i /><i /></span>
        )}
      </div>
      {cue && (
        <div className={`night-action-cue night-action-cue-${ownRole}`} aria-live="polite">
          <cue.icon size={16} />
          <span>{cue.label}</span>
        </div>
      )}
      {announcements.map((announcement) => {
        const details = announcementCopy(announcement);
        const AnnouncementIcon = details.icon;
        const isStacked = announcements.length > 1;
        return (
          <div
            key={announcement.id}
            className={`phase-announcement phase-announcement-${announcement.kind} ${isStacked ? "is-stacked" : ""}`}
            role="status"
            aria-live={announcement.kind === "death" ? "assertive" : "polite"}
          >
            <span className="phase-announcement-icon"><AnnouncementIcon size={24} /></span>
            <span className="phase-announcement-copy">
              <strong>{details.title}</strong>
              <small>{details.subtitle}</small>
            </span>
          </div>
        );
      })}
    </>
  );
}
