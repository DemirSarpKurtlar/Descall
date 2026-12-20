"use strict";

/**
 * Doğum günü (owner pick draft B "Kutlama kartı", docs/design/birthday/): pure rules, no I/O.
 * Mirrored on the client by src/lib/birthdays/model.js (same day / date rules).
 *
 *  - The date is users.birth_date (sign-up, lib/ageGate.js). Who sees it is birthday_settings:
 *    visibility 'friends' | 'none' (default 'none' until the first-open question is answered),
 *    show_year (default false). Only accepted friends ever see it; never the age, the year only
 *    with show_year.
 *  - "Today" is the person's day in Europe/Istanbul (Turkey has no DST since 2016, so a fixed
 *    +03:00, like lib/dmStreaks/model.js). A 29 February birthday is on 28 February in other years.
 *  - One morning notice per friend birthday per day, from 09:00 Istanbul until 23:00 (a notice
 *    the server could not send by then is dropped).
 */

const IST_OFFSET_MS = 3 * 3600000;
const DAY_MS = 86400000;
const MORNING_HOUR = 9;
const LAST_NOTICE_HOUR = 23;
const VISIBILITY = Object.freeze(["friends", "none"]);
const MAX_MUTED = 500;
const NOTE_MAX = 200;
/** Gift suggestions: 3, different categories, these first (the draft's banner / ring / card colour). */
const GIFT_COUNT = 3;
const GIFT_CATEGORY_ORDER = Object.freeze(["banner", "avatar_effect", "profile_color", "avatar_frame", "name_effect", "chat_bubble", "profile_aura", "profile_badge"]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(v) {
  return typeof v === "string" && UUID_RE.test(v);
}

function pad(n) {
  return String(n).padStart(2, "0");
}

/** Istanbul calendar day "YYYY-MM-DD" of a time. */
function dayKey(ms = Date.now()) {
  return new Date(Number(ms) + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Istanbul hour (0-23) of a time. */
function istHour(ms = Date.now()) {
  return new Date(Number(ms) + IST_OFFSET_MS).getUTCHours();
}

/** Start of an Istanbul day in ms. */
function dayStartMs(day) {
  return Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`) - IST_OFFSET_MS;
}

function addDays(day, n) {
  return new Date(Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** "YYYY-MM-DD" (or a Date) -> { y, m, d } | null. Only real dates pass. */
function parseBirth(value) {
  if (value == null || value === "") return null;
  const s = value instanceof Date ? (Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10)) : String(value).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1) return null;
  const dim = [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (d > dim) return null;
  return { y, m: mo, d };
}

/** The day this birthday falls on in `year` ("YYYY-MM-DD"); 29 Feb -> 28 Feb outside leap years. */
function dateIn(birth, year) {
  if (!birth) return null;
  let d = birth.d;
  if (birth.m === 2 && d === 29 && !isLeap(year)) d = 28;
  return `${year}-${pad(birth.m)}-${pad(d)}`;
}

function isBirthday(birth, day) {
  if (!birth || !day) return false;
  const y = Number(String(day).slice(0, 4));
  return dateIn(birth, y) === String(day).slice(0, 10);
}

/** Next occurrence on or after `today`: { date, days } (0 = today). */
function nextOccurrence(birth, today) {
  if (!birth || !today) return null;
  const y = Number(String(today).slice(0, 4));
  let date = dateIn(birth, y);
  if (date < String(today).slice(0, 10)) date = dateIn(birth, y + 1);
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${String(today).slice(0, 10)}T00:00:00Z`)) / DAY_MS);
  return { date, days };
}

/** A settings row (or none) -> what the app and the server act on. */
function normalizeSettings(row) {
  const visibility = VISIBILITY.includes(row?.visibility) ? row.visibility : "none";
  const muted = Array.isArray(row?.muted_ids) ? row.muted_ids.map(String).filter(isUuid) : [];
  return {
    visibility,
    showYear: Boolean(row?.show_year),
    asked: Boolean(row?.asked_at),
    mutedIds: [...new Set(muted)].slice(0, MAX_MUTED),
  };
}

function visibleToFriends(settings) {
  return normalizeSettings(settings).visibility === "friends";
}

/** PUT /settings body -> a clean patch, or { error }. */
function cleanSettingsPatch(body) {
  const out = {};
  if (body && "visibility" in body) {
    if (!VISIBILITY.includes(body.visibility)) return { error: "bad_visibility" };
    out.visibility = body.visibility;
  }
  if (body && "showYear" in body) {
    if (typeof body.showYear !== "boolean") return { error: "bad_show_year" };
    out.show_year = body.showYear;
  }
  if (!Object.keys(out).length) return { error: "empty" };
  return { patch: out };
}

/**
 * What a friend may see of `birth` (null when hidden). Never the age; the year only with show_year.
 * { month, day, year?, date (this year's or next occurrence), daysUntil, today }
 */
function friendView(birth, settings, today) {
  const s = normalizeSettings(settings);
  if (!birth || s.visibility !== "friends") return null;
  const next = nextOccurrence(birth, today);
  const out = { month: birth.m, day: birth.d, date: next.date, daysUntil: next.days, today: next.days === 0 };
  if (s.showYear) out.year = birth.y;
  return out;
}

/** What the owner sees of their own date (the settings card and the first-open sheet). */
function ownView(birth, today) {
  if (!birth) return null;
  const next = nextOccurrence(birth, today);
  return { month: birth.m, day: birth.d, year: birth.y, date: next.date, daysUntil: next.days, today: next.days === 0 };
}

