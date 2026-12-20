"use strict";

/**
 * Descall Yılın (draft A "Gece Işıkları", docs/design/descall-year/): pure rules, no I/O
 * (tested by model.selftest.cjs).
 *
 *   period / availability    1 Jan - 14 Dec 2026 Istanbul, computed from 15 Dec, shown to 31 Jan
 *   buildRecap(facts)        the raw SQL facts (year_recap_facts) -> the stored recap (numbers only)
 *   slidesFor(recap)         which of the 12 slides this person gets (a zero or unknown number skips
 *                            its slide; intro, persona and summary always stay)
 *   notifyAtFor(recap, now)  "Descall Yılın hazır" at the person's own busiest hour
 *   ownerView(...)           what GET /api/year answers: numbers + live names (friends filtered)
 *   aboutView(...)           the one line a friend may see about themselves in a shared recap
 *
 * Nothing here ever holds message text: the facts are counts, times, ids and emoji.
 */

const { personaFor } = require("./persona");

const YEAR = 2026;
const IST_OFFSET_MS = 3 * 3600_000; // Europe/Istanbul, no DST
const PERIOD = Object.freeze({ fromDay: "2026-01-01", toDay: "2026-12-14", from: "2025-12-31T21:00:00.000Z", to: "2026-12-14T21:00:00.000Z" });
// The batch may start computing once the period is over (15 Dec 00:00 Istanbul).
const COMPUTE_FROM_MS = Date.parse(PERIOD.to);
// Notices go out from 15 Dec 20:00 Istanbul, the card and ring stay until the end of 31 Jan.
const NOTIFY_FROM_MS = Date.parse("2026-12-15T17:00:00.000Z");
const SHOW_UNTIL_MS = Date.parse("2027-01-31T21:00:00.000Z");
const MIN_ACTIVE_DAYS = 10;
const TOP_FRIENDS = 3;
const KEEP_FRIENDS = 8; // stored, so a friend who drops out (unfriended, deleted) can be replaced
const STREAK_MILESTONES = Object.freeze([3, 7, 14, 30, 50, 100, 200, 300, 500, 1000]);

// Slide order and durations of the draft (ms).
const SLIDES = Object.freeze([
  ["intro", 5200], ["first", 5200], ["voice", 5600], ["messages", 5600], ["friends", 6200], ["streak", 5800],
  ["hour", 5800], ["reaction", 5400], ["servers", 5600], ["more", 6000], ["persona", 6400], ["summary", 7000],
]);
const SLIDE_MS = Object.freeze(Object.fromEntries(SLIDES));

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BADGE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

const isUuid = (v) => typeof v === "string" && UUID_RE.test(v);
const int = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const arr = (v, n) => Array.from({ length: n }, (_, i) => int(Array.isArray(v) ? v[i] : 0));
const day = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.slice(0, 10)) ? v.slice(0, 10) : null);

/** A reaction the recap may show: a real (unicode) emoji, never a server emoji / sticker token. */
function isPlainEmoji(e) {
  const s = String(e || "");
  if (!s || s.length > 16) return false;
  if (/[<>:]/.test(s) || /[A-Za-z0-9]/.test(s)) return false;
  return /\p{Extended_Pictographic}/u.test(s);
}

function isAvailable(now = Date.now()) {
  return now >= COMPUTE_FROM_MS && now < SHOW_UNTIL_MS;
}

function istHourOf(ms) {
  return new Date(ms + IST_OFFSET_MS).getUTCHours();
}

/** Index of the largest value (first one on ties); -1 when everything is 0. */
function argMax(list) {
  let best = -1;
  let v = 0;
  list.forEach((x, i) => {
    if (x > v) {
      v = x;
      best = i;
    }
  });
  return best;
}

/**
 * The raw facts -> the stored recap. Activity per hour / weekday = messages + voice minutes.
 * Friends = accepted friends only (the SQL joins friendships), ranked by shared voice seconds,
 * then DM messages.
 */
