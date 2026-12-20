"use strict";

/**
 * Günlük çark service (owner pick draft A, docs/design/daily-wheel/). Rules: ./model.js.
 *
 * A spin is one row of public.daily_wheel_spins, unique per (user, Istanbul day, seq). The reward
 * is drawn with crypto.randomInt and the row is written BEFORE anything is shown or granted; a
 * second request for the same seq answers the same row. Grants:
 *   coin   DesCoin through descoin.creditIdempotent (reason daily_wheel, key wheel:<u>:<day>:<seq>,
 *          meta.wheel), never part of the 400 earning cap
 *   rare   a piece of this period's sets the user does not own (user_inventory, acquired_via
 *          'wheel'); every piece owned = 150 DesCoin instead
 *   cpn    15 % off one card of today's storefront for 48 h, applied by itself at checkout
 *          (lib/shop2/purchases.js buyItem -> claimCoupon)
 *   try    one item of the current offer worn for 24 h (user_inventory 'wheel_trial', removed
 *          by ./sweep.js when the 24 h are over; buying it keeps it)
 *   shd    one more free DM streak restore (lib/dmStreaks restore -> consumeShield), 30 days
 * A grant that failed stays `pending` and is retried on the next read (idempotent keys).
 * Before the migration every read answers ready:false and writes 503 not_ready.
 *
 * Events to the owner's devices: wheel:updated { today } after a spin / a use.
 */

const crypto = require("crypto");
const M = require("./model");

const NOT_READY_PAUSE_MS = 10 * 60000;
const STATUS_TTL_MS = 30000;
const SPIN_COLS = "id, user_id, day, seq, reward, odds_version, plus, amount, item_id, status, expires_at, used_at, trial_until, meta, created_at";

function deps(over = {}) {
  return {
    now: over.now || (() => Date.now()),
    db: over.db || (() => require("../../db/supabase")),
    descoin: over.descoin || require("../descoin"),
    shop: over.shop || (() => require("../shop")),
    plusOf: over.plusOf || (async (uid) => Boolean(await require("../premium/entitlements").planFor(uid).catch(() => null))),
    rand: over.rand || ((max) => crypto.randomInt(max)),
    emit: over.emit || require("../reengage/io").emitToUser,
    catalog: over.catalog || (() => require("../shop2/catalog").getCatalog()),
    offer: over.offer || defaultOffer,
    equip: over.equip || ((uid, ids) => require("../shop2/purchases").equipBought(uid, ids, { io: require("../reengage/io").getIo() })),
    log: over.log || console,
  };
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
  return code === "PGRST205" || code === "PGRST202" || code === "42P01" || code === "42703" || /does not exist|Could not find the table|schema cache/i.test(String(error?.message || ""));
}
function ready(now = Date.now()) {
  return now >= notReadyUntil;
}
function markNotReady(now = Date.now()) {
  notReadyUntil = now + NOT_READY_PAUSE_MS;
}
function dbFail(error, d) {
  if (isMissing(error)) {
    markNotReady(d.now());
    return err("not_ready", 503);
  }
  return err("server_error", 500);
}

/* ---- per-user serial queue (one node; the unique key covers the rest) ---- */

const queues = new Map();
function serial(userId, fn) {
  const key = String(userId);
  const prev = queues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn).finally(() => {
    if (queues.get(key) === next) queues.delete(key);
  });
  queues.set(key, next);
  return next;
}

/* ---- status cache --------------------------------------------------------- */

const statusCache = new Map(); // userId -> { at, day, value }
function invalidate(userId) {
  statusCache.delete(String(userId));
}

/* ---- offer (this period's sets + today's storefront) ---------------------- */

