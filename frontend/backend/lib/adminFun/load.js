"use strict";

/**
 * Eğlence Köşesi reads (Yönetici Paneli › Genel Bakış). Read-only, aggregate, shared by every
 * admin: two single-flight caches so an open tab adds almost nothing to the database.
 *   fast (60 s):  today's / yesterday's sign-ups, streak rows, the top pairs' names, stories,
 *                 market, new members' friendships, the PC ledger.
 *   slow (5 min): every account's sign-up time (record day, pace, Zaman makinesi), 4 weeks of
 *                 user_activity_hours, records, today's DesCoin flow, this week's badges.
 * A missing table / column or a timeout leaves that part null (the card says "veri yok");
 * a failing database answers the last copy (staleMs) instead of an error.
 */

const M = require("./model");
const { withTimeout } = require("../adminOverview");
const { createCachedLoader } = require("../dbLoad/cachedLoader");

const TEST = process.env.NODE_ENV === "test";
const FAST_TTL_MS = TEST ? 0 : 60 * 1000;
const SLOW_TTL_MS = TEST ? 0 : 5 * 60 * 1000;
const QUERY_MS = 6000;
const PAGE = 1000;

let dbOverride = null;
function db() {
  return dbOverride || require("../../db/supabase");
}

const TIMEOUT = { data: null, error: { message: "timeout" } };

function rowsOf(res) {
  return !res?.error && Array.isArray(res?.data) ? res.data : null;
}

function isMissing(err) {
  const msg = String(err?.message || err || "");
  const code = String(err?.code || "");
  return code === "42P01" || code === "42703" || code === "PGRST204" || code === "PGRST205" || /does not exist|Could not find/i.test(msg);
}

