// Chat games client rules. Run: node frontend/src/lib/chatGames/model.selftest.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as M from "./model.js";

const require = createRequire(import.meta.url);
const B = require("../../../backend/lib/chatGames/model.js");

let n = 0;
const test = (name, fn) => {
  try {
    fn();
    n += 1;
  } catch (err) {
    console.error(`FAIL ${name}`);
    throw err;
  }
};

test("aliases, command words and META match the backend", () => {
  assert.deepEqual(M.ALIASES, B.ALIASES);
  assert.deepEqual(M.COMMAND_WORDS, B.COMMAND_WORDS);
  for (const k of M.KINDS) {
    assert.equal(M.META[k].min, B.META[k].min);
    assert.equal(M.META[k].max, B.META[k].max);
    assert.equal(M.META[k].minutes, B.META[k].minutes);
  }
  assert.deepEqual(M.KINDS, B.KINDS);
});

const LOCS = { en: "EN", tr: "TR", de: "DE", es: "ES", fr: "FR", "pt-BR": "PT_BR", ru: "RU" };
const catalogs = {};
for (const [loc, suf] of Object.entries(LOCS)) catalogs[loc] = (await import(`../../i18n/locales/cgm.${loc}.js`))[`CGM_${suf}`];

test("every locale's menu command (cgm.cmd) parses on the server", () => {
  for (const [loc, cat] of Object.entries(catalogs)) {
    const c = M.commandsFor((k) => cat.cmd[k.split(".").pop()]);
    for (const k of M.KINDS) {
      const text = `/${c.cmd} ${c[k]}`;
      assert.equal(B.parseCommand(text)?.kind, k, `${loc} ${text}`);
      assert.equal(M.parseCommand(text)?.kind, k);
    }
  }
  assert.deepEqual(M.parseCommand("/oyun xox @mert"), { kind: "xox", mention: "mert" });
  assert.equal(M.parseCommand("/poll"), null);
});

test("slash query narrows the menu while typing", () => {
  assert.deepEqual(M.slashQuery("/oy").kinds, M.KINDS);
  assert.deepEqual(M.slashQuery("/oyun ").kinds, M.KINDS);
  assert.deepEqual(M.slashQuery("/oyun dö").kinds, ["c4"]);
  assert.equal(M.slashQuery("/oyun bilgi").exact, "quiz");
  assert.equal(M.slashQuery("/oyun xox @can").mention, "can");
  assert.equal(M.slashQuery("/ban"), null);
  assert.equal(M.slashQuery("hello"), null);
  assert.equal(M.slashQuery("/poll x"), null);
});

test("tokens", () => {
  const id = "0a1b2c3d-1111-2222-3333-444455556666";
  assert.deepEqual(M.parseToken(B.previewToken("c4", id)), { kind: "c4", gameId: id });
  assert.ok(M.isGameMessage({ mediaType: "chat_game", text: "" }));
  assert.ok(!M.isGameMessage({ text: "__game__:chess:" + id }));
  assert.ok(M.isGameMessage({ media_type: "chat_game", content: B.previewToken("xox", id) }));
});

test("a typed card token is plain text, never a live card (only the server makes cards)", () => {
  const id = "0a1b2c3d-1111-2222-3333-444455556666";
  // Anyone can type the token into a DM / group / channel; drawing it as a card would show
  // (and let people play) a game of another chat, or a card that never loads.
  assert.ok(!M.isGameMessage({ text: B.previewToken("xox", id) }));
  assert.ok(!M.isGameMessage({ text: B.previewToken("quiz", id), mediaType: null }));
  assert.ok(!M.isGameMessage({ content: B.previewToken("c4", id), media_type: "image" }));
});

test("winning lines", () => {
  assert.deepEqual(M.xoxWinLine(["x", "x", "x", null, "o", "o", null, null, null]), [0, 1, 2]);
  assert.deepEqual(M.xoxWinLine(Array(9).fill(null)), []);
  const b = Array(42).fill(null);
  for (const c of [0, 1, 2, 3]) b[5 * 7 + c] = "a";
  assert.deepEqual(M.c4WinCells(b).sort((x, y) => x - y), [35, 36, 37, 38]);
  assert.equal(M.c4DropCell(b, 0), 28);
});

test("turn, clock, round, preview from the server view", () => {
  const s = B.create({ kind: "xox", scope: "dm", creatorId: "a", peerId: "b", now: 0 });
  const act = B.apply(s, "b", "accept", {}, { now: 0 }).state;
  let g = { id: "g1", ...B.view(act), people: { a: { displayName: "Ali" }, b: { username: "bea" } } };
  assert.ok(M.isMyTurn(g, "a"));
  assert.ok(!M.isMyTurn(g, "b"));
  assert.equal(M.markOf(g, "a"), "o");
  assert.equal(M.markOf(g, "b"), "x");
  assert.equal(M.roundOf(g), 1);
  assert.equal(M.secondsLeft(g, 12000), 18);
  assert.equal(M.clock(102), "1:42");
  assert.deepEqual(M.previewOf(g, "a"), { key: "cgm.preview.yourTurn", vars: { kind: "xox" } });
  assert.deepEqual(M.previewOf(g, "b"), { key: "cgm.preview.playing", vars: { kind: "xox", name: "Ali" } });
  assert.equal(M.opponentOf(g, "a"), "b");
  let w = act;
  for (const [who, cell] of [["a", 0], ["b", 3], ["a", 1], ["b", 4], ["a", 2]]) w = B.apply(w, who, "move", { cell }, { now: 1 }).state;
  g = { ...B.view(w), people: g.people };
  assert.equal(M.resultFor(g, "a"), "won");
  assert.equal(M.resultFor(g, "b"), "lost");
  assert.equal(M.previewOf(g, "b").key, "cgm.preview.wonBy");
  assert.equal(M.roundOf(g), 3);
});

test("score bars", () => {
  const board = B.scoreBoard("a", "b", [{ kind: "xox", user_lo: "a", user_hi: "b", lo_wins: 4, hi_wins: 3, draws: 0 }], []);
  const bars = M.scoreBars(board);
  assert.equal(bars[0].me, 4);
  assert.equal(bars[0].total, 7);
  assert.equal(bars.length, 4);
});

console.log(`chatGames client model selftest: ${n} passed`);
