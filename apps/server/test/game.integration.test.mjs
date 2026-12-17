import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { io as createClient } from "socket.io-client";
import { createApp } from "../dist/http/app.js";
import { determineWinner } from "../dist/game/engine.js";
import { defaultRoleCounts, rolePresetCounts } from "../dist/game/roles.js";
import { attachRealtime } from "../dist/realtime/socket.js";
import { RoomManager } from "../dist/game/roomManager.js";

test("lover snapshots remain private through role changes, death and revival", () => {
  const manager = new RoomManager({ sockets: { sockets: new Map() } });
  const socket = { id: "test-lover-socket", data: {}, join() {} };
  const created = manager.create(socket, "Partner A", 6, "Private lovers");
  assert.equal(created.ok, true);
  const room = manager.rooms.get(created.value.room.code);
  const first = room.players.get(created.value.playerId);
  const second = { ...first, id: "second", displayName: "Partner B", role: "seer" };
  const outsider = { ...first, id: "outsider", role: "cupid" };
  first.role = "wolf";
  room.players.set(second.id, second);
  room.players.set(outsider.id, outsider);
  room.phase = "night";
  assert.equal("ownLover" in manager.snapshot(room, first), false);
  room.lovers = [first.id, second.id];
  assert.equal(manager.snapshot(room, first).ownLover.role, "seer");
  assert.equal(manager.snapshot(room, second).ownLover.role, "wolf");
  for (const alive of [true, false]) {
    outsider.alive = alive;
    const state = manager.snapshot(room, outsider);
    assert.equal("ownLover" in state, false);
    assert.equal("ownLoverPlayerId" in state, false);
    assert.ok(state.players.every((player) => !("revealedRole" in player)));
  }
  for (const role of ["cursed", "wolf", "lycan"]) {
    second.role = role;
    for (const alive of [false, true]) {
      first.alive = alive;
      second.alive = alive;
      assert.equal(manager.snapshot(room, first).ownLover.role, role);
    }
  }
  room.lovers = null;
  assert.equal("ownLover" in manager.snapshot(room, first), false);
  assert.equal(manager.resume({ id: "attacker", data: {} }, room.code, "invalid-token").ok, false);
  manager.deleteRoom(room);
});

let httpServer;
let ioServer;
let serverUrl;
const clients = [];
const latestStates = new Map();
const privateMessages = new Map();
const chatMessages = new Map();
const voiceStates = new Map();
const voiceSignals = new Map();
const personalStatuses = new Map();

class ManualClock {
  constructor(now) {
    this.currentTime = now;
    this.timers = [];
  }

  now() {
    return this.currentTime;
  }

  setTimeout(callback, delayMs) {
    const timer = {
      callback,
      dueAt: this.currentTime + delayMs,
      cancelled: false,
      unref() {}
    };
    this.timers.push(timer);
    return timer;
  }

  clearTimeout(timer) {
    timer.cancelled = true;
  }

  advanceBy(delayMs) {
    const targetTime = this.currentTime + delayMs;
    while (true) {
      const next = this.timers
        .filter((timer) => !timer.cancelled && timer.dueAt <= targetTime)
        .sort((left, right) => left.dueAt - right.dueAt)[0];
      if (!next) break;
      next.cancelled = true;
      this.currentTime = next.dueAt;
      next.callback();
    }
    this.currentTime = targetTime;
  }
}

const clock = new ManualClock(Date.now());

function waitForState(socket, predicate) {
  const current = latestStates.get(socket.id);
  if (current && predicate(current)) return Promise.resolve(current);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("room:state", onState);
      reject(new Error("Timed out waiting for room state."));
    }, 4000);
    const onState = (state) => {
      latestStates.set(socket.id, state);
      if (!predicate(state)) return;
      clearTimeout(timer);
      socket.off("room:state", onState);
      resolve(state);
    };
    socket.on("room:state", onState);
  });
}

function request(socket, event, ...args) {
  return new Promise((resolve, reject) => {
    socket.timeout(3000).emit(event, ...args, (error, result) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(result);
    });
  });
}

async function connectClient() {
  const socket = createClient(serverUrl, {
    autoConnect: false,
    forceNew: true,
    transports: ["websocket"]
  });
  socket.on("room:state", (state) => latestStates.set(socket.id, state));
  socket.on("game:private", (payload) => {
    const messages = privateMessages.get(socket.id) ?? [];
    messages.push(payload.message);
    privateMessages.set(socket.id, messages);
  });
  socket.on("game:personal-status", (status) => {
    const statuses = personalStatuses.get(socket.id) ?? [];
    statuses.push(status);
    personalStatuses.set(socket.id, statuses);
  });
  socket.on("chat:message", (message) => {
    const messages = chatMessages.get(socket.id) ?? [];
    messages.push(message);
    chatMessages.set(socket.id, messages);
  });
  socket.on("voice:state", (state) => {
    const states = voiceStates.get(socket.id) ?? [];
    states.push(state);
    voiceStates.set(socket.id, states);
  });
  socket.on("voice:signal", (signal) => {
    const signals = voiceSignals.get(socket.id) ?? [];
    signals.push(signal);
    voiceSignals.set(socket.id, signals);
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out connecting test player.")), 3000);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("connect_error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.connect();
  });
  clients.push(socket);
  return socket;
}

async function createVotingRoom(name, { protectNightVictim = true, roleCounts } = {}) {
  const sockets = [];
  for (let index = 0; index < 6; index += 1) sockets.push(await connectClient());

  const created = await request(sockets[0], "room:create", { name, capacity: 6, playerName: `${name} 1` });
  assert.equal(created.ok, true, JSON.stringify(created));
  const code = created.value.room.code;
  const playerIds = [created.value.playerId];
  for (let index = 1; index < sockets.length; index += 1) {
    const joined = await request(sockets[index], "room:join", { code, playerName: `${name} ${index + 1}` });
    assert.equal(joined.ok, true, JSON.stringify(joined));
    playerIds.push(joined.value.playerId);
  }

  const configuredRoles = roleCounts ?? {
    wolf: 1,
    seer: 0,
    guard: protectNightVictim ? 1 : 0,
    witch: 0,
    hunter: 0,
    cupid: 0,
    cursed: 0,
    villager: protectNightVictim ? 4 : 5
  };
  const configured = await request(sockets[0], "room:update-settings", {
    capacity: 6,
    rolePreset: "custom",
    roleCounts: configuredRoles,
    rules: {
      witchCanUseBothPotions: false,
      cupidCanChooseSelf: false,
      hunterMaySkipShot: true
    }
  });
  assert.equal(configured.ok, true, JSON.stringify(configured));
  for (const socket of sockets) assert.equal((await request(socket, "player:ready", { ready: true })).ok, true);
  assert.equal((await request(sockets[0], "game:start")).ok, true);
  const nightStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  const roles = nightStates.map((state) => state.ownRole);
  const wolfIndex = roles.indexOf("wolf");
  const victimIndex = roles.findIndex((role, index) => role === "villager" && index !== 0);
  const victimId = playerIds[victimIndex];
  assert.equal((await request(sockets[wolfIndex], "game:night-action", { targetPlayerId: victimId })).ok, true);
  if (configuredRoles.guard > 0) {
    const guardIndex = roles.indexOf("guard");
    assert.equal((await request(sockets[guardIndex], "game:night-action", { targetPlayerId: victimId })).ok, true);
  }
  const dayStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.equal(dayStates[0].players.find((player) => player.id === victimId)?.alive, configuredRoles.guard > 0);
  assert.equal((await request(sockets[0], "game:advance")).ok, true);
  const voteStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "vote")));
  return { sockets, playerIds, roles, victimId, voteStates };
}

async function createActiveRoom(name, roleCounts) {
  const capacity = Object.values(roleCounts).reduce((total, count) => total + count, 0);
  const sockets = [];
  for (let index = 0; index < capacity; index += 1) sockets.push(await connectClient());
  const created = await request(sockets[0], "room:create", {
    name,
    capacity,
    playerName: `${name} 1`
  });
  assert.equal(created.ok, true, JSON.stringify(created));
  const code = created.value.room.code;
  const playerIds = [created.value.playerId];
  const tokens = [created.value.token];
  for (let index = 1; index < sockets.length; index += 1) {
    const joined = await request(sockets[index], "room:join", { code, playerName: `${name} ${index + 1}` });
    assert.equal(joined.ok, true, JSON.stringify(joined));
    playerIds.push(joined.value.playerId);
    tokens.push(joined.value.token);
  }
  const configured = await request(sockets[0], "room:update-settings", {
    capacity,
    rolePreset: "custom",
    roleCounts,
    rules: {
      witchCanUseBothPotions: false,
      cupidCanChooseSelf: false,
      hunterMaySkipShot: true
    }
  });
  assert.equal(configured.ok, true, JSON.stringify(configured));
  for (const socket of sockets) assert.equal((await request(socket, "player:ready", { ready: true })).ok, true);
  assert.equal((await request(sockets[0], "game:start")).ok, true);
  const states = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  return { sockets, playerIds, tokens, states };
}

