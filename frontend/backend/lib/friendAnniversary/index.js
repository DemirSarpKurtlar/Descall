"use strict";

/**
 * Arkadaşlık yıl dönümü data (draft A "Sohbet içi anı kartı"). Every number is counted on the
 * server from real tables over the friendship's life (since friendships.created_at), never taken
 * from a client, and only ever answered to one of the two friends:
 *   messages       DM rows both ways (deleted messages are hard deleted, so never counted)
 *   voiceSeconds   answered DM calls between them (dm_calls.duration_seconds, 12 h cap per row)
 *   longestStreak  shared_streaks best / count of the pair
 *   sharedServers  servers both are members of (temporary seats do not count)
 * Counts are cached per pair (30 min); the first message is read fresh each time, so a deleted
 * or edited first message is never shown stale. Settings live in friend_anniversary_settings
 * (supabase/migrations/20261219j_friend_anniversary.sql); before it the defaults apply, the
 * settings read ready:false and saving answers 503 not_ready.
 */

const M = require("./model");

const STATS_TTL_MS = 30 * 60000;
const TODAY_TTL_MS = 5 * 60000;
const DETAIL_TTL_MS = 60000;
const MISSING_RETRY_MS = 10 * 60000;
const MAX_CALL_ROWS = 5000;

function defaults() {
  return {
    db: () => require("../../db/supabase"),
    now: () => Date.now(),
    isBlocked: (a, b) => require("../blocking").isBlockedEitherWay(a, b),
    log: console,
  };
}

let D = defaults();
let settingsMissingAt = 0;
const statsCache = new Map(); // `${a}|${b}|${since}` -> { at, stats }
const todayCache = new Map(); // `${me}|${day}` -> { at, items }
const detailCache = new Map(); // `${me}|${peer}|${day}` -> { at, out }

function configure(over = {}) {
  D = { ...defaults(), ...over };
  reset();
}

function reset() {
  settingsMissingAt = 0;
  statsCache.clear();
  todayCache.clear();
  detailCache.clear();
}

function isMissing(error, table) {
  if (!error) return false;
  const code = String(error.code || "");
  const text = `${error.message || ""} ${error.details || ""}`;
  return (code === "42P01" || code === "PGRST205" || /relation|schema cache/i.test(text)) && (!table || text.includes(table));
}

function settingsReady(now = D.now()) {
  return !settingsMissingAt || now - settingsMissingAt > MISSING_RETRY_MS;
}

function trim(map, max = 5000) {
  while (map.size > max) map.delete(map.keys().next().value);
}

function cached(map, key, ttl, now) {
  const hit = map.get(key);
  if (hit && now - hit.at < ttl) return hit;
  if (hit) map.delete(key);
  return null;
}

function err(status, code) {
  const e = new Error(code);
  e.status = status;
  e.code = code;
  return e;
}

/** ISO start of the accepted friendship of a and b, or null. */
async function friendshipStart(a, b) {
  if (!M.UUID.test(String(a)) || !M.UUID.test(String(b)) || String(a) === String(b)) return null;
  const { data, error } = await D.db()
    .from("friendships")
    .select("user_id, friend_id, created_at, status")
    .or(`and(user_id.eq.${a},friend_id.eq.${b}),and(user_id.eq.${b},friend_id.eq.${a})`)
    .eq("status", "accepted");
  if (error) throw err(500, "failed");
  let start = null;
  for (const r of data || []) {
    if (r?.created_at && (!start || r.created_at < start)) start = r.created_at;
  }
  return start;
}

/** [{ peerId, createdAt }] of `me`'s accepted friendships. */
async function friendsWithStart(me) {
  if (!M.UUID.test(String(me))) return [];
  const { data, error } = await D.db()
    .from("friendships")
    .select("user_id, friend_id, created_at")
    .or(`user_id.eq.${me},friend_id.eq.${me}`)
    .eq("status", "accepted")
    .limit(5000);
  if (error) throw err(500, "failed");
  const out = new Map();
  for (const r of data || []) {
    const peer = String(r.user_id) === String(me) ? String(r.friend_id) : String(r.user_id);
    if (!peer || peer === String(me) || !r.created_at) continue;
    const prev = out.get(peer);
    if (!prev || r.created_at < prev) out.set(peer, r.created_at);
  }
  return [...out].map(([peerId, createdAt]) => ({ peerId, createdAt }));
}