function buildRecap(facts) {
  const f = facts && typeof facts === "object" ? facts : {};
  const msg = f.msg || {};
  const voice = f.voice || {};
  const voiceSec = int(voice.seconds);
  const minutes = Math.floor(voiceSec / 60);
  const msgHours = arr(msg.hours, 24);
  const voiceHours = arr(voice.hours, 24).map((s) => Math.round(s / 60));
  const hours = msgHours.map((n, i) => n + voiceHours[i]);
  const week = arr(msg.week, 7).map((n, i) => n + Math.round(arr(voice.week, 7)[i] / 60));
  const peakHour = argMax(hours);
  const peakDay = argMax(week); // 0 = Monday
  const nightTotal = hours.reduce((s, v) => s + v, 0);
  const night = hours.reduce((s, v, i) => s + (i >= 22 || i < 4 ? v : 0), 0);

  const first = msg.first && typeof msg.first === "object" && typeof msg.first.at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(msg.first.at)
    ? {
        at: msg.first.at,
        kind: ["dm", "group", "server"].includes(msg.first.kind) ? msg.first.kind : "dm",
        peer: isUuid(msg.first.peer) ? msg.first.peer.toLowerCase() : null,
        group: isUuid(msg.first.group) ? msg.first.group.toLowerCase() : null,
      }
    : null;

  const friends = (Array.isArray(f.peers) ? f.peers : [])
    .filter((p) => isUuid(p?.id))
    .map((p) => ({
      id: p.id.toLowerCase(),
      minutes: Math.floor((int(p.dmCalls) + int(p.group)) / 60),
      dm: int(p.dm),
      longestMin: Math.floor(int(p.longest) / 60),
    }))
    .filter((p) => p.minutes > 0 || p.dm > 0)
    .sort((a, b) => b.minutes - a.minutes || b.dm - a.dm || (a.id < b.id ? -1 : 1))
    .slice(0, KEEP_FRIENDS);

  const st = f.streak || null;
  let streak = null;
  if (st && int(st.best) >= 3 && isUuid(st.with)) {
    const pair = st.pair || {};
    let from = null;
    let to = null;
    if (int(pair.count) === int(st.best) && day(pair.startedOn) && day(pair.lastDay)) {
      from = day(pair.startedOn);
      to = day(pair.lastDay);
    } else if (day(pair.brokenStartedOn) && day(pair.brokenLastDay)) {
      const len = Math.round((Date.parse(pair.brokenLastDay) - Date.parse(pair.brokenStartedOn)) / 86400000) + 1;
      if (len === int(st.best)) {
        from = day(pair.brokenStartedOn);
        to = day(pair.brokenLastDay);
      }
    }
    streak = { days: int(st.best), with: st.with.toLowerCase(), from, to };
  }

  const reactions = (Array.isArray(f.reactions) ? f.reactions : [])
    .filter((r) => isPlainEmoji(r?.e) && int(r?.n) > 0)
    .slice(0, 3)
    .map((r) => ({ e: String(r.e), n: int(r.n) }));

  const sv = f.servers || {};
  const servers = {
    joined: int(sv.joined),
    ids: (Array.isArray(sv.ids) ? sv.ids : []).filter(isUuid).map((s) => s.toLowerCase()).slice(0, 9),
    topId: isUuid(sv.top?.id) ? sv.top.id.toLowerCase() : null,
    topHours: Math.floor(int(sv.top?.seconds) / 3600),
  };

  const sto = f.stories || {};
  const stories = {
    count: Math.max(int(sto.counted), int(sto.live)),
    bestViews: int(sto.bestViews),
    bestDay: day(sto.bestAt),
  };

  return {
    v: 1,
    year: YEAR,
    activeDays: int(f.activeDays),
    voice: { minutes, months: arr(voice.months, 12).map((s) => Math.floor(s / 60)), longestMin: Math.floor(int(voice.longest) / 60) },
    msg: { total: int(msg.total), months: arr(msg.months, 12), busyDay: day(msg.busy?.day), busyCount: int(msg.busy?.n) },
    first,
    hours,
    week,
    peakHour,
    peakDay,
    nightPct: nightTotal ? Math.round((night / nightTotal) * 100) : 0,
    friends,
    streak,
    reactions,
    servers,
    badges: (Array.isArray(f.badges) ? f.badges : []).filter((b) => typeof b === "string" && BADGE_ID_RE.test(b)).slice(0, 12),
    coins: int(f.coins),
    stories,
  };
}

/** Keys of the slides this recap shows, in order. */
function slidesFor(recap, { friendsShown = null } = {}) {
  const r = recap || {};
  const out = [];
  for (const [key] of SLIDES) {
    let on = true;
    if (key === "first") on = Boolean(r.first);
    if (key === "voice") on = int(r.voice?.minutes) > 0;
    if (key === "messages") on = int(r.msg?.total) > 0;
    if (key === "friends") on = (friendsShown ?? (r.friends || []).length) > 0;
    if (key === "streak") on = int(r.streak?.days) >= 3;
    if (key === "hour") on = r.peakHour >= 0 && (r.hours || []).some((v) => v > 0);
    if (key === "reaction") on = (r.reactions || []).length > 0;
    if (key === "servers") on = int(r.servers?.joined) > 0;
    if (key === "more") on = (r.badges || []).length > 0 || int(r.coins) > 0 || int(r.stories?.count) > 0;
    if (on) out.push(key);
  }
  return out;
}