before(async () => {
  httpServer = createServer(createApp());
  ioServer = attachRealtime(httpServer, clock);
  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  serverUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

after(async () => {
  for (const client of clients) client.disconnect();
  await new Promise((resolve) => ioServer.close(resolve));
});

test("Sick Villager skips exactly one wolf attack night", async () => {
  const sickRoom = await createActiveRoom("Sick Night", {
    wolf: 1, seer: 0, guard: 0, witch: 0, hunter: 0, cupid: 0, cursed: 0, lycan: 0, medium: 0,
    sick: 1, prince: 0, villager: 4
  });
  const sickRoles = sickRoom.states.map((state) => state.ownRole);
  const wolfIndex = sickRoles.indexOf("wolf");
  const sickIndex = sickRoles.indexOf("sick");
  assert.notEqual(wolfIndex, -1);
  assert.notEqual(sickIndex, -1);
  assert.equal((await request(sickRoom.sockets[wolfIndex], "game:night-action", {
    targetPlayerId: sickRoom.playerIds[sickIndex]
  })).ok, true);
  const sickDay = await Promise.all(sickRoom.sockets.map((socket) =>
    waitForState(socket, (state) => state.phase === "day")
  ));
  assert.equal(sickDay[0].players.find((player) => player.id === sickRoom.playerIds[sickIndex])?.alive, false);
  const sickStatus = personalStatuses.get(sickRoom.sockets[sickIndex].id) ?? [];
  assert.equal(sickStatus.filter((status) => status.kind === "death" && status.cause === "wolf").length, 1);
  for (const [index, socket] of sickRoom.sockets.entries()) {
    if (index !== sickIndex) assert.equal((personalStatuses.get(socket.id) ?? []).length, 0);
  }

  assert.equal((await request(sickRoom.sockets[0], "game:advance")).ok, true);
  await Promise.all(sickRoom.sockets.map((socket) => waitForState(socket, (state) => state.phase === "vote")));
  for (const [index, socket] of sickRoom.sockets.entries()) {
    if (index !== sickIndex) assert.equal((await request(socket, "game:vote", { targetPlayerId: null })).ok, true);
  }
  const skippedNight = await Promise.all(sickRoom.sockets.map((socket) =>
    waitForState(socket, (state) => state.phase === "night")
  ));
  assert.equal(skippedNight[wolfIndex].ownWolfAttackSkipped, true, JSON.stringify(skippedNight[wolfIndex]));
  assert.equal((await request(sickRoom.sockets[wolfIndex], "game:night-action", {
    targetPlayerId: sickRoom.playerIds.find((id, index) => index !== wolfIndex && skippedNight[0].players.find((player) => player.id === id)?.alive)
  })).ok, false);
  clock.advanceBy(120000);
  await Promise.all(sickRoom.sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));

  assert.equal((await request(sickRoom.sockets[0], "game:advance")).ok, true);
  await Promise.all(sickRoom.sockets.map((socket) => waitForState(socket, (state) => state.phase === "vote")));
  for (const [index, socket] of sickRoom.sockets.entries()) {
    if (index !== sickIndex) assert.equal((await request(socket, "game:vote", { targetPlayerId: null })).ok, true);
  }
  const nextNight = await Promise.all(sickRoom.sockets.map((socket) =>
    waitForState(socket, (state) => state.phase === "night")
  ));
  assert.equal(nextNight[wolfIndex].ownWolfAttackSkipped, undefined);
  const nextTargetId = sickRoom.playerIds.find((id, index) =>
    index !== wolfIndex && index !== sickIndex && nextNight[0].players.find((player) => player.id === id)?.alive
  );
  assert.equal((await request(sickRoom.sockets[wolfIndex], "game:night-action", {
    targetPlayerId: nextTargetId
  })).ok, true);
  for (const socket of sickRoom.sockets) socket.disconnect();
});

test("six players can complete a private-role game over realtime sockets", async () => {
  const sockets = [];
  for (let index = 0; index < 6; index += 1) sockets.push(await connectClient());

  const created = await request(sockets[0], "room:create", {
    name: "Test Village",
    capacity: 6,
    playerName: "Player 1"
  });
  assert.equal(created.ok, true);
  const code = created.value.room.code;
  const playerIds = [created.value.playerId];
  const sessionTokens = [created.value.token];
  const secondRoom = await request(sockets[0], "room:create", {
    name: "Another Room",
    capacity: 6,
    playerName: "Player 1"
  });
  assert.equal(secondRoom.ok, false);

  for (let index = 1; index < sockets.length; index += 1) {
    const joined = await request(sockets[index], "room:join", { code, playerName: `Player ${index + 1}` });
    assert.equal(joined.ok, true);
    playerIds.push(joined.value.playerId);
    sessionTokens.push(joined.value.token);
  }

  const configured = await request(sockets[0], "room:update-settings", {
    capacity: 6,
    rolePreset: "custom",
    roleCounts: {
      wolf: 1,
      seer: 1,
      guard: 1,
      witch: 0,
      hunter: 0,
      cupid: 0,
      cursed: 0,
      villager: 3
    },
    rules: {
      witchCanUseBothPotions: true,
      cupidCanChooseSelf: false,
      hunterMaySkipShot: true
    }
  });
  assert.equal(configured.ok, true, JSON.stringify(configured));

  sockets[5].disconnect();
  await new Promise((resolve) => setTimeout(resolve, 30));
  const reconnectedPlayer = await connectClient();
  const resumed = await request(reconnectedPlayer, "session:resume", { code, token: sessionTokens[5] });
  assert.equal(resumed.ok, true, JSON.stringify(resumed));
  assert.equal(resumed.value.playerId, playerIds[5]);
  assert.ok(resumed.value.room.players.find((player) => player.id === playerIds[5])?.online);
  sockets[5] = reconnectedPlayer;

  for (const [index, socket] of sockets.entries()) {
    const ready = await request(socket, "player:ready", { ready: true });
    assert.equal(ready.ok, true, `player ${index}: ${JSON.stringify(ready)}`);
  }
  const started = await request(sockets[0], "game:start");
  assert.equal(started.ok, true);

  const nightStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  const assignedRoles = nightStates.map((state) => state.ownRole);
  assert.equal(assignedRoles.filter((role) => role === "wolf").length, 1);
  assert.equal(assignedRoles.filter((role) => role === "seer").length, 1);
  assert.equal(assignedRoles.filter((role) => role === "guard").length, 1);
  assert.equal(assignedRoles.filter((role) => role === "villager").length, 3);
  for (const state of nightStates) {
    assert.ok(state.players.every((player) => !("role" in player)));
    if (state.ownRole === "wolf") assert.ok(Array.isArray(state.wolfTeammateIds));
    else assert.equal("wolfTeammateIds" in state, false);
  }

  const wolfIndex = assignedRoles.indexOf("wolf");
  const villagerIndexForChat = assignedRoles.indexOf("villager");
  assert.equal((await request(sockets[villagerIndexForChat], "chat:send", {
    text: "Can anyone hear me?",
    channel: "wolves"
  })).ok, false);
  assert.equal((await request(sockets[wolfIndex], "chat:send", {
    text: "The village sleeps.",
    channel: "wolves"
  })).ok, true);
  await new Promise((resolve) => setTimeout(resolve, 30));
  for (const index of sockets.keys()) {
    const received = chatMessages.get(sockets[index].id) ?? [];
    assert.equal(received.filter((message) => message.channel === "wolves").length, index === wolfIndex ? 1 : 0);
  }

  const seerIndex = assignedRoles.indexOf("seer");
  const guardIndex = assignedRoles.indexOf("guard");
  const villagerIndex = assignedRoles.indexOf("villager");
  const wolfId = playerIds[wolfIndex];
  const villagerId = playerIds[villagerIndex];
  const protectedId = playerIds.find((id, index) => index !== guardIndex && id !== villagerId);
  assert.ok(protectedId);

  assert.equal((await request(sockets[wolfIndex], "game:night-action", { targetPlayerId: villagerId })).ok, true);
  assert.equal((await request(sockets[seerIndex], "game:night-action", { targetPlayerId: wolfId })).ok, true);
  assert.equal((await request(sockets[guardIndex], "game:night-action", { targetPlayerId: protectedId })).ok, true);
  const dayStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.ok(dayStates.every((state) => state.players.find((player) => player.id === villagerId)?.alive === false));
  assert.match((privateMessages.get(sockets[seerIndex].id) ?? []).join(" "), /phe Sói/);
  for (const index of sockets.keys()) {
    if (index !== seerIndex) assert.equal(privateMessages.get(sockets[index].id)?.length ?? 0, 0);
  }

  const nonHostAdvance = await request(sockets[1], "game:advance");
  assert.equal(nonHostAdvance.ok, false);
  assert.equal((await request(sockets[0], "game:advance")).ok, true);

  for (let index = 0; index < sockets.length; index += 1) {
    if (playerIds[index] === villagerId) continue;
    const target = index === wolfIndex ? playerIds.find((id, candidate) => candidate !== wolfIndex && id !== villagerId) : wolfId;
    assert.ok(target);
    const vote = await request(sockets[index], "game:vote", { targetPlayerId: target });
    assert.equal(vote.ok, true);
  }

  const endedStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "ended")));
  assert.ok(endedStates.every((state) => state.winner === "village"));
  assert.ok(endedStates.every((state) => state.players.every((player) => player.revealedRole)));
});