/** Items of the current offer: { setPieces: [item], storefront: [item], owned: Set, trials: Set }. */
async function defaultOffer(userId) {
  const catalog = require("../shop2/catalog");
  const rotationStore = require("../shop2/rotationStore");
  const people = require("../shop2/people");
  const time = require("../shop2/time");
  const [cat, sets, inv, sfRow] = await Promise.all([
    catalog.getCatalog(),
    catalog.getSets(),
    people.inventory(userId),
    require("../shop2/storefrontService").readRow(userId, time.dayKey()).catch(() => null),
  ]);
  const snap = await rotationStore.snapshot(Date.now(), sets);
  const owned = new Set((inv || []).map((r) => String(r.item_id)));
  const setPieces = [];
  for (const s of sets || []) {
    if (!snap.onKeys.has(s.key)) continue;
    if (["draft", "archived", "recalled"].includes(s.status)) continue;
    for (const it of s.items || []) {
      const item = cat.byId.get(String(it.id)) || it;
      if (catalog.sellable(item)) setPieces.push(item);
    }
  }
  const storefront = [];
  for (const slot of sfRow?.slots || []) {
    const item = cat.byId.get(String(slot.itemId));
    if (item && catalog.sellable(item) && snap.allowed(item)) storefront.push(item);
  }
  return { setPieces, storefront, owned };
}

/* ---- rows ---------------------------------------------------------------- */

async function userRow(d, userId) {
  const { data, error } = await d.db().from("users").select("id, username, is_banned, is_admin, descoin_frozen").eq("id", userId).maybeSingle();
  if (error) {
    // descoin_frozen is a later column: read without it.
    const retry = await d.db().from("users").select("id, username, is_banned, is_admin").eq("id", userId).maybeSingle();
    if (retry.error) throw err("server_error", 500);
    return retry.data || null;
  }
  return data || null;
}

async function recentRows(d, userId, now) {
  const since = new Date(M.dayStartMs(M.istDay(now)) - M.HISTORY_DAYS * M.DAY_MS).toISOString().slice(0, 10);
  const { data, error } = await d.db().from("daily_wheel_spins").select(SPIN_COLS).eq("user_id", userId).gte("day", since).order("created_at", { ascending: false }).limit(80);
  if (error) throw dbFail(error, d);
  return data || [];
}

async function prefsRow(d, userId) {
  const { data, error } = await d.db().from("daily_wheel_users").select("user_id, notify_ready, notified_day").eq("user_id", userId).maybeSingle();
  if (error) return null;
  return data || null;
}

function wheelMeta(row) {
  return { spinId: String(row.id), reward: row.reward, day: row.day, seq: Number(row.seq) || 1, oddsVersion: Number(row.odds_version) || M.ODDS_VERSION };
}

/** Grant a pending row (coin, rare, rare fallback). Idempotent; returns the updated row. */
async function grant(d, row) {
  const r = M.BY_ID[row.reward];
  if (!r || row.status !== "pending") return row;
  const userId = String(row.user_id);
  const meta = row.meta && typeof row.meta === "object" ? { ...row.meta } : {};
  let amount = Number(row.amount) || 0;
  let itemId = row.item_id || null;
  if (r.kind === "rare" && itemId) {
    const got = await d.shop().grantItem(userId, itemId, { acquiredVia: "wheel" });
    if (!got) {
      // Owned in the meantime (bought, gifted): the 150 DesCoin instead.
      const inv = await d.db().from("user_inventory").select("acquired_via").eq("user_id", userId).eq("item_id", itemId).maybeSingle();
      if (inv.data?.acquired_via !== "wheel") {
        itemId = null;
        amount = M.RARE_FALLBACK;
        meta.fallback = true;
      }
    }
  }
  if (r.kind === "coin" || (r.kind === "rare" && !itemId)) {
    if (r.kind === "rare") {
      amount = M.RARE_FALLBACK;
      meta.fallback = true;
    }
    const out = await d.descoin.creditIdempotent(userId, amount, M.LEDGER_REASON, M.creditKey(userId, row.day, row.seq), { wheel: wheelMeta(row) });
    if (out?.balance != null && !out.duplicate) d.emit(userId, "descoin:balance", { balance: out.balance, delta: out.credited, reason: M.LEDGER_REASON });
  }
  const patch = { status: "done", amount, item_id: itemId, meta };
  const { data, error } = await d.db().from("daily_wheel_spins").update(patch).eq("id", row.id).eq("status", "pending").select(SPIN_COLS);
  if (error) throw dbFail(error, d);
  return (Array.isArray(data) ? data[0] : data) || { ...row, ...patch };
}

