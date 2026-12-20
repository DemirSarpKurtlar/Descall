"use strict";

/**
 * Arkadaşlık yıl dönümü (owner pick draft A "Sohbet içi anı kartı"): pure rules, no I/O.
 * The client mirror is src/lib/friendAnniversary.js (parity selftest).
 *
 *  - A friendship starts on its `friendships.created_at` (there is no accepted_at), read as an
 *    Europe/Istanbul calendar day. A pair that unfriends and adds each other again gets a new
 *    row, so everything starts from zero.
 *  - Milestones: every full year on the same day / month ("y1", "y2", ...; 29 February counts on
 *    28 February in other years), plus the first year's 1 month ("m1") and 6 months ("m6").
 *    The month is clamped the same way (31 January + 1 month = 28 / 29 February).
 *  - Settings "Hangi günler": month = 1 ay + 6 ay + every year, half = 6 ay + every year,
 *    year = every year only. Years are always on.
 *  - One morning notice per pair per year (only year milestones notify): 09:00 Istanbul, still
 *    sent later that day (until 22:00) when the server was down at 09:00.
 *  - Kutla sends the plain-text token ":ds-anniv-<key>:" through the normal DM send path.
 */

const IST_OFFSET_MS = 3 * 3600000; // Turkey: fixed +03:00 since 2016
const DAY_MS = 86400000;
const NOTICE_HOUR = 9;
const NOTICE_UNTIL_HOUR = 22;
const WHICH = Object.freeze(["month", "half", "year"]);
const DEFAULT_SETTINGS = Object.freeze({
  cards: true,
  which: "month",
  notify: true,
  stats: true,
  firstMessage: true,
  profileLine: true,
});
const SETTING_KEYS = Object.freeze(["cards", "which", "notify", "stats", "firstMessage", "profileLine"]);
const KEY_RE = /^(?:y([1-9]\d?)|m(1|6))$/;
const TOKEN_RE = /^:ds-anniv-(y[1-9]\d?|m1|m6):$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A single DM call row counts at most this long (a stuck row must not add days). */
const CALL_CAP_SECONDS = 12 * 3600;

function toMs(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  const t = Date.parse(String(v || ""));
  return Number.isFinite(t) ? t : NaN;
}

/** "YYYY-MM-DD" of the Istanbul calendar day at `at` (ms or ISO), or null. */
function istDay(at = Date.now()) {
  const t = toMs(at);
  if (!Number.isFinite(t)) return null;
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function istHour(at = Date.now()) {
  const t = toMs(at);
  return Number.isFinite(t) ? new Date(t + IST_OFFSET_MS).getUTCHours() : 0;
}

function parseDay(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || "").slice(0, 10));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