test("Lycan stays village, is inspected as wolf, and is excluded from the wolf team and victory count", async () => {
  const { sockets, playerIds, states } = await createActiveRoom("Lycan", {
    wolf: 1,
    seer: 1,
    guard: 0,
    witch: 0,
    hunter: 0,
    cupid: 0,
    cursed: 0,
    lycan: 1,
    medium: 0,
    villager: 3
  });
  const roles = states.map((state) => state.ownRole);
  const wolfIndex = roles.indexOf("wolf");
  const seerIndex = roles.indexOf("seer");
  const lycanIndex = roles.indexOf("lycan");

  assert.equal(roles.filter((role) => role === "lycan").length, 1);
  assert.equal(states[wolfIndex].wolfTeammateIds.includes(playerIds[lycanIndex]), false);
  assert.equal("wolfTeammateIds" in states[lycanIndex], false);
  assert.equal("drunk" in states[lycanIndex].roleCounts, false);
  assert.equal((await request(sockets[lycanIndex], "chat:send", {
    text: "Tôi không phải sói.",
    channel: "wolves"
  })).ok, false);
  assert.equal((await request(sockets[lycanIndex], "game:night-action", {
    targetPlayerId: playerIds[wolfIndex]
  })).ok, false);

  assert.equal((await request(sockets[seerIndex], "game:night-action", {
    targetPlayerId: playerIds[lycanIndex]
  })).ok, true);
  assert.match((privateMessages.get(sockets[seerIndex].id) ?? []).join(" "), /thuộc phe Sói/);
  for (const index of sockets.keys()) {
    if (index !== seerIndex) assert.equal(privateMessages.get(sockets[index].id)?.length ?? 0, 0);
  }
  assert.equal((await request(sockets[wolfIndex], "game:night-action", {
    targetPlayerId: playerIds[lycanIndex]
  })).ok, true);
  const resolvedNight = await waitForState(sockets[lycanIndex], (state) => state.phase === "day");
  assert.equal(resolvedNight.players.find((player) => player.id === playerIds[lycanIndex])?.alive, false);
  assert.equal(resolvedNight.ownRole, "lycan");

  const lycanWinnerState = {
    players: new Map([
      ["wolf", { id: "wolf", role: "wolf", alive: true }],
      ["lycan-a", { id: "lycan-a", role: "lycan", alive: true }],
      ["lycan-b", { id: "lycan-b", role: "lycan", alive: true }]
    ]),
    lovers: null,
    loversAreDifferentTeams: false
  };
  assert.equal(determineWinner(lycanWinnerState), null);
});

test("Classic, Balanced, and Special presets include the current role definitions", () => {
  const classic = defaultRoleCounts(6);
  const balanced = rolePresetCounts(6, "balanced");
  const special = rolePresetCounts(6, "special");
  for (const counts of [classic, balanced, special]) {
    assert.equal(Object.values(counts).reduce((total, count) => total + count, 0), 6);
    assert.equal("drunk" in counts, false);
  }
  assert.equal(classic.villager, 3);
  assert.equal(balanced.guard, 1);
  assert.equal(balanced.hunter, 1);
  assert.equal(special.lycan, 1);
  assert.equal(special.medium, 1);
});

test("Medium spirit chat is night-private and one-time revival survives reconnect before win checks", async () => {
  const { sockets, playerIds, tokens, states } = await createActiveRoom("Medium", {
    wolf: 2,
    seer: 0,
    guard: 0,
    witch: 1,
    hunter: 0,
    cupid: 0,
    cursed: 0,
    lycan: 0,
    medium: 1,
    villager: 3
  });
  const roles = states.map((state) => state.ownRole);
  const wolfIndices = roles.flatMap((role, index) => role === "wolf" ? [index] : []);
  const mediumIndex = roles.indexOf("medium");
  const witchIndex = roles.indexOf("witch");
  const villagerIndices = roles.flatMap((role, index) => role === "villager" ? [index] : []);
  const victimIndex = villagerIndices[0];
  const otherLivingIndex = villagerIndices[1];
  const secondVictimIndex = villagerIndices[2];

  assert.equal((await request(sockets[otherLivingIndex], "chat:send", {
    text: "Người sống không được đọc.",
    channel: "spirits"
  })).ok, false);
  for (const wolfIndex of wolfIndices) {
    assert.equal((await request(sockets[wolfIndex], "game:night-action", {
      targetPlayerId: playerIds[victimIndex]
    })).ok, true);
  }
  assert.equal((await request(sockets[witchIndex], "game:witch-action", {
    save: false,
    poisonTargetPlayerId: playerIds[secondVictimIndex]
  })).ok, true);

  const mediumWindow = await waitForState(
    sockets[mediumIndex],
    (state) => state.phase === "night" && state.ownMediumRevivalOpen
  );
  assert.equal(mediumWindow.ownMediumRevivalUsed, false);
  for (const index of sockets.keys()) {
    if (index !== mediumIndex) {
      const state = latestStates.get(sockets[index].id);
      assert.equal(state.ownMediumRevivalOpen, false);
      assert.equal("ownMediumRevivalUsed" in state, false);
    }
  }
  assert.equal(mediumWindow.players.find((player) => player.id === playerIds[victimIndex])?.alive, false);
  assert.equal(mediumWindow.players.find((player) => player.id === playerIds[secondVictimIndex])?.alive, false);

  assert.equal((await request(sockets[mediumIndex], "chat:send", {
    text: "Linh hồn có nghe tôi không?",
    channel: "spirits"
  })).ok, true);
  assert.equal((await request(sockets[victimIndex], "chat:send", {
    text: "Tôi đang ở đây.",
    channel: "spirits"
  })).ok, true);
  assert.equal((await request(sockets[otherLivingIndex], "chat:send", {
    text: "Tôi vẫn đang sống.",
    channel: "spirits"
  })).ok, false);
  await new Promise((resolve) => setTimeout(resolve, 30));

  const mediumChat = (chatMessages.get(sockets[mediumIndex].id) ?? []).filter((item) => item.channel === "spirits");
  const deadChat = (chatMessages.get(sockets[victimIndex].id) ?? []).filter((item) => item.channel === "spirits");
  const otherDeadChat = (chatMessages.get(sockets[secondVictimIndex].id) ?? []).filter((item) => item.channel === "spirits");
  const livingChat = (chatMessages.get(sockets[otherLivingIndex].id) ?? []).filter((item) => item.channel === "spirits");
  assert.equal(mediumChat.length, 2);
  assert.equal(deadChat.length, 2);
  assert.equal(otherDeadChat.length, 2);
  assert.equal(livingChat.length, 0);
  assert.equal(latestStates.get(sockets[otherLivingIndex].id).messages.some((item) => item.channel === "spirits"), false);
  assert.equal(latestStates.get(sockets[mediumIndex].id).messages.filter((item) => item.channel === "spirits").length, 2);

  assert.equal((await request(sockets[mediumIndex], "game:medium-revive", {
    targetPlayerId: playerIds[otherLivingIndex]
  })).ok, false);
  assert.equal((await request(sockets[mediumIndex], "game:medium-revive", {
    targetPlayerId: playerIds[victimIndex]
  })).ok, true);
  const dayState = await waitForState(sockets[mediumIndex], (state) => state.phase === "day");
  assert.equal(dayState.ownMediumRevivalUsed, true);
  assert.equal(dayState.players.find((player) => player.id === playerIds[victimIndex])?.alive, true);
  assert.equal((personalStatuses.get(sockets[victimIndex].id) ?? []).some((status) =>
    status.kind === "revival"
  ), true);
  assert.equal(dayState.players.find((player) => player.id === playerIds[secondVictimIndex])?.alive, false);
  assert.equal(dayState.messages.some((item) => item.channel === "spirits"), false);
  assert.equal((await request(sockets[mediumIndex], "game:medium-revive", {
    targetPlayerId: playerIds[victimIndex]
  })).ok, false);

  sockets[mediumIndex].disconnect();
  const reconnect = await connectClient();
  const resumed = await request(reconnect, "session:resume", {
    code: dayState.code,
    token: tokens[mediumIndex]
  });
  assert.equal(resumed.ok, true, JSON.stringify(resumed));
  assert.equal(resumed.value.room.ownMediumRevivalUsed, true);
  assert.equal(resumed.value.room.players.find((player) => player.id === playerIds[victimIndex])?.alive, true);
});