/** Next 09:00 Istanbul strictly after `now` (today's when it is still before 09:00). */
function nextMorningMs(now = Date.now(), hour = MORNING_HOUR) {
  const today = dayKey(now);
  const at = dayStartMs(today) + hour * 3600000;
  return at > now ? at : at + DAY_MS;
}

/** Morning notices go out from 09:00 until 23:00 Istanbul. */
function inNoticeWindow(now = Date.now()) {
  const h = istHour(now);
  return h >= MORNING_HOUR && h < LAST_NOTICE_HOUR;
}

/** Every Istanbul day whose birthdays fall on `day` as month-day pairs (28 Feb also lists 29 Feb). */
function monthDaysOn(day) {
  const y = Number(String(day).slice(0, 4));
  const m = Number(String(day).slice(5, 7));
  const d = Number(String(day).slice(8, 10));
  const out = [{ m, d }];
  if (m === 2 && d === 28 && !isLeap(y)) out.push({ m: 2, d: 29 });
  return out;
}

/** A typed message that wishes a happy birthday (any live language). */
const WISH_RE = new RegExp(
  [
    "iyi\\s*ki\\s*do[g\\u011f]d", "do[g\\u011f]um\\s*g[u\\u00fc]n[u\\u00fc]n", "nice\\s*(mutlu\\s*)?y[\\u0131i]llara", "mutlu\\s*y[\\u0131i]llar",
    "happy\\s*(b-?day|birthday)", "hbd\\b",
    "alles\\s*gute\\s*zum\\s*geburtstag", "herzlichen\\s*gl[u\\u00fc]ckwunsch", "happy\\s*geburtstag",
    "feliz\\s*(cumplea[n\\u00f1]os|anivers[a\\u00e1]rio)", "feliz\\s*cumple",
    "joyeux\\s*anniversaire", "bon\\s*anniversaire",
    "parab[e\\u00e9]ns",
    "\\u0441\\s*\\u0434\\u043d[\\u0435\\u0451]\\u043c\\s*\\u0440\\u043e\\u0436\\u0434\\u0435\\u043d\\u0438\\u044f", "\\u0441\\s*\\u0434\\u0440\\b",
  ].join("|"),
  "i"
);
function isWish(text) {
  // Turkish dotted / dotless i fold to "i" first (the regex i flag does not map İ to i).
  const s = String(text || "").slice(0, 2000).replace(/[\u0130I\u0131]/g, "i");
  return s.length >= 3 && WISH_RE.test(s);
}

/**
 * Gift suggestions from the sender's current offer (today's cards first, then the rotation set
 * pieces): sellable now, not owned by the birthday person, 3 different categories, the draft's
 * categories first. offer = [{ item: { id, category, ... }, price, source }].
 */
function pickGifts(offer, recipientOwned, n = GIFT_COUNT) {
  const owned = recipientOwned instanceof Set ? recipientOwned : new Set((recipientOwned || []).map(String));
  const seen = new Set();
  const pool = [];
  for (const o of offer || []) {
    const id = o?.item?.id != null ? String(o.item.id) : "";
    if (!id || seen.has(id) || owned.has(id)) continue;
    if (!Number.isFinite(Number(o.price)) || Number(o.price) < 0) continue;
    seen.add(id);
    pool.push(o);
  }
  const rank = (cat) => {
    const i = GIFT_CATEGORY_ORDER.indexOf(String(cat || ""));
    return i < 0 ? GIFT_CATEGORY_ORDER.length : i;
  };
  const order = pool.map((o, i) => ({ o, i })).sort((a, b) => rank(a.o.item.category) - rank(b.o.item.category) || a.i - b.i);
  const out = [];
  const cats = new Set();
  for (const { o } of order) {
    const cat = String(o.item.category || "");
    if (cats.has(cat)) continue;
    cats.add(cat);
    out.push(o);
    if (out.length >= n) return out;
  }
  // Fewer categories than slots: fill with repeats rather than show fewer gifts.
  for (const { o } of order) {
    if (out.includes(o)) continue;
    out.push(o);
    if (out.length >= n) break;
  }
  return out;
}

/** Incoming celebration rows -> the summary line data (people in order, counts). */
function summarize(rows) {
  const people = [];
  const seen = new Set();
  let gifts = 0;
  let cards = 0;
  for (const r of [...(rows || [])].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
    if (r.kind === "gift") gifts += 1;
    if (r.kind === "card") cards += 1;
    const id = String(r.from_user_id);
    if (!seen.has(id)) {
      seen.add(id);
      people.push(id);
    }
  }
  return { count: people.length, people, gifts, cards };
}

function cleanNote(text) {
  const s = String(text || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, NOTE_MAX) : null;
}

module.exports = {
  IST_OFFSET_MS,
  DAY_MS,
  MORNING_HOUR,
  LAST_NOTICE_HOUR,
  VISIBILITY,
  MAX_MUTED,
  GIFT_COUNT,
  GIFT_CATEGORY_ORDER,
  isUuid,
  dayKey,
  istHour,
  dayStartMs,
  addDays,
  isLeap,
  parseBirth,
  dateIn,
  isBirthday,
  nextOccurrence,
  normalizeSettings,
  visibleToFriends,
  cleanSettingsPatch,
  friendView,
  ownView,
  nextMorningMs,
  inNoticeWindow,
  monthDaysOn,
  isWish,
  pickGifts,
  summarize,
  cleanNote,
};
