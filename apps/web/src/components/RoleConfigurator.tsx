import { Minus, Plus, SlidersHorizontal, Sparkles } from "lucide-react";
import type { RoleCounts, RolePreset, RoomRules, RoomSnapshot } from "@werewolf/shared";

interface RoleConfiguratorProps {
  room: RoomSnapshot;
  isHost: boolean;
  onUpdate: (settings: {
    capacity: number;
    roleCounts: RoleCounts;
    rolePreset: RolePreset;
    rules: RoomRules;
  }) => Promise<boolean>;
}

const roleOptions: { key: keyof RoleCounts; title: string; description: string; maximum: number }[] = [
  { key: "wolf", title: "Ma Sói", description: "Chọn nạn nhân trong đêm.", maximum: 12 },
  { key: "seer", title: "Tiên tri", description: "Mỗi đêm điều tra một người.", maximum: 1 },
  { key: "guard", title: "Bảo vệ", description: "Chặn đòn tấn công của Sói.", maximum: 1 },
  { key: "witch", title: "Phù thủy", description: "Một bình cứu và một bình độc.", maximum: 1 },
  { key: "hunter", title: "Thợ săn", description: "Có thể bắn khi bị loại.", maximum: 1 },
  { key: "cupid", title: "Cupid", description: "Ghép đôi hai người đêm đầu.", maximum: 1 },
  { key: "cursed", title: "Dân làng bị nguyền", description: "Bị Sói cắn sẽ hóa thành Sói.", maximum: 1 },
  { key: "villager", title: "Dân làng", description: "Dùng thảo luận và biểu quyết.", maximum: 12 }
];

const presetNames: Record<RolePreset, string> = {
  basic: "Cơ bản",
  balanced: "Cân bằng",
  skills: "Nhiều kỹ năng",
  custom: "Tùy chỉnh"
};

function countsForPreset(capacity: number, preset: Exclude<RolePreset, "custom">): RoleCounts {
  const counts: RoleCounts = {
    villager: 0,
    wolf: 2,
    seer: 1,
    guard: 0,
    witch: 0,
    hunter: 0,
    cupid: 0,
    cursed: 0
  };
  if (preset === "balanced") {
    counts.guard = 1;
    counts.hunter = 1;
  } else if (preset === "skills") {
    counts.witch = 1;
    counts.hunter = 1;
  }
  counts.villager =
    capacity - Object.entries(counts).reduce((total, [role, count]) => total + (role === "villager" ? 0 : count), 0);
  return counts;
}

