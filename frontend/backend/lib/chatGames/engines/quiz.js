"use strict";

/**
 * Bilgi yarışması (quick quiz), 2 to 20 players, 5 questions, points only.
 *
 * Every question is open for QUESTION_MS (15 s); each player answers once. A right answer
 * scores 100 plus up to 50 for speed. When everyone answered (or the time ran out) the answer
 * is shown for REVEAL_MS (4 s), then the next question comes. After the last one the highest
 * score wins (a tie at the top is a draw between them). "Pes et" leaves the game; when one
 * player is left the game ends and that player wins.
 *
 * Hidden until a question ends: the correct option and the others' picks (view() whitelists).
 * The questions are copied into the state at the start (text + shuffled options + the index
 * of the correct one), so a stored game always renders the same way.
 *
 * State: { kind, lang, players, left[], qs[{ id, q, options[4], correct }], index, phase
 *          "q"|"reveal", phaseEndsAt, answers[ { [pid]: { pick, at } } ], scores{ pid: n }, end }
 */

const C = require("./common");
const BANK = require("../../../content/chatGames/quiz");

const KIND = "quiz";
const QUESTIONS = 5;
const QUESTION_MS = 15000;
const REVEAL_MS = 4000;

function pickQuestions(rng, lang, count, bank = BANK.QUESTIONS) {
  const pool = C.shuffle(bank.slice(), rng).slice(0, Math.min(count, bank.length));
  return pool.map((item) => {
    const order = C.shuffle([0, 1, 2, 3], rng);
    return {
      id: item.id,
      q: item.q[lang] || item.q.en,
      options: order.map((i) => item.a[i][lang] || item.a[i].en),
      correct: order.indexOf(0),
    };
  });
}

function start(players, ctx = {}, opts = {}) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 20) throw new RangeError("quiz needs 2 to 20 players");
  const now = C.nowOf(ctx);
  const lang = BANK.bankLang(opts.lang);
  const qs = pickQuestions(C.rngOf(ctx), lang, C.isInt(opts.questions) ? Math.min(10, Math.max(1, opts.questions)) : QUESTIONS, opts.bank);
  const ids = players.map(C.id);
  const scores = {};
  for (const p of ids) scores[p] = 0;
  return {
    kind: KIND,
    lang,
    players: ids,
    left: [],
    qs,
    index: 0,
    phase: "q",
    phaseStartedAt: now,
    phaseEndsAt: now + QUESTION_MS,
    answers: qs.map(() => ({})),
    scores,
    end: null,
  };
}

function inPlay(s) {
  return s.players.filter((p) => !s.left.includes(p));
}

function reveal(s, now) {
  const q = s.qs[s.index];
  const ans = s.answers[s.index];
  for (const pid of Object.keys(ans)) {
    const a = ans[pid];
    if (a.pick === q.correct) {
      const remaining = Math.max(0, s.phaseEndsAt - a.at);
      s.scores[pid] = (s.scores[pid] || 0) + 100 + Math.round((50 * remaining) / QUESTION_MS);
    }
  }
  s.phase = "reveal";
  s.phaseStartedAt = now;
  s.phaseEndsAt = now + REVEAL_MS;
  return s;
}

function finish(s, reason) {
  const live = inPlay(s);
  const pool = live.length ? live : s.players;
  const top = Math.max(...pool.map((p) => s.scores[p] || 0));
  const winners = pool.filter((p) => (s.scores[p] || 0) === top);
  s.end = { winners, draw: winners.length !== 1, reason };
  s.phaseEndsAt = null;
  return s;
}

