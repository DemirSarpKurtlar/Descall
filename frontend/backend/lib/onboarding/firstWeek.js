"use strict";

/**
 * "İlk gün planı ve ekibini kur" (first-week draft A, Dec 2026): pure rules, no database.
 *
 * Funnel (docs/design/first-week/README.md): new members arrive as pairs, and a pair that
 * grows to three keeps twice as many people after day 8. So the plan's main step asks the
 * new member to bring a third person into the pair ("ekip"):
 *
 *  - pair:       the first-week friend. The friend who invited you, else your first accepted
 *                friend (pickPair).
 *  - team:       you, the pair and everyone who is a friend of both (teamOf), at most 4.
 *  - team link:  descall.com/d/<handle>-<code>. Whoever signs up through it becomes friends
 *                with you (the personal invite) AND with the pair (routes/onboarding.js
 *                /team/attach). Opens are anonymous and counted once per visitor per day.
 *  - team step:  pays only when a third person is real: sent a real message of their own,
 *                is not a flagged sign-up, and does not share a device or network with you
 *                (teamRewardable), the same signals the invite rewards use.
 *  - voice plan: tonight at 20:00, 21:00 or 22:00 (Europe/Istanbul). Both get a reminder
 *                15 minutes before (push where they have one, in-app otherwise). The voice
 *                step itself pays on a real voice minute, never on picking a time.
 *  - reach:      the fifth step. Desktop web shows "Windows uygulamasını indir"; the apps and
 *                phones never show a Windows download. Done when the account has a desktop
 *                app session or a push subscription (the server can reach it again).
 *  - tanıdıklar: friends of the pair you are not connected to, people who share a server with
 *                you; never someone who blocked you or you blocked, who turned friend requests
 *                off, hid their profile, or is banned / deleted. Counts only: names and
 *                avatars anyone could already see, mutual server count, and a server name only
 *                when you are a member of it too.
 *
 * Tests: lib/onboarding/firstWeek.selftest.cjs.
 */

const model = require("./model");

const PLAN_HOURS = Object.freeze([20, 21, 22]);
const REMIND_BEFORE_MS = 15 * 60_000;
/** A plan stays "tonight" until this long after its start (then it is old). */
const PLAN_GRACE_MS = 90 * 60_000;
const TEAM_MAX = 4;
const FOF_MAX = 3;
const SIGNING_UP_MS = 10 * 60_000;
/** The pair counts as "on the Başla page" while its dashboard polled this recently. */
const ON_START_MS = 2.5 * 60_000;
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const CODE_LEN = 4;
const CODE_RE = /^[a-z2-9]{4,8}$/;

function str(v) {
  return v == null ? "" : String(v);
}

/** Lowercase handle for a link: letters, digits, dot and underscore, at most 24. */
function handleOf(username) {
  return str(username)
    .toLowerCase()
    .replace(/[^a-z0-9._]/g, "")
    .slice(0, 24);
}

/** A random code from `rand()` (0..1), e.g. "k7m2". */
function makeCode(rand = Math.random, len = CODE_LEN) {
  let out = "";
  for (let i = 0; i < len; i += 1) out += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length) % CODE_ALPHABET.length];
  return out;
}

function slugFor(username, code) {
  const h = handleOf(username);
  return h ? `${h}-${code}` : code;
}

/** "deniz-k7m2" -> { handle: "deniz", code: "k7m2" }; null when it is not a team link. */
function parseSlug(slug) {
  const s = str(slug).trim().toLowerCase();
  if (!s || s.length > 40) return null;
  const i = s.lastIndexOf("-");
  const code = i >= 0 ? s.slice(i + 1) : s;
  const handle = i >= 0 ? s.slice(0, i) : "";
  if (!CODE_RE.test(code)) return null;
  if (handle && !/^[a-z0-9._-]{1,24}$/.test(handle)) return null;
  return { handle, code };
}

function cleanCode(code) {
  const c = str(code).trim().toLowerCase();
  return CODE_RE.test(c) ? c : null;
}

function teamUrl(username, code, origin = "https://descall.com") {
  return `${str(origin).replace(/\/$/, "")}/d/${slugFor(username, code)}`;
}

/**
 * The first-week friend. `friends` = [{ id, since }] accepted friendships of the account.
 * The one who invited you wins while you are friends, else the oldest friendship.
 */