function durationMs(slides) {
  return slides.reduce((s, k) => s + (SLIDE_MS[k] || 0), 0);
}

/**
 * When the "hazır" notice goes out: the person's busiest hour clamped to 10..22 Istanbul, at
 * :40 of the hour before (busiest 23:00 -> 21:40, the draft's example), never before
 * 15 Dec 20:00, the first such moment from `now` on. Null when the recap is no longer shown.
 */
function notifyAtFor(recap, now = Date.now()) {
  const peak = Number.isInteger(recap?.peakHour) && recap.peakHour >= 0 ? recap.peakHour : 20;
  const hour = Math.max(10, Math.min(22, peak));
  const from = Math.max(now, NOTIFY_FROM_MS);
  const local = new Date(from + IST_OFFSET_MS);
  let at = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour - 1, 40) - IST_OFFSET_MS;
  if (at < from) at += 86400000;
  return at < SHOW_UNTIL_MS ? at : null;
}

/** Next milestone above a streak, and how many days it was away. */
function nextMilestone(days) {
  const d = int(days);
  const m = STREAK_MILESTONES.find((x) => x > d);
  return m ? { at: m, left: m - d } : null;
}

/** May `viewer` appear by name in someone's recap (live check)? */
function personVisible(u, { isFriend, blocked }) {
  return Boolean(u && !u.deleted_at && !u.is_banned && isFriend && !blocked);
}

function publicPerson(u, { hidden = false } = {}) {
  if (!u || hidden) return { id: null, name: null, username: null, avatarUrl: null, hidden: true };
  const avatar = typeof u.avatar_url === "string" && /^https:\/\//i.test(u.avatar_url) ? u.avatar_url : null;
  return { id: String(u.id), name: String(u.display_name || u.username || "").slice(0, 64), username: String(u.username || "").slice(0, 40), avatarUrl: avatar, hidden: false };
}

/**
 * GET /api/year for the owner. `ctx`:
 *   me          the owner row (display_name, username)
 *   people      Map(id -> users row) of the recap's friends / first DM / streak friend
 *   friendIds   Set of the owner's accepted friends right now
 *   blocked     Set of ids blocked either way
 *   hiddenIds   Set of friends who chose "Arkadaşlarımın Yılın'ında görünme"
 *   servers     Map(id -> { id, name }) of servers the owner is still in
 *   groups      Map(id -> { id, name }) of groups the owner is still in
 */
