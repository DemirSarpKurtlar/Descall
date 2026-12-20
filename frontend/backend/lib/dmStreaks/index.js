"use strict";

/**
 * DM serisi service. Facts come from the server only: a DM (or a poke) the server stored between
 * two accepted friends (socket/handlers.js dm:send, lib/notifyActions.js quick replies). The pair
 * row moves through public.dm_streak_note (row lock, one count per day per side, milestones once
 * per pair), restores through public.dm_streak_restore. Before the migration every call answers
 * "not ready" and counts nothing.
 *
 * Events (to both people): dm:streak { peerId, view }, dm:streak:milestone { peerId, milestone,
 * reward, badge }, dm:streak:restored { peerId, by, view }.
 */

const M = require("./model");

const MILESTONE_REASON = "dm_streak_milestone";
const RESTORE_REASON = "dm_streak_restore";
const LIST_TTL_MS = 15000;
const NOT_READY_PAUSE_MS = 10 * 60000;

function deps(over = {}) {
  return {
    now: over.now || (() => Date.now()),
    db: over.db || (() => require("../../db/supabase")),
    descoin: over.descoin || require("../descoin"),
    emit: over.emit || require("../reengage/io").emitToUser,
    isFriend: over.isFriend || ((a, b) => require("../dmMessages").isAcceptedFriend(a, b)),
    plusOf: over.plusOf || (async (uid) => Boolean(await require("../premium/entitlements").planFor(uid).catch(() => null))),
    rewardsOn: over.rewardsOn || defaultRewardsOn,
    badges: over.badges || (() => require("../specialBadges")),
    wheelShields: over.wheelShields || ((uid) => require("../dailyWheel").shieldsLeft(uid, over.db ? { db: over.db, now: over.now } : {})),
    wheelConsumeShield: over.wheelConsumeShield || (async (uid, peer) => {
      let peerName = null;
      try {
        const { data } = await (over.db ? over.db() : require("../../db/supabase")).from("users").select("username, display_name").eq("id", peer).maybeSingle();
        peerName = data ? data.display_name || data.username || null : null;
      } catch {
        peerName = null;
      }
      return require("../dailyWheel").consumeShield(uid, { peerId: peer, peerName }, over.db ? { db: over.db, now: over.now } : {});
    }),
    log: over.log || console,
  };
}

async function defaultRewardsOn() {
  try {
    return (await require("../reengage/store").getConsole()).taskRewards !== false;
  } catch {
    return true;
  }
}

function err(code, status = 400, extra = {}) {
  const e = new Error(code);
  e.code = code;
  e.status = status;
  Object.assign(e, extra);
  return e;
}

/* ---- readiness ---------------------------------------------------------- */

let notReadyUntil = 0;
function isMissing(error) {
  const code = String(error?.code || "");
  return code === "PGRST202" || code === "42883" || code === "42P01" || code === "42703" || /does not exist|Could not find the function/i.test(String(error?.message || ""));
}
function ready(now = Date.now()) {
  return now >= notReadyUntil;
}
function markNotReady(now = Date.now()) {
  notReadyUntil = now + NOT_READY_PAUSE_MS;
}

/* ---- caches -------------------------------------------------------------- */

const seen = new Set(); // `${pairKey}:${side}:${day}`: this side already counted today (skip the DB)
let seenDay = null;
const listCache = new Map(); // userId -> { at, rows, user }

function remember(key, day) {
  if (seenDay !== day) {
    seen.clear();
    seenDay = day;
  }
  seen.add(key);
  if (seen.size > 200000) seen.clear();
}

function invalidate(...userIds) {
  for (const id of userIds) listCache.delete(String(id));
}

const lastPoke = new Map(); // `${from}:${to}` -> ms

/** One poke per pair per 5 minutes (either direction counts separately). */
function pokeCheck(from, to, now = Date.now()) {
  const key = `${from}:${to}`;
  const last = lastPoke.get(key) || 0;
  const wait = last + M.POKE_GAP_MS - now;
  if (wait > 0) return { ok: false, retryAfterMs: wait };
  return { ok: true, retryAfterMs: 0 };
}
function notePoke(from, to, now = Date.now()) {
  lastPoke.set(`${from}:${to}`, now);
  if (lastPoke.size > 100000) lastPoke.delete(lastPoke.keys().next().value);
}

/* ---- rows ---------------------------------------------------------------- */

