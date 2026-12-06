/**
 * Own ICE candidates per mesh link, re-sent after a socket outage (Dec 2026,
 * "peer link failed (no-remote-cands)": about 40 % of the server voice
 * reports were sent from the offline queue, i.e. the socket was down).
 *
 * Server voice and group calls emitted a candidate only while the socket was
 * connected: one gathered during a drop never left, and nothing sent it
 * again. The peer's candidates sent to us while we were offline are gone too
 * (the server has no socket to deliver them to). The link then sat in
 * `new` / `checking` until the 15 s watchdog restarted it, and server voice's
 * rejoin recovery skipped such links on purpose.
 *
 * This keeps the candidates of each link's current ICE session (one
 * lib/localIceReplay.js log per peer) so the hooks can, once the socket is
 * back:
 *   - re-send them for every link that is not up yet (`replayPlan`);
 *   - restart ICE at once on a link that dropped a candidate while offline
 *     (`takeMissed`): the restart gathers again and makes the peer send its
 *     candidates again, which covers the ones lost on the way to us.
 * Duplicates are harmless (addIceCandidate ignores a known candidate). Pure;
 * see meshIceReplay.selftest.mjs.
 */

import { createLocalIceLog, isIceUp } from "./localIceReplay.js";

export function createMeshIceLog({ makeLog = () => createLocalIceLog() } = {}) {
  const byPeer = new Map(); // peer id -> { pc, log, missed }

  function entryFor(peerId, pc) {
    const key = String(peerId);
    let e = byPeer.get(key);
    if (!e || e.pc !== pc) {
      // A new peer connection for this peer starts a new log.
      e = { pc, log: makeLog(), missed: false };
      byPeer.set(key, e);
    }
    return e;
  }

  /**
   * onicecandidate. `sent`: false when the socket was down and the candidate
   * never left; the link is then flagged for a restart (only while it is not
   * up: a connected link does not need the candidate).
   */
  function add(peerId, pc, candidate, { sent = true } = {}) {
    if (peerId == null || !pc || !candidate) return false;
    const e = entryFor(peerId, pc);
    const added = e.log.add(pc, candidate);
    if (!sent && !isIceUp(pc)) e.missed = true;
    return added;
  }

  /**
   * Candidates to re-send now: `[{ peerId, candidates }]` for every link in
   * `links` (iterable of [peerId, pc]) that is not up, still uses the logged
   * pc and has replays left.
   */
  function replayPlan(links) {
    const out = [];
    for (const [peerId, pc] of links || []) {
      const e = byPeer.get(String(peerId));
      if (!e || !pc || e.pc !== pc) continue;
      const candidates = e.log.takeReplay(pc);
      if (candidates.length) out.push({ peerId, candidates });
    }
    return out;
  }

  /** Did this link drop a candidate while offline (and is still not up)? Clears the flag. */
  function takeMissed(peerId, pc) {
    const e = byPeer.get(String(peerId));
    if (!e || !pc || e.pc !== pc || !e.missed) return false;
    e.missed = false;
    return !isIceUp(pc);
  }

  /**
   * Candidate types this side gathered for the link's current ICE session
   * (lib/localIceReplay.js `gathered`), for the link failure report. No log for
   * this pc yet and gathering complete = nothing gathered at all (zeros); a log
   * of another pc, or gathering still running = unknown (null).
   */
  function gathered(peerId, pc) {
    if (peerId == null || !pc) return null;
    const e = byPeer.get(String(peerId));
    if (e && e.pc === pc) return e.log.gathered(pc);
    if (!e && pc.iceGatheringState === "complete") return { total: 0, host: 0, srflx: 0, prflx: 0, relay: 0 };
    return null;
  }

  function drop(peerId) {
    if (peerId != null) byPeer.delete(String(peerId));
  }

  function clear() {
    byPeer.clear();
  }

  return { add, replayPlan, takeMissed, gathered, drop, clear, size: () => byPeer.size };
}