/** Retry pending grants (at most 3 per read). Never throws. */
async function settlePending(d, rows) {
  const out = [];
  let tries = 0;
  for (const row of rows) {
    if (row.status === "pending" && tries < 3) {
      tries += 1;
      try {
        out.push(await grant(d, row));
        continue;
      } catch (e) {
        if (e?.code !== "WALLET_FROZEN") d.log.warn("[daily-wheel] grant retry failed:", e?.message || e);
      }
    }
    out.push(row);
  }
  return out;
}

/** Expire coupons / try-ons / shields that ran out (lazy, on read). */
function expireLocal(rows, now) {
  return rows.map((row) => {
    const exp = row.expires_at ? Date.parse(row.expires_at) : null;
    if (row.status === "ready" && exp != null && exp <= now) return { ...row, status: "expired" };
    return row;
  });
}

async function itemsFor(d, rows, base) {
  const ids = [...new Set(rows.map((r) => r.item_id).filter(Boolean).map(String))];
  if (!ids.length) return {};
  try {
    const cat = await d.catalog();
    const catalog = require("../shop2/catalog");
    const out = {};
    for (const id of ids) {
      const it = cat.byId.get(id);
      if (it) out[id] = catalog.publicItem(it, base);
    }
    return out;
  } catch {
    return {};
  }
}

/* ---- public operations ------------------------------------------------- */

/**
 * Everything the store, the column row and the wallet show:
 * { ready, odds, today, plus, frozen, history, month, coupon, shields, tries, items, settings }.
 */
async function status(userId, { base = "", fresh = false } = {}, opts = {}) {
  const d = deps(opts);
  const now = d.now();
  if (!ready(now)) return { ready: false, odds: M.oddsPayload() };
  const day = M.istDay(now);
  const hit = statusCache.get(String(userId));
  if (!fresh && hit && hit.day === day && now - hit.at < STATUS_TTL_MS) return hit.value;
  let rows;
  try {
    rows = await recentRows(d, userId, now);
  } catch (e) {
    if (e.code === "not_ready") return { ready: false, odds: M.oddsPayload() };
    throw e;
  }
  rows = expireLocal(await settlePending(d, rows), now);
  const [plus, prefs, user] = await Promise.all([d.plusOf(userId).catch(() => false), prefsRow(d, userId), userRow(d, userId).catch(() => null)]);
  const todayRows = rows.filter((r) => r.day === day);
  const views = rows.map((r) => M.viewOf(r, now)).filter(Boolean);
  const coupon = views.filter((v) => v.reward === "cpn" && v.state === "waiting").sort((a, b) => (a.expiresAt < b.expiresAt ? -1 : 1))[0] || null;
  const value = {
    ready: true,
    odds: M.oddsPayload(),
    today: M.todayState(todayRows, { plus, now }),
    plus: Boolean(plus),
    frozen: Boolean(user?.descoin_frozen),
    banned: Boolean(user?.is_banned),
    history: views,
    month: M.monthSummary(rows, now),
    coupon: coupon ? { spinId: coupon.id, pct: M.COUPON_PCT, expiresAt: coupon.expiresAt } : null,
    shields: views.filter((v) => v.reward === "shd" && v.state === "waiting").length,
    tries: views.filter((v) => v.reward === "try" && (v.state === "waiting" || v.state === "wearing")),
    items: await itemsFor(d, rows, base),
    settings: { notifyReady: prefs ? prefs.notify_ready === true : false },
    serverTime: new Date(now).toISOString(),
  };
  statusCache.set(String(userId), { at: now, day, value });
  if (statusCache.size > 20000) statusCache.delete(statusCache.keys().next().value);
  return value;
}

/** A piece of this period's sets the user does not own, drawn with the same unpredictable rng. */
async function drawRare(d, userId) {
  try {
    const offer = await d.offer(userId);
    const pool = offer.setPieces.filter((it) => !offer.owned.has(String(it.id)));
    if (!pool.length) return null;
    return pool[d.rand(pool.length)];
  } catch (e) {
    d.log.warn("[daily-wheel] rare draw failed:", e?.message || e);
    return null;
  }
}

