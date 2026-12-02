import { PawPrint, Shield, Sparkles } from "lucide-react";
import { useState } from "react";
import type { RoleDefinition, RoleFaction } from "@werewolf/shared";

export function FactionMark({ faction }: { faction: RoleFaction }) {
  if (faction === "wolves") return <PawPrint aria-hidden="true" size={16} />;
  if (faction === "neutral") return <Sparkles aria-hidden="true" size={16} />;
  return <Shield aria-hidden="true" size={16} />;
}

export function CharacterCard({
  role,
  onSelect
}: {
  role: RoleDefinition;
  onSelect: (role: RoleDefinition) => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <button
      className={`character-card character-card--${role.faction}`}
      type="button"
      aria-label={`Xem thẻ ${role.title}, ${role.englishName}`}
      onClick={() => onSelect(role)}
    >
      <span className="character-card-art">
        {!imageFailed ? (
          <img
            alt=""
            loading="lazy"
            src={`${import.meta.env.BASE_URL}${role.illustration}`}
            onError={() => setImageFailed(true)}
          />
        ) : (
          <span className="character-art-fallback" aria-hidden="true">
            <FactionMark faction={role.faction} />
          </span>
        )}
      </span>
      <span className="character-card-copy">
        <span className="character-card-faction"><FactionMark faction={role.faction} />{role.factionName}</span>
        <strong>{role.title}</strong>
        <span className="character-card-english">{role.englishName}</span>
      </span>
      <span className="character-card-open">Xem hồ sơ</span>
    </button>
  );
}
