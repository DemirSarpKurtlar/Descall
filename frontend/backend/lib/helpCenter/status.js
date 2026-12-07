"use strict";

/**
 * Sistem durumu (support.descall.com/status): pure model. Nothing is invented: a
 * day is green only when there is data for it.
 *   - system_boots.downtime_sec: the backend was down between two process starts
 *     (deploys included) -> messaging, voice, login, notifications, web.
 *   - maintenance_windows that really ran -> "maint" on every service.
 *   - help_status_incidents written by the team in the admin panel -> their level on
 *     their services (the only source for "desktop" updates).
 * Days before the first boot row are "none" (no data), never green.
 */

const SERVICES = Object.freeze(["messaging", "voice", "login", "notifications", "web", "desktop"]);
const BACKEND_SERVICES = Object.freeze(["messaging", "voice", "login", "notifications", "web"]);
const LEVELS = Object.freeze(["minor", "major", "maint"]);
const RANK = { none: 0, ok: 1, maint: 2, minor: 3, major: 4 };
const DAY_MS = 86400000;
const TZ_OFFSET_MS = 3 * 3600000; // Europe/Istanbul, no DST
const MINOR_DOWN_SEC = 5 * 60;
const MAJOR_DOWN_SEC = 30 * 60;
const OUTAGE_LIST_SEC = 10 * 60;

function t(v) {
  const n = new Date(v || NaN).getTime();
  return Number.isFinite(n) ? n : NaN;
}

/** Istanbul calendar day key "YYYY-MM-DD" of a timestamp. */
function dayKey(ms) {
  return new Date(ms + TZ_OFFSET_MS).toISOString().slice(0, 10);
}

/** Start (UTC ms) of the Istanbul day that contains ms. */
function dayStart(ms) {
  const d = new Date(ms + TZ_OFFSET_MS);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TZ_OFFSET_MS;
}

function worse(a, b) {
  return (RANK[b] || 0) > (RANK[a] || 0) ? b : a;
}

/** Text of a per-language jsonb ({ tr, en, ... }) in the reader's language. */
function pickLang(obj, locale) {
  if (!obj || typeof obj !== "object") return typeof obj === "string" ? obj : "";
  return String(obj[locale] || obj.en || obj.tr || Object.values(obj).find((v) => typeof v === "string") || "");
}

function cleanServices(list) {
  const s = (Array.isArray(list) ? list : []).filter((x) => SERVICES.includes(x));
  return s.length ? [...new Set(s)] : [...SERVICES];
}

/** Spread [start, end) over days: Map dayKey -> seconds. */
function spread(startMs, endMs, into) {
  let cur = startMs;
  while (cur < endMs) {
    const next = Math.min(endMs, dayStart(cur) + DAY_MS);
    const k = dayKey(cur);
    into.set(k, (into.get(k) || 0) + (next - cur) / 1000);
    cur = next;
  }
}

/**
 * @param {{ boots?: object[], maintenance?: object[], incidents?: object[], now?: number, days?: number, locale?: string }} p
 */
