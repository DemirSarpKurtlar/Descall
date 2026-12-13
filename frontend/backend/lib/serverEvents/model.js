"use strict";

/**
 * Server events (docs/design/server-events/, owner pick draft A): pure rules, no I/O.
 *
 *   validateInput(body, { now, partial })   create / edit body -> { ok, value } | { ok:false, code }
 *   occurrenceAt(ev, now)                    current or next { start, end } of a (weekly) event
 *   liveState(ev, now, { channelEmpty })     "scheduled" | "live" | "ended" | "cancelled"
 *   dueReminders(ev, now)                    reminders (pre15 / start) to send now, late ones dropped
 *   nextWakeAt(rows, now)                    when the sweeper must look again (never a busy loop)
 *   canCreate / canEditEvent                 CREATE_EVENTS / MANAGE_EVENTS rules
 *
 * A weekly event is one row: the next date is the same weekday and wall-clock time in the
 * creator's time zone (`tz`), so it survives a daylight saving change. Times are epoch ms in
 * and ISO strings out of the store; the model works in ms.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const LIMITS = Object.freeze({
  titleMax: 100,
  descriptionMax: 1000,
  locationMax: 100,
  maxUpcomingPerServer: 50,
  createsPerServerPerDay: 20,
  writesPerUser: { windowMs: 10 * MIN, max: 30 },
  maxAheadMs: 366 * DAY,
  maxDurationMs: 7 * DAY,
  coverBytes: 4 * 1024 * 1024,
});

const PRE_MS = 15 * MIN; // "15 dakika sonra"
const PRE_LATE_MS = 5 * MIN; // a pre15 reminder later than this is dropped
const START_LATE_MS = 10 * MIN; // a "başladı" later than this is dropped
const EXTERNAL_DEFAULT_MS = 2 * HOUR; // "başka bir yer" without an end
const VOICE_MAX_MS = 12 * HOUR; // voice / stage without an end: at most
const VOICE_EMPTY_GRACE_MS = 15 * MIN; // ...and over once the channel is empty after this
const EARLY_START_MS = 2 * HOUR; // "Etkinliği başlat" at most this long before the start
const IDLE_RECHECK_MS = 10 * MIN;

const KINDS = Object.freeze(["voice", "stage", "external"]);
const REPEATS = Object.freeze(["none", "weekly"]);
const SCOPES = Object.freeze(["upcoming", "interested", "past"]);
const REMINDER_KINDS = Object.freeze(["pre15", "start", "changed", "cancelled"]);
/** Built-in covers drawn by the client (no upload needed). */
const COVER_PRESETS = Object.freeze(["stage", "cards", "books", "film", "music", "games", "party", "night"]);

const UUID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

function isUuid(v) {
  return typeof v === "string" && UUID_RE.test(v.trim());
}

function toMs(v) {
  if (v == null || v === "") return NaN;
  if (typeof v === "number") return v;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : NaN;
}

function iso(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Collapse whitespace, strip control / bidi characters, trim. */
function cleanText(v, { multiline = false } = {}) {
  let s = String(v ?? "");
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‎‏‪-‮⁦-⁩]/g, "");
  if (multiline) s = s.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n");
  else s = s.replace(/\s+/g, " ");
  return s.trim();
}

function validTz(tz) {
  const s = String(tz || "").trim();
  if (!s || s.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: s });
    return true;
  } catch {
    return false;
  }
}

/* ---------- time zones ---------- */

const dtfCache = new Map();
function partsIn(tz, ms) {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    dtfCache.set(tz, f);
  }
  const out = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out;
}

/** Offset of `tz` at `ms` (local - UTC), in ms. */
function tzOffsetMs(tz, ms) {
  const p = partsIn(tz, ms);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** UTC ms of a wall-clock time in `tz` (the later one when a DST gap / overlap makes it ambiguous). */
function zonedToUtc(tz, y, mo, d, h, mi) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let ms = guess - tzOffsetMs(tz, guess);
  ms = guess - tzOffsetMs(tz, ms);
  return ms;
}