export function RoleConfigurator({ room, isHost, onUpdate }: RoleConfiguratorProps) {
  const nonVillagerCount = room.configuredRoleTotal - room.roleCounts.villager;

  const update = (settings: {
    capacity?: number;
    roleCounts?: RoleCounts;
    rolePreset?: RolePreset;
    rules?: RoomRules;
  }) =>
    onUpdate({
      capacity: settings.capacity ?? room.capacity,
      roleCounts: settings.roleCounts ?? room.roleCounts,
      rolePreset: settings.rolePreset ?? room.rolePreset,
      rules: settings.rules ?? room.rules
    });

  const changePreset = (preset: RolePreset) => {
    if (preset === "custom") {
      void update({ rolePreset: preset });
    } else {
      void update({ rolePreset: preset, roleCounts: countsForPreset(room.capacity, preset) });
    }
  };

  const changeRoleCount = (role: keyof RoleCounts, delta: number) => {
    const current = room.roleCounts[role];
    const maximum = role === "wolf"
      ? room.capacity - 1
      : role === "villager"
        ? room.capacity
        : roleOptions.find((item) => item.key === role)!.maximum;
    const nextCount = current + delta;
    if (nextCount < (role === "wolf" ? 1 : 0) || nextCount > maximum) return;

    const counts = { ...room.roleCounts, [role]: nextCount };
    if (role !== "villager") {
      if (delta > 0 && counts.villager > 0) counts.villager -= 1;
      else if (delta < 0 && counts.villager < room.capacity) counts.villager += 1;
      else if (delta > 0 && room.configuredRoleTotal >= room.capacity) return;
    }
    void update({ rolePreset: "custom", roleCounts: counts });
  };

  const changeCapacity = (capacity: number) => {
    let counts = room.roleCounts;
    let preset = room.rolePreset;
    if (preset !== "custom") {
      counts = countsForPreset(capacity, preset);
    } else {
      const nonVillagers = Object.entries(counts).reduce(
        (total, [role, count]) => total + (role === "villager" ? 0 : count),
        0
      );
      if (nonVillagers > capacity) return;
      counts = { ...counts, villager: capacity - nonVillagers };
    }
    void update({ capacity, roleCounts: counts, rolePreset: preset });
  };

  const changeRule = (rule: keyof RoomRules, value: boolean) => {
    void update({ rules: { ...room.rules, [rule]: value } });
  };

  return (
    <section className="room-panel role-config-panel">
      <div className="panel-heading">
        <div><h2><SlidersHorizontal size={17} /> Cấu hình ván chơi</h2><p>Thiết lập áp dụng đồng bộ cho cả phòng.</p></div>
        <span className="lobby-count">{room.configuredRoleTotal}/{room.capacity} vai trò</span>
      </div>

      <label className="capacity-control">
        <span>Số người cần để bắt đầu</span>
        <select
          disabled={!isHost}
          value={room.capacity}
          onChange={(event) => changeCapacity(Number(event.target.value))}
        >
          {Array.from({ length: 7 }, (_, index) => index + 6).map((count) => (
            <option
              disabled={
                count < room.players.length ||
                (room.rolePreset === "custom" && nonVillagerCount > count)
              }
              key={count}
              value={count}
            >{count} người</option>
          ))}
        </select>
      </label>

      <div className="preset-list" aria-label="Bộ vai trò">
        {(Object.keys(presetNames) as RolePreset[]).map((preset) => (
          <button
            className={room.rolePreset === preset ? "preset-button is-active" : "preset-button"}
            disabled={!isHost}
            key={preset}
            type="button"
            onClick={() => changePreset(preset)}
          >
            {preset === "custom" ? <SlidersHorizontal size={14} /> : <Sparkles size={14} />}
            {presetNames[preset]}
          </button>
        ))}
      </div>

      <div className="role-count-list">
        {roleOptions.map((role) => (
          <div className="role-count-row" key={role.key}>
            <div><strong>{role.title}</strong><small>{role.description}</small></div>
            <div className="role-count-control">
              <button
                aria-label={`Bớt ${role.title}`}
                disabled={!isHost || room.roleCounts[role.key] <= (role.key === "wolf" ? 1 : 0)}
                type="button"
                onClick={() => changeRoleCount(role.key, -1)}
              ><Minus size={14} /></button>
              <span>{room.roleCounts[role.key]}</span>
              <button
                aria-label={`Thêm ${role.title}`}
                disabled={
                  !isHost ||
                  room.roleCounts[role.key] >= (role.key === "wolf" ? room.capacity - 1 : role.key === "villager" ? room.capacity : role.maximum) ||
                  (role.key === "villager" && room.configuredRoleTotal >= room.capacity) ||
                  (role.key !== "villager" && room.roleCounts.villager === 0 && room.configuredRoleTotal >= room.capacity)
                }
                type="button"
                onClick={() => changeRoleCount(role.key, 1)}
              ><Plus size={14} /></button>
            </div>
          </div>
        ))}
      </div>

      <div className="room-rule-options">
        <strong>Luật kỹ năng</strong>
        <label>
          <input
            checked={room.rules.witchCanUseBothPotions}
            disabled={!isHost}
            type="checkbox"
            onChange={(event) => changeRule("witchCanUseBothPotions", event.target.checked)}
          />
          Phù thủy được dùng cả hai bình cùng đêm
        </label>
        <label>
          <input
            checked={room.rules.cupidCanChooseSelf}
            disabled={!isHost}
            type="checkbox"
            onChange={(event) => changeRule("cupidCanChooseSelf", event.target.checked)}
          />
          Cupid có thể tự ghép đôi
        </label>
        <label>
          <input
            checked={room.rules.hunterMaySkipShot}
            disabled={!isHost}
            type="checkbox"
            onChange={(event) => changeRule("hunterMaySkipShot", event.target.checked)}
          />
          Thợ săn có thể bỏ lượt bắn
        </label>
      </div>
      <p className="config-footnote">
        {isHost ? "Thay đổi cấu hình sẽ yêu cầu mọi người xác nhận sẵn sàng lại." : "Chỉ HOST có thể chỉnh cấu hình."}
      </p>
    </section>
  );
}