test("Medium revival opens after Hunter death actions and resumes the night before victory resolution", async () => {
  const { sockets, playerIds, states } = await createActiveRoom("Medium Hunter", {
    wolf: 2,
    seer: 0,
    guard: 0,
    witch: 1,
    hunter: 1,
    cupid: 0,
    cursed: 0,
    lycan: 0,
    medium: 1,
    villager: 3
  });
  const roles = states.map((state) => state.ownRole);
  const wolfIndices = roles.flatMap((role, index) => role === "wolf" ? [index] : []);
  const mediumIndex = roles.indexOf("medium");
  const witchIndex = roles.indexOf("witch");
  const hunterIndex = roles.indexOf("hunter");
  const villagerIndex = roles.indexOf("villager");

  for (const wolfIndex of wolfIndices) {
    assert.equal((await request(sockets[wolfIndex], "game:night-action", {
      targetPlayerId: playerIds[hunterIndex]
    })).ok, true);
  }
  assert.equal((await request(sockets[witchIndex], "game:witch-action", {
    save: false,
    poisonTargetPlayerId: playerIds[villagerIndex]
  })).ok, true);
  await waitForState(sockets[hunterIndex], (state) => state.phase === "hunter" && state.ownHunterActionPending);
  assert.equal((await request(sockets[hunterIndex], "game:hunter-action", {
    targetPlayerId: playerIds[wolfIndices[0]]
  })).ok, true);

  const revivalWindow = await waitForState(
    sockets[mediumIndex],
    (state) => state.phase === "night" && state.ownMediumRevivalOpen
  );
  assert.equal(revivalWindow.players.find((player) => player.id === playerIds[hunterIndex])?.alive, false);
  assert.equal((await request(sockets[mediumIndex], "game:medium-revive", {
    targetPlayerId: playerIds[hunterIndex]
  })).ok, true);
  const dayState = await waitForState(sockets[mediumIndex], (state) => state.phase === "day");
  assert.equal(dayState.winner, null);
  assert.equal(dayState.players.find((player) => player.id === playerIds[hunterIndex])?.alive, true);
  assert.equal(latestStates.get(sockets[hunterIndex].id)?.ownRole, "hunter");
});

test("special roles resolve chains, cursed conversion, and unanimous same-room rematches", async () => {
  const sockets = [];
  for (let index = 0; index < 7; index += 1) sockets.push(await connectClient());

  const created = await request(sockets[0], "room:create", {
    name: "Special Roles",
    capacity: 7,
    playerName: "Special 1"
  });
  assert.equal(created.ok, true);
  const code = created.value.room.code;
  const playerIds = [created.value.playerId];
  for (let index = 1; index < sockets.length; index += 1) {
    const joined = await request(sockets[index], "room:join", { code, playerName: `Special ${index + 1}` });
    assert.equal(joined.ok, true);
    playerIds.push(joined.value.playerId);
  }

  const roles = {
    wolf: 1,
    seer: 0,
    guard: 0,
    witch: 1,
    hunter: 1,
    cupid: 1,
    cursed: 1,
    villager: 2
  };
  assert.equal((await request(sockets[1], "room:update-settings", {
    capacity: 7,
    rolePreset: "custom",
    roleCounts: roles,
    rules: {
      witchCanUseBothPotions: true,
      cupidCanChooseSelf: false,
      hunterMaySkipShot: true
    }
  })).ok, false);
  assert.equal((await request(sockets[0], "room:update-settings", {
    capacity: 5,
    rolePreset: "custom",
    roleCounts: roles,
    rules: {
      witchCanUseBothPotions: true,
      cupidCanChooseSelf: false,
      hunterMaySkipShot: true
    }
  })).ok, false);
  assert.equal((await request(sockets[0], "room:update-settings", {
    capacity: 7,
    rolePreset: "custom",
    roleCounts: { ...roles, villager: 3 },
    rules: {
      witchCanUseBothPotions: true,
      cupidCanChooseSelf: false,
      hunterMaySkipShot: true
    }
  })).ok, false);
  assert.equal((await request(sockets[0], "room:update-settings", {
    capacity: 7,
    rolePreset: "custom",
    roleCounts: roles,
    rules: {
      witchCanUseBothPotions: false,
      cupidCanChooseSelf: false,
      hunterMaySkipShot: true
    }
  })).ok, true);

  const startRound = async () => {
    for (const [index, socket] of sockets.entries()) {
      const ready = await request(socket, "player:ready", { ready: true });
      assert.equal(ready.ok, true, `player ${index}: ${JSON.stringify(ready)}`);
    }
    assert.equal((await request(sockets[0], "game:start")).ok, true);
    return Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  };
  const firstNight = await startRound();
  const firstRoles = firstNight.map((state) => state.ownRole);
  for (const role of ["wolf", "witch", "hunter", "cupid", "cursed"]) {
    assert.equal(firstRoles.filter((value) => value === role).length, 1);
  }
  assert.equal(firstRoles.filter((value) => value === "villager").length, 2);
  for (const state of firstNight) {
    assert.ok(state.players.every((player) => !("revealedRole" in player)));
    assert.equal("ownWitchState" in state, state.ownRole === "witch");
  }

  const indexFor = (role) => firstRoles.indexOf(role);
  const wolfIndex = indexFor("wolf");
  const witchIndex = indexFor("witch");
  const hunterIndex = indexFor("hunter");
  const cupidIndex = indexFor("cupid");
  const cursedIndex = indexFor("cursed");
  const villagerIndex = indexFor("villager");
  const witchId = playerIds[witchIndex];
  const villagerId = playerIds[villagerIndex];

  assert.equal((await request(sockets[cupidIndex], "game:cupid-pair", {
    firstPlayerId: playerIds[cupidIndex],
    secondPlayerId: villagerId
  })).ok, false);
  assert.equal((await request(sockets[cupidIndex], "game:cupid-pair", {
    firstPlayerId: witchId,
    secondPlayerId: villagerId
  })).ok, true);
  await new Promise((resolve) => setTimeout(resolve, 20));
  for (const index of sockets.keys()) {
    const privateText = (privateMessages.get(sockets[index].id) ?? []).join(" ");
    assert.equal(privateText.includes("Cupid đã ghép bạn"), index === witchIndex || index === villagerIndex);
  }

  assert.equal((await request(sockets[wolfIndex], "game:night-action", {
    targetPlayerId: playerIds[hunterIndex]
  })).ok, true);
  assert.equal((await request(sockets[witchIndex], "game:witch-action", {
    save: false,
    poisonTargetPlayerId: null
  })).ok, true);

  const hunterTurn = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "hunter")));
  assert.ok(hunterTurn.every((state) => state.players.find((player) => player.id === playerIds[hunterIndex])?.alive === false));
  assert.equal(hunterTurn[hunterIndex].ownHunterActionPending, true);
  for (const index of sockets.keys()) {
    assert.equal(
      hunterTurn[index].ownLoverPlayerId,
      index === witchIndex ? villagerId : index === villagerIndex ? witchId : undefined
    );
  }
  assert.equal((await request(sockets[hunterIndex], "game:hunter-action", { targetPlayerId: witchId })).ok, true);
  const firstDay = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.equal(firstDay[witchIndex].players.find((player) => player.id === witchId)?.alive, false);
  assert.equal(firstDay[villagerIndex].players.find((player) => player.id === villagerId)?.alive, false);
  assert.equal(firstDay[cupidIndex].players.find((player) => player.id === playerIds[cupidIndex])?.alive, true);

  assert.equal((await request(sockets[0], "game:advance")).ok, true);
  const livingIndices = firstDay[0].players
    .map((player, index) => player.alive ? index : -1)
    .filter((index) => index >= 0);
  const wolfId = playerIds[wolfIndex];
  for (const index of livingIndices) {
    const targetId = index === wolfIndex ? playerIds[cursedIndex] : wolfId;
    assert.equal((await request(sockets[index], "game:vote", { targetPlayerId: targetId })).ok, true);
  }
  const resultStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "ended")));
  assert.ok(resultStates.every((state) => state.winner === "village"));

  assert.equal((await request(sockets[0], "game:return-lobby")).ok, true);
  const waitingState = await waitForState(sockets[0], (state) => state.phase === "ended" && state.ownReturned);
  assert.equal(waitingState.returnedCount, 1);
  for (let index = 1; index < sockets.length - 1; index += 1) {
    assert.equal((await request(sockets[index], "game:return-lobby")).ok, true);
  }
  assert.equal((await request(sockets[6], "game:return-lobby")).ok, true);
  const lobbyStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "lobby")));
  assert.ok(lobbyStates.every((state) => state.code === code));
  assert.ok(lobbyStates.every((state) => state.players.length === 7));
  assert.ok(lobbyStates.every((state) => state.players.every((player) => !player.revealedRole)));
  assert.ok(lobbyStates.every((state) => state.ownRole === null));

  const secondNight = await startRound();
  const secondRoles = secondNight.map((state) => state.ownRole);
  const secondWolfIndex = secondRoles.indexOf("wolf");
  const secondWitchIndex = secondRoles.indexOf("witch");
  const secondCupidIndex = secondRoles.indexOf("cupid");
  const secondCursedIndex = secondRoles.indexOf("cursed");
  const secondTargetId = playerIds[secondCursedIndex];
  const secondTargets = playerIds.filter((id, index) => index !== secondCupidIndex && index !== secondCursedIndex);
  const [secondFirstTarget, secondCupidTarget] = secondTargets;
  assert.ok(secondFirstTarget && secondCupidTarget);
  assert.equal((await request(sockets[secondCupidIndex], "game:cupid-pair", {
    firstPlayerId: secondFirstTarget,
    secondPlayerId: secondCupidTarget
  })).ok, true);
  assert.equal((await request(sockets[secondWolfIndex], "game:night-action", { targetPlayerId: secondTargetId })).ok, true);
  assert.equal((await request(sockets[secondWitchIndex], "game:witch-action", {
    save: true,
    poisonTargetPlayerId: playerIds[secondCupidIndex]
  })).ok, false);
  assert.equal((await request(sockets[secondWitchIndex], "game:witch-action", {
    save: false,
    poisonTargetPlayerId: playerIds[secondCupidIndex]
  })).ok, true);
  const secondDay = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.equal(secondDay[secondCursedIndex].ownRole, "wolf");
  assert.equal(secondDay[secondCursedIndex].players.find((player) => player.id === secondTargetId)?.alive, true);
  assert.ok(secondDay[secondCursedIndex].wolfTeammateIds.includes(playerIds[secondWolfIndex]));
  assert.equal(secondDay[secondCupidIndex].players.find((player) => player.id === playerIds[secondCupidIndex])?.alive, false);
  assert.equal(secondDay[secondWitchIndex].ownWitchState.poisonAvailable, false);
});