function rowFromNote(r) {
  return {
    user_a: r.userA,
    user_b: r.userB,
    count: r.count,
    best: r.best,
    last_day: r.lastDay,
    a_day: r.aDay,
    b_day: r.bDay,
    started_on: r.startedOn,
    broken_count: r.brokenCount,
    restore_until: r.restoreUntil,
  };
}

async function rowsOf(me, d) {
  const db = d.db();
  const cols = "user_a, user_b, count, best, last_day, a_day, b_day, started_on, broken_count, restore_until, status";
  const [a, b] = await Promise.all([
    db.from("shared_streaks").select(cols).eq("user_a", me).limit(1000),
    db.from("shared_streaks").select(cols).eq("user_b", me).limit(1000),
  ]);
  const error = a.error || b.error;
  if (error) {
    if (isMissing(error)) markNotReady(d.now());
    throw err(isMissing(error) ? "not_ready" : "server_error", isMissing(error) ? 503 : 500);
  }
  return [...(a.data || []), ...(b.data || [])];
}

async function userRow(me, d) {
  const { data, error } = await d.db().from("dm_streak_users").select("*").eq("user_id", me).maybeSingle();
  if (error) {
    if (isMissing(error)) markNotReady(d.now());
    return null;
  }
  return data || null;
}

/* ---- facts --------------------------------------------------------------- */

/**
 * A DM (or poke) from `from` to `to` was stored. Never throws; never awaited by the send path.
 * Returns the note result (tests) or null.
 */
async function noteMessage({ from, to }, opts = {}) {
  const d = deps(opts);
  const now = d.now();
  if (!from || !to || String(from) === String(to) || !ready(now)) return null;
  const day = M.istDay(now);
  const k = M.pairKey(from, to);
  const side = String(from) === k.user_a ? "a" : "b";
  const memo = `${k.key}:${side}:${day}`;
  if (seen.has(memo) && seenDay === day) return null;
  const client = d.db();
  // A client without rpc (test doubles, a stripped-down DB shim) cannot run the streak: pause quietly.
  if (typeof client?.rpc !== "function") {
    markNotReady(now);
    return null;
  }
  let res;
  try {
    const { data, error } = await client.rpc("dm_streak_note", { p_from: String(from), p_to: String(to), p_day: day });
    if (error) {
      if (isMissing(error)) markNotReady(now);
      else d.log.warn("[dm-streak] note failed:", error.message || error);
      return null;
    }
    res = data;
  } catch (e) {
    d.log.warn("[dm-streak] note failed:", e?.message || e);
    return null;
  }
  if (!res || !res.ok) return res || null;
  remember(memo, day);
  if (res.repeat) return res;
  invalidate(from, to);
  const row = rowFromNote(res);
  for (const uid of [k.user_a, k.user_b]) {
    const view = M.viewFor(row, uid, { now });
    d.emit(uid, "dm:streak", { peerId: uid === k.user_a ? k.user_b : k.user_a, view });
  }
  if (res.completed && res.milestone) await payMilestones({ userA: k.user_a, userB: k.user_b, milestones: [res.milestone], count: res.count }, d);
  return res;
}

/** Pay reached milestones to both (once per pair per milestone: ledger key), badges at 100/500/1000. */
async function payMilestones({ userA, userB, milestones, count }, d) {
  const pay = await d.rewardsOn();
  for (const m of milestones || []) {
    const reward = M.MILESTONE_REWARDS[m] || 0;
    const badgeId = M.MILESTONE_BADGES[m] || null;
    for (const uid of [userA, userB]) {
      const peerId = uid === userA ? userB : userA;
      let credited = 0;
      // What the celebration may show: the reward only when it really reached this wallet now or
      // on an earlier try (idempotent replay = 0 credited, no error). Rewards switched off, a
      // frozen wallet or a failed credit show no "+N DesCoin".
      let paid = false;
      if (pay && reward > 0) {
        try {
          const r = await d.descoin.creditIdempotent(uid, reward, MILESTONE_REASON, `dmstreak:${userA}:${userB}:${m}:${uid}`, { peerId, milestone: m });
          credited = Number(r?.credited) || 0;
          paid = true;
          if (credited > 0) d.emit(uid, "descoin:balance", { balance: r.balance, delta: credited, reason: MILESTONE_REASON });
        } catch (e) {
          if (e?.code !== "WALLET_FROZEN") d.log.warn("[dm-streak] milestone credit failed:", e?.message || e);
        }
      }
      let badge = null;
      if (badgeId) {
        try {
          const sb = d.badges();
          const g = await sb.grant({ userId: uid, badgeId, actorId: null, note: `dm streak ${m}` });
          badge = { id: badgeId, serial: g.serial };
          if (g.rowId) await sb.markNotified(uid, [g.rowId]);
        } catch (e) {
          if (e?.code !== "owned") d.log.warn("[dm-streak] badge grant failed:", e?.code || e?.message || e);
        }
      }
      d.emit(uid, "dm:streak:milestone", { peerId, milestone: m, count: count || m, reward: credited, plannedReward: paid ? reward : 0, badge });
    }
  }
}