/** `ms` moved by `weeks` weeks on the wall clock of `tz` (same weekday and time). */
function addWeeksInZone(ms, weeks, tz) {
  const zone = validTz(tz) ? tz : "UTC";
  const p = partsIn(zone, ms);
  const day = new Date(Date.UTC(p.year, p.month - 1, p.day + weeks * 7));
  return zonedToUtc(zone, day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), p.hour, p.minute);
}

/* ---------- occurrences ---------- */

function durationOf(ev) {
  const s = toMs(ev.starts_at);
  const e = toMs(ev.ends_at);
  if (Number.isFinite(e) && e > s) return { ms: e - s, open: false };
  return { ms: ev.location_kind === "external" ? EXTERNAL_DEFAULT_MS : VOICE_MAX_MS, open: true };
}

/**
 * Current or next occurrence: { start, end, index, open } (ms), or null when the series is over
 * (one-off ended, repeat_until passed). An occurrence ended early (`ended_at` at or after its
 * start, or after an early start up to EARLY_START_MS before it) counts as over.
 */
function occurrenceAt(ev, now = Date.now()) {
  const s0 = toMs(ev.starts_at);
  if (!Number.isFinite(s0)) return null;
  const { ms: dur, open } = durationOf(ev);
  const endedAt = toMs(ev.ended_at);
  // An early start can be ended before the planned start too (within EARLY_START_MS).
  const over = (start, end) => now >= end || (Number.isFinite(endedAt) && endedAt >= start - EARLY_START_MS && endedAt <= now);
  if (ev.repeat !== "weekly") {
    const end = s0 + dur;
    return over(s0, end) ? null : { start: s0, end, index: 0, open };
  }
  const until = toMs(ev.repeat_until);
  // Jump close to `now`, then walk on the wall clock (DST-safe).
  let k = Math.max(0, Math.floor((now - s0 - dur) / WEEK) - 1);
  for (let guard = 0; guard < 600; guard += 1, k += 1) {
    const start = k === 0 ? s0 : addWeeksInZone(s0, k, ev.tz || "UTC");
    if (Number.isFinite(until) && start > until) return null;
    const end = start + dur;
    if (!over(start, end)) return { start, end, index: k, open };
  }
  return null;
}

/** Occurrences after `occ` (for "the next weeks"), at most `n`. */
function followingStarts(ev, occ, n = 3) {
  if (ev.repeat !== "weekly" || !occ) return [];
  const until = toMs(ev.repeat_until);
  const out = [];
  for (let i = 1; i <= n; i += 1) {
    const start = addWeeksInZone(toMs(ev.starts_at), occ.index + i, ev.tz || "UTC");
    if (Number.isFinite(until) && start > until) break;
    out.push(start);
  }
  return out;
}

/**
 * "scheduled" | "live" | "ended" | "cancelled" right now. `channelEmpty` (voice / stage only)
 * ends an open-ended event once nobody is in the channel 15 minutes after the start.
 */
function liveState(ev, now = Date.now(), { channelEmpty = false } = {}) {
  if (ev.status === "cancelled") return "cancelled";
  const occ = occurrenceAt(ev, now);
  if (!occ) return "ended";
  const startedAt = toMs(ev.started_at);
  const early = Number.isFinite(startedAt) && startedAt < occ.start && startedAt >= occ.start - EARLY_START_MS && startedAt <= now;
  if (now < occ.start && !early) return "scheduled";
  if (occ.open && ev.location_kind !== "external" && channelEmpty && now >= occ.start + VOICE_EMPTY_GRACE_MS) return "ended";
  return "live";
}

/* ---------- reminders ---------- */

/**
 * Reminders that are due now for the current occurrence: [{ kind, occurrenceStart, dueAt }].
 * pre15: 15 minutes before, dropped when later than 5 minutes or when the start was set after
 * that moment (created / moved with less than 15 minutes to go). start: at the start, dropped
 * when later than 10 minutes or when the event is not live.
 */