const pad = (n, w = 2) => String(n).padStart(w, "0");
function dayStr({ y, m, d }) {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

function daysIn(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** `start` plus n months, the day clamped to the month's last day. */
function addMonths(start, n) {
  const idx = start.y * 12 + (start.m - 1) + n;
  const y = Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  return { y, m, d: Math.min(start.d, daysIn(y, m)) };
}

function monthsBetween(s, t) {
  return (t.y - s.y) * 12 + (t.m - s.m);
}

/** Full months from `startDay` to `today` (both "YYYY-MM-DD"), never below 0. */
function fullMonths(startDay, today) {
  const s = parseDay(startDay);
  const t = parseDay(today);
  if (!s || !t) return 0;
  let months = monthsBetween(s, t);
  if (months > 0 && dayStr(addMonths(s, months)) > today) months -= 1;
  return Math.max(0, months);
}

/** { years, months } of the friendship on `today`. */
function elapsed(startDay, today) {
  const total = fullMonths(startDay, today);
  return { years: Math.floor(total / 12), months: total % 12, total };
}

function keyOf(kind, n) {
  return kind === "year" ? `y${n}` : `m${n}`;
}

function parseKey(key) {
  const m = KEY_RE.exec(String(key || ""));
  if (!m) return null;
  if (m[1]) return { kind: "year", n: Number(m[1]), key: `y${Number(m[1])}` };
  return { kind: "month", n: Number(m[2]), key: `m${Number(m[2])}` };
}

/** The milestone that falls on `today` for a friendship that started on `startDay`, or null. */
function milestoneOn(startDay, today) {
  const s = parseDay(startDay);
  const t = parseDay(today);
  if (!s || !t) return null;
  const months = monthsBetween(s, t);
  if (months <= 0) return null;
  if (dayStr(addMonths(s, months)) !== dayStr(t)) return null;
  if (months % 12 === 0) {
    const n = months / 12;
    if (n > 99) return null;
    return { kind: "year", n, key: keyOf("year", n) };
  }
  if (months === 1 || months === 6) return { kind: "month", n: months, key: keyOf("month", months) };
  return null;
}

/** The next milestone after `today`: 1 ay, 6 ay, then the next full year. */
function nextMilestone(startDay, today) {
  const { years, total } = elapsed(startDay, today);
  if (total < 1) return { kind: "month", n: 1, key: "m1" };
  if (total < 6) return { kind: "month", n: 6, key: "m6" };
  return { kind: "year", n: years + 1, key: keyOf("year", years + 1) };
}

function normalizeWhich(v) {
  return WHICH.includes(v) ? v : DEFAULT_SETTINGS.which;
}

/** Whether "Hangi günler" lets this milestone through. */
function whichAllows(which, ms) {
  if (!ms) return false;
  if (ms.kind === "year") return true;
  const w = normalizeWhich(which);
  if (ms.n === 6) return w === "month" || w === "half";
  if (ms.n === 1) return w === "month";
  return false;
}

/** DB row (snake_case) or partial object -> full settings with defaults. */
function normalizeSettings(row) {
  const r = row || {};
  const pick = (camel, snake) => {
    const v = r[camel] !== undefined ? r[camel] : r[snake];
    return typeof v === "boolean" ? v : DEFAULT_SETTINGS[camel];
  };
  return {
    cards: pick("cards", "cards"),
    which: normalizeWhich(r.which),
    notify: pick("notify", "notify"),
    stats: pick("stats", "show_stats"),
    firstMessage: pick("firstMessage", "show_first"),
    profileLine: pick("profileLine", "profile_line"),
  };
}

/** Validates a PUT body: { ok, patch } (camelCase) or { ok: false, error }. */
function settingsPatch(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "bad_body" };
  const patch = {};
  for (const k of Object.keys(body)) {
    if (!SETTING_KEYS.includes(k)) return { ok: false, error: "bad_key" };
    const v = body[k];
    if (k === "which") {
      if (!WHICH.includes(v)) return { ok: false, error: "bad_which" };
      patch.which = v;
    } else {
      if (typeof v !== "boolean") return { ok: false, error: "bad_value" };
      patch[k] = v;
    }
  }
  if (!Object.keys(patch).length) return { ok: false, error: "empty" };
  return { ok: true, patch };
}

/** camelCase settings -> DB columns. */
function settingsRow(userId, s) {
  return {
    user_id: userId,
    cards: s.cards,
    which: s.which,
    notify: s.notify,
    show_stats: s.stats,
    show_first: s.firstMessage,
    profile_line: s.profileLine,
    updated_at: new Date().toISOString(),
  };
}

function celebrateToken(key) {
  const ms = parseKey(key);
  return ms ? `:ds-anniv-${ms.key}:` : null;
}

/** { key, kind, n } for a message whose whole text is a Kutla token, else null. */
function parseToken(text) {
  if (typeof text !== "string") return null;
  const m = TOKEN_RE.exec(text.trim());
  return m ? parseKey(m[1]) : null;
}

function pairOf(a, b) {
  const x = String(a);
  const y = String(b);
  return x < y ? [x, y] : [y, x];
}

/** Istanbul midnight of `day` as ms. */
function dayStartMs(day) {
  return Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`) - IST_OFFSET_MS;
}

/** Next time the notice sweep should look (09:00 Istanbul, or now inside the day's window). */
function nextNoticeAt(now = Date.now(), { doneDay = null } = {}) {
  const today = istDay(now);
  const nine = dayStartMs(today) + NOTICE_HOUR * 3600000;
  const until = dayStartMs(today) + NOTICE_UNTIL_HOUR * 3600000;
  if (doneDay !== today) {
    if (now < nine) return nine;
    if (now < until) return now;
  }
  return nine + DAY_MS;
}

/** Whether the notice for `today` may still go out at `now`. */
function inNoticeWindow(now = Date.now()) {
  const h = istHour(now);
  return h >= NOTICE_HOUR && h < NOTICE_UNTIL_HOUR;
}

/** Shapes the counted stats; null for nothing to show. */
function shapeStats(raw) {
  if (!raw || typeof raw !== "object") return null;
  const n = (v) => Math.max(0, Math.floor(Number(v) || 0));
  return {
    messages: n(raw.messages),
    voiceSeconds: n(raw.voiceSeconds),
    longestStreak: n(raw.longestStreak),
    sharedServers: n(raw.sharedServers),
  };
}

/** Sum of DM call seconds, each row capped (`CALL_CAP_SECONDS`), negatives / junk ignored. */
function sumCallSeconds(rows) {
  let s = 0;
  for (const r of rows || []) {
    const d = Number(r?.duration_seconds);
    if (Number.isFinite(d) && d > 0) s += Math.min(CALL_CAP_SECONDS, Math.floor(d));
  }
  return s;
}

/** The first message's public shape (text only, cut). Deleted rows are gone from the table. */
function shapeFirst(row, { max = 280 } = {}) {
  if (!row) return null;
  const text = typeof row.content === "string" ? row.content.replace(/\s+/g, " ").trim() : "";
  let kind = "text";
  if (!text || text.startsWith("__voice__:")) {
    if (row.media_type === "image") kind = "photo";
    else if (row.media_type === "video") kind = "video";
    else if (row.media_type === "voice" || row.media_type === "audio" || text.startsWith("__voice__:")) kind = "voice";
    else if (row.media_type === "poke") kind = "poke";
    else if (row.media_url) kind = "file";
    else kind = "empty";
  }
  return {
    id: row.id ? String(row.id) : null,
    fromId: row.from_user_id ? String(row.from_user_id) : null,
    at: row.created_at || null,
    kind,
    text: kind === "text" ? (text.length > max ? `${text.slice(0, max - 1)}…` : text) : "",
  };
}

module.exports = {
  IST_OFFSET_MS,
  DAY_MS,
  NOTICE_HOUR,
  NOTICE_UNTIL_HOUR,
  WHICH,
  DEFAULT_SETTINGS,
  SETTING_KEYS,
  CALL_CAP_SECONDS,
  UUID,
  istDay,
  istHour,
  parseDay,
  dayStr,
  daysIn,
  addMonths,
  fullMonths,
  elapsed,
  keyOf,
  parseKey,
  milestoneOn,
  nextMilestone,
  whichAllows,
  normalizeSettings,
  settingsPatch,
  settingsRow,
  celebrateToken,
  parseToken,
  pairOf,
  dayStartMs,
  nextNoticeAt,
  inNoticeWindow,
  shapeStats,
  sumCallSeconds,
  shapeFirst,
};