/**
 * Spin once. `seq` (1 or 2) makes a repeated request return the same row; without it the next
 * free seq is used and a day with no spin left answers the latest row (duplicate: true).
 */
async function spin(userId, { seq = null, base = "" } = {}, opts = {}) {
  const d = deps(opts);
  if (!ready(d.now())) throw err("not_ready", 503);
  return serial(userId, async () => {
    const now = d.now();
    const day = M.istDay(now);
    const user = await userRow(d, userId);
    if (!user) throw err("not_found", 404);
    if (user.is_banned) throw err("banned", 403);
    const { data: today, error } = await d.db().from("daily_wheel_spins").select(SPIN_COLS).eq("user_id", userId).eq("day", day);
    if (error) throw dbFail(error, d);
    const rows = today || [];
    const want = seq != null ? Number(seq) : null;
    if (want != null && (!Number.isInteger(want) || want < 1 || want > 2)) throw err("invalid_input", 400);
    const existing = want != null ? rows.find((r) => Number(r.seq) === want) : null;
    if (existing) return answer(d, userId, existing, { duplicate: true, base, now });
    const plus = await d.plusOf(userId).catch(() => false);
    const st = M.todayState(rows, { plus, now });
    if (st.nextSeq == null) {
      if (want === 2 && !plus) throw err("plus_required", 403);
      const latest = [...rows].sort((a, b) => Number(b.seq) - Number(a.seq))[0];
      if (latest) return answer(d, userId, latest, { duplicate: true, base, now });
      throw err("no_spins_left", 409);
    }
    // A frozen wallet spins nothing (no DesCoin can land, and nothing is drawn for later).
    if (user.descoin_frozen || (await d.descoin.isWalletFrozen(userId).catch(() => false))) throw err("wallet_frozen", 403);
    const reward = M.pickReward(d.rand);
    let item = null;
    if (reward.kind === "rare") item = await drawRare(d, userId);
    const isAdmin = Boolean(user.is_admin) || user.username === "admin";
    const row = {
      user_id: userId,
      day,
      seq: st.nextSeq,
      reward: reward.id,
      odds_version: M.ODDS_VERSION,
      plus: st.nextSeq > 1,
      ...M.initialRowFields(reward.id, now),
      item_id: item ? item.id : null,
      meta: { ...(isAdmin ? { admin: true } : {}), ...(reward.kind === "rare" && !item ? { fallback: true } : {}) },
      created_at: new Date(now).toISOString(),
    };
    if (reward.kind === "rare" && !item) row.amount = M.RARE_FALLBACK;
    const ins = await d.db().from("daily_wheel_spins").insert(row).select(SPIN_COLS).maybeSingle();
    if (ins.error) {
      if (String(ins.error.code) === "23505") {
        const again = await d.db().from("daily_wheel_spins").select(SPIN_COLS).eq("user_id", userId).eq("day", day).eq("seq", row.seq).maybeSingle();
        if (again.data) return answer(d, userId, again.data, { duplicate: true, base, now });
      }
      throw dbFail(ins.error, d);
    }
    let saved = ins.data || row;
    try {
      saved = await grant(d, saved);
    } catch (e) {
      // Stored as pending: the next read grants it (the result itself is already fixed).
      d.log.warn("[daily-wheel] grant failed, retried later:", e?.message || e);
    }
    invalidate(userId);
    const out = await answer(d, userId, saved, { duplicate: false, base, now });
    d.emit(userId, "wheel:updated", { today: out.today });
    return out;
  });
}

async function answer(d, userId, row, { duplicate, base, now }) {
  const st = await status(userId, { base, fresh: true }, { ...d, now: () => now });
  const view = (st.history || []).find((h) => h.id === String(row.id)) || M.viewOf(row, now);
  const items = await itemsFor(d, [row], base);
  let balance = null;
  try {
    balance = await d.descoin.getBalance(userId);
  } catch {
    balance = null;
  }
  return { ok: true, duplicate, spin: view, item: row.item_id ? items[String(row.item_id)] || null : null, today: st.today || null, status: st, balance };
}