function dueReminders(ev, now = Date.now(), { channelEmpty = false } = {}) {
  if (ev.status === "cancelled") return [];
  const occ = occurrenceAt(ev, now);
  if (!occ) return [];
  const setAt = toMs(ev.starts_set_at);
  const out = [];
  const pre = occ.start - PRE_MS;
  if (now >= pre && now - pre <= PRE_LATE_MS && now < occ.start && !(Number.isFinite(setAt) && setAt > pre)) {
    out.push({ kind: "pre15", occurrenceStart: occ.start, dueAt: pre });
  }
  if (now >= occ.start && now - occ.start <= START_LATE_MS && liveState(ev, now, { channelEmpty }) === "live" && !(Number.isFinite(setAt) && setAt > occ.start)) {
    out.push({ kind: "start", occurrenceStart: occ.start, dueAt: occ.start });
  }
  return out;
}

/**
 * When the sweeper must look again: the earliest pre15 / start / end of these rows (each row
 * { starts_at, ends_at, repeat, tz, next_start_at, status, ... }), at most IDLE_RECHECK_MS away.
 */
function nextWakeAt(rows, now = Date.now()) {
  let next = now + IDLE_RECHECK_MS;
  for (const ev of rows || []) {
    if (ev.status === "cancelled") continue;
    const occ = occurrenceAt(ev, now);
    if (!occ) {
      next = Math.min(next, now); // needs closing (ended one-off) right away
      continue;
    }
    for (const t of [occ.start - PRE_MS, occ.start, occ.end]) if (t > now) next = Math.min(next, t);
    if (occ.start <= now) next = Math.min(next, now + MIN); // live: re-check the empty channel rule
  }
  return Math.max(now, next);
}

/** Interest rows that get `kind` for the occurrence starting at `occStart`. */
function reminderRecipients(rows, kind, occStart) {
  const skip = (r) => Number.isFinite(toMs(r.skip_occurrence)) && toMs(r.skip_occurrence) === occStart;
  return (rows || [])
    .filter((r) => {
      if (kind === "pre15") return r.notify_before !== false && !skip(r);
      if (kind === "start") return r.notify_start !== false && !skip(r);
      return true; // changed / cancelled: everyone who was interested
    })
    .map((r) => String(r.user_id));
}

/* ---------- permissions ---------- */

/** Bits are a BigInt; ADMINISTRATOR / owner bits come resolved (all bits) from the caller. */
function hasBit(bits, flag) {
  try {
    return (BigInt(bits || 0n) & flag) === flag;
  } catch {
    return false;
  }
}

function canCreate(bits, P) {
  return hasBit(bits, P.CREATE_EVENTS) || hasBit(bits, P.MANAGE_EVENTS) || hasBit(bits, P.ADMINISTRATOR);
}

function canManageAll(bits, P) {
  return hasBit(bits, P.MANAGE_EVENTS) || hasBit(bits, P.ADMINISTRATOR);
}

/** Edit / cancel / start / end: MANAGE_EVENTS for any, CREATE_EVENTS for your own. */
function canEditEvent(bits, ev, userId, P) {
  if (canManageAll(bits, P)) return true;
  return hasBit(bits, P.CREATE_EVENTS) && ev?.creator_id != null && String(ev.creator_id) === String(userId);
}

/* ---------- input ---------- */

function fail(code, field = null) {
  return { ok: false, code, field };
}

/**
 * Validate a create (full) or edit (partial) body. Returns { ok:true, value } with DB column
 * names, or { ok:false, code, field }. `current` (edit) is the stored row, used for cross-field
 * checks. Channel ownership (server scope) and permissions are checked by the route.
 */