/* ---- reads ---------------------------------------------------------------- */

/** Every streak `me` can see: alive chains and broken ones still restorable. */
async function list(me, opts = {}) {
  const d = deps(opts);
  const now = d.now();
  if (!ready(now)) return { ready: false, streaks: [], best: 0 };
  const hit = listCache.get(String(me));
  let rows;
  let urow;
  if (hit && now - hit.at < LIST_TTL_MS) {
    rows = hit.rows;
    urow = hit.user;
  } else {
    try {
      [rows, urow] = await Promise.all([rowsOf(me, d), userRow(me, d)]);
    } catch (e) {
      if (e.code === "not_ready") return { ready: false, streaks: [], best: 0 };
      throw e;
    }
    listCache.set(String(me), { at: now, rows, user: urow });
    if (listCache.size > 20000) listCache.delete(listCache.keys().next().value);
  }
  const day = M.istDay(now);
  const needsRestoreInfo = rows.some((r) => r.restore_until || (Number(r.count) > 0 && r.last_day && M.dayNum(day) - M.dayNum(r.last_day) > 1));
  const plus = needsRestoreInfo ? await d.plusOf(me) : false;
  const freeLeft = M.freeRestoresLeft(urow, day, { plus }) + (needsRestoreInfo ? await d.wheelShields(me) : 0);
  const streaks = rows.map((r) => M.viewFor(r, me, { now, freeLeft })).filter(Boolean);
  streaks.sort((x, y) => y.count - x.count);
  return {
    ready: true,
    streaks,
    best: Number(urow?.best) || 0,
    freeRestoresLeft: freeLeft,
    // Descall+ members already have the extra restores: the client hides the upsell line.
    plus: Boolean(plus),
    settings: settingsOf(urow),
  };
}

function settingsOf(urow) {
  return {
    showBest: urow ? urow.show_best !== false : true,
    notifyRisk: urow ? urow.notify_risk !== false : true,
    notifyBreak: urow ? urow.notify_break !== false : true,
  };
}

/** "En uzun seri" on a profile: hidden from others when the owner switched it off. */
async function bestFor(userId, viewerId, opts = {}) {
  const d = deps(opts);
  if (!ready(d.now())) return { ready: false, best: null };
  const urow = await userRow(userId, d);
  if (!urow) return { ready: true, best: 0 };
  if (String(userId) !== String(viewerId) && urow.show_best === false) return { ready: true, best: null, hidden: true };
  return { ready: true, best: Number(urow.best) || 0 };
}

async function saveSettings(me, patch = {}, opts = {}) {
  const d = deps(opts);
  if (!ready(d.now())) throw err("not_ready", 503);
  const row = { user_id: me, updated_at: new Date(d.now()).toISOString() };
  for (const [from, to] of [["showBest", "show_best"], ["notifyRisk", "notify_risk"], ["notifyBreak", "notify_break"]]) {
    if (typeof patch[from] === "boolean") row[to] = patch[from];
  }
  const { data, error } = await d.db().from("dm_streak_users").upsert(row, { onConflict: "user_id" }).select("*").maybeSingle();
  if (error) {
    if (isMissing(error)) {
      markNotReady(d.now());
      throw err("not_ready", 503);
    }
    throw err("server_error", 500);
  }
  invalidate(me);
  return settingsOf(data);
}

/* ---- restore ------------------------------------------------------------- */

async function rpcRestore(d, me, peer, day, freeLimit, paid) {
  const { data, error } = await d.db().rpc("dm_streak_restore", {
    p_user: String(me), p_peer: String(peer), p_today: day, p_month: M.monthOf(day), p_free_limit: freeLimit, p_paid: paid,
  });
  if (error) {
    if (isMissing(error)) {
      markNotReady(d.now());
      throw err("not_ready", 503);
    }
    throw err("server_error", 500);
  }
  return data || { ok: false, error: "server_error" };
}

/**
 * Restore a broken streak with `peer`: a free restore of this month if one is left, otherwise
 * RESTORE_PRICE DesCoin (charged once per break; refunded when the restore itself fails).
 */
