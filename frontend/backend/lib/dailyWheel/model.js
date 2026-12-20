"use strict";

/**
 * Günlük çark (Dec 2026, owner pick draft A "Olasılık çarkı", docs/design/daily-wheel/): every rule
 * as a pure function. The service (./index.js) reads and writes public.daily_wheel_spins; the
 * client mirror is frontend/src/lib/dailyWheel.js (same rewards, odds and order, parity selftest).
 *
 *  - One free spin per Europe/Istanbul calendar day (00:00 Istanbul), a second one with Descall+.
 *    No paid spins, nothing to lose, points / cosmetics only.
 *  - The result is decided on the server with crypto.randomInt and stored before it is shown;
 *    the same (user, day, seq) always answers the same row (unique key).
 *  - Odds are the same for everyone and sum to 100. Slice size on the wheel = the odds.
 *  - Wheel DesCoin never counts toward the 400 daily earning cap (owner decision).
 */

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const IST_OFFSET_MS = 3 * HOUR_MS; // Turkey has no DST since 2016

const ODDS_VERSION = 1;
const LEDGER_REASON = "daily_wheel";

/** Draft order (odds list). `amount` = DesCoin for coin rewards. */
const REWARDS = Object.freeze([
  Object.freeze({ id: "c15", kind: "coin", amount: 15, odds: 30 }),
  Object.freeze({ id: "c30", kind: "coin", amount: 30, odds: 22 }),
  Object.freeze({ id: "cpn", kind: "coupon", amount: 0, odds: 14 }),
  Object.freeze({ id: "try", kind: "try", amount: 0, odds: 12 }),
  Object.freeze({ id: "c60", kind: "coin", amount: 60, odds: 10 }),
  Object.freeze({ id: "shd", kind: "shield", amount: 0, odds: 8 }),
  Object.freeze({ id: "c150", kind: "coin", amount: 150, odds: 2 }),
  Object.freeze({ id: "rare", kind: "rare", amount: 0, odds: 2 }),
]);
const BY_ID = Object.freeze(Object.fromEntries(REWARDS.map((r) => [r.id, r])));
/** Slices around the wheel, clockwise from the pointer (the client draws this order). */
const WHEEL_ORDER = Object.freeze(["c15", "shd", "c30", "rare", "cpn", "c150", "try", "c60"]);

const COUPON_PCT = 15;
const COUPON_HOURS = 48;
const TRY_PICK_HOURS = 48; // time to choose the item after winning
const TRY_WEAR_HOURS = 24;
const SHIELD_DAYS = 30;
const RARE_FALLBACK = 150; // every piece of this period's sets already owned
const HISTORY_DAYS = 30;

