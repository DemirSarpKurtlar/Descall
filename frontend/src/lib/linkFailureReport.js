/**
 * Why did one peer link fail? (voice reliability pass, 28 Nov 2026)
 *
 * One aggregate `call:telemetry` summary per failed link (DM, group mesh,
 * server voice mesh) with a reason the admin error log can group on. Only
 * counts and short tokens: no IPs, ports, ids, names or user agents. The
 * candidate counts come from getStats() (`local-candidate` /
 * `remote-candidate` types), never from the candidate strings.
 *
 * Reasons, most specific first:
 *   answer-timeout   our offer never got an answer (signaling lost)
 *   no-local-cands   this side gathered no srflx and no relay candidate at all
 *                    (onicecandidate log, `gathered`): STUN and TURN both
 *                    unreachable or expired credentials. Chrome lists
 *                    candidates in getStats() only once they are in a pair, so
 *                    such a link used to read as "no-remote-cands".
 *   no-remote-cands  the other side's candidates never arrived (signaling lost).
 *                    Mesh links pass `remote` (lib/meshRemoteIce.js: what this
 *                    side really added): Chrome drops every candidate pair once
 *                    a connection failed, so getStats() alone said "no remote
 *                    candidates" for nearly every failed or timed out link
 *                    (Dec 2026). With `remote`, this reason means the candidates
 *                    never reached the ICE agent.
 *   no-turn          our ICE config had no TURN server (STUN only)
 *   no-relay         TURN was configured but no relay candidate was gathered
 *                    (TURN blocked on this network, or expired credentials)
 *   remote-no-relay  we have relay candidates, the other side has none
 *   connect-timeout  candidates on both sides, ICE never connected in time
 *   ice-failed       ICE checked every pair and none worked
 */

export const LINK_FAIL_REASONS = Object.freeze([
  "answer-timeout",
  "no-local-cands",
  "no-remote-cands",
  "no-turn",
  "no-relay",
  "remote-no-relay",
  "connect-timeout",
  "ice-failed",
]);

/** Count candidate types out of an RTCStatsReport-like iterable (Map / array of stats). */
export function countCandidates(report) {
  const out = { localCands: 0, localRelay: 0, localSrflx: 0, remoteCands: 0, remoteRelay: 0 };
  if (!report) return out;
  const each = typeof report.forEach === "function" ? (fn) => report.forEach(fn) : (fn) => Array.from(report).forEach(fn);
  each((s) => {
    if (!s || typeof s !== "object") return;
    const type = String(s.candidateType || "");
    if (s.type === "local-candidate") {
      out.localCands += 1;
      if (type === "relay") out.localRelay += 1;
      if (type === "srflx") out.localSrflx += 1;
    } else if (s.type === "remote-candidate") {
      out.remoteCands += 1;
      if (type === "relay") out.remoteRelay += 1;
    }
  });
  return out;
}

/**
 * Did this side fail to gather anything that can leave its network? `gathered`
 * = `createLocalIceLog().gathered(pc)` ({ total, host, srflx, prflx, relay }),
 * null / undefined when unknown (then never true).
 */
export function localGatheringFailed(gathered) {
  if (!gathered || typeof gathered !== "object") return false;
  return !gathered.srflx && !gathered.relay;
}

/**
 * Pure: the reason token for a failed link.
 * `trigger`: "answer-timeout" | "connect-timeout" | "failed" (pc state) | "lost".
 */
export function classifyLinkFailure({ trigger = "failed", turnConfigured = false, counts = {}, gathered = null, remote = null } = {}) {
  if (trigger === "answer-timeout") return "answer-timeout";
  const c = counts || {};
  // `gathered` covers the current ICE session only: right after a restart it can
  // hold just the new host candidates while getStats() still lists the relay /
  // srflx ones this side did gather (a web report said no-local-cands with 3
  // local relay candidates, Dec 2026). Either source showing one is enough.
  if (localGatheringFailed(gathered) && !c.localRelay && !c.localSrflx) return "no-local-cands";
  const r = remote && typeof remote === "object" ? remote : null;
  const g = gathered && typeof gathered === "object" ? gathered : null;
  if (!c.remoteCands && !(r && r.total)) return "no-remote-cands";
  if (!turnConfigured) return "no-turn";
  if (!c.localRelay && !(g && g.relay)) return "no-relay";
  if (!c.remoteRelay && !(r && r.relay)) return "remote-no-relay";
  if (trigger === "connect-timeout") return "connect-timeout";
  return "ice-failed";
}

