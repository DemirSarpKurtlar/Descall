"use strict";

/**
 * DM serisi (Dec 2026, owner rules): every rule as a pure function. The database functions in
 * supabase/migrations/20261204c_dm_streaks.sql move the pair row; this module only reads it
 * (what a person sees) and holds the numbers.
 *
 *  - A day counts when both wrote (message or poke) on the same Europe/Istanbul calendar day.
 *  - Visible from day 1. Alive while the last full day is today or yesterday.
 *  - Hourglass from 20:00 Istanbul when the chain is alive and today is not done yet.
 *  - Restore within 48 hours after the break began: 1 free a month (+2 with Descall+), then
 *    RESTORE_PRICE DesCoin.
 *  - Milestones 3 ... 1000, each paid to both once per pair; badges at 100 / 500 / 1000.
 */

const DAY_MS = 86400000;
const IST_OFFSET_MS = 3 * 3600000; // Turkey has no DST since 2016

const MILESTONES = Object.freeze([3, 7, 14, 30, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
const MILESTONE_REWARDS = Object.freeze({
  3: 10, 7: 20, 14: 30, 30: 50, 50: 75, 100: 150, 200: 200, 300: 250,
  400: 300, 500: 400, 600: 450, 700: 500, 800: 550, 900: 600, 1000: 1000,
});
const MILESTONE_BADGES = Object.freeze({ 100: "seri100", 500: "seri500", 1000: "seri1000" });

const RESTORE_PRICE = 100;
const FREE_RESTORES = 1;
const PLUS_EXTRA_RESTORES = 2;
const RESTORE_WINDOW_MS = 48 * 3600000;
const RISK_HOUR = 20; // hourglass
const RISK_PUSH_HOUR = 21; // "bitmek üzere" notice
const POKE_GAP_MS = 5 * 60000; // one poke per pair per 5 minutes

function istDay(now = Date.now()) {
  const t = typeof now === "number" ? now : Date.parse(now);
  if (!Number.isFinite(t)) return null;
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function istHour(now = Date.now()) {
  return new Date(now + IST_OFFSET_MS).getUTCHours();
}

function monthOf(day) {
  return String(day || "").slice(0, 7);
}

function dayNum(day) {
  const t = Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(t) ? Math.round(t / DAY_MS) : NaN;
}

function addDays(day, n) {
  const d = dayNum(day);
  if (!Number.isFinite(d)) return null;
  return new Date((d + n) * DAY_MS).toISOString().slice(0, 10);
}

/** Start of an Istanbul calendar day, in ms. */
function dayStartMs(day) {
  return Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`) - IST_OFFSET_MS;
}

/** The restore deadline of a chain whose last full day was `lastDay` (same as the SQL helper). */
function restoreDeadline(lastDay) {
  const start = dayStartMs(addDays(lastDay, 2));
  return Number.isFinite(start) ? start + RESTORE_WINDOW_MS : NaN;
}

function pairKey(a, b) {
  const [x, y] = [String(a), String(b)].sort();
  return { user_a: x, user_b: y, key: `${x}:${y}` };
}

function nextMilestone(count) {
  const n = Number(count) || 0;
  return MILESTONES.find((m) => m > n) || null;
}

/** Flame tier: 0 below the first milestone, then 1 per milestone reached (15 = 1000 days). */
function tierFor(count) {
  const n = Number(count) || 0;
  let tier = 0;
  for (const m of MILESTONES) if (n >= m) tier += 1;
  return tier;
}

function freeRestoreLimit({ plus = false } = {}) {
  return FREE_RESTORES + (plus ? PLUS_EXTRA_RESTORES : 0);
}

function freeRestoresLeft(userRow, day, opts) {
  const limit = freeRestoreLimit(opts);
  const used = userRow && userRow.restore_month === monthOf(day) ? Number(userRow.restores_used) || 0 : 0;
  return Math.max(0, limit - used);
}

/**
 * What `me` sees for one pair row. `now` is ms. Returns null when there is nothing to show
 * (no full day yet and nothing to restore).
 */
function viewFor(row, me, { now = Date.now(), freeLeft = null } = {}) {
  if (!row) return null;
  const today = istDay(now);
  const t = dayNum(today);
  const side = String(row.user_a) === String(me) ? "a" : "b";
  const peerId = String(side === "a" ? row.user_b : row.user_a);
  const last = row.last_day ? dayNum(row.last_day) : NaN;
  const count = Number(row.count) || 0;
  const alive = count > 0 && Number.isFinite(last) && t - last <= 1;
  const doneToday = alive && last === t;
  const aToday = Boolean(row.a_day) && dayNum(row.a_day) === t;
  const bToday = Boolean(row.b_day) && dayNum(row.b_day) === t;
  const meToday = side === "a" ? aToday : bToday;
  const peerToday = side === "a" ? bToday : aToday;

  // A broken chain: booked by the sweeper / a message, or not booked yet (count still > 0).
  let brokenCount = Number(row.broken_count) || 0;
  let until = row.restore_until ? Date.parse(row.restore_until) : NaN;
  if (!alive && count > 0 && Number.isFinite(last)) {
    brokenCount = count;
    until = restoreDeadline(row.last_day);
  }
  const restorable = brokenCount > 0 && Number.isFinite(until) && until > now;
  const shown = alive ? count : 0;
  if (!shown && !restorable) return null;

  const atRisk = alive && !doneToday && istHour(now) >= RISK_HOUR;
  const next = nextMilestone(shown);
  return {
    peerId,
    count: shown,
    best: Math.max(Number(row.best) || 0, shown),
    tier: tierFor(shown),
    status: alive ? (atRisk ? "risk" : "alive") : "broken",
    doneToday,
    meToday,
    peerToday,
    atRisk,
    startedOn: alive ? row.started_on || null : null,
    lastDay: row.last_day || null,
    nextMilestone: next,
    toNext: next ? next - shown : 0,
    nextReward: next ? MILESTONE_REWARDS[next] : 0,
    // When the chain breaks if nobody writes: end of today, or end of tomorrow once today is done.
    endsAt: alive ? new Date(dayStartMs(addDays(today, doneToday ? 2 : 1))).toISOString() : null,
    restore: restorable
      ? { count: brokenCount, until: new Date(until).toISOString(), price: RESTORE_PRICE, freeLeft: freeLeft == null ? null : freeLeft }
      : null,
  };
}

module.exports = {
  DAY_MS,
  MILESTONES,
  MILESTONE_REWARDS,
  MILESTONE_BADGES,
  RESTORE_PRICE,
  FREE_RESTORES,
  PLUS_EXTRA_RESTORES,
  RESTORE_WINDOW_MS,
  RISK_HOUR,
  RISK_PUSH_HOUR,
  POKE_GAP_MS,
  istDay,
  istHour,
  monthOf,
  dayNum,
  addDays,
  dayStartMs,
  restoreDeadline,
  pairKey,
  nextMilestone,
  tierFor,
  freeRestoreLimit,
  freeRestoresLeft,
  viewFor,
};
