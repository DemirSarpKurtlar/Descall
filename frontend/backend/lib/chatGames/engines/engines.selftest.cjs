"use strict";

/**
 * Chat game engines: rules, timeouts, forfeit, determinism and the hidden-state whitelist.
 * Run: node frontend/backend/lib/chatGames/engines/engines.selftest.cjs
 */

const assert = require("node:assert/strict");
const C = require("./common");
const xox = require("./xox");
const c4 = require("./connect4");
const words = require("./wordchain");
const quiz = require("./quiz");
const { ENGINES, KINDS } = require("./index");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    console.error(`FAIL ${name}\n`, err);
    process.exitCode = 1;
  }
}

const A = "u-a";
const B = "u-b";
const at = (t) => ({ now: t, rng: C.createSeededRng("seed") });

test("registry has the four kinds", () => {
  assert.deepEqual(KINDS, ["xox", "c4", "words", "quiz"]);
  for (const k of KINDS) for (const fn of ["start", "act", "tick", "deadline", "view", "outcome"]) assert.equal(typeof ENGINES[k][fn], "function", `${k}.${fn}`);
});

test("xox: starter is O and moves first, win on a line", () => {
  let s = xox.start([A, B], at(0));
  assert.deepEqual(s.marks, ["o", "x"]);
  assert.equal(xox.view(s).turn, A);
  const play = (who, cell, t = 1000) => {
    const r = xox.act(s, who, { type: "move", cell }, at(t));
    assert.equal(r.error, null, `${who}@${cell}: ${r.error}`);
    s = r.state;
  };
  play(A, 0); play(B, 3); play(A, 1); play(B, 4);
  assert.equal(xox.act(s, B, { type: "move", cell: 5 }, at(1000)).error, "NOT_YOUR_TURN");
  assert.equal(xox.act(s, A, { type: "move", cell: 3 }, at(1000)).error, "CELL_TAKEN");
  play(A, 2);
  assert.deepEqual(xox.outcome(s), { winners: [A], draw: false, reason: "line" });
  assert.deepEqual(s.end.line, [0, 1, 2]);
  assert.equal(xox.deadline(s), null);
  assert.equal(xox.act(s, B, { type: "move", cell: 8 }, at(2000)).error, "GAME_OVER");
});

test("xox: input state is never mutated", () => {
  const s = xox.start([A, B], at(0));
  const before = JSON.stringify(s);
  xox.act(s, A, { type: "move", cell: 4 }, at(10));
  assert.equal(JSON.stringify(s), before);
});

test("xox: draw on a full board", () => {
  let s = xox.start([A, B], at(0));
  // o x o / o x x / x o o  -> no line
  for (const [who, cell] of [[A, 0], [B, 1], [A, 2], [B, 4], [A, 3], [B, 5], [A, 7], [B, 6], [A, 8]]) {
    const r = xox.act(s, who, { type: "move", cell }, at(5));
    assert.equal(r.error, null, `${cell}`);
    s = r.state;
  }
  assert.deepEqual(xox.outcome(s), { winners: [], draw: true, reason: "full" });
});

test("xox: the player on turn loses when the time runs out", () => {
  let s = xox.start([A, B], at(0));
  s = xox.act(s, A, { type: "move", cell: 4 }, at(1000)).state;
  assert.equal(xox.deadline(s), 1000 + xox.TURN_MS);
  assert.equal(xox.tick(s, at(1000 + xox.TURN_MS - 1)).state, s, "not yet");
  assert.equal(xox.act(s, B, { type: "move", cell: 0 }, at(1000 + xox.TURN_MS)).error, "TOO_LATE");
  s = xox.tick(s, at(1000 + xox.TURN_MS)).state;
  assert.deepEqual(xox.outcome(s), { winners: [A], draw: false, reason: "timeout" });
});

test("xox: forfeit gives the game to the other player, outsiders refused", () => {
  const s = xox.start([A, B], at(0));
  assert.equal(xox.act(s, "u-c", { type: "move", cell: 0 }, at(1)).error, "NOT_A_PLAYER");
  const r = xox.act(s, A, { type: "forfeit" }, at(1));
  assert.deepEqual(xox.outcome(r.state), { winners: [B], draw: false, reason: "forfeit" });
});

test("c4: pieces fall, vertical / horizontal / diagonal wins", () => {
  let s = c4.start([A, B], at(0));
  const drop = (who, col) => {
    const r = c4.act(s, who, { type: "move", col }, at(1));
    assert.equal(r.error, null, `${who}@${col}: ${r.error}`);
    s = r.state;
    return r;
  };
  drop(A, 3);
  assert.equal(s.board[5 * 7 + 3], "o", "bottom row first");
  drop(B, 3);
  assert.equal(s.board[4 * 7 + 3], "x");
  drop(A, 0); drop(B, 3); drop(A, 1); drop(B, 3); drop(A, 2);
  assert.deepEqual(c4.outcome(s), { winners: [A], draw: false, reason: "line" });
  assert.deepEqual(s.end.line, [35, 36, 37, 38]);

  s = c4.start([A, B], at(0));
  for (let i = 0; i < 3; i += 1) { drop(A, 0); drop(B, 1); }
  drop(A, 0);
  assert.equal(c4.outcome(s).winners[0], A, "vertical");

  s = c4.start([A, B], at(0));
  // diagonal for A: (5,0) (4,1) (3,2) (2,3)
  for (const [who, col] of [[A, 0], [B, 1], [A, 1], [B, 2], [A, 2], [B, 3], [A, 2], [B, 3], [A, 3], [B, 6], [A, 3]]) drop(who, col);
  assert.equal(c4.outcome(s).winners[0], A, "diagonal");
});