async function restore(me, peer, { pay = false } = {}, opts = {}) {
  const d = deps(opts);
  const now = d.now();
  if (!ready(now)) throw err("not_ready", 503);
  if (!peer || String(peer) === String(me)) throw err("invalid_input", 400);
  if (!(await d.isFriend(me, peer))) throw err("not_friends", 403);
  const day = M.istDay(now);
  const plus = await d.plusOf(me);
  const freeLimit = M.freeRestoreLimit({ plus });
  // Günlük çark "Seri koruması": each unused shield is one more free restore. Used only when the
  // month's own free restores are gone (usedBefore >= freeLimit).
  const shields = await d.wheelShields(me);
  const usedBefore = shields > 0 ? freeLimit - M.freeRestoresLeft(await userRow(me, d).catch(() => null), day, { plus }) : 0;
  let res = await rpcRestore(d, me, peer, day, freeLimit + shields, false);
  if (res.ok && res.free && shields > 0 && usedBefore >= freeLimit) {
    await d.wheelConsumeShield(me, peer);
  }
  let paidAmount = 0;
  if (!res.ok && res.error === "payment_required") {
    if (!pay) throw err("payment_required", 402, { price: M.RESTORE_PRICE });
    const k = M.pairKey(me, peer);
    const { data: row } = await d.db().from("shared_streaks").select("last_day, broken_last_day, count").eq("user_a", k.user_a).eq("user_b", k.user_b).maybeSingle();
    const breakDay = (Number(row?.count) > 0 ? row?.last_day : row?.broken_last_day) || day;
    const key = `dmstreak-restore:${k.user_a}:${k.user_b}:${breakDay}`;
    try {
      const out = await d.descoin.debitIdempotent(me, M.RESTORE_PRICE, RESTORE_REASON, key, { peerId: String(peer), breakDay });
      paidAmount = Number(out?.debited) || 0;
      if (out?.balance != null) d.emit(me, "descoin:balance", { balance: out.balance, delta: -paidAmount, reason: RESTORE_REASON });
    } catch (e) {
      if (String(e?.code || e?.message) === "INSUFFICIENT_BALANCE" || /insufficient/i.test(String(e?.message))) throw err("insufficient_balance", 402, { price: M.RESTORE_PRICE });
      if (e?.code === "WALLET_FROZEN") throw err("wallet_frozen", 403);
      throw err("server_error", 500);
    }
    res = await rpcRestore(d, me, peer, day, freeLimit, true);
    if (!res.ok && paidAmount > 0) {
      try {
        const back = await d.descoin.creditIdempotent(me, paidAmount, RESTORE_REASON, `${key}:refund`, { peerId: String(peer), refund: true });
        if (back?.balance != null) d.emit(me, "descoin:balance", { balance: back.balance, delta: paidAmount, reason: RESTORE_REASON });
      } catch (e) {
        d.log.warn("[dm-streak] restore refund failed:", e?.message || e);
      }
    }
  }
  if (!res.ok) throw err(res.error || "not_restorable", res.error === "expired" ? 410 : 409);
  invalidate(me, peer);
  const k = M.pairKey(me, peer);
  const fresh = (await rowsOf(me, d).catch(() => [])).find((r) => String(r.user_a) === k.user_a && String(r.user_b) === k.user_b);
  for (const uid of [k.user_a, k.user_b]) {
    const view = fresh ? M.viewFor(fresh, uid, { now }) : null;
    const peerId = uid === k.user_a ? k.user_b : k.user_a;
    d.emit(uid, "dm:streak", { peerId, view });
    if (uid !== String(me)) d.emit(uid, "dm:streak:restored", { peerId, by: String(me), count: res.count, view });
  }
  if (Array.isArray(res.milestones) && res.milestones.length) {
    await payMilestones({ userA: k.user_a, userB: k.user_b, milestones: res.milestones, count: res.count }, d);
  }
  if (String(peer) !== String(me)) void require("./notify").notifyRestored({ by: String(me), to: String(peer), count: res.count }).catch(() => {});
  return { ok: true, free: Boolean(res.free), paid: paidAmount, count: res.count };
}

function _reset() {
  seen.clear();
  seenDay = null;
  listCache.clear();
  lastPoke.clear();
  notReadyUntil = 0;
}

module.exports = {
  MILESTONE_REASON,
  RESTORE_REASON,
  noteMessage,
  payMilestones,
  list,
  bestFor,
  saveSettings,
  restore,
  pokeCheck,
  notePoke,
  invalidate,
  ready,
  _reset,
};