/** Map userId -> settings (defaults for anyone without a row or before the migration). */
async function settingsOf(ids) {
  const list = [...new Set((ids || []).map(String).filter((id) => M.UUID.test(id)))];
  const out = new Map(list.map((id) => [id, M.normalizeSettings(null)]));
  if (!list.length || !settingsReady()) return out;
  const { data, error } = await D.db()
    .from("friend_anniversary_settings")
    .select("user_id, cards, which, notify, show_stats, show_first, profile_line")
    .in("user_id", list);
  if (error) {
    if (isMissing(error, "friend_anniversary_settings")) settingsMissingAt = D.now();
    return out;
  }
  settingsMissingAt = 0;
  for (const r of data || []) out.set(String(r.user_id), M.normalizeSettings(r));
  return out;
}

async function getSettings(me) {
  const map = await settingsOf([me]);
  return { ready: settingsReady(), ...(map.get(String(me)) || M.normalizeSettings(null)) };
}

async function saveSettings(me, body) {
  const v = M.settingsPatch(body);
  if (!v.ok) throw err(400, v.error);
  const current = (await settingsOf([me])).get(String(me)) || M.normalizeSettings(null);
  if (!settingsReady()) throw err(503, "not_ready");
  const next = { ...current, ...v.patch };
  const { error } = await D.db()
    .from("friend_anniversary_settings")
    .upsert(M.settingsRow(String(me), next), { onConflict: "user_id" });
  if (error) {
    if (isMissing(error, "friend_anniversary_settings")) {
      settingsMissingAt = D.now();
      throw err(503, "not_ready");
    }
    throw err(500, "failed");
  }
  for (const k of [...todayCache.keys()]) if (k.startsWith(`${me}|`)) todayCache.delete(k);
  for (const k of [...detailCache.keys()]) if (k.startsWith(`${me}|`) || k.includes(`|${me}|`)) detailCache.delete(k);
  return { ready: true, ...next };
}

async function countDm(from, to, since) {
  const { count, error } = await D.db()
    .from("dm_messages")
    .select("id", { count: "exact", head: true })
    .eq("from_user_id", from)
    .eq("to_user_id", to)
    .gte("created_at", since);
  if (error) throw err(500, "failed");
  return Number(count) || 0;
}

async function callRows(caller, callee, since) {
  const { data, error } = await D.db()
    .from("dm_calls")
    .select("duration_seconds")
    .eq("caller_id", caller)
    .eq("callee_id", callee)
    .gte("created_at", since)
    .limit(MAX_CALL_ROWS);
  if (error) return [];
  return data || [];
}

async function streakOf(a, b) {
  const [x, y] = M.pairOf(a, b);
  const { data, error } = await D.db().from("shared_streaks").select("count, best").eq("user_a", x).eq("user_b", y).maybeSingle();
  if (error || !data) return 0;
  return Math.max(Number(data.best) || 0, Number(data.count) || 0);
}

async function sharedServers(a, b) {
  const { data, error } = await D.db().from("server_members").select("server_id, user_id, temporary").in("user_id", [a, b]);
  if (error || !data) return 0;
  const mine = new Set();
  const theirs = new Set();
  for (const r of data) {
    if (r.temporary) continue;
    if (String(r.user_id) === String(a)) mine.add(String(r.server_id));
    else if (String(r.user_id) === String(b)) theirs.add(String(r.server_id));
  }
  let n = 0;
  for (const id of mine) if (theirs.has(id)) n += 1;
  return n;
}

/** The pair's counted stats since the friendship started (cached 30 min). */
async function statsFor(a, b, since) {
  const [x, y] = M.pairOf(a, b);
  const key = `${x}|${y}|${since}`;
  const now = D.now();
  const hit = cached(statsCache, key, STATS_TTL_MS, now);
  if (hit) return hit.stats;
  const [ab, ba, calls1, calls2, streak, servers] = await Promise.all([
    countDm(x, y, since),
    countDm(y, x, since),
    callRows(x, y, since),
    callRows(y, x, since),
    streakOf(x, y),
    sharedServers(x, y),
  ]);
  const stats = M.shapeStats({
    messages: ab + ba,
    voiceSeconds: M.sumCallSeconds([...calls1, ...calls2]),
    longestStreak: streak,
    sharedServers: servers,
  });
  statsCache.set(key, { at: now, stats });
  trim(statsCache);
  return stats;
}

/** The first DM between them since the friendship started (read fresh, never cached). */
async function firstMessage(a, b, since) {
  const cols = "id, from_user_id, to_user_id, content, media_type, media_url, created_at";
  const one = (from, to) =>
    D.db().from("dm_messages").select(cols).eq("from_user_id", from).eq("to_user_id", to).gte("created_at", since).order("created_at", { ascending: true }).limit(1);
  const [r1, r2] = await Promise.all([one(a, b), one(b, a)]);
  if (r1.error || r2.error) return null;
  const rows = [...(r1.data || []), ...(r2.data || [])].filter((r) => r && r.created_at);
  rows.sort((p, q) => (p.created_at < q.created_at ? -1 : p.created_at > q.created_at ? 1 : 0));
  return M.shapeFirst(rows[0] || null);
}

