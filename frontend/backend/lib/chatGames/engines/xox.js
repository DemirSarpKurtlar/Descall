"use strict";

/**
 * XOX (3x3), two players, points only.
 *
 * players[0] is the one who started the game: plays "o" and moves first (draft A: "Mert
 * başlattı", Mert = O; the invite card says "İlk hamle Ayşe'de"). players[1] plays "x".
 * A turn lasts TURN_MS (30 s); when it runs out the player on turn loses the game (draft A
 * rules: "süre dolarsa hamle rastgele değil, tur kaybedilir"). "Pes et" loses the game too.
 *
 * Cells are numbered 0..8 row by row. State:
 *   { kind, players, marks, board[9], turn, moves[], turnMs, deadlineAt, end }
 *   end = null | { winner: id|null, draw, reason: "line"|"full"|"timeout"|"forfeit", line[] }
 */

const C = require("./common");

const KIND = "xox";
const TURN_MS = 30000;
const LINES = Object.freeze([
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
]);

function start(players, ctx = {}, opts = {}) {
  if (!Array.isArray(players) || players.length !== 2) throw new RangeError("xox needs two players");
  const now = C.nowOf(ctx);
  const turnMs = C.isInt(opts.turnMs) ? Math.min(120000, Math.max(5000, opts.turnMs)) : TURN_MS;
  return {
    kind: KIND,
    players: players.map(C.id),
    marks: ["o", "x"],
    board: Array(9).fill(null),
    turn: 0,
    moves: [],
    turnMs,
    deadlineAt: now + turnMs,
    end: null,
  };
}

function lineOf(board) {
  for (const l of LINES) {
    const [a, b, c] = l;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return l.slice();
  }
  return null;
}

function finish(s, end) {
  s.end = end;
  s.deadlineAt = null;
  return s;
}

/** action: { type: "move", cell } | { type: "forfeit" } */
function act(state, playerId, action = {}, ctx = {}) {
  if (state.end) return C.fail(state, "GAME_OVER");
  const seat = C.seatOf(state.players, playerId);
  if (seat < 0) return C.fail(state, "NOT_A_PLAYER");
  const now = C.nowOf(ctx);
  if (action.type === "forfeit") {
    const s = C.clone(state);
    finish(s, { winner: s.players[1 - seat], draw: false, reason: "forfeit", line: [], by: s.players[seat] });
    return C.ok(s, [{ type: "end", reason: "forfeit" }]);
  }
  if (action.type !== "move") return C.fail(state, "BAD_ACTION");
  if (state.deadlineAt != null && now >= state.deadlineAt) return C.fail(state, "TOO_LATE");
  if (seat !== state.turn) return C.fail(state, "NOT_YOUR_TURN");
  const cell = action.cell;
  if (!C.isInt(cell) || cell < 0 || cell > 8) return C.fail(state, "BAD_CELL");
  if (state.board[cell]) return C.fail(state, "CELL_TAKEN");
  const s = C.clone(state);
  s.board[cell] = s.marks[seat];
  s.moves.push(cell);
  const line = lineOf(s.board);
  if (line) {
    finish(s, { winner: s.players[seat], draw: false, reason: "line", line });
    return C.ok(s, [{ type: "move", cell }, { type: "end", reason: "line" }]);
  }
  if (s.moves.length === 9) {
    finish(s, { winner: null, draw: true, reason: "full", line: [] });
    return C.ok(s, [{ type: "move", cell }, { type: "end", reason: "full" }]);
  }
  s.turn = 1 - seat;
  s.deadlineAt = now + s.turnMs;
  return C.ok(s, [{ type: "move", cell }]);
}

/** Applies a turn that ran out. */
function tick(state, ctx = {}) {
  if (state.end || state.deadlineAt == null) return C.ok(state, []);
  const now = C.nowOf(ctx);
  if (now < state.deadlineAt) return C.ok(state, []);
  const s = C.clone(state);
  const loser = s.turn;
  finish(s, { winner: s.players[1 - loser], draw: false, reason: "timeout", line: [], by: s.players[loser] });
  return C.ok(s, [{ type: "end", reason: "timeout" }]);
}

function deadline(state) {
  return state.end ? null : state.deadlineAt;
}

/** Everything in an XOX state is public. */
function view(state) {
  return {
    kind: KIND,
    players: state.players.slice(),
    marks: state.marks.slice(),
    board: state.board.slice(),
    turn: state.end ? null : state.players[state.turn],
    last: state.moves.length ? state.moves[state.moves.length - 1] : null,
    moves: state.moves.slice(),
    moveCount: state.moves.length,
    turnMs: state.turnMs,
    deadlineAt: deadline(state),
    end: state.end ? C.clone(state.end) : null,
  };
}

function outcome(state) {
  if (!state.end) return null;
  return { winners: state.end.winner ? [state.end.winner] : [], draw: Boolean(state.end.draw), reason: state.end.reason };
}

module.exports = { KIND, TURN_MS, LINES, MIN_PLAYERS: 2, MAX_PLAYERS: 2, start, act, tick, deadline, view, outcome, lineOf };
