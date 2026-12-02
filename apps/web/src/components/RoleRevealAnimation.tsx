import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import type { RoleDefinition } from "@werewolf/shared";
import { FactionMark } from "./CharacterCard";

export function RoleRevealAnimation({
  role,
  onConfirm
}: {
  role: RoleDefinition & { icon: LucideIcon };
  onConfirm: () => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const Icon = role.icon;

  useEffect(() => {
    const timer = window.setTimeout(() => setFlipped(true), 500);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (flipped) confirmRef.current?.focus();
  }, [flipped]);

  return (
    <div className="role-reveal-backdrop">
      <section className="role-reveal-content" role="dialog" aria-modal="true" aria-labelledby="role-reveal-title">
        <p className="section-kicker">VAI TRÒ CỦA BẠN</p>
        <div className={`role-reveal-card character-card--${role.faction} ${flipped ? "is-flipped" : ""}`}>
          <div className="role-reveal-card-inner">
            <div className="role-reveal-back" aria-hidden="true">
              <span className="role-reveal-back-emblem"><Icon size={42} /></span>
              <span>WEREWOLF ONLINE</span>
              <small>THẺ VAI TRÒ BÍ MẬT</small>
            </div>
            <div className="role-reveal-front">
              {!imageFailed ? (
                <img
                  alt=""
                  src={`${import.meta.env.BASE_URL}${role.illustration}`}
                  onError={() => setImageFailed(true)}
                />
              ) : (
                <span className="character-art-fallback" aria-hidden="true"><Icon size={48} /></span>
              )}
              <span className="role-reveal-faction"><FactionMark faction={role.faction} />{role.factionName}</span>
              <h1 id="role-reveal-title">{role.title}</h1>
              <p className="role-reveal-english">{role.englishName}</p>
              <p className="role-reveal-ability">{role.ability}</p>
              <p className="role-reveal-instructions">{role.instructions}</p>
            </div>
          </div>
        </div>
        <button ref={confirmRef} className="button button-primary role-reveal-confirm" type="button" disabled={!flipped} onClick={onConfirm}>
          <Check size={18} /> ĐÃ HIỂU
        </button>
      </section>
    </div>
  );
}