test("night lasts up to two minutes, wolves lock at 90 seconds, and only the Witch sees the bitten name", async () => {
  const { sockets, playerIds, states } = await createActiveRoom("Witch Bite Reveal", {
    wolf: 2, seer: 0, guard: 0, witch: 1, hunter: 0, cupid: 0, cursed: 0, lycan: 0, medium: 0,
    sick: 0, prince: 0, villager: 3
  });
  const roles = states.map((state) => state.ownRole);
  const wolfIndices = roles.flatMap((role, index) => role === "wolf" ? [index] : []);
  const witchIndex = roles.indexOf("witch");
  const targetIndex = roles.findIndex((role, index) => role === "villager" && index !== 0);
  const changedTargetIndex = roles.findIndex((role, index) => role === "villager" && index !== targetIndex);
  assert.equal(wolfIndices.length, 2);
  assert.notEqual(witchIndex, -1);
  assert.notEqual(targetIndex, -1);
  assert.ok(states.every((state) => state.phaseEndsAt - state.serverTime === 120_000));

  assert.equal((await request(sockets[wolfIndices[0]], "game:night-action", {
    targetPlayerId: playerIds[targetIndex]
  })).ok, true);
  clock.advanceBy(30_000);
  assert.equal((await request(sockets[wolfIndices[0]], "game:night-action", {
    targetPlayerId: playerIds[changedTargetIndex]
  })).ok, true);
  clock.advanceBy(60_000);
  const witchView = await waitForState(
    sockets[witchIndex],
    (state) => state.phase === "night" && state.ownWitchState?.wolfVictimName !== null
  );
  assert.equal(witchView.ownWitchState.wolfVictimName, `Witch Bite Reveal ${changedTargetIndex + 1}`);
  assert.equal(witchView.ownWitchState.wolfAttackPending, true);
  for (const [index, socket] of sockets.entries()) {
    if (index === witchIndex) continue;
    const state = latestStates.get(socket.id);
    assert.equal(state.ownWitchState, undefined);
  }
  assert.equal((await request(sockets[wolfIndices[1]], "game:night-action", {
    targetPlayerId: playerIds[targetIndex]
  })).ok, false);
  assert.equal((await request(sockets[witchIndex], "game:witch-action", {
    save: true,
    poisonTargetPlayerId: null
  })).ok, true);
  const dayStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.equal(dayStates[0].players.find((player) => player.id === playerIds[changedTargetIndex])?.alive, true);
});

test("day discussion uses one fifteen-minute server deadline and reconnect restores its remaining time", async () => {
  const sockets = [];
  for (let index = 0; index < 6; index += 1) sockets.push(await connectClient());
  const created = await request(sockets[0], "room:create", {
    name: "Synchronized Day",
    capacity: 6,
    playerName: "Timer 1"
  });
  assert.equal(created.ok, true);
  const code = created.value.room.code;
  const playerIds = [created.value.playerId];
  const sessionTokens = [created.value.token];
  for (let index = 1; index < sockets.length; index += 1) {
    const joined = await request(sockets[index], "room:join", { code, playerName: `Timer ${index + 1}` });
    assert.equal(joined.ok, true);
    playerIds.push(joined.value.playerId);
    sessionTokens.push(joined.value.token);
  }
  assert.equal((await request(sockets[0], "room:update-settings", {
    capacity: 6,
    rolePreset: "custom",
    roleCounts: {
      wolf: 1, seer: 0, guard: 0, witch: 0, hunter: 0, cupid: 0, cursed: 0, villager: 5
    },
    rules: { witchCanUseBothPotions: false, cupidCanChooseSelf: false, hunterMaySkipShot: true }
  })).ok, true);
  for (const socket of sockets) assert.equal((await request(socket, "player:ready", { ready: true })).ok, true);
  assert.equal((await request(sockets[0], "game:start")).ok, true);

  const nightStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  const wolfIndex = nightStates.findIndex((state) => state.ownRole === "wolf");
  assert.notEqual(wolfIndex, -1);
  assert.equal((await request(sockets[wolfIndex], "game:night-action", {
    targetPlayerId: playerIds.find((_, index) => index !== wolfIndex)
  })).ok, true);
  const dayStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  const deadline = dayStates[0].phaseEndsAt;
  assert.ok(dayStates.every((state) => state.phaseEndsAt === deadline));
  assert.ok(dayStates.every((state) => state.phaseEndsAt - state.serverTime === 900_000));

  clock.advanceBy(73_000);
  const reconnectIndex = (wolfIndex + 1) % sockets.length;
  sockets[reconnectIndex].disconnect();
  await new Promise((resolve) => setTimeout(resolve, 30));
  sockets[reconnectIndex] = await connectClient();
  const resumed = await request(sockets[reconnectIndex], "session:resume", {
    code,
    token: sessionTokens[reconnectIndex]
  });
  assert.equal(resumed.ok, true, JSON.stringify(resumed));
  assert.equal(resumed.value.room.phase, "day");
  assert.equal(resumed.value.room.phaseEndsAt, deadline);
  assert.equal(deadline - resumed.value.room.serverTime, 827_000);

  clock.advanceBy(826_999);
  assert.equal(latestStates.get(sockets[0].id).phase, "day");
  clock.advanceBy(1);
  const voteStates = await Promise.all(sockets.filter((socket) => socket.connected).map((socket) =>
    waitForState(socket, (state) => state.phase === "vote")
  ));
  assert.ok(voteStates.length >= 5);
  assert.equal((await request(sockets[0], "chat:send", { text: "Time is up", channel: "public" })).ok, false);
});

