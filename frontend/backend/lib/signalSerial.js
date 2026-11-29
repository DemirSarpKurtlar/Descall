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

module.exports = { createSerialQueue };