/** Whether `me` already sent today's Kutla token to `peer`. */
async function celebratedBy(me, peer, day, key) {
  const token = M.celebrateToken(key);
  if (!token) return false;
  const { data, error } = await D.db()
    .from("dm_messages")
    .select("id")
    .eq("from_user_id", me)
    .eq("to_user_id", peer)
    .eq("content", token)
    .gte("created_at", new Date(M.dayStartMs(day)).toISOString())
    .limit(1);
  if (error) return false;
  return Boolean(data && data.length);
}

/** Friends of `me` with a milestone today that `me`'s settings let through. */
async function today(me) {
  const now = D.now();
  const day = M.istDay(now);
  const key = `${me}|${day}`;
  const hit = cached(todayCache, key, TODAY_TTL_MS, now);
  if (hit) return { ready: settingsReady(now), day, items: hit.items };
  const [friends, settings] = await Promise.all([friendsWithStart(me), settingsOf([me])]);
  const mine = settings.get(String(me)) || M.normalizeSettings(null);
  const items = [];
  if (mine.cards) {
    for (const f of friends) {
      const ms = M.milestoneOn(M.istDay(f.createdAt), day);
      if (ms && M.whichAllows(mine.which, ms)) items.push({ peerId: f.peerId, key: ms.key, kind: ms.kind, n: ms.n });
    }
  }
  todayCache.set(key, { at: now, items });
  trim(todayCache);
  return { ready: settingsReady(now), day, items };
}

/**
 * What `me` may see about the friendship with `peer`: 404 for anyone who is not a friend
 * (or is blocked either way). `today` is the card when a milestone falls on today.
 */
async function detail(me, peer, { fresh = false } = {}) {
  if (!M.UUID.test(String(peer)) || String(peer) === String(me)) throw err(404, "not_found");
  const now = D.now();
  const day = M.istDay(now);
  const ck = `${me}|${peer}|${day}`;
  if (!fresh) {
    const hit = cached(detailCache, ck, DETAIL_TTL_MS, now);
    if (hit) return hit.out;
  }
  const start = await friendshipStart(me, peer);
  if (!start) throw err(404, "not_found");
  if (await Promise.resolve(D.isBlocked(String(me), String(peer))).catch(() => true)) throw err(404, "not_found");
  const settings = await settingsOf([me, peer]);
  const mine = settings.get(String(me)) || M.normalizeSettings(null);
  const theirs = settings.get(String(peer)) || M.normalizeSettings(null);
  const sinceDay = M.istDay(start);
  const ms = M.milestoneOn(sinceDay, day);
  let card = null;
  if (ms && mine.cards && M.whichAllows(mine.which, ms)) {
    const showStats = mine.stats && theirs.stats;
    const showFirst = mine.firstMessage && theirs.firstMessage;
    const [stats, first, celebrated] = await Promise.all([
      showStats ? statsFor(me, peer, start) : null,
      showFirst ? firstMessage(String(me), String(peer), start) : null,
      celebratedBy(String(me), String(peer), day, ms.key),
    ]);
    card = { key: ms.key, kind: ms.kind, n: ms.n, stats: stats || null, first: first || null, celebrated, statsHidden: !showStats, firstHidden: !showFirst };
  }
  const out = {
    ready: settingsReady(now),
    peerId: String(peer),
    day,
    since: sinceDay,
    elapsed: M.elapsed(sinceDay, day),
    next: M.nextMilestone(sinceDay, day),
    profileLine: Boolean(mine.profileLine && theirs.profileLine),
    today: card,
  };
  detailCache.set(ck, { at: now, out });
  trim(detailCache);
  return out;
}

/** A Kutla token was sent: the cached card of both people is stale. */
function noteCelebrated(a, b) {
  for (const k of [...detailCache.keys()]) {
    if (k.startsWith(`${a}|${b}|`) || k.startsWith(`${b}|${a}|`)) detailCache.delete(k);
  }
}

module.exports = {
  configure,
  reset,
  isMissing,
  settingsReady,
  friendshipStart,
  friendsWithStart,
  settingsOf,
  getSettings,
  saveSettings,
  statsFor,
  firstMessage,
  celebratedBy,
  today,
  detail,
  noteCelebrated,
  deps: () => D,
};
