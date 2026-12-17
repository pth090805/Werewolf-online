import { randomInt } from "node:crypto";
import type { PlayerRole } from "@werewolf/shared";
import type { PendingDeath, Player, Room } from "./model.js";
import { distributeRoles } from "./roles.js";

export function assignPlayerRoles(players: Player[], roleCounts: Room["roleCounts"]) {
  const roles = distributeRoles(roleCounts);
  if (roles.length !== players.length) {
    throw new Error("Role count must exactly match the number of players before assignment.");
  }
  players.forEach((player, index) => {
    player.role = roles[index];
    player.alive = true;
    player.witchHealAvailable = player.role === "witch";
    player.witchPoisonAvailable = player.role === "witch";
    player.hunterShotUsed = false;
    player.hunterShotPending = false;
    player.mediumRevivalUsed = false;
    player.princeImmunityUsed = false;
    player.returnedAfterGame = false;
  });
}

function isNightRole(role: PlayerRole) {
  return role === "wolf" || role === "seer" || role === "guard";
}

export function areNightActionsComplete(room: Room) {
  const living = [...room.players.values()].filter((player) => player.alive);
  const wolvesActed = living
    .filter((player) => player.role === "wolf")
    .every((player) => room.wolfSkipNextNight || room.wolfActionsClosed || room.nightActions.has(player.id));
  const seerAndGuardActed = living
    .filter((player) => player.role === "seer" || player.role === "guard")
    .every((player) => room.nightActions.has(player.id));
  const witch = living.find((player) => player.role === "witch");
  const witchActed = !witch || (!witch.witchHealAvailable && !witch.witchPoisonAvailable)
    || room.witchActions.has(witch.id);
  const cupid = room.day === 0 ? living.find((player) => player.role === "cupid") : undefined;
  const cupidActed = !cupid || room.lovers !== null;
  return wolvesActed && seerAndGuardActed && witchActed && cupidActed;
}

export function currentWolfVictim(room: Room) {
  const counts = new Map<string, number>();
  for (const wolf of room.players.values()) {
    if (!wolf.alive || wolf.role !== "wolf") continue;
    const target = room.nightActions.get(wolf.id);
    if (target) counts.set(target, (counts.get(target) ?? 0) + 1);
  }

  const highestCount = Math.max(0, ...counts.values());
  const candidates = [...counts.entries()]
    .filter(([, count]) => count === highestCount && count > 0)
    .map(([playerId]) => playerId);
  return candidates.length ? candidates[randomInt(candidates.length)] : null;
}

export function resolveDeathEffects(room: Room, initialDeaths: PendingDeath[]) {
  const queue = [...initialDeaths];
  const deaths: { player: Player; cause: string }[] = [];
  const hunters: Player[] = [];

  while (queue.length) {
    const pending = queue.shift();
    if (!pending) continue;
    const player = room.players.get(pending.playerId);
    if (!player?.alive) continue;

    player.alive = false;
    deaths.push({ player, cause: pending.cause });

    if (room.lovers?.includes(player.id)) {
      const partnerId = room.lovers.find((id) => id !== player.id);
      const partner = partnerId ? room.players.get(partnerId) : undefined;
      if (partner?.alive) queue.push({ playerId: partner.id, cause: "heartbreak" });
    }

    if (player.role === "hunter" && !player.hunterShotUsed && !player.hunterShotPending) {
      player.hunterShotPending = true;
      hunters.push(player);
    }
  }

  return { deaths, hunters };
}

export function determineWinner(room: Room): "village" | "wolves" | "lovers" | null {
  const living = [...room.players.values()].filter((player) => player.alive);

  if (room.lovers && room.loversAreDifferentTeams && living.length === 2
    && room.lovers.every((playerId) => living.some((player) => player.id === playerId))) {
    return "lovers";
  }

  const wolves = living.filter((player) => player.role === "wolf").length;
  const opponents = living.length - wolves;
  if (wolves === 0) return "village";
  if (wolves >= opponents) return "wolves";
  return null;
}

export function canActAtNight(role: PlayerRole) {
  return isNightRole(role);
}