function validateInput(body = {}, { now = Date.now(), partial = false, current = null } = {}) {
  const b = body && typeof body === "object" ? body : {};
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  const v = {};

  if (!partial || has("title")) {
    const title = cleanText(b.title);
    if (!title) return fail("title_required", "title");
    if (title.length > LIMITS.titleMax) return fail("title_too_long", "title");
    v.title = title;
  }
  if (!partial || has("description")) {
    const d = cleanText(b.description, { multiline: true });
    if (d.length > LIMITS.descriptionMax) return fail("description_too_long", "description");
    v.description = d;
  }
  if (!partial || has("locationKind")) {
    if (!KINDS.includes(b.locationKind)) return fail("bad_location", "locationKind");
    v.location_kind = b.locationKind;
  }
  const kind = v.location_kind || current?.location_kind;
  if (!partial || has("locationKind") || has("channelId") || has("locationText")) {
    if (kind === "external") {
      const text = cleanText(has("locationText") ? b.locationText : current?.location_text);
      if (!text) return fail("location_required", "locationText");
      if (text.length > LIMITS.locationMax) return fail("location_too_long", "locationText");
      v.location_text = text;
      v.channel_id = null;
    } else {
      const ch = has("channelId") ? b.channelId : current?.channel_id;
      if (!isUuid(String(ch || ""))) return fail("channel_required", "channelId");
      v.channel_id = String(ch).toLowerCase();
      v.location_text = null;
    }
  }
  if (!partial || has("tz")) {
    const tz = String(b.tz || "").trim() || "Europe/Istanbul";
    if (!validTz(tz)) return fail("bad_tz", "tz");
    v.tz = tz;
  }
  if (!partial || has("startsAt") || has("endsAt")) {
    const start = has("startsAt") ? toMs(b.startsAt) : toMs(current?.starts_at);
    if (!Number.isFinite(start)) return fail("bad_start", "startsAt");
    // An edit that keeps the start (a live event) is not "in the past".
    if (has("startsAt") && start < now - 5 * MIN && !(current && start === toMs(current.starts_at))) return fail("start_in_past", "startsAt");
    if (start > now + LIMITS.maxAheadMs) return fail("start_too_far", "startsAt");
    const endRaw = has("endsAt") ? b.endsAt : current?.ends_at;
    let end = null;
    if (endRaw != null && endRaw !== "") {
      end = toMs(endRaw);
      if (!Number.isFinite(end) || end <= start) return fail("bad_end", "endsAt");
      if (end - start > LIMITS.maxDurationMs) return fail("too_long", "endsAt");
    }
    if (has("startsAt") || !partial) v.starts_at = iso(start);
    if (has("endsAt") || !partial) v.ends_at = end == null ? null : iso(end);
  }
  if (!partial || has("repeat")) {
    const r = b.repeat == null ? "none" : b.repeat;
    if (!REPEATS.includes(r)) return fail("bad_repeat", "repeat");
    v.repeat = r;
  }
  if (!partial || has("repeatUntil")) {
    if (b.repeatUntil == null || b.repeatUntil === "") v.repeat_until = null;
    else {
      const u = toMs(b.repeatUntil);
      const s = toMs(v.starts_at || current?.starts_at);
      if (!Number.isFinite(u) || (Number.isFinite(s) && u < s)) return fail("bad_repeat_until", "repeatUntil");
      v.repeat_until = iso(u);
    }
  }
  if (!partial || has("coverPreset")) {
    const c = b.coverPreset == null || b.coverPreset === "" ? null : String(b.coverPreset);
    if (c != null && !COVER_PRESETS.includes(c)) return fail("bad_cover", "coverPreset");
    v.cover_preset = c;
  }
  return { ok: true, value: v };
}

/* ---------- public shape ---------- */

function personOf(u) {
  if (!u) return null;
  const avatar = String(u.avatar_url || "");
  return {
    id: String(u.id),
    username: u.username || null,
    displayName: u.display_name || u.username || null,
    avatarUrl: /^https:\/\//.test(avatar) || avatar.startsWith("/") ? avatar : null,
  };
}

