/**
 * The other side's ICE candidates on a mesh link (group call, server voice),
 * Dec 2026 ("peer link failed (no-remote-cands)", 4-6 Dec).
 *
 * flushPendingIce: candidates that arrive before the remote description is set
 * are parked on the link (`holder.pendingIce`) and must be added once it is.
 * Two ways they were lost:
 *   - a code path set the remote description and never flushed (group call:
 *     the offer to a pre-created link, i.e. every joiner of a running call);
 *   - candidates parked while a flush was awaiting `addIceCandidate` were
 *     overwritten when the flush stored what it refused.
 * The joiner then had none of the offerer's candidates: no TURN permission for
 * them and no checks towards them, so a link behind NAT never connected until
 * the 15 s watchdog restarted it.
 *
 * createRemoteIceTally: how many of the other side's candidates this side
 * really handed to the ICE agent, per link and remote ICE session (counts by
 * type only, no addresses). Chrome lists `remote-candidate` stats only while a
 * candidate pair exists and drops every pair once the connection failed, so a
 * failed or timed out link always read "remoteCands: 0" in getStats() and was
 * reported as "no-remote-cands" even when the candidates had arrived.
 * linkFailureReport.js uses this count instead. Pure; see
 * meshRemoteIce.selftest.mjs.
 */

export const MAX_PENDING_REMOTE_ICE = 64;

const EMPTY = Object.freeze({ total: 0, host: 0, srflx: 0, prflx: 0, relay: 0 });

/**
 * Add every parked candidate (also the ones parked while this runs). Refused
 * ones stay parked for the next description (an ICE restart offer still being
 * applied), at most `keep`; a failed link keeps nothing. Resolves the number added.
 */
export async function flushPendingIce(pc, holder, { makeCandidate = (c) => c, onAdded = null, keep = MAX_PENDING_REMOTE_ICE } = {}) {
  if (!pc || !holder || !Array.isArray(holder.pendingIce) || !holder.pendingIce.length) return 0;
  let added = 0;
  const refused = [];
  while (Array.isArray(holder.pendingIce) && holder.pendingIce.length) {
    const batch = holder.pendingIce;
    holder.pendingIce = [];
    for (const candidate of batch) {
      try {
        await pc.addIceCandidate(makeCandidate(candidate));
        added += 1;
        try {
          onAdded?.(candidate);
        } catch {
          /* counting never breaks the link */
        }
      } catch {
        refused.push(candidate);
      }
    }
  }
  holder.pendingIce = pc.connectionState === "failed" ? [] : refused.slice(-keep);
  return added;
}

function candidateType(candidate) {
  const m = /\btyp\s+(host|srflx|prflx|relay)\b/.exec(String(candidate?.candidate || ""));
  return m ? m[1] : null;
}

function remoteUfrag(pc) {
  const m = /a=ice-ufrag:(\S+)/.exec(String(pc?.remoteDescription?.sdp || ""));
  return m ? m[1] : "";
}

export function createRemoteIceTally() {
  const byPeer = new Map(); // peer id -> { pc, ufrag, counts, seen }

  /** A candidate of `peerId` was added to `pc` (addIceCandidate resolved). */
  function added(peerId, pc, candidate) {
    if (peerId == null || !pc || !candidate) return false;
    const text = String(candidate.candidate || "");
    if (!text) return false; // end-of-candidates
    const key = String(peerId);
    const ufrag = remoteUfrag(pc);
    let e = byPeer.get(key);
    if (!e || e.pc !== pc || e.ufrag !== ufrag) {
      // New link or ICE restart: the old session's candidates do not count.
      e = { pc, ufrag, counts: { ...EMPTY }, seen: new Set() };
      byPeer.set(key, e);
    }
    const id = `${candidate.sdpMid ?? ""}|${text}`;
    if (e.seen.has(id)) return false;
    e.seen.add(id);
    e.counts.total += 1;
    const type = candidateType(candidate);
    if (type) e.counts[type] += 1;
    return true;
  }

  /**
   * Counts for the link's current remote ICE session: zeros when nothing of
   * this session was added (also a new pc), null without a pc.
   */
  function counts(peerId, pc) {
    if (peerId == null || !pc) return null;
    const e = byPeer.get(String(peerId));
    if (!e || e.pc !== pc || e.ufrag !== remoteUfrag(pc)) return { ...EMPTY };
    return { ...e.counts };
  }

  function drop(peerId) {
    if (peerId != null) byPeer.delete(String(peerId));
  }

  function clear() {
    byPeer.clear();
  }

  return { added, counts, drop, clear, size: () => byPeer.size };
}
