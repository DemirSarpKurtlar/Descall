/**
 * What a group call client does with the server's answer to `group:call:resume`
 * (voice reliability follow-up, Dec 2026). The client re-sends `resume` on every
 * socket `connect` while it is in a call; the server answers
 * `group:call:resumed`:
 *
 *   { rejoin: true, participants }   the seat was kept (reconnect within the
 *       grace): every link stays, our candidates gathered while offline are
 *       replayed, people who left meanwhile are dropped; no sounds.
 *   { rejoin: false, participants }  the grace ran out and the others were told
 *       we left (they closed their links): drop every old link, the server gave
 *       us a new seat and the others offer again on participant-joined.
 *   { ended: true }                   the call is gone: leave locally.
 *
 * Pure; see groupCallResume.selftest.mjs.
 */

/** No answer this long after `resume` (a server without it): replay our ICE anyway. */
export const RESUME_ANSWER_WAIT_MS = 3000;

export function planGroupResume({ payload, activeGroupId, inCall, myId, localPeerIds = [] } = {}) {
  const none = { action: "ignore", drop: [], replay: false };
  if (!payload || !inCall || !activeGroupId) return none;
  if (String(payload.groupId) !== String(activeGroupId)) return none;
  if (payload.ended) return { action: "end", drop: [], replay: false };
  const me = myId == null ? null : String(myId);
  const roster = new Set(
    (Array.isArray(payload.participants) ? payload.participants : [])
      .map((id) => String(id))
      .filter((id) => id && id !== me)
  );
  const local = [...new Set(localPeerIds.map((id) => String(id)))].filter((id) => id && id !== me);
  if (payload.rejoin === true) {
    return { action: "keep", drop: local.filter((id) => !roster.has(id)), replay: true };
  }
  return { action: "reset", drop: local, replay: false };
}
