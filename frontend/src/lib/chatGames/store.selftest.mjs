// Chat games client store. Run: node frontend/src/lib/chatGames/store.selftest.mjs
import assert from "node:assert/strict";
import * as S from "./store.js";
import { createRequire } from "node:module";
const require_ = createRequire(import.meta.url);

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

// Own quiz pick survives a NEWER version of the same open question (another player answered:
// the broadcast never carries anyone's pick). Before, the card dropped the pick and showed
// "Sıra sende" with the answers clickable again.
S.setChatGamesMe("me");
S.putGame({ id: "q3", version: 4, kind: "quiz", phase: "active", players: ["me", "x", "y"], game: { index: 1, phase: "q", mine: 3, answered: ["me"], picks: null } });
S.putGame({ id: "q3", version: 5, kind: "quiz", phase: "active", players: ["me", "x", "y"], game: { index: 1, phase: "q", mine: null, answered: ["me", "x"], picks: null } });
assert.equal(S.getGame("q3").game.mine, 3, "pick kept after someone else answered");
assert.deepEqual(S.getGame("q3").game.answered, ["me", "x"], "the rest of the newer view is kept");
// Next question: the old pick never leaks onto it.
S.putGame({ id: "q3", version: 7, kind: "quiz", phase: "active", players: ["me", "x", "y"], game: { index: 2, phase: "q", mine: null, answered: [], picks: null } });
assert.equal(S.getGame("q3").game.mine, null);
// A view that never lists me as having answered keeps its own null (no stale carry-over).
S.putGame({ id: "q4", version: 1, kind: "quiz", phase: "active", players: ["me", "x"], game: { index: 0, phase: "q", mine: 1, answered: ["me"] } });
S.putGame({ id: "q4", version: 2, kind: "quiz", phase: "active", players: ["me", "x"], game: { index: 0, phase: "q", mine: null, answered: [] } });
assert.equal(S.getGame("q4").game.mine, null);

// A failed batch load is retried (before, the id stayed "requested" and the card was a
// skeleton for the rest of the session).
{
  let fails = 1;
  const seen = [];
  S.__resetChatGamesStore({
    getGamesByMessages: async () => ({ ready: true, games: [] }),
    getGamesByIds: async (ids) => {
      seen.push(ids.slice());
      if (fails > 0) {
        fails -= 1;
        throw new Error("Load failed");
      }
      return { ready: true, games: ids.map((id) => ({ id, version: 1, kind: "xox", phase: "invite", players: ["a"], creatorId: "a", invited: ["b"] })) };
    },
    getChatGamesStatus: async () => ({ ready: true }),
  });
  S.__setRetryDelaysForTests([30]);
  S.ensureById("r1");
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(S.getGame("r1"), null);
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(S.getGame("r1"), `retried after the failure (${JSON.stringify(seen)})`);
  assert.equal(seen.length, 2);

  // A socket reconnect asks again for cards that are still missing.
  fails = 5;
  S.__setRetryDelaysForTests([60000]);
  S.ensureById("r2");
  await new Promise((r) => setTimeout(r, 80));
  const handlers2 = {};
  S.bindChatGameSocket({ on: (e, f) => (handlers2[e] = f), off: () => {} }, { id: "b" });
  fails = 0;
  handlers2.connect();
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(S.getGame("r2"), "reconnect reloads a card that failed to load");
}

// Only a card row reads as a game in chat lists, pushes and notifications; a typed token
// (plainPreview marks it) shows as the raw text the person wrote.
{
  const M = await import("./model.js");
  const { localizeListPreview } = await import("../listPreview.js");
  const fs = await import("node:fs");
  S.__resetChatGamesStore({
    getGamesByMessages: async () => ({ ready: true, games: [] }),
    getGamesByIds: async () => ({ ready: true, games: [] }),
    getChatGamesStatus: async () => ({ ready: true }),
  });
  const id = "0a1b2c3d-1111-2222-3333-444455556666";
  const tok = `__game__:xox:${id}`;
  const t = (k) => k;
  assert.equal(M.plainPreview(tok, "chat_game"), tok);
  assert.equal(M.plainPreview(tok, null), M.PLAIN_TOKEN_MARK + tok);
  assert.equal(M.plainPreview(tok, "image"), M.PLAIN_TOKEN_MARK + tok);
  assert.equal(M.plainPreview("hello", null), "hello");
  assert.equal(M.unmarkPlainToken(M.PLAIN_TOKEN_MARK + tok), tok);
  assert.equal(M.unmarkPlainToken(tok), null);
  assert.equal(localizeListPreview(M.plainPreview(tok, "chat_game"), t), "cgm.kind.xox");
  assert.equal(localizeListPreview(M.plainPreview(tok, null), t), tok, "typed token stays raw text");
  assert.equal(localizeListPreview(`can: ${M.plainPreview(tok, null)}`, t), `can: ${tok}`);
  const back = require_("../../../backend/lib/chatGames/model.js");
  assert.equal(back.PLAIN_TOKEN_MARK, M.PLAIN_TOKEN_MARK);
  assert.equal(back.plainPreview(tok, null), M.plainPreview(tok, null));
  const app = fs.readFileSync(new URL("../../App.jsx", import.meta.url), "utf8");
  assert.match(app, /plainGamePreview\(/, "App previews mark typed tokens");
  assert.ok((app.match(/newMessage\(\{[^}]*mediaType:/gs) || []).length >= 3 || /mediaType: normalizedMsg\.mediaType/.test(app), "DM notifications pass the media type");
  const ns = fs.readFileSync(new URL("../notificationService.js", import.meta.url), "utf8");
  assert.match(ns, /isGameMessage\(\{ ?mediaType/, "notification text maps only card rows");
}

console.log("chatGames client store selftest: ok");
