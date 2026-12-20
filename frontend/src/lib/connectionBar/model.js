/**
 * Connection bar, owner pick draft A "Kutucuk rozeti" (docs/design/connection-bar/draft-a.html).
 * Pure rules: level -> four signal bars, tones, when the ms shows, the wire format shared
 * with the call (backend/lib/connectionBar/model.js sanitizeQuality, same shape), the 60 s
 * history and the sparkline geometry of the detail card. No DOM, no timers.
 *
 * Thresholds are the ones of lib/connectionStats.js classifyConnectionQuality:
 *   poor: loss > 8 % or rtt > 400 ms or jitter > 60 ms
 *   fair: loss > 3 % or rtt > 220 ms or jitter > 30 ms
 *   good: loss > 1 % or rtt > 120 ms or jitter > 15 ms
 *   excellent otherwise.
 */
import { classifyConnectionQuality } from "../connectionStats.js";

export const LEVELS = ["excellent", "good", "fair", "poor"];
export const BARS = { excellent: 4, good: 3, fair: 2, poor: 1, measuring: 0, reconnecting: 0 };
export const TONES = { excellent: "ok", good: "ok", fair: "fair", poor: "bad", measuring: "muted", reconnecting: "muted" };
/** Level label keys (cbar.*). */
export const LEVEL_KEYS = {
  excellent: "cbar.lvl.excellent",
  good: "cbar.lvl.good",
  fair: "cbar.lvl.fair",
  poor: "cbar.lvl.poor",
  measuring: "cbar.lvl.measuring",
};
/** Bar heights in px (draft .sig): 12 px tags and lists, 13 px voice panel, 16 px legend. */
export const BAR_HEIGHTS = { sm: [4, 7, 9, 12], md: [5, 7, 10, 13], lg: [6, 9, 12, 16] };

export const HISTORY_MS = 60_000;
export const HISTORY_MAX = 40;
/** Sparkline points over the 60 s window (draft: 14). */
export const SPARK_POINTS = 14;
/** A shared summary older than this is gone (the client re-sends every SHARE_HEARTBEAT_MS). */
export const REPORT_TTL_MS = 35_000;
/** A measured link with no sample for this long falls back to the shared summary. */
export const LINK_TTL_MS = 15_000;
export const SHARE_TICK_MS = 5_000;
export const SHARE_HEARTBEAT_MS = 10_000;

const CODE = { excellent: 4, good: 3, fair: 2, poor: 1 };
const FROM_CODE = { 4: "excellent", 3: "good", 2: "fair", 1: "poor" };

const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function levelFromStats({ rttMs = null, packetLossPct = null, jitterMs = null } = {}) {
  return classifyConnectionQuality({ rttMs: num(rttMs), packetLossPct: num(packetLossPct), jitterMs: num(jitterMs) });
}

/** LiveKit ConnectionQuality ("excellent" | "good" | "poor" | "lost") -> our level. */
export function levelFromLiveKit(q) {
  const v = String(q || "").toLowerCase();
  if (v === "excellent") return "excellent";
  if (v === "good") return "good";
  if (v === "poor") return "fair";
  if (v === "lost") return "poor";
  return null;
}

/** ms shows on the tile tag only for Orta / Zayıf (draft legend note); the rest on hover. */
export function showMsInTag(level) {
  return level === "fair" || level === "poor";
}
export function isWeak(level) {
  return level === "poor";
}
export function barsFor(state) {
  return BARS[state] ?? 0;
}
export function toneFor(state) {
  return TONES[state] || "muted";
}

/** "Ses kalitesi" in the card, from the voice stream's own loss / jitter. */
export function audioQualityKey(audioLevel) {
  if (audioLevel === "poor") return { key: "cbar.audio.bad", tone: "bad" };
  if (audioLevel === "fair") return { key: "cbar.audio.choppy", tone: "fair" };
  if (audioLevel === "excellent" || audioLevel === "good") return { key: "cbar.audio.clear", tone: "ok" };
  return null;
}