test("guard may protect themself but cannot repeat the previous night's target", async () => {
  const sockets = [];
  for (let index = 0; index < 6; index += 1) sockets.push(await connectClient());
  const created = await request(sockets[0], "room:create", {
    name: "Guard Rules",
    capacity: 6,
    playerName: "Guard 1"
  });
  assert.equal(created.ok, true);
  const code = created.value.room.code;
  const playerIds = [created.value.playerId];
  for (let index = 1; index < sockets.length; index += 1) {
    const joined = await request(sockets[index], "room:join", { code, playerName: `Guard ${index + 1}` });
    assert.equal(joined.ok, true);
    playerIds.push(joined.value.playerId);
  }
  assert.equal((await request(sockets[0], "room:update-settings", {
    capacity: 6,
    rolePreset: "custom",
    roleCounts: {
      wolf: 1, seer: 0, guard: 1, witch: 0, hunter: 0, cupid: 0, cursed: 0, villager: 4
    },
    rules: { witchCanUseBothPotions: false, cupidCanChooseSelf: false, hunterMaySkipShot: true }
  })).ok, true);
  for (const socket of sockets) assert.equal((await request(socket, "player:ready", { ready: true })).ok, true);
  assert.equal((await request(sockets[0], "game:start")).ok, true);

  const nightStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  const guardIndex = nightStates.findIndex((state) => state.ownRole === "guard");
  const wolfIndex = nightStates.findIndex((state) => state.ownRole === "wolf");
  const guardId = playerIds[guardIndex];
  const safeTargets = playerIds.filter((_, index) => index !== guardIndex && index !== wolfIndex);
  const [targetA, targetB] = safeTargets;
  const guard = sockets[guardIndex];
  const wolf = sockets[wolfIndex];

  assert.equal((await request(guard, "game:night-action", { targetPlayerId: guardId })).ok, true);
  assert.equal((await request(wolf, "game:night-action", { targetPlayerId: guardId })).ok, true);
  let dayStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.equal(dayStates[guardIndex].players.find((player) => player.id === guardId)?.alive, true);
  assert.equal(dayStates[guardIndex].ownLastProtectedPlayerId, guardId);

  const startNextNight = async () => {
    assert.equal((await request(sockets[0], "game:advance")).ok, true);
    await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "vote")));
    for (const socket of sockets) assert.equal((await request(socket, "game:vote", { targetPlayerId: null })).ok, true);
    return Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  };
  await startNextNight();
  assert.equal((await request(guard, "game:night-action", { targetPlayerId: guardId })).ok, false);
  assert.equal((await request(guard, "game:night-action", { targetPlayerId: targetA })).ok, true);
  assert.equal((await request(wolf, "game:night-action", { targetPlayerId: targetA })).ok, true);
  dayStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.equal(dayStates[guardIndex].ownLastProtectedPlayerId, targetA);
  assert.ok(dayStates[guardIndex].players.every((player) => !("ownLastProtectedPlayerId" in player)));
  assert.equal(dayStates.find((state) => state.ownRole !== "guard").ownLastProtectedPlayerId, undefined);

  await startNextNight();
  assert.equal((await request(guard, "game:night-action", { targetPlayerId: targetA })).ok, false);
  assert.equal((await request(guard, "game:night-action", { targetPlayerId: targetB })).ok, true);
  assert.equal((await request(wolf, "game:night-action", { targetPlayerId: targetB })).ok, true);
  dayStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.equal(dayStates[guardIndex].ownLastProtectedPlayerId, targetB);

  await startNextNight();
  assert.equal((await request(guard, "game:night-action", { targetPlayerId: targetA })).ok, true);
  assert.equal((await request(wolf, "game:night-action", { targetPlayerId: targetA })).ok, true);
  dayStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.equal(dayStates[guardIndex].ownLastProtectedPlayerId, targetA);
});

test("witch can heal in a later round after using poison", async () => {
  const sockets = [];
  for (let index = 0; index < 6; index += 1) sockets.push(await connectClient());
  const created = await request(sockets[0], "room:create", {
    name: "Witch Potions",
    capacity: 6,
    playerName: "Potion 1"
  });
  assert.equal(created.ok, true);
  const code = created.value.room.code;
  const playerIds = [created.value.playerId];
  for (let index = 1; index < sockets.length; index += 1) {
    const joined = await request(sockets[index], "room:join", { code, playerName: `Potion ${index + 1}` });
    assert.equal(joined.ok, true);
    playerIds.push(joined.value.playerId);
  }
  assert.equal((await request(sockets[0], "room:update-settings", {
    capacity: 6,
    rolePreset: "custom",
    roleCounts: {
      wolf: 1, seer: 0, guard: 0, witch: 1, hunter: 0, cupid: 0, cursed: 0, villager: 4
    },
    rules: { witchCanUseBothPotions: false, cupidCanChooseSelf: false, hunterMaySkipShot: true }
  })).ok, true);
  for (const socket of sockets) assert.equal((await request(socket, "player:ready", { ready: true })).ok, true);
  assert.equal((await request(sockets[0], "game:start")).ok, true);

  const firstNight = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  const witchIndex = firstNight.findIndex((state) => state.ownRole === "witch");
  const wolfIndex = firstNight.findIndex((state) => state.ownRole === "wolf");
  const firstTargetIndex = firstNight.findIndex((state, index) =>
    index !== 0 && state.ownRole === "villager"
  );
  const firstTargetId = playerIds[firstTargetIndex];
  assert.equal((await request(sockets[witchIndex], "game:witch-action", {
    save: false,
    poisonTargetPlayerId: firstTargetId
  })).ok, true);
  assert.equal((await request(sockets[wolfIndex], "game:night-action", {
    targetPlayerId: firstTargetId
  })).ok, true);
  const firstDay = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.equal(firstDay[witchIndex].ownWitchState.poisonAvailable, false);
  assert.equal(firstDay[witchIndex].ownWitchState.healAvailable, true);

  assert.equal((await request(sockets[0], "game:advance")).ok, true);
  await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "vote")));
  for (let index = 0; index < sockets.length; index += 1) {
    if (firstDay[0].players.find((player) => player.id === playerIds[index])?.alive) {
      assert.equal((await request(sockets[index], "game:vote", { targetPlayerId: null })).ok, true);
    }
  }
  const secondNight = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  const secondTargetIndex = secondNight.findIndex((state, index) =>
    index !== 0 && state.ownRole === "villager" && state.players.find((player) => player.id === playerIds[index])?.alive
  );
  const secondTargetId = playerIds[secondTargetIndex];
  assert.notEqual(secondTargetId, firstTargetId);
  assert.equal((await request(sockets[wolfIndex], "game:night-action", {
    targetPlayerId: secondTargetId
  })).ok, true);
  assert.equal((await request(sockets[witchIndex], "game:witch-action", {
    save: true,
    poisonTargetPlayerId: null
  })).ok, true);
  const secondDay = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.equal(secondDay[witchIndex].ownWitchState.healAvailable, false);
  assert.equal(secondDay[witchIndex].ownWitchState.poisonAvailable, false);
  assert.equal(secondDay[witchIndex].players.find((player) => player.id === secondTargetId)?.alive, true);
});

