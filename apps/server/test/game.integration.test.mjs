import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { io as createClient } from "socket.io-client";
import { createApp } from "../dist/http/app.js";
import { attachRealtime } from "../dist/realtime/socket.js";

let httpServer;
let ioServer;
let serverUrl;
const clients = [];
const latestStates = new Map();
const privateMessages = new Map();
const chatMessages = new Map();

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
  socket.on("chat:message", (message) => {
    const messages = chatMessages.get(socket.id) ?? [];
    messages.push(message);
    chatMessages.set(socket.id, messages);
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

test("day discussion uses one five-minute server deadline and reconnect restores its remaining time", async () => {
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
  assert.ok(dayStates.every((state) => state.phaseEndsAt - state.serverTime === 300_000));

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
  assert.equal(deadline - resumed.value.room.serverTime, 227_000);

  clock.advanceBy(226_999);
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

test("split wolf targets kill one random target and only wolves see it during voting", async () => {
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
    if (state.ownRole === "wolf") {
      assert.equal(state.wolfVoteTargetPlayerId, deadTargets[0]);
    } else {
      assert.equal("wolfVoteTargetPlayerId" in state, false);
    }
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