/** Items a won try-on can be used on: today's storefront + this period's set pieces, not owned. */
async function tryOptions(userId, { base = "" } = {}, opts = {}) {
  const d = deps(opts);
  if (!ready(d.now())) return { ready: false, items: [] };
  const offer = await d.offer(userId);
  const catalog = require("../shop2/catalog");
  const seen = new Set();
  const items = [];
  for (const [src, list] of [["storefront", offer.storefront], ["set", offer.setPieces]]) {
    for (const it of list) {
      const id = String(it.id);
      if (seen.has(id) || offer.owned.has(id)) continue;
      seen.add(id);
      items.push({ ...catalog.publicItem(it, base), source: src });
      if (items.length >= 24) break;
    }
  }
  return { ready: true, items };
}

/** Wear `itemId` for 24 h with a won try-on (spin row of this user only). */
async function useTry(userId, spinId, itemId, opts = {}) {
  const d = deps(opts);
  if (!ready(d.now())) throw err("not_ready", 503);
  return serial(userId, async () => {
    const now = d.now();
    const { data: row, error } = await d.db().from("daily_wheel_spins").select(SPIN_COLS).eq("id", spinId).eq("user_id", userId).maybeSingle();
    if (error) throw dbFail(error, d);
    if (!row || row.reward !== "try") throw err("not_found", 404);
    const view = M.viewOf(row, now);
    if (view.state === "expired") throw err("expired", 410);
    if (view.state !== "waiting") throw err("already_used", 409);
    const offer = await d.offer(userId);
    const want = String(itemId || "");
    const pick = [...offer.storefront, ...offer.setPieces].find((it) => String(it.id) === want);
    if (!pick) throw err("not_in_offer", 400);
    if (offer.owned.has(want)) throw err("already_owned", 409);
    const until = new Date(now + M.TRY_WEAR_HOURS * M.HOUR_MS).toISOString();
    const patch = { status: "used", item_id: pick.id, trial_until: until, used_at: new Date(now).toISOString() };
    const up = await d.db().from("daily_wheel_spins").update(patch).eq("id", row.id).eq("user_id", userId).eq("status", "ready").select(SPIN_COLS);
    if (up.error) throw dbFail(up.error, d);
    const updated = (Array.isArray(up.data) ? up.data[0] : up.data) || null;
    if (!updated) throw err("already_used", 409);
    try {
      await d.shop().grantItem(userId, pick.id, { acquiredVia: "wheel_trial" });
    } catch (e) {
      await d.db().from("daily_wheel_spins").update({ status: "ready", item_id: null, trial_until: null, used_at: null }).eq("id", row.id).eq("status", "used");
      d.log.warn("[daily-wheel] try-on grant failed:", e?.message || e);
      throw err("server_error", 500);
    }
    let equipped = null;
    try {
      equipped = await d.equip(userId, [pick.id]);
    } catch (e) {
      d.log.warn("[daily-wheel] try-on equip failed:", e?.message || e);
    }
    invalidate(userId);
    try {
      require("./sweep").wake(Date.parse(until));
    } catch {
      /* sweeper optional */
    }
    const st = await status(userId, { fresh: true }, { ...d, now: () => now });
    d.emit(userId, "wheel:updated", { today: st.today || null });
    return { ok: true, spin: M.viewOf(updated, now), equipped: Boolean(equipped), status: st };
  });
}

/* ---- coupon (lib/shop2/purchases.js) -------------------------------------- */

/** The coupon a purchase may use right now (oldest expiry first), or null. Never throws. */
async function activeCoupon(userId, opts = {}) {
  const d = deps(opts);
  if (!ready(d.now())) return null;
  try {
    const now = new Date(d.now()).toISOString();
    const { data, error } = await d.db().from("daily_wheel_spins").select(SPIN_COLS).eq("user_id", userId).eq("reward", "cpn").eq("status", "ready").gt("expires_at", now).order("expires_at", { ascending: true }).limit(1);
    if (error) {
      if (isMissing(error)) markNotReady(d.now());
      return null;
    }
    return (data || [])[0] || null;
  } catch {
    return null;
  }
}