/** action: { type: "answer", pick } | { type: "forfeit" } */
function act(state, playerId, action = {}, ctx = {}) {
  if (state.end) return C.fail(state, "GAME_OVER");
  const pid = C.id(playerId);
  if (!state.players.includes(pid)) return C.fail(state, "NOT_A_PLAYER");
  if (state.left.includes(pid)) return C.fail(state, "LEFT");
  const now = C.nowOf(ctx);
  if (action.type === "forfeit") {
    const s = C.clone(state);
    s.left.push(pid);
    const live = inPlay(s);
    if (live.length <= 1) {
      s.end = { winners: live.slice(), draw: false, reason: "forfeit" };
      s.phaseEndsAt = null;
      return C.ok(s, [{ type: "left", id: pid }, { type: "end", reason: "forfeit" }]);
    }
    if (s.phase === "q" && live.every((p) => s.answers[s.index][p])) reveal(s, now);
    return C.ok(s, [{ type: "left", id: pid }]);
  }
  if (action.type !== "answer") return C.fail(state, "BAD_ACTION");
  if (state.phase !== "q") return C.fail(state, "NOT_OPEN");
  if (now >= state.phaseEndsAt) return C.fail(state, "TOO_LATE");
  const pick = action.pick;
  if (!C.isInt(pick) || pick < 0 || pick > 3) return C.fail(state, "BAD_PICK");
  if (state.answers[state.index][pid]) return C.fail(state, "ALREADY_ANSWERED");
  const s = C.clone(state);
  s.answers[s.index][pid] = { pick, at: now };
  if (inPlay(s).every((p) => s.answers[s.index][p])) reveal(s, now);
  return C.ok(s, [{ type: "answer", id: pid }]);
}

/** Moves phases whose time is up (several at once after a long pause). */
function tick(state, ctx = {}) {
  if (state.end) return C.ok(state, []);
  const now = C.nowOf(ctx);
  if (now < state.phaseEndsAt) return C.ok(state, []);
  const s = C.clone(state);
  const events = [];
  let guard = 0;
  while (!s.end && now >= s.phaseEndsAt && guard < 40) {
    guard += 1;
    if (s.phase === "q") {
      const at = s.phaseEndsAt;
      reveal(s, at);
      events.push({ type: "reveal", index: s.index });
    } else if (s.index + 1 >= s.qs.length) {
      finish(s, "done");
      events.push({ type: "end", reason: "done" });
    } else {
      const at = s.phaseEndsAt;
      s.index += 1;
      s.phase = "q";
      s.phaseStartedAt = at;
      s.phaseEndsAt = at + QUESTION_MS;
      events.push({ type: "question", index: s.index });
    }
  }
  return C.ok(s, events);
}

function deadline(state) {
  return state.end ? null : state.phaseEndsAt;
}

/** viewerId sees their own pick of the open question; nobody sees the answer before the reveal. */
function view(state, viewerId = null) {
  const vid = C.id(viewerId);
  const open = !state.end && state.phase === "q";
  const q = state.qs[state.index];
  const ans = state.answers[state.index] || {};
  const answered = Object.keys(ans);
  return {
    kind: KIND,
    lang: state.lang,
    players: state.players.slice(),
    left: state.left.slice(),
    index: state.index,
    total: state.qs.length,
    phase: state.end ? "end" : state.phase,
    question: q ? { id: q.id, q: q.q, options: q.options.slice() } : null,
    correct: open ? null : q ? q.correct : null,
    answered,
    picks: open ? null : Object.fromEntries(answered.map((p) => [p, ans[p].pick])),
    mine: open && vid && ans[vid] ? ans[vid].pick : open ? null : vid && ans[vid] ? ans[vid].pick : null,
    scores: { ...state.scores },
    phaseStartedAt: state.phaseStartedAt,
    deadlineAt: deadline(state),
    turnMs: state.phase === "q" ? QUESTION_MS : REVEAL_MS,
    moveCount: state.index + (state.phase === "reveal" || state.end ? 1 : 0),
    end: state.end ? C.clone(state.end) : null,
  };
}

function outcome(state) {
  if (!state.end) return null;
  return { winners: state.end.winners.slice(), draw: Boolean(state.end.draw), reason: state.end.reason, scores: { ...state.scores } };
}

module.exports = { KIND, QUESTIONS, QUESTION_MS, REVEAL_MS, MIN_PLAYERS: 2, MAX_PLAYERS: 20, start, act, tick, deadline, view, outcome, pickQuestions };
