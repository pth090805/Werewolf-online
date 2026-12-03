import { randomInt } from "node:crypto";
import { ROLE_DEFINITIONS, type PlayerRole, type RoleCounts, type RolePreset, type RoomRules } from "@werewolf/shared";

export const ROLE_LIST: PlayerRole[] = ROLE_DEFINITIONS.map(({ id }) => id);

export function isRolePreset(value: unknown): value is RolePreset {
  return value === "classic" || value === "balanced" || value === "special" || value === "custom";
}

export const DEFAULT_ROOM_RULES: RoomRules = {
  witchCanUseBothPotions: true,
  cupidCanChooseSelf: false,
  hunterMaySkipShot: true
};

const EMPTY_COUNTS: RoleCounts = {
  villager: 0,
  wolf: 1,
  seer: 0,
  guard: 0,
  witch: 0,
  hunter: 0,
  cupid: 0,
  cursed: 0,
  lycan: 0,
  medium: 0,
  sick: 0,
  prince: 0
};

export function rolePresetCounts(capacity: number, preset: Exclude<RolePreset, "custom">): RoleCounts {
  const counts = { ...EMPTY_COUNTS };
  counts.wolf = 2;
  counts.seer = 1;

  if (preset === "balanced") {
    counts.guard = 1;
    counts.hunter = 1;
  } else if (preset === "special") {
    counts.lycan = 1;
    counts.medium = 1;
  }

  counts.villager = capacity - ROLE_LIST.reduce((total, role) => total + counts[role], 0);
  return counts;
}

export function defaultRoleCounts(capacity: number) {
  return rolePresetCounts(capacity, "classic");
}

export function validateCapacity(capacity: unknown, playerCount = 0): string[] {
  if (typeof capacity !== "number" || !Number.isInteger(capacity) || capacity < 6 || capacity > 12) {
    return ["Số người chơi phải từ 6 đến 12."];
  }
  if (capacity < playerCount) {
    return [`Sức chứa không thể thấp hơn ${playerCount} người đang trong phòng.`];
  }
  return [];
}

export function validateRoleCounts(counts: unknown, capacity: number, requireExactTotal = false): string[] {
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) return ["Cấu hình vai trò không hợp lệ."];
  const candidate = counts as Partial<Record<PlayerRole, unknown>>;
  const errors: string[] = [];
  const validated = { ...EMPTY_COUNTS };

  for (const role of ROLE_LIST) {
    const count = candidate[role] === undefined ? 0 : candidate[role];
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > capacity) {
      errors.push(`Số lượng ${role} phải là số nguyên từ 0 đến ${capacity}.`);
    } else {
      validated[role] = count;
    }
  }
  if (errors.length) return errors;

  if (validated.wolf < 1) errors.push("Cấu hình phải có ít nhất 1 Ma Sói.");
  if (validated.wolf >= capacity) errors.push("Cần ít nhất 1 người không thuộc phe Sói.");
  if (validated.cupid > 1) errors.push("Mỗi ván chỉ có tối đa 1 Cupid.");

  for (const role of ["seer", "guard", "witch", "hunter", "cupid", "cursed", "lycan", "medium", "prince"] as const) {
    if (validated[role] > 1) errors.push(`Mỗi ván chỉ có tối đa 1 ${role}.`);
  }

  const total = totalRoles(validated);
  if (total > capacity) errors.push(`Tổng vai trò (${total}) vượt quá sức chứa (${capacity}).`);
  if (requireExactTotal && total !== capacity) {
    errors.push(`Cần phân đủ ${capacity} vai trò (hiện có ${total}).`);
  }
  return errors;
}

export function shuffle<T>(values: T[]): T[] {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [values[index], values[other]] = [values[other], values[index]];
  }
  return values;
}

export function distributeRoles(counts: RoleCounts): PlayerRole[] {
  return shuffle(ROLE_LIST.flatMap((role) => Array<PlayerRole>(counts[role]).fill(role)));
}

export function totalRoles(counts: RoleCounts) {
  return ROLE_LIST.reduce((sum, role) => sum + counts[role], 0);
}
