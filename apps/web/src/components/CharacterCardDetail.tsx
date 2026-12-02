import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { RoleDefinition } from "@werewolf/shared";
import { FactionMark } from "./CharacterCard";

export function CharacterCardDetail({
  role,
  onClose
}: {
  role: RoleDefinition;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    closeRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="character-detail-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className={`character-detail character-detail--${role.faction}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="character-detail-title"
      >
        <button ref={closeRef} className="character-detail-close" type="button" aria-label="Đóng chi tiết thẻ" onClick={onClose}>
          <X size={20} />
        </button>
        <div className="character-detail-art">
          {!imageFailed ? (
            <img
              alt={`Minh họa nhân vật ${role.title}`}
              src={`${import.meta.env.BASE_URL}${role.illustration}`}
              onError={() => setImageFailed(true)}
            />
          ) : (
            <div className="character-art-fallback character-art-fallback--large" aria-hidden="true">
              <FactionMark faction={role.faction} />
            </div>
          )}
        </div>
        <div className="character-detail-copy">
          <span className="character-card-faction"><FactionMark faction={role.faction} />{role.factionName}</span>
          <p className="section-kicker">CHARACTER PROFILE</p>
          <h2 id="character-detail-title">{role.title}</h2>
          <p className="character-detail-english">{role.englishName}</p>
          <p className="character-detail-description">{role.description}</p>
          <h3>Kỹ năng</h3>
          <p>{role.ability}</p>
          <h3>Hướng dẫn</h3>
          <p>{role.instructions}</p>
        </div>
      </section>
    </div>
  );
}
