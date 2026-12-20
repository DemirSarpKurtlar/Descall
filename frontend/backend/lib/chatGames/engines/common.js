"use strict";

/**
 * Shared pieces of the chat games (Sohbet içi mini oyunlar, draft A "Sohbet kartı").
 *
 * Same contract as the 3D world table engines (lib/world3d/games/common.js):
 *   - state is a plain JSON value (stored as jsonb in chat_games.state);
 *   - every call returns a new state and never mutates its input;
 *   - randomness and time come in through `ctx` ({ rng, now, dict }), never from globals;
 *   - result shape { state, events, error } (error null on success, state unchanged on error).
 *
 * Points only: nothing here knows about credits, DesCoin, stakes or prizes.
 * No socket, database or timer code lives in the engines.
 */

const W = require("../../world3d/games/common");

const { createSeededRng, cryptoRng, rngOf, nowOf, shuffle, clone, ok, fail, isInt } = W;

function id(v) {
  return v == null ? "" : String(v);
}

/** Index of `playerId` in `players` (strings compared), -1 when not there. */
function seatOf(players, playerId) {
  const pid = id(playerId);
  return (players || []).findIndex((p) => id(p) === pid);
}

module.exports = { createSeededRng, cryptoRng, rngOf, nowOf, shuffle, clone, ok, fail, isInt, id, seatOf };
