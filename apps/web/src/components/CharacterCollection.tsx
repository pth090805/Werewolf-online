import { PawPrint, Search, Shield, Sparkles, Users, X } from "lucide-react";
import { useMemo, useState } from "react";
import { ROLE_DEFINITIONS, type RoleDefinition, type RoleFaction } from "@werewolf/shared";
import { CharacterCard } from "./CharacterCard";
import { CharacterCardDetail } from "./CharacterCardDetail";

type FactionFilter = RoleFaction | "all";

const factionFilters: { id: FactionFilter; title: string; icon: typeof Shield }[] = [
  { id: "all", title: "Tất cả", icon: Users },
  { id: "village", title: "Phe Dân", icon: Shield },
  { id: "wolves", title: "Phe Sói", icon: PawPrint },
  { id: "neutral", title: "Độc lập", icon: Sparkles }
];

export function CharacterCollection() {
  const [faction, setFaction] = useState<FactionFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedRole, setSelectedRole] = useState<RoleDefinition | null>(null);
  const filteredRoles = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("vi");
    return ROLE_DEFINITIONS.filter((role) => {
      const matchesFaction = faction === "all" || role.faction === faction;
      const matchesQuery = !query ||
        role.title.toLocaleLowerCase("vi").includes(query) ||
        role.englishName.toLocaleLowerCase("en").includes(query) ||
        role.factionName.toLocaleLowerCase("vi").includes(query);
      return matchesFaction && matchesQuery;
    });
  }, [faction, search]);

  const filterRoles = (nextFaction: FactionFilter) => {
    setFaction(nextFaction);
  };

  return (
    <>
      <section className="character-collection section-shell" id="character-collection">
        <div className="character-collection-heading">
          <div>
            <p className="section-kicker">THE ROLES OF THE VILLAGE</p>
            <h2>CHARACTER <span>COLLECTION</span></h2>
            <p>Khám phá hồ sơ, kỹ năng và cách chơi của các nhân vật trong game.</p>
          </div>
          <div className="collection-total"><strong>{filteredRoles.length}</strong><span>thẻ nhân vật</span></div>
        </div>

        <div className="character-collection-controls">
          <div className="character-search">
            <Search size={18} aria-hidden="true" />
            <input
              aria-label="Tìm kiếm nhân vật"
              placeholder="Tìm tên nhân vật..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {search && (
              <button type="button" aria-label="Xóa tìm kiếm" onClick={() => setSearch("")}>
                <X size={17} />
              </button>
            )}
          </div>
          <div className="character-filters" aria-label="Lọc phe nhân vật">
            {factionFilters.map((filter) => {
              const Icon = filter.icon;
              return (
                <button
                  key={filter.id}
                  className={faction === filter.id ? "is-active" : ""}
                  type="button"
                  aria-pressed={faction === filter.id}
                  onClick={() => filterRoles(filter.id)}
                >
                  <Icon size={15} aria-hidden="true" />{filter.title}
                </button>
              );
            })}
          </div>
        </div>

        {filteredRoles.length ? (
          <div className="character-collection-grid">
            {filteredRoles.map((role) => (
              <CharacterCard key={role.id} role={role} onSelect={setSelectedRole} />
            ))}
          </div>
        ) : (
          <div className="character-empty">
            <p>Không tìm thấy nhân vật phù hợp.</p>
            <button type="button" onClick={() => { setSearch(""); filterRoles("all"); }}>
              Xóa bộ lọc
            </button>
          </div>
        )}
        <p className="collection-privacy-note">
          Bộ sưu tập chỉ mô tả vai trò công khai, không tiết lộ ai đang giữ vai trò trong ván hiện tại.
        </p>
      </section>
      {selectedRole && <CharacterCardDetail role={selectedRole} onClose={() => setSelectedRole(null)} />}
    </>
  );
}