/** Every row of a select, page by page (bounded by `maxRows`); null when a page failed. */
async function allRows(build, { maxRows = 100000 } = {}) {
  const out = [];
  for (let from = 0; from < maxRows; from += PAGE) {
    const res = await withTimeout(build().range(from, from + PAGE - 1), QUERY_MS, TIMEOUT);
    const rows = rowsOf(res);
    if (!rows) return out.length ? out : null;
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

async function one(promise) {
  const res = await withTimeout(promise, QUERY_MS, TIMEOUT);
  return rowsOf(res);
}

async function headCount(promise) {
  const res = await withTimeout(promise, QUERY_MS, TIMEOUT);
  return res?.error ? null : Number(res?.count) || 0;
}

const settle = (p) => Promise.resolve(p).catch(() => null);

/* ------------------------------------------------------------------ fast part */

const RECENT_COLS = "id, created_at, signup_at, signup_source_group, signup_country";
const RECENT_COLS_BASE = "id, created_at";

async function recentSignups(sinceIso) {
  let res = await withTimeout(db().from("users").select(RECENT_COLS).gte("created_at", sinceIso).limit(5000), QUERY_MS, TIMEOUT);
  if (res?.error && isMissing(res.error)) {
    res = await withTimeout(db().from("users").select(RECENT_COLS_BASE).gte("created_at", sinceIso).limit(5000), QUERY_MS, TIMEOUT);
  }
  return rowsOf(res);
}

async function friendIdsOf(ids) {
  if (!ids.length) return new Set();
  const [a, b] = await Promise.all([
    one(db().from("friendships").select("user_id, friend_id").eq("status", "accepted").in("user_id", ids).limit(5000)),
    one(db().from("friendships").select("user_id, friend_id").eq("status", "accepted").in("friend_id", ids).limit(5000)),
  ]);
  if (!a && !b) return null;
  const want = new Set(ids);
  const out = new Set();
  for (const r of [...(a || []), ...(b || [])]) {
    if (want.has(String(r.user_id))) out.add(String(r.user_id));
    if (want.has(String(r.friend_id))) out.add(String(r.friend_id));
  }
  return out;
}

async function market(now) {
  const since = new Date(now - 7 * 86400000).toISOString();
  const rows = await one(
    db().from("shop2_purchases").select("item_ids, set_key, kind, created_at").eq("status", "paid").gte("created_at", since).order("created_at", { ascending: false }).limit(500)
  );
  if (!rows) return null;
  const todayStart = M.istDayStart(M.istDay(now));
  const today = rows.filter((r) => M.toMs(r.created_at) >= todayStart).length;
  let last = rows[0] || null;
  if (!last) {
    const older = await one(db().from("shop2_purchases").select("item_ids, set_key, kind, created_at").eq("status", "paid").order("created_at", { ascending: false }).limit(1));
    last = older?.[0] || null;
  }
  let item = null;
  const itemId = Array.isArray(last?.item_ids) ? last.item_ids[0] : null;
  if (itemId) {
    const it = await one(db().from("shop_items").select("name, i18n").eq("id", itemId).limit(1));
    if (it?.[0]) {
      const names = it[0].i18n && typeof it[0].i18n.name === "object" ? it[0].i18n.name : null;
      item = { name: String(it[0].name || "").slice(0, 60), names: names ? Object.fromEntries(Object.entries(names).map(([k, v]) => [k, String(v || "").slice(0, 60)])) : null };
    }
  }
  return { week: rows.length, today, last: last ? { at: new Date(M.toMs(last.created_at)).toISOString(), item } : null };
}

async function stories(now) {
  const since = new Date(now - 86400000).toISOString();
  const [count, views] = await Promise.all([
    headCount(db().from("stories").select("id", { count: "exact", head: true }).gte("created_at", since).is("deleted_at", null)),
    headCount(db().from("story_views").select("story_id", { count: "exact", head: true }).gte("viewed_at", since)),
  ]);
  if (count == null) return null;
  return { day: count, views: views == null ? null : views };
}

async function ledgerRace() {
  try {
    const store = require("../nodeKeys/store");
    const ledger = await withTimeout(store.loadLedger(Date.now()), QUERY_MS, null);
    let nodes = [];
    try {
      nodes = await withTimeout(require("../cluster").getNodes(), 2000, []);
    } catch {
      nodes = [];
    }
    let render = 0;
    let pc = 0;
    for (const n of nodes || []) {
      const c = Math.max(0, Number(n?.conns) || 0);
      if (n?.role === "secondary") pc += c;
      else render += c;
    }
    return {
      month: ledger?.month || null,
      pcHours: Math.round(Number(ledger?.pcHours) || 0),
      nodes: (nodes || []).length,
      render,
      pc,
    };
  } catch {
    return null;
  }
}

async function loadFast() {
  const now = Date.now();
  const today = M.istDay(now);
  const yStart = new Date(M.istDayStart(M.addDays(today, -1))).toISOString();
  const [recent, streakRows, storyInfo, marketInfo, race] = await Promise.all([
    settle(recentSignups(yStart)),
    settle(
      one(
        db()
          .from("shared_streaks")
          .select("user_a, user_b, count, best, last_day, started_on, broken_count, updated_at")
          .gte("last_day", M.addDays(today, -2))
          .limit(20000)
      )
    ),
    settle(stories(now)),
    settle(market(now)),
    settle(ledgerRace()),
  ]);
  const league = streakRows ? M.streakLeague(streakRows, { now }) : null;
  let people = {};
  const welcomeIds = recent ? M.welcomeRadar(recent, new Set(), { now }).ids : [];
  const pairIds = league ? [...new Set(league.leaders.flatMap((l) => [l.a, l.b]))] : [];
  const [names, friends] = await Promise.all([
    pairIds.length ? settle(one(db().from("users").select("id, username, display_name, avatar_url").in("id", pairIds))) : null,
    settle(friendIdsOf(welcomeIds.slice(0, 300))),
  ]);
  for (const u of names || []) people[String(u.id)] = u;
  return { at: now, recent, league, people, friends, stories: storyInfo, market: marketInfo, race };
}

/* ------------------------------------------------------------------ slow part */

async function records() {
  const [peak, call] = await Promise.all([
    one(db().from("system_metrics_daily").select("day, peak_sockets").order("peak_sockets", { ascending: false }).limit(1)),
    one(db().from("dm_calls").select("duration_seconds, created_at").not("duration_seconds", "is", null).order("duration_seconds", { ascending: false }).limit(1)),
  ]);
  if (!peak && !call) return null;
  return {
    peakOnline: peak?.[0] ? { n: Number(peak[0].peak_sockets) || 0, day: String(peak[0].day).slice(0, 10) } : null,
    longestCallSec: call?.[0] ? Number(call[0].duration_seconds) || 0 : null,
  };
}

async function badges(now) {
  const since = new Date(now - 7 * 86400000).toISOString();
  const rows = await allRows(
    () => db().from("user_special_badges").select("badge_id").gte("granted_at", since).is("revoked_at", null),
    { maxRows: 20000 }
  );
  if (!rows) return null;
  const by = new Map();
  for (const r of rows) by.set(String(r.badge_id), (by.get(String(r.badge_id)) || 0) + 1);
  const top = [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || null;
  let topName = null;
  if (top) {
    const b = await one(db().from("special_badges").select("name").eq("id", top[0]).limit(1));
    topName = b?.[0]?.name ? String(b[0].name).slice(0, 40) : top[0];
  }
  return { week: rows.length, kinds: by.size, top: top ? { id: top[0], name: topName, n: top[1] } : null };
}

async function loadSlow() {
  const now = Date.now();
  const today = M.istDay(now);
  const heatFrom = M.addDays(today, -7 * M.HEAT_WEEKS);
  const todayIso = new Date(M.istDayStart(today)).toISOString();
  const [users, hours, rec, coins, badgeInfo] = await Promise.all([
    settle(allRows(() => db().from("users").select("created_at, signup_at").order("created_at", { ascending: true }))),
    settle(allRows(() => db().from("user_activity_hours").select("day, hour").gte("day", heatFrom).order("day", { ascending: true }), { maxRows: 200000 })),
    settle(records()),
    settle(allRows(() => db().from("descoin_ledger").select("amount, reason").gte("created_at", todayIso), { maxRows: 50000 })),
    settle(badges(now)),
  ]);
  const history = users ? M.signupHistory(users, { now }) : null;
  const timeMachine = users
    ? { now: users.length, ago30: M.countBefore(users, now - 30 * 86400000), ago7: M.countBefore(users, now - 7 * 86400000) }
    : null;
  return {
    at: now,
    history: history ? { total: history.total, record: history.record, cumShare: history.cumShare, paceTotal: history.paceTotal } : null,
    heat: hours ? M.heatmap(hours, { now }) : null,
    hoursAt: now,
    records: rec,
    coins: coins ? M.coinFlow(coins) : null,
    badges: badgeInfo,
    timeMachine,
  };
}

const fastCache = createCachedLoader({ name: "adminFunFast", ttlMs: FAST_TTL_MS, staleMs: TEST ? 0 : 10 * 60 * 1000, max: 1, load: () => loadFast() });
const slowCache = createCachedLoader({ name: "adminFunSlow", ttlMs: SLOW_TTL_MS, staleMs: TEST ? 0 : 60 * 60 * 1000, max: 1, load: () => loadSlow() });

async function load() {
  const [fast, slow] = await Promise.all([fastCache.get("all"), slowCache.get("all")]);
  return { fast, slow };
}

function __setDbForTests(fake) {
  dbOverride = fake;
}

module.exports = { load, loadFast, loadSlow, fastCache, slowCache, FAST_TTL_MS, SLOW_TTL_MS, __setDbForTests };
