/**
 * Ayarlar › Gizlilik (Settings v4, draft B), client side pure parts: the preview's labels,
 * durations, the jump pills and the "what others see" glance cache for the hover card.
 * The visibility rules themselves are backend/lib/privacyRules.mjs (shared with the server).
 */

import { activityName, parseActivityLabel } from "./activityStats.js";
import { periodStarts } from "../../backend/lib/privacyRules.mjs";

/** Jump pills (desktop): id of each section, in page order. */
export const SECTIONS = Object.freeze(["activity", "messages", "analytics", "data", "legal"]);

/**
 * The jump pill to light up: the last section whose top has passed `offset` px under the
 * top of the scrolling pane; the last one once the pane is scrolled to its end.
 * tops: [{ id, top }] in page order, top relative to the pane's top edge.
 */
export function activeSection(tops, { offset = 120, atEnd = false } = {}) {
  const list = (tops || []).filter((t) => t && t.id);
  if (!list.length) return null;
  if (atEnd) return list[list.length - 1].id;
  let id = list[0].id;
  for (const t of list) if (t.top <= offset) id = t.id;
  return id;
}

/** "2 sa 14 dk" / "42 dk" / "1 dk'dan az" through the catalog (keys s4g.dur.*). */
export function formatDuration(sec, t) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return t("s4g.dur.lessMin");
  const totalMin = Math.floor(s / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (!h) return t("s4g.dur.m", { m });
  if (!m) return t("s4g.dur.h", { h });
  return t("s4g.dur.hm", { h, m });
}

/** How long an activity has been on: whole minutes since startedAt (0 when unknown). */
export function minutesSince(startedAt, now = Date.now()) {
  const at = Date.parse(String(startedAt || ""));
  if (!Number.isFinite(at)) return 0;
  return Math.max(0, Math.floor((now - at) / 60000));
}

/** Kicker over the activity name ("OYNUYOR", "KULLANIYOR", ...): a key under s4g.verb.*. */
export function activityVerbKey(activity) {
  if (!activity) return "s4g.verb.using";
  const type = String(activity.appType ?? activity.app_type ?? "").toLowerCase();
  if (activity.isManual || activity.is_manual || type === "manual") return "s4g.verb.status";
  if (type === "game") return "s4g.verb.playing";
  if (type === "music") return "s4g.verb.listening";
  if (type === "browser") return "s4g.verb.browsing";
  const { verb } = parseActivityLabel(activity.displayName ?? activity.display_name);
  if (verb === "playing") return "s4g.verb.playing";
  if (verb === "listening") return "s4g.verb.listening";
  if (verb === "watching") return "s4g.verb.watching";
  return "s4g.verb.using";
}

/** The name shown in the activity block (a manual status shows its own text). */
export function activityTitle(activity) {
  if (!activity) return "";
  if (activity.isManual || activity.is_manual || String(activity.appType ?? activity.app_type) === "manual") {
    return String(activity.displayName ?? activity.display_name ?? "");
  }
  return activityName(activity);
}

/** Icon family for the activity tile. */
export function activityIconKind(activity) {
  const type = String(activity?.appType ?? activity?.app_type ?? "app").toLowerCase();
  if (activity?.isManual || activity?.is_manual || type === "manual") return "status";
  if (type === "game") return "game";
  if (type === "browser") return "browser";
  if (type === "music") return "music";
  if (type === "dev") return "dev";
  return "app";
}

/** A stable tile hue for an app name (the "never share" chips). */
export function appHue(name) {
  let h = 2166136261;
  const s = String(name || "").trim().toLowerCase();
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 360;
}

/** First letter of an app name for its tile. */
export function appInitial(name, locale) {
  const ch = String(name || "").trim().charAt(0) || "?";
  try {
    return ch.toLocaleUpperCase(locale || "en-US");
  } catch {
    return ch.toUpperCase();
  }
}

/** Search the known apps for the picker: prefix matches first, then substring; skips listed ones. */
export function searchApps(apps, query, hidden = [], limit = 30) {
  const fold = (s) => String(s || "").toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const q = fold(query).trim();
  const taken = new Set((hidden || []).map((n) => fold(n)));
  const seen = new Set();
  const starts = [];
  const contains = [];
  for (const app of apps || []) {
    const name = typeof app === "string" ? app : app?.name;
    if (!name) continue;
    const key = fold(name);
    if (taken.has(key) || seen.has(key)) continue;
    seen.add(key);
    const item = typeof app === "string" ? { name } : app;
    if (!q) starts.push(item);
    else if (key.startsWith(q)) starts.push(item);
    else if (key.includes(q)) contains.push(item);
  }
  return [...starts, ...contains].slice(0, limit);
}

/** Names of the "Burak, Kerem ve Tolga" line: up to `max` names and the rest as a count. */
export function blockedSummary(users, max = 3) {
  const names = (users || [])
    .map((u) => String(u?.displayName || u?.display_name || u?.username || "").trim())
    .filter(Boolean);
  return { shown: names.slice(0, max), more: Math.max(0, names.length - max), total: names.length };
}

// ─── Hover card: what a viewer may see of someone (GET /api/activity/user/:id/glance) ───
// Short: a friend's live activity also comes from the socket, a stale copy must not outlive it.
const GLANCE_TTL_MS = 20_000;
const glanceCache = new Map(); // id -> { at, data }
const glanceInflight = new Map();

/** The query for the viewer's local day and week start. */
export function glanceQuery(now = new Date()) {
  const { dayStartMs, weekStartMs } = periodStarts(now);
  return `day=${encodeURIComponent(new Date(dayStartMs).toISOString())}&week=${encodeURIComponent(new Date(weekStartMs).toISOString())}`;
}

export function cachedGlance(userId, now = Date.now()) {
  const hit = glanceCache.get(String(userId));
  return hit && now - hit.at < GLANCE_TTL_MS ? hit.data : null;
}

/** One request per id in flight, cached for 20 s. Never rejects (null on failure). */
export function loadGlance(userId, fetchGlance, now = Date.now()) {
  const key = String(userId || "");
  if (!key) return Promise.resolve(null);
  const hit = cachedGlance(key, now);
  if (hit) return Promise.resolve(hit);
  if (glanceInflight.has(key)) return glanceInflight.get(key);
  const p = Promise.resolve()
    .then(() => fetchGlance(key))
    .then((data) => {
      const clean = data && typeof data === "object"
        ? { presence: data.presence && typeof data.presence === "object" ? data.presence : null, usage: data.usage && typeof data.usage === "object" ? data.usage : null }
        : null;
      if (clean) {
        glanceCache.set(key, { at: Date.now(), data: clean });
        if (glanceCache.size > 200) glanceCache.delete(glanceCache.keys().next().value);
      }
      return clean;
    })
    .catch(() => null)
    .finally(() => glanceInflight.delete(key));
  glanceInflight.set(key, p);
  return p;
}

/** A user_presence row as the friendPresence shape hoverProfile.currentActivity reads. */
export function presenceFromRow(row, userId) {
  if (!row || !(row.display_name || row.app_name)) return null;
  return {
    userId,
    appName: row.app_name,
    appType: row.app_type,
    displayName: row.display_name,
    startedAt: row.started_at,
    isManual: Boolean(row.is_manual),
  };
}

export function _clearGlanceCache() {
  glanceCache.clear();
  glanceInflight.clear();
}