function ownerView(row, ctx = {}, now = Date.now()) {
  const r = row?.data || {};
  const people = ctx.people || new Map();
  const friendIds = ctx.friendIds || new Set();
  const blocked = ctx.blocked || new Set();
  const hiddenIds = ctx.hiddenIds || new Set();
  const servers = ctx.servers || new Map();
  const groups = ctx.groups || new Map();
  const who = (id) => {
    if (!id) return null;
    const u = people.get(String(id));
    const ok = personVisible(u, { isFriend: friendIds.has(String(id)), blocked: blocked.has(String(id)) });
    if (!ok) return null;
    return publicPerson(u, { hidden: hiddenIds.has(String(id)) });
  };

  const friends = [];
  for (const fr of r.friends || []) {
    const p = who(fr.id);
    if (!p) continue;
    friends.push({ ...p, minutes: int(fr.minutes), dm: int(fr.dm), longestMin: int(fr.longestMin) });
    if (friends.length >= TOP_FRIENDS) break;
  }

  let first = null;
  if (r.first) {
    const to = r.first.kind === "dm" ? who(r.first.peer) : null;
    const g = r.first.kind === "group" && r.first.group ? groups.get(String(r.first.group)) : null;
    first = { at: r.first.at, kind: r.first.kind, to, groupName: g ? String(g.name || "").slice(0, 80) || null : null };
  }

  let streak = null;
  if (r.streak && int(r.streak.days) >= 3) {
    streak = { days: int(r.streak.days), with: who(r.streak.with), from: r.streak.from || null, to: r.streak.to || null, next: nextMilestone(r.streak.days) };
  }

  const srv = r.servers || {};
  const tiles = (srv.ids || []).map((id) => servers.get(String(id))).filter(Boolean).map((s) => ({ letter: firstLetter(s.name), hue: hueOf(s.id) }));
  const top = srv.topId && servers.get(String(srv.topId)) && int(srv.topHours) >= 1
    ? { name: String(servers.get(String(srv.topId)).name || "").slice(0, 80), letter: firstLetter(servers.get(String(srv.topId)).name), hue: hueOf(srv.topId), hours: int(srv.topHours) }
    : null;

  const recap = { ...r, friends: undefined, first: undefined, streak: undefined, servers: undefined };
  const slides = slidesFor({ ...r, streak, first }, { friendsShown: friends.length });
  const me = ctx.me || {};
  return {
    year: YEAR,
    period: { from: PERIOD.fromDay, to: PERIOD.toDay },
    until: new Date(SHOW_UNTIL_MS).toISOString(),
    name: String(me.display_name || me.username || "").slice(0, 64),
    username: String(me.username || "").slice(0, 40),
    slides,
    durationMs: durationMs(slides),
    recap: {
      activeDays: int(recap.activeDays),
      voice: recap.voice || { minutes: 0, months: [], longestMin: 0 },
      msg: recap.msg || { total: 0, months: [], busyDay: null, busyCount: 0 },
      hours: recap.hours || [],
      week: recap.week || [],
      peakHour: Number.isInteger(recap.peakHour) ? recap.peakHour : -1,
      peakDay: Number.isInteger(recap.peakDay) ? recap.peakDay : -1,
      nightPct: int(recap.nightPct),
      reactions: recap.reactions || [],
      badges: recap.badges || [],
      coins: int(recap.coins),
      stories: recap.stories || { count: 0, bestViews: 0, bestDay: null },
      ranks: recap.ranks || null,
    },
    friends,
    first,
    streak,
    servers: { joined: int(srv.joined), tiles, top },
    persona: personaFor({ ...r, streak }),
    seen: Boolean(row?.seen_at),
    dismissed: Boolean(row?.dismissed_at),
    shared: Boolean(row?.shared_at),
    notified: Boolean(row?.notified_at),
    available: now < SHOW_UNTIL_MS,
  };
}

/**
 * The one line a friend may see about themselves in a shared recap: their place in the owner's
 * top 3 and the minutes / messages the two of them had. Null unless the viewer is on that list
 * (live friends only, hidden ones keep their place but the owner never sees them by name).
 */
function aboutView(row, viewerId, ctx = {}) {
  const r = row?.data || {};
  const friendIds = ctx.friendIds || new Set();
  const blocked = ctx.blocked || new Set();
  const people = ctx.people || new Map();
  let rank = 0;
  for (const fr of r.friends || []) {
    const ok = personVisible(people.get(String(fr.id)), { isFriend: friendIds.has(String(fr.id)), blocked: blocked.has(String(fr.id)) });
    if (!ok) continue;
    rank += 1;
    if (String(fr.id) === String(viewerId)) return { rank, minutes: int(fr.minutes), dm: int(fr.dm) };
    if (rank >= TOP_FRIENDS) break;
  }
  return null;
}

function firstLetter(name) {
  const m = String(name || "").trim().match(/[\p{L}\p{N}]/u);
  return m ? m[0].toLocaleUpperCase("tr-TR") : "?";
}

function hueOf(id) {
  let h = 0;
  for (const ch of String(id || "")) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/** Fixed-window limiter (per key). */
function createLimiter({ windowMs, max, maxKeys = 50000 }) {
  const hits = new Map();
  return {
    take(key, now = Date.now()) {
      const k = String(key);
      let e = hits.get(k);
      if (!e || now - e.at >= windowMs) {
        if (hits.size >= maxKeys) hits.clear();
        e = { at: now, n: 0 };
        hits.set(k, e);
      }
      e.n += 1;
      return e.n <= max;
    },
  };
}

module.exports = {
  YEAR,
  PERIOD,
  COMPUTE_FROM_MS,
  NOTIFY_FROM_MS,
  SHOW_UNTIL_MS,
  MIN_ACTIVE_DAYS,
  TOP_FRIENDS,
  SLIDES,
  SLIDE_MS,
  STREAK_MILESTONES,
  isUuid,
  isPlainEmoji,
  isAvailable,
  istHourOf,
  buildRecap,
  slidesFor,
  durationMs,
  notifyAtFor,
  nextMilestone,
  ownerView,
  aboutView,
  firstLetter,
  hueOf,
  createLimiter,
};
