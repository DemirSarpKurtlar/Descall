/**
 * Ses kalitesi (Yönetici Paneli, section "voiceQuality"): pure helpers for
 * VoiceQualityTab.jsx. The numbers come from GET /admin/voice-quality
 * (backend/lib/callQuality/model.js buildReport); this file only decides how
 * they are labelled, which way is "better" and where "Hata Kayıtları" opens.
 */

export const RANGES = Object.freeze([1, 7, 30]);
export const PLATFORMS = Object.freeze(["web", "electron", "tauri", "ios", "android", "other"]);
export const KINDS = Object.freeze(["dm", "group", "server"]);

/** Link failure reasons (frontend/src/lib/linkFailureReport.js), in the order the glossary lists them. */
export const LINK_FAIL_KEYS = Object.freeze([
  "answer-timeout", "no-remote-cands", "no-local-cands", "no-turn", "no-relay", "remote-no-relay", "connect-timeout", "ice-failed", "other",
]);
/** Why a server voice session dropped (useServerVoice cleanupAll reasons). */
export const DROP_KEYS = Object.freeze([
  "disconnected", "other_device", "livekit_lost", "moderator", "channel_unavailable", "not_member", "permission", "other",
]);

/** Catalog key part for a token ("no-relay" -> "no_relay"; unknown -> "other"). */
export function reasonKey(type, token) {
  const list = type === "link" ? LINK_FAIL_KEYS : DROP_KEYS;
  const t = String(token || "");
  return (list.includes(t) ? t : "other").replace(/-/g, "_");
}

/** Short name of a reason; an unknown drop token shows as itself. */
export function reasonName(t, type, token) {
  const key = reasonKey(type, token);
  if (type !== "link" && key === "other" && token && token !== "other") return String(token);
  return t(type === "link" ? `voiceQuality.lfName_${key}` : `voiceQuality.drName_${key}`);
}

/** One plain sentence: what the reason means for the person in the call. */
export function reasonText(t, type, token) {
  const key = reasonKey(type, token);
  return t(type === "link" ? `voiceQuality.lf_${key}` : `voiceQuality.dr_${key}`);
}

/**
 * Hata Kayıtları search for a link failure: the error rows written by
 * backend/lib/callDiag.js read "Server voice peer link failed (no-relay) on web, turn yes".
 */
export function errorsQueryFor(token) {
  const key = String(token || "");
  return LINK_FAIL_KEYS.includes(key) && key !== "other" ? `peer link failed (${key})` : "peer link failed";
}

/** Hata Kayıtları range for the dashboard range. */
export function errorsRangeFor(days) {
  if (days <= 1) return "24h";
  if (days <= 7) return "7d";
  return "30d";
}

/** Metrics of the "last 24 h vs the 24 h before" table; `up` = a higher value is better. */
export const COMPARE_METRICS = Object.freeze([
  { id: "sessions", label: "voiceQuality.kpiSessions", up: null, kind: "count" },
  { id: "linkSuccess", label: "voiceQuality.kpiLinkSuccess", up: true, kind: "pct" },
  { id: "linkFailed", label: "voiceQuality.kpiLinkFailed", up: false, kind: "count" },
  { id: "dropsPerHour", label: "voiceQuality.kpiDrops", up: false, kind: "rate" },
  { id: "setupFailRate", label: "voiceQuality.kpiSetup", up: false, kind: "pct" },
  { id: "relayShare", label: "voiceQuality.kpiRelay", up: null, kind: "pct" },
  { id: "nsBadShare", label: "voiceQuality.kpiNs", up: false, kind: "pct" },
  { id: "mos", label: "voiceQuality.kpiMos", up: true, kind: "score" },
]);

/** "better" | "worse" | "same" | "neutral" (no direction or no data) for one change. */
export function changeTone(metric, delta) {
  if (delta == null || !Number.isFinite(Number(delta))) return "neutral";
  if (Number(delta) === 0) return "same";
  if (metric.up == null) return "neutral";
  return (Number(delta) > 0) === metric.up ? "better" : "worse";
}

/** Rows for the comparison table. */
export function compareRows(compare) {
  const cur = compare?.current || {};
  const prev = compare?.previous || {};
  const delta = compare?.delta || {};
  return COMPARE_METRICS.map((m) => {
    const d = delta[m.id] ?? null;
    return { ...m, now: cur[m.id] ?? null, prev: prev[m.id] ?? null, delta: d, tone: changeTone(m, d) };
  });
}

/** KPI tone: warn when a number crosses a line worth a look. */
export function kpiTone(id, value) {
  if (value == null) return null;
  if (id === "linkSuccess") return value < 90 ? "warn" : null;
  if (id === "dropsPerHour") return value >= 1 ? "warn" : null;
  if (id === "setupFailRate") return value >= 5 ? "warn" : null;
  if (id === "nsBadShare") return value >= 10 ? "warn" : null;
  if (id === "mos") return value < 3.6 ? "warn" : null;
  return null;
}

/** Axis tick: "14" for an hour bucket (local hour), "5.12" for a day bucket. */
export function tickLabel(bucket, label) {
  if (bucket === "hour") {
    const d = new Date(label);
    return Number.isFinite(d.getTime()) ? String(d.getHours()).padStart(2, "0") : String(label);
  }
  const [, m, day] = String(label).split("-");
  return m && day ? `${Number(day)}.${Number(m)}` : String(label);
}

/** Chart rows for the sessions chart and the problems chart. */
export function chartRows(series) {
  const points = Array.isArray(series?.points) ? series.points : [];
  return {
    sessions: points.map((p) => ({ label: p.label, values: [p.sessions || 0] })),
    problems: points.map((p) => ({ label: p.label, values: [p.linkFailed || 0, p.drops || 0] })),
  };
}