test("c4: a full column refuses, timeout loses", () => {
  let s = c4.start([A, B], at(0));
  for (let i = 0; i < 6; i += 1) s = c4.act(s, i % 2 ? B : A, { type: "move", col: 0 }, at(1)).state;
  assert.equal(c4.act(s, A, { type: "move", col: 0 }, at(1)).error, "COLUMN_FULL");
  assert.equal(c4.act(s, A, { type: "move", col: 7 }, at(1)).error, "BAD_COLUMN");
  s = c4.tick(s, at(1 + c4.TURN_MS)).state;
  assert.equal(c4.outcome(s).reason, "timeout");
  assert.equal(c4.outcome(s).winners[0], B);
});

const DICT = new Set(["elma", "ayva", "armut", "turunç", "çilek", "kiraz", "zeytin", "dağ", "ağaç"]);
const dict = () => ({ has: (w) => DICT.has(w), startsWith: (ch) => ch !== "ğ" });

test("words: chain letters, repeats and unknown words eliminate", () => {
  const C3 = "u-c";
  let s = words.start([A, B, C3], at(0), { lang: "tr" });
  const play = (who, word, t = 10) => {
    const r = words.act(s, who, { type: "word", word }, { ...at(t), dict });
    s = r.state;
    return r;
  };
  assert.equal(play(A, "Elma").error, null);
  assert.equal(s.need, "a");
  assert.equal(play(B, "kiraz").error, "WRONG_LETTER", "wrong letter is refused, not eliminated");
  assert.ok(s.alive.includes(B));
  assert.equal(play(B, "ayva").error, null);
  assert.equal(s.turn, C3);
  assert.equal(play(C3, "armut").error, null);
  assert.equal(s.turn, A);
  assert.equal(play(A, "turunç").error, null);
  assert.equal(s.need, "ç");
  assert.equal(play(B, "çorba").error, null, "unknown word is a valid move that eliminates");
  assert.deepEqual(s.out.map((o) => [o.id, o.reason]), [[B, "unknown"]]);
  assert.equal(s.turn, C3);
  assert.equal(play(C3, "çilek").error, null);
  assert.equal(play(A, "kiraz").error, null);
  assert.equal(play(C3, "zeytin").error, null);
  assert.equal(play(A, "elma", 11).error, "WRONG_LETTER");
});

test("words: ğ at the end uses the letter before it; repeat eliminates; last one wins", () => {
  let s = words.start([A, B], at(0), { lang: "tr" });
  s = words.act(s, A, { type: "word", word: "dağ" }, { ...at(1), dict }).state;
  assert.equal(s.need, "a");
  s = words.act(s, B, { type: "word", word: "ağaç" }, { ...at(2), dict }).state;
  s = words.start([A, B], at(0), { lang: "tr" });
  s = words.act(s, A, { type: "word", word: "elma" }, { ...at(1), dict }).state;
  s = words.act(s, B, { type: "word", word: "armut" }, { ...at(2), dict }).state;
  s = words.act(s, A, { type: "word", word: "turunç" }, { ...at(3), dict }).state;
  s = words.act(s, B, { type: "word", word: "çilek" }, { ...at(4), dict }).state;
  s = words.act(s, A, { type: "word", word: "kiraz" }, { ...at(5), dict }).state;
  s = words.act(s, B, { type: "word", word: "zeytin" }, { ...at(6), dict }).state;
  assert.equal(words.act(s, A, { type: "word", word: "nar" }, { ...at(7), dict }).state.out[0].reason, "unknown");
  const s2 = words.start([A, B], at(0), { lang: "tr" });
  const a1 = words.act(s2, A, { type: "word", word: "elma" }, { ...at(1), dict }).state;
  const a2 = words.act(a1, B, { type: "word", word: "armut" }, { ...at(2), dict }).state;
  const a3 = words.act(a2, A, { type: "word", word: "turunç" }, { ...at(3), dict }).state;
  assert.equal(a3.need, "ç");
  const rep = words.act({ ...a3, need: "e" }, B, { type: "word", word: "elma" }, { ...at(4), dict }).state;
  assert.equal(rep.out[0].reason, "repeat");
  assert.deepEqual(words.outcome(rep), { winners: [A], draw: false, reason: "last" });
});