function pickPair(friends, { inviterId = null } = {}) {
  const list = (friends || []).filter((f) => f && f.id);
  if (!list.length) return null;
  if (inviterId) {
    const inv = list.find((f) => String(f.id) === String(inviterId));
    if (inv) return String(inv.id);
  }
  const sorted = [...list].sort((a, b) => (Date.parse(a.since || 0) || 0) - (Date.parse(b.since || 0) || 0) || String(a.id).localeCompare(String(b.id)));
  return String(sorted[0].id);
}

/**
 * The team: you, the pair, then friends of both (oldest friendship with you first).
 * @param {{ meId, pairId, myFriends: {id, since}[], pairFriendIds: Iterable<string> }} p
 */
function teamOf({ meId, pairId, myFriends = [], pairFriendIds = [] }) {
  if (!meId) return [];
  if (!pairId) return [String(meId)];
  const theirs = new Set([...pairFriendIds].map(String));
  const third = myFriends
    .filter((f) => f && f.id && String(f.id) !== String(pairId) && String(f.id) !== String(meId) && theirs.has(String(f.id)))
    .sort((a, b) => (Date.parse(a.since || 0) || 0) - (Date.parse(b.since || 0) || 0))
    .map((f) => String(f.id));
  return [String(meId), String(pairId), ...third].slice(0, TEAM_MAX);
}

/** Do two accounts share a device or a public address (stored sessions)? */
function sharesSignal(aSessions, bSessions) {
  const pick = (list, key) =>
    new Set(
      (Array.isArray(list) ? list : [])
        .map((s) => str(s && s[key]))
        .filter((v) => v && v !== "unknown" && !/^(127\.|10\.|192\.168\.|::1$)/.test(v))
    );
  const aDev = pick(aSessions, "deviceHash");
  const aIp = pick(aSessions, "ip");
  for (const v of pick(bSessions, "deviceHash")) if (aDev.has(v)) return true;
  for (const v of pick(bSessions, "ip")) if (aIp.has(v)) return true;
  return false;
}

/**
 * May a third team member pay the team step? Real activity (their own real message), not a
 * flagged / banned / deleted account, no shared device or network with you or the pair.
 */
function teamRewardable(third, { me = null, pair = null } = {}) {
  if (!third || third.is_banned || third.deleted_at || third.suspicious_signup) return false;
  if (!third.first_message_at) return false;
  if (me && sharesSignal(me.active_sessions, third.active_sessions)) return false;
  if (pair && sharesSignal(pair.active_sessions, third.active_sessions)) return false;
  return true;
}

/** A session of the Windows app (Electron or the Tauri shell). */
function isDesktopAppSession(s) {
  if (!s) return false;
  if (s.device === "Descall Desktop") return true;
  return /Descall-Electron|Electron\/|Descall-Desktop|Tauri/i.test(str(s.userAgent));
}

/** The fifth step: the server can reach the account again (desktop app or a push subscription). */
function reachDone({ sessions = [], hasPush = false } = {}) {
  return Boolean(hasPush) || (Array.isArray(sessions) && sessions.some(isDesktopAppSession));
}

