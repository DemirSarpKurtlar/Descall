/**
 * Ses kalitesi (Dec 2026): the audio health of a voice session for its
 * end-of-session `call:telemetry` summary (group calls and server voice).
 * The numbers come from the last voice diagnostic snapshot
 * (lib/voiceDiagnostics.js, taken every 4 s while in a call): noise
 * suppression engine and render underruns, round trip and uplink loss of the
 * worst link, and the selected candidate pair. Counts and tokens only.
 */

const CAND = new Set(["host", "srflx", "prflx", "relay"]);

function cand(v) {
  return CAND.has(v) ? v : "?";
}

/**
 * @param {object|null} snap getLastVoiceDiagnostics() result (has `kind`, `ageMs`)
 * @param {{ kind: "group"|"server", sessionS?: number, maxAgeMs?: number }} opts
 * @returns {object} fields to set on the telemetry summary (possibly empty)
 */
export function voiceQualityFields(snap, { kind, sessionS = null, maxAgeMs = 15_000 } = {}) {
  if (!snap || typeof snap !== "object") return {};
  if (kind && snap.kind && snap.kind !== kind) return {};
  const age = Number(snap.ageMs);
  if (Number.isFinite(age) && age > maxAgeMs) return {};
  // A snapshot older than the session belongs to the previous one.
  if (Number.isFinite(age) && sessionS != null && Number.isFinite(sessionS) && age > sessionS * 1000 + 1000) return {};
  const out = {};
  if (typeof snap.nsEngine === "string" && snap.nsEngine) out.nsEngine = snap.nsEngine;
  if (typeof snap.nsEngineReason === "string" && snap.nsEngineReason) out.nsEngineReason = snap.nsEngineReason;
  if (Number.isFinite(Number(snap.nsUnderruns)) && snap.nsUnderruns != null) out.nsUnderruns = Math.max(0, Math.round(Number(snap.nsUnderruns)));
  if (Number.isFinite(Number(snap.rttMs)) && snap.rttMs != null && Number(snap.rttMs) >= 0) {
    out.rttMs = Math.round(Number(snap.rttMs));
    const loss = Number(snap.outFractionLost);
    // fractionLost is 0..1 (remote-inbound-rtp); sent as per mille so 0.4 % survives rounding.
    out.lossPm = Number.isFinite(loss) ? Math.max(0, Math.min(1000, Math.round(loss * 1000))) : 0;
  }
  // Mesh snapshots merge every link: the types come from one link, "relay" wins over all of them.
  let local = cand(snap.localCandidateType);
  const remote = cand(snap.remoteCandidateType);
  if (snap.candidateType === "relay" && local !== "relay" && remote !== "relay") local = "relay";
  if (local !== "?" || remote !== "?") out.pair = `${local}/${remote}`;
  else if (CAND.has(snap.candidateType)) out.pair = `${snap.candidateType}/?`;
  return out;
}