/** Does this RTCConfiguration-like object list a TURN server? */
export function configHasTurn(config) {
  const list = Array.isArray(config?.iceServers) ? config.iceServers : [];
  return list.some((entry) => {
    const urls = Array.isArray(entry?.urls) ? entry.urls : [entry?.urls];
    return urls.some((u) => /^turns?:/i.test(String(u || "")));
  });
}

/** Coarse platform token, same values as the call telemetry. */
export function linkPlatformTag(win = typeof window !== "undefined" ? window : null) {
  try {
    const cap = win?.Capacitor;
    if (cap?.isNativePlatform?.()) {
      const p = cap.getPlatform?.();
      if (p === "ios") return "ios-app";
      if (p === "android") return "android-app";
    }
    if (win?.__TAURI__ || win?.__TAURI_INTERNALS__) return "tauri";
    if (win?.descall?.isElectron || /Electron/i.test(String(win?.navigator?.userAgent || ""))) return "electron";
  } catch {
    /* ignore */
  }
  return "web";
}

/**
 * Per session reporter: at most one report per link episode (a peer key is
 * re-armed once it connects again) and `maxPerSession` in total.
 */
export function createLinkFailureReporter({
  send = () => {},
  kind = "server",
  platform = () => linkPlatformTag(),
  maxPerSession = 12,
  now = () => Date.now(),
} = {}) {
  const reported = new Set();
  let total = 0;

  /** The link connected (again): a later failure of it is a new episode. */
  function connected(key) {
    reported.delete(String(key));
  }

  function reset() {
    reported.clear();
    total = 0;
  }

  /**
   * Report a failed link once. `pc` is read with getStats() for the counts.
   * `since`: when the trouble (or the link) started, for linkAgeS.
   * `gathered`: this side's own candidate type counts (localIceReplay), optional.
   * `remote`: the other side's candidates this side added (meshRemoteIce), optional.
   * Resolves the summary that was sent, or null.
   */
  async function report(key, pc, { trigger = "failed", since = null, gathered = null, remote = null } = {}) {
    const k = String(key);
    if (reported.has(k) || total >= maxPerSession || !pc) return null;
    reported.add(k);
    total += 1;
    let counts = {};
    try {
      counts = countCandidates(await pc.getStats());
    } catch {
      counts = {};
    }
    let turnConfigured = false;
    try {
      turnConfigured = configHasTurn(pc.getConfiguration?.());
    } catch {
      turnConfigured = false;
    }
    const linkFail = classifyLinkFailure({ trigger, turnConfigured, counts, gathered, remote });
    const summary = {
      kind,
      result: "link-failed",
      linkFail,
      turn: turnConfigured,
      localCands: counts.localCands || 0,
      localRelay: counts.localRelay || 0,
      remoteCands: counts.remoteCands || 0,
      remoteRelay: counts.remoteRelay || 0,
      ...(gathered && typeof gathered === "object" ? { localGathered: Number(gathered.total) || 0 } : {}),
      ...(remote && typeof remote === "object" ? { remoteAdded: Number(remote.total) || 0 } : {}),
      ...(since != null ? { linkAgeS: Math.max(0, Math.round((now() - since) / 1000)) } : {}),
      platform: platform(),
    };
    try {
      send(summary);
    } catch {
      /* never break a call for telemetry */
    }
    return summary;
  }

  return { report, connected, reset, _state: () => ({ reported: [...reported], total }) };
}