/**
 * The event as the API returns it (no storage path, no per-user data unless given).
 * `extra` = { coverUrl, channel: { id, name, type }, creator, interestedCount, interested,
 *   faces, canEdit, channelEmpty, mine } .
 */
function publicEvent(ev, now = Date.now(), extra = {}) {
  const occ = occurrenceAt(ev, now);
  const state = liveState(ev, now, { channelEmpty: Boolean(extra.channelEmpty) });
  return {
    id: ev.id,
    serverId: ev.server_id,
    title: ev.title,
    description: ev.description || "",
    locationKind: ev.location_kind,
    channelId: ev.channel_id || null,
    channel: extra.channel || null,
    locationText: ev.location_kind === "external" ? ev.location_text || "" : null,
    coverUrl: extra.coverUrl || null,
    coverPreset: ev.cover_preset || null,
    startsAt: ev.starts_at,
    endsAt: ev.ends_at || null,
    tz: ev.tz || "UTC",
    repeat: ev.repeat === "weekly" ? "weekly" : "none",
    repeatUntil: ev.repeat_until || null,
    status: state,
    occurrence: occ ? { start: iso(occ.start), end: iso(occ.end), open: occ.open } : null,
    nextStarts: followingStarts(ev, occ, 3).map(iso),
    startedAt: ev.started_at || null,
    creator: extra.creator || (ev.creator_id ? { id: String(ev.creator_id) } : null),
    interestedCount: Math.max(0, Number(extra.interestedCount) || 0),
    interested: Boolean(extra.interested),
    notify: extra.notify || null,
    faces: Array.isArray(extra.faces) ? extra.faces.slice(0, 5) : [],
    friendsInterested: Math.max(0, Number(extra.friendsInterested) || 0),
    canEdit: Boolean(extra.canEdit),
    createdAt: ev.created_at || null,
    updatedAt: ev.updated_at || null,
  };
}

/** Sort for a list scope: live first, then by occurrence start; past newest first. */
function sortForScope(list, scope) {
  const startOf = (e) => toMs(e.occurrence?.start || e.startsAt);
  if (scope === "past") return [...list].sort((a, b) => toMs(b.startsAt) - toMs(a.startsAt));
  return [...list].sort((a, b) => (a.status === "live" ? 0 : 1) - (b.status === "live" ? 0 : 1) || startOf(a) - startOf(b));
}

function inScope(pub, scope) {
  if (scope === "past") return pub.status === "ended" || pub.status === "cancelled";
  if (pub.status !== "scheduled" && pub.status !== "live") return false;
  if (scope === "interested") return pub.interested;
  return true;
}

/** Channel-list counter: { live, upcoming } within the next 7 days. */
function badgeOf(list, now = Date.now()) {
  let live = 0;
  let upcoming = 0;
  for (const e of list || []) {
    if (e.status === "live") live += 1;
    else if (e.status === "scheduled" && toMs(e.occurrence?.start) - now <= 7 * DAY) upcoming += 1;
  }
  return { live, upcoming };
}

module.exports = {
  MIN,
  HOUR,
  DAY,
  WEEK,
  LIMITS,
  PRE_MS,
  PRE_LATE_MS,
  START_LATE_MS,
  EXTERNAL_DEFAULT_MS,
  VOICE_MAX_MS,
  VOICE_EMPTY_GRACE_MS,
  EARLY_START_MS,
  IDLE_RECHECK_MS,
  KINDS,
  REPEATS,
  SCOPES,
  REMINDER_KINDS,
  COVER_PRESETS,
  isUuid,
  toMs,
  iso,
  cleanText,
  validTz,
  tzOffsetMs,
  zonedToUtc,
  addWeeksInZone,
  occurrenceAt,
  followingStarts,
  liveState,
  dueReminders,
  nextWakeAt,
  reminderRecipients,
  canCreate,
  canManageAll,
  canEditEvent,
  validateInput,
  personOf,
  publicEvent,
  sortForScope,
  inScope,
  badgeOf,
};