test("split wolf targets resolve as before and no private target marker survives into voting", async () => {
  const sockets = [];
  for (let index = 0; index < 6; index += 1) sockets.push(await connectClient());
  const created = await request(sockets[0], "room:create", {
    name: "Wolf Target Marker",
    capacity: 6,
    playerName: "Marker 1"
  });
  assert.equal(created.ok, true);
  const code = created.value.room.code;
  const playerIds = [created.value.playerId];
  for (let index = 1; index < sockets.length; index += 1) {
    const joined = await request(sockets[index], "room:join", { code, playerName: `Marker ${index + 1}` });
    assert.equal(joined.ok, true);
    playerIds.push(joined.value.playerId);
  }
  assert.equal((await request(sockets[0], "room:update-settings", {
    capacity: 6,
    rolePreset: "custom",
    roleCounts: {
      wolf: 2, seer: 0, guard: 0, witch: 0, hunter: 0, cupid: 0, cursed: 0, villager: 4
    },
    rules: { witchCanUseBothPotions: false, cupidCanChooseSelf: false, hunterMaySkipShot: true }
  })).ok, true);
  for (const socket of sockets) assert.equal((await request(socket, "player:ready", { ready: true })).ok, true);
  assert.equal((await request(sockets[0], "game:start")).ok, true);

  const nightStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  const wolfIndices = nightStates.flatMap((state, index) => state.ownRole === "wolf" ? [index] : []);
  const targetIndices = nightStates.flatMap((state, index) =>
    index !== 0 && state.ownRole === "villager" ? [index] : []
  ).slice(0, 2);
  assert.equal(wolfIndices.length, 2);
  assert.equal(targetIndices.length, 2);
  for (const [offset, wolfIndex] of wolfIndices.entries()) {
    assert.equal((await request(sockets[wolfIndex], "game:night-action", {
      targetPlayerId: playerIds[targetIndices[offset]]
    })).ok, true);
  }

  const dayStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  const deadTargets = targetIndices
    .map((index) => playerIds[index])
    .filter((id) => !dayStates[0].players.find((player) => player.id === id)?.alive);
  assert.equal(deadTargets.length, 1, "split wolf votes must kill exactly one of their two targets");

  assert.equal((await request(sockets[0], "game:advance")).ok, true);
  const voteStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "vote")));
  for (const state of voteStates) {
    assert.equal("wolfTargetPlayerId" in state, false);
    assert.equal("wolfVoteTargetPlayerId" in state, false);
  }

  const villagerIndex = voteStates.findIndex((state, index) =>
    state.ownRole === "villager" && state.players.find((player) => player.id === playerIds[index])?.alive
  );
  const wolfId = playerIds[wolfIndices[0]];
  assert.equal((await request(sockets[villagerIndex], "game:vote", { targetPlayerId: wolfId })).ok, true);
  const votedState = await waitForState(
    sockets[villagerIndex],
    (state) => state.phase === "vote" && state.ownHasVoted && state.ownVote === wolfId
  );
  assert.equal(votedState.ownVote, wolfId);
});

test("living wolves see and can revise their shared target without exposing it to other roles", async () => {
  const sockets = [];
  for (let index = 0; index < 6; index += 1) sockets.push(await connectClient());
  const created = await request(sockets[0], "room:create", {
    name: "Private Wolf Target",
    capacity: 6,
    playerName: "Private 1"
  });
  assert.equal(created.ok, true);
  const code = created.value.room.code;
  const playerIds = [created.value.playerId];
  for (let index = 1; index < sockets.length; index += 1) {
    const joined = await request(sockets[index], "room:join", { code, playerName: `Private ${index + 1}` });
    assert.equal(joined.ok, true);
    playerIds.push(joined.value.playerId);
  }
  assert.equal((await request(sockets[0], "room:update-settings", {
    capacity: 6,
    rolePreset: "custom",
    roleCounts: {
      wolf: 2, seer: 1, guard: 1, witch: 1, hunter: 0, cupid: 0, cursed: 0, villager: 1
    },
    rules: { witchCanUseBothPotions: false, cupidCanChooseSelf: false, hunterMaySkipShot: true }
  })).ok, true);
  for (const socket of sockets) assert.equal((await request(socket, "player:ready", { ready: true })).ok, true);
  assert.equal((await request(sockets[0], "game:start")).ok, true);

  const nightStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  const wolfIndices = nightStates.flatMap((state, index) => state.ownRole === "wolf" ? [index] : []);
  const seerIndex = nightStates.findIndex((state) => state.ownRole === "seer");
  const guardIndex = nightStates.findIndex((state) => state.ownRole === "guard");
  const targetIndices = nightStates.flatMap((state, index) =>
    !wolfIndices.includes(index) && index !== seerIndex && index !== guardIndex ? [index] : []
  );
  assert.equal(wolfIndices.length, 2);
  assert.ok(targetIndices.length >= 2);
  const targetA = playerIds[targetIndices[0]];
  const targetB = playerIds[targetIndices[1]];

  assert.equal((await request(sockets[wolfIndices[0]], "game:night-action", { targetPlayerId: targetA })).ok, true);
  const wolfBFirstView = await waitForState(
    sockets[wolfIndices[1]],
    (state) => state.phase === "night" && state.wolfTargetPlayerId === targetA
  );
  assert.equal(wolfBFirstView.wolfTargetPlayerId, targetA);

  assert.equal((await request(sockets[wolfIndices[0]], "game:night-action", { targetPlayerId: targetB })).ok, true);
  const wolfBUpdatedView = await waitForState(
    sockets[wolfIndices[1]],
    (state) => state.phase === "night" && state.wolfTargetPlayerId === targetB
  );
  assert.equal(wolfBUpdatedView.wolfTargetPlayerId, targetB);

  assert.equal((await request(sockets[wolfIndices[1]], "game:night-action", { targetPlayerId: targetA })).ok, true);
  assert.equal((await request(sockets[wolfIndices[0]], "game:night-action", { targetPlayerId: targetA })).ok, true);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const liveStates = sockets.map((socket) => latestStates.get(socket.id));
  for (const index of wolfIndices) assert.equal(liveStates[index].wolfTargetPlayerId, targetA);
  for (const [index, state] of liveStates.entries()) {
    if (wolfIndices.includes(index)) continue;
    assert.equal("wolfTargetPlayerId" in state, false);
  }
  const witchIndex = nightStates.findIndex((state) => state.ownRole === "witch");
  assert.equal("wolfTargetPlayerId" in liveStates[witchIndex], false);
  assert.equal(liveStates[witchIndex].ownWitchState.wolfAttackPending, true);
  assert.equal("wolfVictimPlayerId" in liveStates[witchIndex].ownWitchState, false);

  assert.equal((await request(sockets[seerIndex], "game:night-action", { targetPlayerId: targetB })).ok, true);
  assert.equal((await request(sockets[guardIndex], "game:night-action", { targetPlayerId: targetB })).ok, true);
  assert.equal((await request(sockets[witchIndex], "game:witch-action", {
    save: false,
    poisonTargetPlayerId: null
  })).ok, true);
  const dayStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.ok(dayStates.every((state) => !("wolfTargetPlayerId" in state)));
});

test("a cursed player who turns wolf receives the private shared target next night", async () => {
  const sockets = [];
  for (let index = 0; index < 6; index += 1) sockets.push(await connectClient());
  const created = await request(sockets[0], "room:create", {
    name: "Cursed Wolf Target",
    capacity: 6,
    playerName: "Cursed 1"
  });
  assert.equal(created.ok, true);
  const code = created.value.room.code;
  const playerIds = [created.value.playerId];
  for (let index = 1; index < sockets.length; index += 1) {
    const joined = await request(sockets[index], "room:join", { code, playerName: `Cursed ${index + 1}` });
    assert.equal(joined.ok, true);
    playerIds.push(joined.value.playerId);
  }
  assert.equal((await request(sockets[0], "room:update-settings", {
    capacity: 6,
    rolePreset: "custom",
    roleCounts: {
      wolf: 1, seer: 0, guard: 0, witch: 0, hunter: 0, cupid: 0, cursed: 1, villager: 4
    },
    rules: { witchCanUseBothPotions: false, cupidCanChooseSelf: false, hunterMaySkipShot: true }
  })).ok, true);
  for (const socket of sockets) assert.equal((await request(socket, "player:ready", { ready: true })).ok, true);
  assert.equal((await request(sockets[0], "game:start")).ok, true);
  const firstNight = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  const wolfIndex = firstNight.findIndex((state) => state.ownRole === "wolf");
  const cursedIndex = firstNight.findIndex((state) => state.ownRole === "cursed");
  assert.equal((await request(sockets[wolfIndex], "game:night-action", {
    targetPlayerId: playerIds[cursedIndex]
  })).ok, true);
  const firstDay = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "day")));
  assert.equal(firstDay[cursedIndex].ownRole, "wolf");
  assert.ok(firstDay[cursedIndex].wolfTeammateIds.includes(playerIds[wolfIndex]));
  assert.ok(firstDay.every((state) => !("wolfTargetPlayerId" in state)));

  assert.equal((await request(sockets[0], "game:advance")).ok, true);
  await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "vote")));
  for (const socket of sockets) assert.equal((await request(socket, "game:vote", { targetPlayerId: null })).ok, true);
  const secondNight = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "night")));
  const convertedWolfView = secondNight[cursedIndex];
  assert.equal(convertedWolfView.ownRole, "wolf");
  const targetId = playerIds.find((id, index) =>
    index !== wolfIndex && index !== cursedIndex && secondNight[index].players.find((player) => player.id === id)?.alive
  );
  assert.ok(targetId);
  assert.equal((await request(sockets[wolfIndex], "game:night-action", { targetPlayerId: targetId })).ok, true);
  const convertedWolfUpdate = await waitForState(
    sockets[cursedIndex],
    (state) => state.phase === "night" && state.wolfTargetPlayerId === targetId
  );
  assert.equal(convertedWolfUpdate.wolfTargetPlayerId, targetId);
});