test("words: timeout eliminates the player on turn, forfeit off turn keeps the turn", () => {
  const C3 = "u-c";
  let s = words.start([A, B, C3], at(0), { lang: "en" });
  s = words.tick(s, at(words.TURN_MS)).state;
  assert.equal(s.out[0].id, A);
  assert.equal(s.turn, B);
  assert.equal(s.deadlineAt, words.TURN_MS * 2);
  s = words.act(s, C3, { type: "forfeit" }, at(words.TURN_MS + 5)).state;
  assert.equal(s.end.winner, B);
});

test("words: input normalized per language", () => {
  assert.equal(words.normalizeWord("  İLK ", "tr"), "ilk");
  assert.equal(words.normalizeWord("IŞIK", "tr"), "ışık");
  assert.equal(words.normalizeWord("abc1", "tr"), null);
  assert.equal(words.normalizeWord("a", "en"), null);
  assert.equal(words.normalizeWord("Яблоко", "ru"), "яблоко");
  assert.equal(words.langOf("pt-BR"), "pt");
  assert.equal(words.chainLetter("словарь", "ru"), "р");
});

test("quiz: answers hidden until the reveal, speed scores, determinism", () => {
  const ctx = { now: 0, rng: C.createSeededRng("q1") };
  const s0 = quiz.start([A, B], ctx, { lang: "tr" });
  const s0b = quiz.start([A, B], { now: 0, rng: C.createSeededRng("q1") }, { lang: "tr" });
  assert.deepEqual(s0, s0b, "same seed, same game");
  assert.equal(s0.qs.length, quiz.QUESTIONS);
  const v = quiz.view(s0, A);
  assert.equal(v.correct, null);
  assert.equal(v.picks, null);
  assert.ok(!JSON.stringify(v).includes('"correct":' + s0.qs[0].correct) || s0.qs[0].correct === null);
  assert.ok(!("qs" in v));
  const right = s0.qs[0].correct;
  let s = quiz.act(s0, A, { type: "answer", pick: right }, { now: 3000 }).state;
  assert.equal(quiz.view(s, A).mine, right);
  assert.equal(quiz.view(s, B).mine, null, "B does not see A's pick");
  assert.equal(quiz.view(s, B).correct, null);
  assert.deepEqual(quiz.view(s, B).answered, [A]);
  assert.equal(quiz.act(s, A, { type: "answer", pick: 0 }, { now: 3100 }).error, "ALREADY_ANSWERED");
  s = quiz.act(s, B, { type: "answer", pick: (right + 1) % 4 }, { now: 6000 }).state;
  assert.equal(s.phase, "reveal", "everyone answered: reveal at once");
  assert.equal(quiz.view(s, B).correct, right);
  assert.equal(s.scores[A], 100 + Math.round((50 * 12000) / quiz.QUESTION_MS));
  assert.equal(s.scores[B], 0);
  assert.equal(quiz.act(s, B, { type: "answer", pick: 0 }, { now: 6100 }).error, "NOT_OPEN");
});

test("quiz: tick walks every phase to the end, top score wins, ties are draws", () => {
  let s = quiz.start([A, B], { now: 0, rng: C.createSeededRng("q2") }, { lang: "en" });
  s = quiz.act(s, A, { type: "answer", pick: s.qs[0].correct }, { now: 100 }).state;
  s = quiz.tick(s, { now: 10 * 60000 }).state;
  assert.ok(s.end);
  assert.deepEqual(quiz.outcome(s).winners, [A]);
  let t = quiz.start([A, B], { now: 0, rng: C.createSeededRng("q3") }, { lang: "en" });
  t = quiz.tick(t, { now: 10 * 60000 }).state;
  assert.equal(quiz.outcome(t).draw, true);
  let f = quiz.start([A, B], { now: 0, rng: C.createSeededRng("q4") }, { lang: "en" });
  f = quiz.act(f, B, { type: "forfeit" }, { now: 50 }).state;
  assert.deepEqual(quiz.outcome(f), { winners: [A], draw: false, reason: "forfeit", scores: { [A]: 0, [B]: 0 } });
});

test("quiz: bank has every language for every question", () => {
  const BANK = require("../../../content/chatGames/quiz");
  assert.ok(BANK.QUESTIONS.length >= 25);
  const ids = new Set();
  for (const q of BANK.QUESTIONS) {
    assert.ok(!ids.has(q.id), `duplicate ${q.id}`);
    ids.add(q.id);
    assert.equal(q.a.length, 4, q.id);
    for (const l of BANK.LANGS) {
      assert.ok(q.q[l] && q.q[l].trim(), `${q.id} q ${l}`);
      for (const a of q.a) assert.ok(a[l] && a[l].trim(), `${q.id} a ${l}`);
      assert.equal(new Set(q.a.map((a) => a[l])).size, 4, `${q.id} options distinct ${l}`);
    }
  }
});

if (!process.exitCode) console.log(`chatGames engines selftest: ${passed} passed`);