/** "YYYY-MM-DD" + hour in Europe/Istanbul -> ms. Istanbul is UTC+3 all year. */
function istanbulAt(day, hour) {
  return Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00+03:00`);
}

/**
 * The start of "tonight at `hour`": today in Istanbul, or tomorrow once that hour is more
 * than the grace past. Returns { at: ms, tomorrow: bool }.
 */
function planStart(hour, now = Date.now()) {
  const h = Number(hour);
  if (!PLAN_HOURS.includes(h)) return null;
  const today = model.localDay(now);
  let at = istanbulAt(today, h);
  if (now > at + PLAN_GRACE_MS) at = istanbulAt(model.localDay(now + model.DAY_MS), h);
  return { at, tomorrow: model.localDay(at) !== today };
}

function remindAt(startMs) {
  return startMs - REMIND_BEFORE_MS;
}

/** A plan row is still worth showing (not older than its grace). */
function planLive(plan, now = Date.now()) {
  const at = Date.parse(plan?.starts_at || "");
  return Number.isFinite(at) && now <= at + PLAN_GRACE_MS && !plan.cancelled_at;
}

/** "a:b" with the smaller id first: one plan per pair. */
function pairKey(a, b) {
  const x = str(a);
  const y = str(b);
  return x < y ? `${x}:${y}` : `${y}:${x}`;
}

/** Who gets a reminder now: [{ userId, otherId }] for a due, unsent plan. */
function dueReminders(plan, now = Date.now()) {
  if (!plan || plan.cancelled_at || plan.reminded_at) return [];
  const at = Date.parse(plan.starts_at || "");
  if (!Number.isFinite(at)) return [];
  if (now < remindAt(at) || now > at + 10 * 60_000) return [];
  const out = [];
  if (plan.remind_a !== false) out.push({ userId: str(plan.user_a), otherId: str(plan.user_b) });
  if (plan.remind_b !== false) out.push({ userId: str(plan.user_b), otherId: str(plan.user_a) });
  return out;
}

/** The share-card line: { opens, signingUp }. */
function linkLive({ opens = 0, startedAt = null, lastJoinAt = null, now = Date.now() } = {}) {
  const s = Date.parse(startedAt || "");
  const j = Date.parse(lastJoinAt || "");
  const signingUp = Number.isFinite(s) && now - s < SIGNING_UP_MS && !(Number.isFinite(j) && j >= s);
  return { opens: Math.max(0, Number(opens) || 0), signingUp };
}

/**
 * May `u` be suggested to a stranger at all? Not banned / deleted, accepts friend requests,
 * profile not hidden from strangers.
 */
function suggestable(u) {
  if (!u || u.is_banned || u.deleted_at) return false;
  if (u.allow_friend_requests === false) return false;
  if (u.profile_visible_to && u.profile_visible_to !== "everyone") return false;
  return true;
}

/**
 * "<pair>'ın tanıdıkları". Candidates are friends of the pair and people sharing a server
 * with you; `exclude` = you, the pair, your friends and pending requests either way;
 * `blocked` = blocks either way. Sorted: friend of the pair, then mutual servers, then online.
 * @param {{ id, viaPair: boolean, mutualServers: number, server?: string|null, online?: boolean }[]} candidates
 */
function rankTanidiklar(candidates, { exclude = [], blocked = [], users = new Map(), n = FOF_MAX } = {}) {
  const skip = new Set([...exclude, ...blocked].map(str));
  const seen = new Set();
  const out = [];
  for (const c of candidates || []) {
    const id = str(c?.id);
    if (!id || skip.has(id) || seen.has(id)) continue;
    if (!suggestable(users.get(id))) continue;
    if (!c.viaPair && !(c.mutualServers > 0)) continue;
    seen.add(id);
    out.push({ ...c, id });
  }
  out.sort(
    (a, b) =>
      Number(Boolean(b.viaPair)) - Number(Boolean(a.viaPair)) ||
      (b.mutualServers || 0) - (a.mutualServers || 0) ||
      Number(Boolean(b.online)) - Number(Boolean(a.online)) ||
      a.id.localeCompare(b.id)
  );
  return out.slice(0, n);
}

/**
 * The plan facts from what the server read.
 * @returns {{ friend, first_message, team, voice, reach }}
 */
function planFacts({ friends = [], firstHelloAt = null, team = [], voice = false, reach = false } = {}) {
  return {
    friend: friends.length > 0,
    first_message: Boolean(firstHelloAt),
    team: team.length >= 3,
    voice: Boolean(voice),
    reach: Boolean(reach),
  };
}

/**
 * May a done step pay now? (Done and paid are not the same: a friend made by the invite
 * itself pays once you also wrote your first message; the team pays for a real third.)
 */
function payable(step, { facts = {}, onlyAutoFriends = false, thirdRewardable = false } = {}) {
  if (!facts[step]) return false;
  if (step === "friend") return !onlyAutoFriends || Boolean(facts.first_message);
  if (step === "team") return Boolean(thirdRewardable);
  return true;
}

module.exports = {
  PLAN_HOURS,
  REMIND_BEFORE_MS,
  PLAN_GRACE_MS,
  TEAM_MAX,
  FOF_MAX,
  SIGNING_UP_MS,
  ON_START_MS,
  CODE_ALPHABET,
  handleOf,
  makeCode,
  slugFor,
  parseSlug,
  cleanCode,
  teamUrl,
  pickPair,
  teamOf,
  sharesSignal,
  teamRewardable,
  isDesktopAppSession,
  reachDone,
  planStart,
  remindAt,
  planLive,
  pairKey,
  dueReminders,
  linkLive,
  suggestable,
  rankTanidiklar,
  planFacts,
  payable,
};
