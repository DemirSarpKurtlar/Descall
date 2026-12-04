"use strict";

/**
 * One FIFO per socket for WebRTC signaling relays (voice reliability pass,
 * 28 Nov 2026).
 *
 * The group call relays (group:call:offer / answer / ice) await a membership
 * lookup before forwarding. Socket.IO calls the handlers in order, but each
 * await finished in its own time, so the relays left in a random order: ICE
 * candidates overtook the offer they belonged to (an ICE restart offer most
 * of all, whose candidates the peer then refused for the old session) and an
 * answer could overtake its own offer's candidates. The peer ended up with a
 * link that never connected. Running the relays of one socket one after the
 * other keeps the order the sender used.
 *
 * `run(fn)` queues fn (sync or async) after everything queued before it on
 * this queue; a throwing fn never blocks the next one.
 */
function createSerialQueue({ onError = null } = {}) {
  let tail = Promise.resolve();
  let pending = 0;
  function run(fn) {
    pending += 1;
    const next = tail.then(async () => {
      try {
        return await fn();
      } catch (err) {
        if (typeof onError === "function") {
          try {
            onError(err);
          } catch {
            /* ignore */
          }
        }
        return undefined;
      } finally {
        pending -= 1;
      }
    });
    tail = next;
    return next;
  }
  return Object.assign(run, { pending: () => pending });
}

/**
 * One FIFO per key (the relay target): signals to one peer keep their order,
 * and a relay that waits for its target (waitForSeat below) never holds up the
 * signals of the same socket to other peers.
 */
function createKeyedSerialQueue({ onError = null } = {}) {
  const queues = new Map();
  function run(key, fn) {
    const k = String(key);
    let q = queues.get(k);
    if (!q) {
      q = createSerialQueue({ onError });
      queues.set(k, q);
    }
    const p = q(fn);
    // Forget an idle queue so a long session does not keep one per past peer.
    p.finally(() => {
      if (queues.get(k) === q && q.pending() === 0) queues.delete(k);
    });
    return p;
  }
  return Object.assign(run, { size: () => queues.size });
}

/**
 * Seat / call membership checks of a relay, given a short grace (Dec 2026,
 * "peer link failed (no-remote-cands)").
 *
 * With the PC node live, two people of one call can sit on different nodes.
 * Call membership is replicated (lib/cluster/replica.js: in-place seat writes
 * are published by a dirty check every 250 ms, then Redis pub/sub), while the
 * member-joined / participant-joined event reaches the other node at once
 * through the Socket.IO adapter. The existing member offered right away, the
 * relay on its node did not see the joiner yet and dropped the offer and the
 * first candidates without a word. The offer came back with the 8 s resend
 * (answer-timeout), the candidates never did: the joiner had no remote
 * candidate, its TURN allocation never permitted the other side, and the pair
 * stayed silent until an ICE restart (no-remote-cands / connect-timeout).
 *
 * `check()` is re-run every `stepMs` until it passes or `timeoutMs` ran out;
 * resolves true / false. A check that passes at once costs nothing extra.
 */
const SEAT_WAIT_MS = 2_000;
const SEAT_WAIT_STEP_MS = 50;

async function waitForSeat(check, { timeoutMs = SEAT_WAIT_MS, stepMs = SEAT_WAIT_STEP_MS, sleep = null } = {}) {
  if (check()) return true;
  const pause = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const deadline = Date.now() + Math.max(0, timeoutMs);
  while (Date.now() < deadline) {
    await pause(stepMs);
    if (check()) return true;
  }
  return false;
}

module.exports = { createSerialQueue, createKeyedSerialQueue, waitForSeat, SEAT_WAIT_MS };
