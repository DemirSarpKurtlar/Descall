"use strict";

/**
 * Dört Bağla (7 columns x 6 rows), two players, points only.
 *
 * players[0] started the game, drops the orange pieces ("o") and moves first ("İlk hamle
 * Ayşe'de"); players[1] drops blue ("x"). A move names a column; the piece falls to the lowest
 * empty cell. A turn lasts TURN_MS (45 s); a turn that runs out loses the game, as does "Pes et".
 *
 * Cells are numbered row by row from the TOP (index = row * 7 + col, row 0 = top), the order
 * the card draws them in. State:
 *   { kind, players, marks, board[42], turn, moves[] (cell indexes), turnMs, deadlineAt, end }
 */

const C = require("./common");

const KIND = "c4";
const COLS = 7;
const ROWS = 6;
const TURN_MS = 45000;
const DIRS = Object.freeze([[0, 1], [1, 0], [1, 1], [1, -1]]);

function start(players, ctx = {}, opts = {}) {
  if (!Array.isArray(players) || players.length !== 2) throw new RangeError("connect four needs two players");
  const now = C.nowOf(ctx);
  const turnMs = C.isInt(opts.turnMs) ? Math.min(180000, Math.max(5000, opts.turnMs)) : TURN_MS;
  return {
    kind: KIND,
    players: players.map(C.id),
    marks: ["o", "x"],
    board: Array(COLS * ROWS).fill(null),
    turn: 0,
    moves: [],
    turnMs,
    deadlineAt: now + turnMs,
    end: null,
  };
}

/** Lowest empty cell of a column, -1 when the column is full. */
function dropCell(board, col) {
  for (let row = ROWS - 1; row >= 0; row -= 1) {
    if (!board[row * COLS + col]) return row * COLS + col;
  }
  return -1;
}

/** The four (or more) cells through `cell` that won, or null. */
function lineThrough(board, cell) {
  const mark = board[cell];
  if (!mark) return null;
  const r0 = Math.floor(cell / COLS);
  const c0 = cell % COLS;
  for (const [dr, dc] of DIRS) {
    const line = [cell];
    for (const sign of [1, -1]) {
      let r = r0 + dr * sign;
      let c = c0 + dc * sign;
      while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r * COLS + c] === mark) {
        line.push(r * COLS + c);
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (line.length >= 4) return line.sort((a, b) => a - b);
  }
  return null;
}

function finish(s, end) {
  s.end = end;
  s.deadlineAt = null;
  return s;
}

/** action: { type: "move", col } | { type: "forfeit" } */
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
  const col = action.col;
  if (!C.isInt(col) || col < 0 || col >= COLS) return C.fail(state, "BAD_COLUMN");
  const cell = dropCell(state.board, col);
  if (cell < 0) return C.fail(state, "COLUMN_FULL");
  const s = C.clone(state);
  s.board[cell] = s.marks[seat];
  s.moves.push(cell);
  const line = lineThrough(s.board, cell);
  if (line) {
    finish(s, { winner: s.players[seat], draw: false, reason: "line", line });
    return C.ok(s, [{ type: "move", cell }, { type: "end", reason: "line" }]);
  }
  if (s.moves.length === COLS * ROWS) {
    finish(s, { winner: null, draw: true, reason: "full", line: [] });
    return C.ok(s, [{ type: "move", cell }, { type: "end", reason: "full" }]);
  }
  s.turn = 1 - seat;
  s.deadlineAt = now + s.turnMs;
  return C.ok(s, [{ type: "move", cell }]);
}

function tick(state, ctx = {}) {
  if (state.end || state.deadlineAt == null) return C.ok(state, []);
  if (C.nowOf(ctx) < state.deadlineAt) return C.ok(state, []);
  const s = C.clone(state);
  const loser = s.turn;
  finish(s, { winner: s.players[1 - loser], draw: false, reason: "timeout", line: [], by: s.players[loser] });
  return C.ok(s, [{ type: "end", reason: "timeout" }]);
}

function deadline(state) {
  return state.end ? null : state.deadlineAt;
}

function view(state) {
  return {
    kind: KIND,
    cols: COLS,
    rows: ROWS,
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

module.exports = { KIND, COLS, ROWS, TURN_MS, MIN_PLAYERS: 2, MAX_PLAYERS: 2, start, act, tick, deadline, view, outcome, dropCell, lineThrough };