function buildStatus({ boots = [], firstBootAt = null, maintenance = [], incidents = [], now = Date.now(), days = 90, locale = "en" } = {}) {
  const firstDay = dayStart(now) - (days - 1) * DAY_MS;
  const keys = [];
  for (let i = 0; i < days; i += 1) keys.push(dayKey(firstDay + i * DAY_MS));

  // Data coverage starts at the first recorded process start.
  const bootTimes = boots.map((b) => t(b.started_at)).filter(Number.isFinite).sort((a, b) => a - b);
  // firstBootAt = the oldest system_boots row at all (the window query only reads 91 days).
  const first = Math.min(...[t(firstBootAt), bootTimes[0]].filter(Number.isFinite));
  const dataSince = Number.isFinite(first) ? dayKey(first) : null;

  // Backend downtime per day (a downtime ends at the boot's start).
  const downByDay = new Map();
  const outages = [];
  for (const b of boots) {
    const sec = Number(b.downtime_sec) || 0;
    const end = t(b.started_at);
    if (!sec || !Number.isFinite(end)) continue;
    const start = end - sec * 1000;
    if (end < firstDay) continue;
    spread(Math.max(start, firstDay), end, downByDay);
    if (sec >= OUTAGE_LIST_SEC && b.cause !== "admin") {
      outages.push({ kind: "outage", level: sec >= MAJOR_DOWN_SEC ? "major" : "minor", startedAt: new Date(start).toISOString(), resolvedAt: new Date(end).toISOString(), minutes: Math.round(sec / 60), services: [...BACKEND_SERVICES] });
    }
  }

  const grid = Object.fromEntries(SERVICES.map((s) => [s, new Map()]));
  const mark = (service, key, level) => {
    const m = grid[service];
    if (!m) return;
    m.set(key, worse(m.get(key) || "ok", level));
  };

  for (const [k, sec] of downByDay) {
    const level = sec >= MAJOR_DOWN_SEC ? "major" : sec >= MINOR_DOWN_SEC ? "minor" : null;
    if (level) for (const s of BACKEND_SERVICES) mark(s, k, level);
  }

  const maintList = [];
  for (const w of maintenance) {
    if (w.cancelled_at && !(t(w.cancelled_at) > t(w.starts_at))) continue;
    const start = t(w.starts_at);
    if (!Number.isFinite(start) || start > now) continue;
    const end = Math.min(t(w.ended_at) || Infinity, t(w.ends_at) || Infinity, t(w.cancelled_at) || Infinity, now);
    if (end < firstDay) continue;
    const covered = new Map();
    spread(Math.max(start, firstDay), Math.max(start, end), covered);
    for (const k of covered.keys()) for (const s of SERVICES) mark(s, k, "maint");
    maintList.push({ kind: "maint", level: "maint", title: String(w.title || "").slice(0, 160), body: String(w.message || "").slice(0, 600), startedAt: new Date(start).toISOString(), resolvedAt: end < now ? new Date(end).toISOString() : null, services: [...SERVICES] });
  }

  const incList = [];
  const openLevels = Object.fromEntries(SERVICES.map((s) => [s, null]));
  for (const inc of incidents) {
    const level = LEVELS.includes(inc.level) ? inc.level : "minor";
    const start = t(inc.started_at);
    if (!Number.isFinite(start)) continue;
    const resolved = t(inc.resolved_at);
    const end = Number.isFinite(resolved) ? resolved : now;
    const services = cleanServices(inc.services);
    if (end >= firstDay) {
      const covered = new Map();
      spread(Math.max(start, firstDay), Math.max(start + 1, end), covered);
      for (const k of covered.keys()) for (const s of services) mark(s, k, level);
    }
    if (!Number.isFinite(resolved) && start <= now) for (const s of services) openLevels[s] = worse(openLevels[s] || "ok", level);
    incList.push({ kind: "incident", id: inc.id || null, level, title: pickLang(inc.title, locale).slice(0, 160), body: pickLang(inc.body, locale).slice(0, 1200), startedAt: new Date(start).toISOString(), resolvedAt: Number.isFinite(resolved) ? new Date(resolved).toISOString() : null, services });
  }

  // An active maintenance window is the current state too.
  const activeMaint = maintList.some((m) => !m.resolvedAt);
  const services = SERVICES.map((id) => {
    const m = grid[id];
    const bars = keys.map((k) => {
      const marked = m.get(k);
      if (marked) return { day: k, state: marked };
      return { day: k, state: dataSince && k >= dataSince ? "ok" : "none" };
    });
    // Uptime over days with data: backend downtime and major incidents count as down.
    let covered = 0;
    let down = 0;
    for (const b of bars) {
      if (b.state === "none") continue;
      covered += 86400;
      if (BACKEND_SERVICES.includes(id)) down += Math.min(86400, downByDay.get(b.day) || 0);
    }
    for (const inc of incList) {
      if (inc.level !== "major" || !inc.services.includes(id)) continue;
      const s = Math.max(t(inc.startedAt), firstDay);
      const e = inc.resolvedAt ? t(inc.resolvedAt) : now;
      if (e > s) down += (e - s) / 1000;
    }
    const uptime = covered ? Math.max(0, Math.min(100, (1 - down / covered) * 100)) : null;
    let current = openLevels[id] || (activeMaint ? "maint" : "ok");
    if (openLevels[id] && activeMaint) current = worse(openLevels[id], "maint");
    return { id, current, uptime: uptime == null ? null : Math.floor(uptime * 100) / 100, bars };
  });

  const overall = services.reduce((acc, s) => worse(acc, s.current), "ok");
  const history = [...incList, ...maintList, ...outages]
    .sort((a, b) => t(b.startedAt) - t(a.startedAt))
    .slice(0, 30);
  return { overall, services, history, days, dataSince, generatedAt: new Date(now).toISOString() };
}

module.exports = { SERVICES, BACKEND_SERVICES, LEVELS, buildStatus, dayKey, dayStart, pickLang, cleanServices };
