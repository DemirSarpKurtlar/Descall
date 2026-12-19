// Chat games client store. Run: node frontend/src/lib/chatGames/store.selftest.mjs
import assert from "node:assert/strict";
import * as S from "./store.js";

const calls = [];
S.__resetChatGamesStore({
  getGamesByMessages: async (ids) => {
    calls.push(["m", ids]);
    return { ready: true, games: ids.map((m, i) => ({ id: `g${i}`, messageId: m, version: 1, kind: "xox", phase: "invite", players: ["a"], creatorId: "a", invited: ["b"] })) };
  },
  getGamesByIds: async (ids) => {
    calls.push(["g", ids]);
    return { ready: true, games: [] };
  },
  getChatGamesStatus: async () => ({ ready: true }),
});

// Batching: two cards, one request.
S.ensureByMessage("m1");
S.ensureByMessage("m2");
S.ensureByMessage("m1");
await new Promise((r) => setTimeout(r, 80));
assert.equal(calls.filter((c) => c[0] === "m").length, 1);
assert.deepEqual(calls[0][1], ["m1", "m2"]);
assert.equal(S.getGameByMessage("m1").id, "g0");

// Version order + subscribe.
let hits = 0;
const off = S.subscribeGame("g:g0", () => (hits += 1));
S.putGame({ id: "g0", messageId: "m1", version: 3, kind: "xox", phase: "active" });
S.putGame({ id: "g0", messageId: "m1", version: 2, kind: "xox", phase: "invite" });
assert.equal(S.getGame("g0").phase, "active");
assert.equal(hits, 1);
off();

// Own quiz pick survives the broadcast of the same version.
S.putGame({ id: "q", version: 5, kind: "quiz", phase: "active", game: { index: 0, mine: 2 } });
S.putGame({ id: "q", version: 5, kind: "quiz", phase: "active", game: { index: 0, mine: null } });
assert.equal(S.getGame("q").game.mine, 2);

// Preview text: unknown game loads by id and shows the kind name meanwhile.
const t = (k, v) => (v ? `${k}|${v.game || ""}|${v.name || ""}` : k);
S.setChatGamesMe("b");
assert.equal(S.gamePreviewText("__game__:c4:0a1b2c3d-1111", t), "cgm.kind.c4");
await new Promise((r) => setTimeout(r, 80));
assert.ok(calls.some((c) => c[0] === "g" && c[1][0] === "0a1b2c3d-1111"));
assert.equal(S.gamePreviewText("hello", t), null);
S.putGame({ id: "0a1b2c3d-2222", version: 1, kind: "xox", phase: "active", players: ["a", "b"], game: { turn: "b" }, people: {} });
assert.equal(S.gamePreviewText("__game__:xox:0a1b2c3d-2222", t), "cgm.preview.yourTurn|cgm.kind.xox|");

// Status loads once.
assert.equal(await S.loadReady(), true);
assert.equal(S.gamesReady(), true);

// Socket binding.
const handlers = {};
const sock = { on: (e, f) => (handlers[e] = f), off: () => {} };
S.bindChatGameSocket(sock, { id: "b" });
handlers["chatgame:update"]({ game: { id: "zz", version: 1, kind: "xox", phase: "invite" } });
assert.ok(S.getGame("zz"));
console.log("chatGames client store selftest: ok");