function istDay(now = Date.now()) {
  const t = typeof now === "number" ? now : Date.parse(now);
  if (!Number.isFinite(t)) return null;
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function istHour(now = Date.now()) {
  return new Date(now + IST_OFFSET_MS).getUTCHours();
}

/** Start of an Istanbul calendar day, in ms. */
function dayStartMs(day) {
  const t = Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(t) ? t - IST_OFFSET_MS : NaN;
}

/** Next 00:00 Istanbul after `now`, in ms. */
function nextResetMs(now = Date.now()) {
  return dayStartMs(istDay(now)) + DAY_MS;
}

/** Next `hour`:00 Istanbul strictly after `now`, in ms. */
function nextIstHourMs(hour, now = Date.now()) {
  const at = dayStartMs(istDay(now)) + hour * HOUR_MS;
  return at > now ? at : at + DAY_MS;
}

function monthOf(day) {
  return String(day || "").slice(0, 7);
}

function spinsAllowed({ plus = false } = {}) {
  return plus ? 2 : 1;
}

function oddsTotal() {
  return REWARDS.reduce((a, r) => a + r.odds, 0);
}

/**
 * The reward for one draw. `randInt(max)` answers an integer in [0, max) (crypto.randomInt on
 * the server). Walks the cumulative odds in the draft order.
 */
function pickReward(randInt) {
  const total = oddsTotal();
  const n = Number(randInt(total));
  if (!Number.isInteger(n) || n < 0 || n >= total) throw new Error("bad_draw");
  let acc = 0;
  for (const r of REWARDS) {
    acc += r.odds;
    if (n < acc) return r;
  }
  return REWARDS[REWARDS.length - 1];
}

/** Price with the wheel coupon (whole DesCoin, never below 0). */
function couponPrice(price) {
  const p = Math.max(0, Math.round(Number(price) || 0));
  return Math.max(0, Math.round((p * (100 - COUPON_PCT)) / 100));
}

/** Row fields set when a reward is won (status, expiry, amount). */
function initialRowFields(reward, now = Date.now()) {
  const r = BY_ID[reward] || null;
  if (!r) throw new Error("bad_reward");
  if (r.kind === "coin") return { status: "pending", amount: r.amount, expires_at: null };
  if (r.kind === "rare") return { status: "pending", amount: 0, expires_at: null };
  if (r.kind === "coupon") return { status: "ready", amount: 0, expires_at: new Date(now + COUPON_HOURS * HOUR_MS).toISOString() };
  if (r.kind === "try") return { status: "ready", amount: 0, expires_at: new Date(now + TRY_PICK_HOURS * HOUR_MS).toISOString() };
  return { status: "ready", amount: 0, expires_at: new Date(now + SHIELD_DAYS * DAY_MS).toISOString() };
}

function ms(v) {
  if (v == null) return null;
  const t = typeof v === "number" ? v : Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/**
 * What the owner sees for one spin row. state:
 *   added    DesCoin / cosmetic is in (coin, rare)
 *   pending  granted soon (a grant that failed is retried on the next read)
 *   waiting  coupon / try-on / shield not used yet (expiresAt)
 *   wearing  try-on item worn until trialUntil
 *   used     coupon used, shield used, try-on over
 *   expired  not used in time
 */
function viewOf(row, now = Date.now()) {
  if (!row) return null;
  const r = BY_ID[row.reward];
  if (!r) return null;
  const exp = ms(row.expires_at);
  const trialUntil = ms(row.trial_until);
  let state;
  if (row.status === "pending") state = "pending";
  else if (row.status === "done") state = r.kind === "try" ? "used" : "added";
  else if (row.status === "used") state = r.kind === "try" && trialUntil != null && trialUntil > now ? "wearing" : "used";
  else if (row.status === "expired") state = "expired";
  else if (row.status === "ready") state = exp != null && exp <= now ? "expired" : "waiting";
  else state = "pending";
  const meta = row.meta && typeof row.meta === "object" ? row.meta : {};
  return {
    id: String(row.id),
    reward: r.id,
    kind: r.kind,
    day: row.day,
    seq: Number(row.seq) || 1,
    plus: Boolean(row.plus),
    at: row.created_at || null,
    amount: Number(row.amount) || 0,
    itemId: row.item_id != null ? String(row.item_id) : null,
    fallback: meta.fallback === true,
    expiresAt: exp != null ? new Date(exp).toISOString() : null,
    trialUntil: trialUntil != null ? new Date(trialUntil).toISOString() : null,
    usedAt: row.used_at || null,
    usedWith: typeof meta.usedWith === "string" ? meta.usedWith.slice(0, 80) : null,
    state,
  };
}

/** Month summary of the history list: spins, DesCoin won, coupons won (this Istanbul month). */
function monthSummary(rows, now = Date.now()) {
  const month = monthOf(istDay(now));
  const out = { month, spins: 0, coins: 0, coupons: 0 };
  for (const row of rows || []) {
    if (monthOf(row.day) !== month) continue;
    out.spins += 1;
    const r = BY_ID[row.reward];
    if (!r) continue;
    if (r.kind === "coin" || (r.kind === "rare" && Number(row.amount) > 0)) {
      if (row.status === "done") out.coins += Number(row.amount) || 0;
    }
    if (r.kind === "coupon") out.coupons += 1;
  }
  return out;
}

/** Public odds payload (shown on every surface). */
function oddsPayload() {
  return {
    version: ODDS_VERSION,
    order: WHEEL_ORDER.slice(),
    rewards: REWARDS.map((r) => ({ id: r.id, kind: r.kind, amount: r.amount, odds: r.odds })),
    couponPct: COUPON_PCT,
    couponHours: COUPON_HOURS,
    tryHours: TRY_WEAR_HOURS,
  };
}

/**
 * Today's state for the owner: spins used / allowed, the next spin's seq (null when none left),
 * reset time.
 */
function todayState(todayRows, { plus = false, now = Date.now() } = {}) {
  const allowed = spinsAllowed({ plus });
  const seqs = new Set((todayRows || []).map((r) => Number(r.seq) || 1));
  const used = seqs.size;
  let nextSeq = null;
  for (let s = 1; s <= allowed; s += 1) {
    if (!seqs.has(s)) {
      nextSeq = s;
      break;
    }
  }
  return { allowed, used, left: Math.max(0, allowed - used), nextSeq, resetsAt: new Date(nextResetMs(now)).toISOString() };
}

/** Idempotency key of a spin's DesCoin credit (one ledger row per spin). */
function creditKey(userId, day, seq) {
  return `wheel:${userId}:${day}:${seq}`;
}

module.exports = {
  DAY_MS,
  HOUR_MS,
  ODDS_VERSION,
  LEDGER_REASON,
  REWARDS,
  BY_ID,
  WHEEL_ORDER,
  COUPON_PCT,
  COUPON_HOURS,
  TRY_PICK_HOURS,
  TRY_WEAR_HOURS,
  SHIELD_DAYS,
  RARE_FALLBACK,
  HISTORY_DAYS,
  istDay,
  istHour,
  dayStartMs,
  nextResetMs,
  nextIstHourMs,
  monthOf,
  spinsAllowed,
  oddsTotal,
  pickReward,
  couponPrice,
  initialRowFields,
  viewOf,
  monthSummary,
  oddsPayload,
  todayState,
  creditKey,
};