/** Take the coupon for one purchase (conditional update), or null when none is left. */
async function claimCoupon(userId, ref = {}, opts = {}) {
  const d = deps(opts);
  const row = await activeCoupon(userId, opts);
  if (!row) return null;
  const meta = { ...(row.meta || {}), usedWith: typeof ref.itemName === "string" ? ref.itemName.slice(0, 80) : null, usedItemId: ref.itemId != null ? String(ref.itemId) : null };
  const { data, error } = await d.db().from("daily_wheel_spins").update({ status: "used", used_at: new Date(d.now()).toISOString(), meta }).eq("id", row.id).eq("user_id", userId).eq("status", "ready").select(SPIN_COLS);
  if (error) return null;
  const claimed = (Array.isArray(data) ? data[0] : data) || null;
  if (claimed) invalidate(userId);
  return claimed;
}

/** Give a claimed coupon back (the purchase failed or was a replay). Never throws. */
async function releaseCoupon(userId, spinId, opts = {}) {
  const d = deps(opts);
  try {
    await d.db().from("daily_wheel_spins").update({ status: "ready", used_at: null }).eq("id", spinId).eq("user_id", userId).eq("status", "used").eq("reward", "cpn");
    invalidate(userId);
  } catch (e) {
    d.log.warn("[daily-wheel] coupon release failed:", e?.message || e);
  }
}

/* ---- streak shield (lib/dmStreaks restore) -------------------------------- */

/** Unused shields of the user. Never throws (0 when unknown). */
async function shieldsLeft(userId, opts = {}) {
  const d = deps(opts);
  if (!ready(d.now())) return 0;
  try {
    const { data, error } = await d.db().from("daily_wheel_spins").select("id, expires_at").eq("user_id", userId).eq("reward", "shd").eq("status", "ready").gt("expires_at", new Date(d.now()).toISOString()).limit(20);
    if (error) return 0;
    return (data || []).length;
  } catch {
    return 0;
  }
}

/** Use one shield (oldest expiry first) for a restore with `peerName`. Returns true when used. */
async function consumeShield(userId, { peerName = null, peerId = null } = {}, opts = {}) {
  const d = deps(opts);
  try {
    const { data } = await d.db().from("daily_wheel_spins").select(SPIN_COLS).eq("user_id", userId).eq("reward", "shd").eq("status", "ready").gt("expires_at", new Date(d.now()).toISOString()).order("expires_at", { ascending: true }).limit(1);
    const row = (data || [])[0];
    if (!row) return false;
    const meta = { ...(row.meta || {}), usedWith: peerName ? String(peerName).slice(0, 80) : null, peerId: peerId ? String(peerId) : null };
    const up = await d.db().from("daily_wheel_spins").update({ status: "used", used_at: new Date(d.now()).toISOString(), meta }).eq("id", row.id).eq("status", "ready").select("id");
    invalidate(userId);
    return Boolean(Array.isArray(up.data) ? up.data.length : up.data);
  } catch (e) {
    d.log.warn("[daily-wheel] shield use failed:", e?.message || e);
    return false;
  }
}

/* ---- settings ------------------------------------------------------------ */

async function saveSettings(userId, patch = {}, opts = {}) {
  const d = deps(opts);
  if (!ready(d.now())) throw err("not_ready", 503);
  const row = { user_id: userId, updated_at: new Date(d.now()).toISOString() };
  if (typeof patch.notifyReady === "boolean") row.notify_ready = patch.notifyReady;
  const { data, error } = await d.db().from("daily_wheel_users").upsert(row, { onConflict: "user_id" }).select("user_id, notify_ready").maybeSingle();
  if (error) throw dbFail(error, d);
  invalidate(userId);
  return { notifyReady: data ? data.notify_ready === true : row.notify_ready === true };
}

function _reset() {
  notReadyUntil = 0;
  statusCache.clear();
  queues.clear();
}

module.exports = {
  M,
  ready,
  isMissing,
  markNotReady,
  status,
  spin,
  tryOptions,
  useTry,
  activeCoupon,
  claimCoupon,
  releaseCoupon,
  shieldsLeft,
  consumeShield,
  saveSettings,
  invalidate,
  SPIN_COLS,
  _reset,
};