/** Tone of one number in the card (ping / loss / jitter), by the same thresholds. */
export function metricTone(kind, value) {
  const v = num(value);
  if (v == null) return "muted";
  const lim = kind === "rtt" ? [120, 220, 400] : kind === "loss" ? [1, 3, 8] : [15, 30, 60];
  if (v > lim[2]) return "bad";
  if (v > lim[1]) return "fair";
  return "ok";
}

/** Local entry (what the store keeps) -> wire summary. */
export function encodeWire(entry) {
  if (!entry) return null;
  const out = { l: CODE[entry.level] || 0 };
  const r = num(entry.rtt);
  if (r != null && r >= 0 && r <= 10000) out.r = Math.round(r);
  const p = num(entry.loss);
  if (p != null && p >= 0 && p <= 100) out.p = Math.round(p * 10);
  const j = num(entry.jitter);
  if (j != null && j >= 0 && j <= 5000) out.j = Math.round(j);
  if (entry.relay === true || entry.relay === false) out.d = entry.relay ? 1 : 0;
  return out;
}

/** Wire summary (from the server, already sanitized there) -> entry fields. Mirrors sanitizeQuality. */
export function decodeWire(q) {
  if (!q || typeof q !== "object" || Array.isArray(q)) return null;
  const l = Number(q.l);
  if (!Number.isInteger(l) || l < 0 || l > 4) return null;
  const pick = (v, hi) => {
    const n = num(v);
    return n == null || n < 0 || n > hi ? null : Math.round(n);
  };
  const p = pick(q.p, 1000);
  return {
    level: FROM_CODE[l] || null,
    rtt: pick(q.r, 10000),
    loss: p == null ? null : p / 10,
    jitter: pick(q.j, 5000),
    relay: q.d === 1 || q.d === true ? true : q.d === 0 || q.d === false ? false : null,
  };
}

/** Append one sample, keep only the last 60 s (and at most HISTORY_MAX points). */
export function pushHistory(history, sample, now) {
  const list = Array.isArray(history) ? history.filter((h) => now - h.at <= HISTORY_MS) : [];
  if (sample && num(sample.rtt) != null) list.push({ at: now, rtt: Math.round(num(sample.rtt)) });
  while (list.length > HISTORY_MAX) list.shift();
  return list;
}

function median(values) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
}

/** My own summary from my mesh links: the median link (what most people hear from me). */
export function aggregateSelf(entries = []) {
  const live = entries.filter((e) => e && e.level);
  if (!live.length) return null;
  const rank = (lvl) => LEVELS.indexOf(lvl);
  const sorted = [...live].sort((a, b) => rank(a.level) - rank(b.level));
  const mid = sorted[Math.floor((sorted.length - 1) / 2)];
  return {
    level: mid.level,
    rtt: median(live.map((e) => num(e.rtt))),
    loss: median(live.map((e) => num(e.loss))),
    jitter: median(live.map((e) => num(e.jitter))),
    relay: live.some((e) => e.relay === true) ? true : live.every((e) => e.relay === false) ? false : null,
  };
}

/**
 * What a tile / row shows for one person.
 *   link     : my measured link with them (mesh: one per person), preferred while fresh
 *   report   : their own shared summary
 *   lkLevel  : LiveKit's level for them (SFU)
 *   inCall   : they are in my call (no data yet = "measuring")
 */
