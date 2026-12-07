import { Skull, Sparkles } from "lucide-react";
import { useEffect } from "react";
import type { PersonalStatusEvent } from "@werewolf/shared";

function causeMessage(cause: PersonalStatusEvent["cause"]) {
  if (cause === "wolf") return "Bạn đã bị Ma Sói sát hại trong đêm.";
  if (cause === "vote") return "Bạn đã bị dân làng biểu quyết treo cổ.";
  if (cause === "poison") return "Bạn đã bị Phù thủy đầu độc.";
  return "Bạn đã bị loại bởi một kỹ năng đặc biệt.";
}

export function PersonalStatusOverlay({
  status,
  onClose
}: {
  status: PersonalStatusEvent | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(onClose, 4500);
    return () => window.clearTimeout(timer);
  }, [status, onClose]);

  if (!status) return null;
  const isRevival = status.kind === "revival";

  return (
    <div className={`personal-status-overlay ${isRevival ? "is-revival" : "is-death"}`} role="alertdialog" aria-modal="true">
      <div className="personal-status-backdrop" />
      <div className="personal-status-card">
        <div className="personal-status-icon" aria-hidden="true">
          {isRevival ? <Sparkles /> : <Skull />}
        </div>
        <strong>{isRevival ? "BẠN ĐÃ ĐƯỢC HỒI SINH!" : "BẠN ĐÃ CHẾT!"}</strong>
        <p>{isRevival ? "Thầy đồng đã đưa linh hồn của bạn trở lại." : causeMessage(status.cause)}</p>
        <span>{status.roleTitle}</span>
        <button type="button" onClick={onClose}>Đã hiểu</button>
      </div>
    </div>
  );
}