test("live votes stay private and a completed tie publishes only aggregate results", async () => {
  const { sockets, playerIds } = await createVotingRoom("Private Ballot");
  const firstVote = await request(sockets[0], "game:vote", { targetPlayerId: playerIds[1] });
  assert.equal(firstVote.ok, true);
  const visibleStates = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "vote")));
  for (const [index, state] of visibleStates.entries()) {
    assert.equal("votesReceived" in state, false);
    assert.deepEqual(state.voteHistory, []);
    assert.equal(state.ownHasVoted, index === 0);
    assert.equal(state.ownVote, index === 0 ? playerIds[1] : null);
  }

  assert.equal((await request(sockets[0], "game:vote", { targetPlayerId: playerIds[2] })).ok, true);
  assert.equal((await request(sockets[0], "game:vote", { targetPlayerId: playerIds[1] })).ok, true);
  const ballots = [playerIds[1], playerIds[0], playerIds[0], playerIds[1], null, null];
  for (let index = 1; index < sockets.length; index += 1) {
    assert.equal((await request(sockets[index], "game:vote", { targetPlayerId: ballots[index] })).ok, true);
  }

  const resolvedStates = await Promise.all(sockets.map((socket) =>
    waitForState(socket, (state) => state.phase !== "vote" && state.voteHistory.length === 1)
  ));
  const result = resolvedStates[0].voteHistory[0];
  for (const state of resolvedStates) assert.deepEqual(state.voteHistory, [result]);
  assert.equal(result.tied, true);
  assert.equal(result.highestVotes, 2);
  assert.equal(result.eliminatedPlayerId, null);
  assert.deepEqual(result.noVotes, []);
  assert.deepEqual(result.abstained.map((player) => player.playerId).sort(), playerIds.slice(4).sort());
  assert.deepEqual(
    result.totals.filter((entry) => entry.votes === 2).map((entry) => entry.playerId).sort(),
    playerIds.slice(0, 2).sort()
  );
  assert.ok(result.totals.every((entry) => !("voterId" in entry) && !("targetPlayerId" in entry)));
});

test("votes at or after the server deadline are rejected and missing ballots are recorded", async () => {
  const { sockets, playerIds, voteStates } = await createVotingRoom("Deadline Ballot");
  assert.equal((await request(sockets[0], "game:vote", { targetPlayerId: playerIds[1] })).ok, true);
  const deadline = voteStates[0].phaseEndsAt;
  assert.ok(deadline);
  clock.currentTime = deadline;

  const lateVote = await request(sockets[1], "game:vote", { targetPlayerId: playerIds[2] });
  assert.equal(lateVote.ok, false);
  assert.match(lateVote.error, /thời gian biểu quyết đã kết thúc/i);
  const resolvedStates = await Promise.all(sockets.map((socket) =>
    waitForState(socket, (state) => state.voteHistory.length === 1)
  ));
  const result = resolvedStates[0].voteHistory[0];
  assert.equal(result.resolvedAt, deadline);
  assert.equal(result.totals.find((entry) => entry.playerId === playerIds[1])?.votes, 1);
  assert.equal(result.totals.find((entry) => entry.playerId === playerIds[2])?.votes, 0);
  assert.equal(result.noVotes.length, 5);
  assert.equal(result.eliminatedPlayerId, null);
  assert.equal(result.requiredVotes, 4);
});

test("dead players cannot vote during a live ballot", async () => {
  const { sockets, playerIds, victimId, voteStates } = await createVotingRoom("Dead Voter", { protectNightVictim: false });
  const victimIndex = playerIds.indexOf(victimId);
  const targetId = voteStates[0].players.find((player) => player.alive && player.id !== victimId)?.id;
  assert.ok(targetId);

  const rejected = await request(sockets[victimIndex], "game:vote", { targetPlayerId: targetId });
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /người đã chết không thể bỏ phiếu/i);
  const statesAfterAttempt = await Promise.all(sockets.map((socket) => waitForState(socket, (state) => state.phase === "vote")));
  assert.ok(statesAfterAttempt.every((state) => state.voteHistory.length === 0));
});

test("voting out a hunter publishes the tally before the hunter action", async () => {
  const { sockets, playerIds, roles, voteStates } = await createVotingRoom("Hunter Ballot", {
    protectNightVictim: false,
    roleCounts: {
      wolf: 1,
      seer: 0,
      guard: 0,
      witch: 0,
      hunter: 1,
      cupid: 0,
      cursed: 0,
      villager: 4
    }
  });
  const hunterIndex = roles.indexOf("hunter");
  const wolfIndex = roles.indexOf("wolf");
  const hunterId = playerIds[hunterIndex];
  const wolfId = playerIds[wolfIndex];
  for (const [index, socket] of sockets.entries()) {
    if (!voteStates[index].players.find((player) => player.id === playerIds[index])?.alive) continue;
    const targetPlayerId = index === hunterIndex ? wolfId : hunterId;
    assert.equal((await request(socket, "game:vote", { targetPlayerId })).ok, true);
  }

  const hunterStates = await Promise.all(sockets.map((socket) =>
    waitForState(socket, (state) => state.phase === "hunter" && state.voteHistory.length === 1)
  ));
  assert.ok(hunterStates.every((state) => state.voteHistory[0].eliminatedPlayerId === hunterId));
  assert.equal(hunterStates[hunterIndex].ownHunterActionPending, true);
  assert.equal(hunterStates[0].voteHistory[0].totals.find((entry) => entry.playerId === hunterId)?.votes, 4);
  assert.equal((await request(sockets[hunterIndex], "game:hunter-action", { targetPlayerId: wolfId })).ok, true);
  const aftermath = await Promise.all(sockets.map((socket) =>
    waitForState(socket, (state) => state.phase === "ended" || state.phase === "night")
  ));
  assert.ok(aftermath.every((state) => state.voteHistory.length === 1));
});

test("voice signalling is restricted to room members and voice state resets on disconnect", async () => {
  const host = await connectClient();
  const guest = await connectClient();
  const outsider = await connectClient();
  const created = await request(host, "room:create", {
    name: "Voice Security",
    capacity: 6,
    playerName: "Voice Host"
  });
  assert.equal(created.ok, true);
  const hostId = created.value.playerId;
  const joined = await request(guest, "room:join", { code: created.value.room.code, playerName: "Voice Guest" });
  assert.equal(joined.ok, true);
  const guestId = joined.value.playerId;
  assert.deepEqual(
    joined.value.room.voiceParticipants.map((state) => [state.playerId, state.microphone, state.speaking]),
    [[hostId, "off", false], [guestId, "off", false]]
  );

  const unauthorized = await request(outsider, "voice:signal", {
    targetPlayerId: hostId,
    description: { type: "offer", sdp: "test-sdp" }
  });
  assert.equal(unauthorized.ok, false);

  const malformed = await request(guest, "voice:signal", {
    targetPlayerId: hostId,
    description: { type: "offer", sdp: "test-sdp" },
    candidate: { candidate: "candidate" }
  });
  assert.equal(malformed.ok, false);

  const receivedSignal = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for relayed voice signal.")), 3000);
    host.once("voice:signal", (signal) => {
      clearTimeout(timer);
      resolve(signal);
    });
  });
  assert.equal((await request(guest, "voice:signal", {
    targetPlayerId: hostId,
    description: { type: "offer", sdp: "test-sdp" }
  })).ok, true);
  assert.deepEqual(await receivedSignal, {
    targetPlayerId: hostId,
    description: { type: "offer", sdp: "test-sdp" },
    fromPlayerId: guestId
  });

  const receivedVoiceState = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for voice state.")), 3000);
    host.once("voice:state", (state) => {
      clearTimeout(timer);
      resolve(state);
    });
  });
  assert.equal((await request(guest, "voice:state", { microphone: "on", speaking: true })).ok, true);
  assert.deepEqual(await receivedVoiceState, { playerId: guestId, microphone: "on", speaking: true });

  guest.disconnect();
  const disconnectedState = await waitForState(
    host,
    (state) => !state.players.find((player) => player.id === guestId)?.online
  );
  assert.deepEqual(
    disconnectedState.voiceParticipants.find((state) => state.playerId === guestId),
    { playerId: guestId, microphone: "off", speaking: false }
  );
});