export function resolveView({ link = null, report = null, lkLevel = null, reconnecting = false, inCall = true, now = Date.now() } = {}) {
  if (reconnecting) return { state: "reconnecting", source: link ? "link" : "none" };
  const freshLink = link && link.level && now - (link.at || 0) <= LINK_TTL_MS ? link : null;
  const freshReport = report && report.level && now - (report.at || 0) <= REPORT_TTL_MS ? report : null;
  const base = freshLink || freshReport || null;
  if (base) {
    return {
      state: base.level,
      source: freshLink ? "link" : "report",
      rtt: base.rtt ?? null,
      loss: base.loss ?? null,
      jitter: base.jitter ?? null,
      relay: base.relay ?? null,
      audio: freshLink ? link.audio ?? null : null,
      history: (freshLink ? link.history : report.history) || [],
    };
  }
  if (lkLevel) return { state: lkLevel, source: "livekit", rtt: null, loss: null, jitter: null, relay: null, audio: null, history: [] };
  return inCall ? { state: "measuring", source: "none", history: [] } : null;
}

/** Tooltip after the name: "38 ms · Doğrudan" / "236 ms · %2 kayıp". Returns parts, caller formats. */
export function tipParts(view) {
  if (!view || !view.state || view.state === "measuring" || view.state === "reconnecting") return null;
  const parts = { rtt: num(view.rtt) };
  if (num(view.loss) != null && view.loss >= 1) parts.loss = view.loss;
  else if (view.relay === true || view.relay === false) parts.path = view.relay ? "relay" : "direct";
  return parts;
}

/**
 * Sparkline of the card (draft: 300 x 46 desktop, 357 x 54 iPhone). x = time across the
 * 60 s window, the samples averaged into SPARK_POINTS buckets; y = min..max of the window
 * (4 px top room), the dashed line at the "Mükemmel" limit (120 ms) clamped inside.
 */
export function sparkGeometry(history, { width = 300, height = 46, now = Date.now(), points = SPARK_POINTS } = {}) {
  const list = (history || []).filter((h) => num(h?.rtt) != null && now - h.at <= HISTORY_MS);
  if (!list.length) return null;
  const start = now - HISTORY_MS;
  const span = HISTORY_MS / points;
  const buckets = [];
  for (let i = 0; i < points; i += 1) {
    const inB = list.filter((h) => h.at > start + i * span && h.at <= start + (i + 1) * span);
    if (inB.length) buckets.push({ i, v: inB.reduce((s, h) => s + h.rtt, 0) / inB.length });
  }
  if (!buckets.length) return null;
  const values = buckets.map((b) => b.v);
  let lo = Math.min(...values, 120);
  let hi = Math.max(...values, 120);
  if (hi - lo < 20) hi = lo + 20;
  lo = Math.max(0, lo - (hi - lo) * 0.08);
  const top = 4;
  const bottom = height - 10;
  const y = (v) => Math.round((bottom - ((v - lo) / (hi - lo)) * (bottom - top)) * 100) / 100;
  const x = (i) => Math.round(((i + 1) / points) * width * 100) / 100;
  const pts = buckets.map((b, k) => [k === 0 && buckets.length === points ? 0 : x(b.i), y(b.v)]);
  if (pts.length === 1) pts.unshift([Math.max(0, pts[0][0] - width / points), pts[0][1]]);
  const line = pts.map(([px, py]) => `${px},${py}`).join(" ");
  const area = `${pts[0][0]},${height} ${line} ${pts[pts.length - 1][0]},${height}`;
  return { line, area, base: y(120), width, height };
}

/** Plain text for "Kopyala" (numbers only, never an address). */
export function diagnosticsText(view, { name = "", labels = {} } = {}) {
  if (!view) return "";
  const rows = [
    name ? `${labels.title || "Connection"}: ${name}` : labels.title || "Connection",
    `${labels.level || "Level"}: ${labels.levelValue || view.state}`,
  ];
  if (num(view.rtt) != null) rows.push(`${labels.ping || "Ping"}: ${view.rtt} ms`);
  if (num(view.loss) != null) rows.push(`${labels.loss || "Loss"}: ${view.loss} %`);
  if (num(view.jitter) != null) rows.push(`${labels.jitter || "Jitter"}: ${view.jitter} ms`);
  if (view.relay != null) rows.push(`${labels.path || "Path"}: ${labels.pathValue || (view.relay ? "relay" : "direct")}`);
  return rows.join("\n");
}
