"use strict";

/**
 * DesCoin — server-authoritative in-app currency.
 *
 * Design goals (per product spec): coins are earned by *genuinely* spending
 * time in the app — talking in a voice/video call, messaging, screen
 * sharing — never by a client simply claiming an amount. Every credit is:
 *   1. Gated on a fact the server itself already tracks (an active call /
 *      screen-share session with real participants), never on trusting the
 *      client's word alone.
 *   2. Rate-limited per hour/day per activity type AND by a global daily cap,
 *      computed by summing this user's own ledger rows — so replaying or
 *      spamming the same event stops paying out once the cap is hit.
 *   3. Logged to `descoin_ledger` (immutable audit trail) with the exact
 *      reason + context, so admins can review or reverse anomalies.
 *
 * Balance updates use optimistic concurrency (compare-and-swap on
 * users.descoin_balance) instead of a blind increment, so two concurrent
 * credits/debits for the same user can't race each other into an incorrect
 * balance.
 */

const supabase = require("../db/supabase");

const CAPS = {
  // Growth 3B (lib/reengage/streaks.js): today's three tasks (15 + 25 + 25) and the shared
  // streak bonus (+10). Paid once per task / day; still bound by the global daily cap.
  reengage_task: { perHour: 75, perDay: 75 },
  voice_activity: { perHour: 30, perDay: 180 },
  screenshare_activity: { perHour: 40, perDay: 220 },
  // Messages: the hour is the clock hour (14:00-14:59), not a rolling 60 minutes. A rolling
  // window let one coin back in each time an old one aged out, which looked like a hidden
  // slowdown after 30; now it is 30 per clock hour, shown in the wallet with its reset time.
  message_activity: { perHour: 30, perDay: 60, hourBucket: "clock" },
  // "Başla panosu" checklist (lib/onboarding): 160 in total, once per account per step
  // (onboarding_rewards primary key); still bound by the global daily cap.
  onboarding_reward: { perHour: 160, perDay: 160 },
};

const GLOBAL_DAILY_CAP = 400;
const UNCAPPED_REASONS = new Set([
  "admin_grant",
  "admin_revoke",
  "shop_purchase",
  "referral_invite",
  "referral_welcome",
  // Davet Merkezi (lib/referrals): 3 / 10 / 25 friend milestones, and an admin taking a
  // paid invite reward back.
  "referral_milestone",
  "referral_revoke",
  "daily_claim",
  "streak_bonus",
  "dm_streak_milestone",
  // Günlük çark (lib/dailyWheel): owner decision, never part of the 400 earning cap.
  "daily_wheel",
]);

/** Base DesCoin for claiming the daily reward. Streak bonus stacks on top. */
const DAILY_CLAIM_BASE = 40;
const DAILY_STREAK_BONUS_PER_DAY = 5;
const DAILY_STREAK_BONUS_CAP = 50;
const REFERRAL_INVITER_REWARD = 100;
const REFERRAL_INVITEE_REWARD = 50;

/**
 * creditCapped() reads the user's recent ledger sums, decides how much room
 * is left under the caps, then writes — three separate round trips with no
 * database-level lock between them. Two heartbeats/messages arriving close
 * together (e.g. a client hammering the socket) can each read the same
 * "room left" before either has written, so each gets credited independently
 * and the cap is exceeded. Serializing per-user calls through this queue
 * closes that race without needing a DB-level advisory lock.
 */
const userQueues = new Map();
function withUserQueue(userId, fn) {
  const previous = userQueues.get(userId) || Promise.resolve();
  const next = previous.then(fn, fn).finally(() => {
    if (userQueues.get(userId) === next) userQueues.delete(userId);
  });
  userQueues.set(userId, next);
  return next;
}

function clockHourStart(now = Date.now()) {
  const d = new Date(now);
  d.setUTCMinutes(0, 0, 0);
  return d;
}

function nextClockHourIso(now = Date.now()) {
  return new Date(clockHourStart(now).getTime() + 3600_000).toISOString();
}

function nextUtcMidnightIso(now = Date.now()) {
  const d = new Date(now);
  d.setUTCHours(24, 0, 0, 0);
  return d.toISOString();
}

/** Where this reason's hourly window starts: the clock hour, or 60 minutes ago. */
function hourWindowStartIso(caps, now = Date.now()) {
  return caps?.hourBucket === "clock" ? clockHourStart(now).toISOString() : new Date(now - 3600_000).toISOString();
}

/** When the cap that stopped a credit opens again (null for a rolling hour: it trickles). */
function capResetAt(caps, capped, now = Date.now()) {
  if (capped === "hour") return caps?.hourBucket === "clock" ? nextClockHourIso(now) : null;
  if (capped === "day" || capped === "global") return nextUtcMidnightIso(now);
  return null;
}

function todayStartIso() {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

async function getBalance(userId) {
  const { data, error } = await supabase
    .from("users")
    .select("descoin_balance")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data?.descoin_balance ?? 0;
}

// Freeze flags change only through setWalletFrozen (admin), so a short memory saves a users
// read on every earning tick. Another node's change shows up within FROZEN_TTL_MS.
const FROZEN_TTL_MS = 30_000;
const frozenCache = new Map(); // userId -> { at, frozen }
const frozenCacheOn = process.env.NODE_ENV !== "test";

async function isWalletFrozen(userId) {
  const key = String(userId);
  if (frozenCacheOn) {
    const hit = frozenCache.get(key);
    if (hit && Date.now() - hit.at < FROZEN_TTL_MS) return hit.frozen;
  }
  const frozen = await readWalletFrozen(userId);
  if (frozenCacheOn) {
    frozenCache.set(key, { at: Date.now(), frozen });
    if (frozenCache.size > 20_000) frozenCache.delete(frozenCache.keys().next().value);
  }
  return frozen;
}

async function readWalletFrozen(userId) {
  const { data, error } = await supabase
    .from("users")
    .select("descoin_frozen")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    const msg = String(error.message || "");
    if (/column .* does not exist/i.test(msg) || /schema cache/i.test(msg) || error.code === "42703") {
      return false;
    }
    throw error;
  }
  return Boolean(data?.descoin_frozen);
}

async function setWalletFrozen(userId, frozen) {
  const { data, error } = await supabase
    .from("users")
    .update({ descoin_frozen: Boolean(frozen) })
    .eq("id", userId)
    .select("id, descoin_frozen, descoin_balance")
    .maybeSingle();
  if (error) throw error;
  frozenCache.delete(String(userId));
  return {
    frozen: Boolean(data?.descoin_frozen),
    balance: data?.descoin_balance ?? 0,
  };
}

function isAdminWalletReason(reason) {
  return reason === "admin_grant" || reason === "admin_revoke";
}

/** Refunds must land even if the wallet was frozen between debit and grant. */
function bypassesWalletFreeze(reason) {
  // referral_revoke is an admin taking an invite reward back: it must land on a frozen wallet too.
  return isAdminWalletReason(reason) || reason === "shop_refund" || reason === "referral_revoke";
}

async function assertWalletWritable(userId, reason) {
  if (bypassesWalletFreeze(reason)) return;
  if (await isWalletFrozen(userId)) {
    const err = new Error("WALLET_FROZEN");
    err.code = "WALLET_FROZEN";
    throw err;
  }
}

/**
 * The daily 400 cap (and "Bugünkü kazanç" in the wallet / end-of-call summary) counts ONLY
 * activity earnings: talking, screen sharing and messages. Everything else that adds coins
 * (purchase refunds, promo codes, Descall+ gifts, admin grants, referral rewards, the daily
 * claim and its streak bonus) is a reward, not earning, and never uses up the room: an admin
 * grant of 500 used to stop every call from earning for the rest of the day.
 */
const ACTIVITY_REASONS = Object.freeze(["voice_activity", "screenshare_activity", "message_activity"]);
const EXCLUDED_FROM_EARNING_CAP = new Set([
  "shop_refund",
  "promo",
  "premium_gift",
  "admin_grant",
  "referral_invite",
  "referral_welcome",
  "referral_milestone",
  "daily_claim",
  "streak_bonus",
  "dm_streak_milestone",
  "daily_wheel",
]);

// Today's positive rows per user, kept for a minute (see lib/descoinTodayCache.js).
// Off under NODE_ENV=test unless DESCOIN_TODAY_CACHE=on: integration tests write the
// ledger directly and expect the next read to see it.
const todayCacheOn =
  process.env.DESCOIN_TODAY_CACHE === "on" ||
  (process.env.NODE_ENV !== "test" && process.env.DESCOIN_TODAY_CACHE !== "off");
const todayCache = require("./descoinTodayCache").createTodayCache({
  load: async (userId, sinceIso) => {
    const { data, error } = await supabase
      .from("descoin_ledger")
      .select("amount, reason, created_at")
      .eq("user_id", userId)
      .gt("amount", 0)
      .gte("created_at", sinceIso)
      .limit(5000);
    if (error) throw error;
    return data || [];
  },
});

function sumFilter(reason) {
  if (reason) return (r) => r === reason;
  return (r) => ACTIVITY_REASONS.includes(r) && !EXCLUDED_FROM_EARNING_CAP.has(r);
}

async function sumCreditsSince(userId, sinceIso, reason = null) {
  if (todayCacheOn) {
    const cached = await todayCache.sumSince(userId, sinceIso, sumFilter(reason));
    if (cached != null) return cached;
  }
  let query = supabase
    .from("descoin_ledger")
    .select(reason ? "amount" : "amount, reason")
    .eq("user_id", userId)
    .gt("amount", 0)
    .gte("created_at", sinceIso);
  // The global total reads only the activity reasons (see ACTIVITY_REASONS).
  query = reason ? query.eq("reason", reason) : query.in("reason", ACTIVITY_REASONS);
  const { data, error } = await query;
  if (error) throw error;
  return (data || []).reduce((sum, row) => {
    if (!reason && EXCLUDED_FROM_EARNING_CAP.has(row.reason)) return sum;
    return sum + row.amount;
  }, 0);
}

/** Optimistic-concurrency balance mutation. Throws INSUFFICIENT_BALANCE on overdraw. */
async function applyDelta(userId, delta) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { data: row, error } = await supabase
      .from("users")
      .select("descoin_balance")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw error;
    const current = row?.descoin_balance ?? 0;
    const next = current + delta;
    if (next < 0) throw new Error("INSUFFICIENT_BALANCE");

    const { data: updated, error: updateError } = await supabase
      .from("users")
      .update({ descoin_balance: next })
      .eq("id", userId)
      .eq("descoin_balance", current)
      .select("descoin_balance")
      .maybeSingle();
    if (updateError) throw updateError;
    if (updated) return updated.descoin_balance;
    // Someone else updated the balance between our read and write — retry.
  }
  throw new Error("BALANCE_UPDATE_CONFLICT");
}

async function writeLedger(userId, amount, reason, meta, balanceAfter, message = null) {
  const insertRow = {
    user_id: userId,
    amount,
    reason,
    meta: meta || {},
    balance_after: balanceAfter,
  };
  // Admin grants carrying a message get the same deferred-popup treatment
  // as item gifts: notified_at stays NULL until the recipient's socket has
  // actually shown the celebratory popup (see socket/handlers.js on connect).
  if (message) {
    insertRow.message = message;
    insertRow.notified_at = null;
  }
  const { data, error } = await supabase.from("descoin_ledger").insert(insertRow).select("id").maybeSingle();
  if (error) throw error;
  return data?.id || null;
}

/**
 * Applies a balance delta and writes the matching ledger row. The audit
 * trail must never drift from the balance it explains, so if the ledger
 * write fails after the balance already moved, we compensate by reversing
 * the delta before rethrowing — callers can trust that either both sides
 * of the change land, or neither does.
 */
async function applyDeltaWithLedger(userId, delta, reason, meta, message = null) {
  const balance = await applyDelta(userId, delta);
  let ledgerId = null;
  try {
    ledgerId = await writeLedger(userId, delta, reason, meta, balance, message);
    if (todayCacheOn && delta > 0) todayCache.note(userId, delta, reason);
  } catch (ledgerError) {
    try {
      await applyDelta(userId, -delta);
    } catch (rollbackError) {
      console.error(
        `[descoin] CRITICAL: ledger write failed for user ${userId} and rollback also failed — balance may be out of sync with the ledger.`,
        rollbackError
      );
    }
    throw ledgerError;
  }
  return { balance, ledgerId };
}

/** Uncapped credit — used for admin grants and purchase refunds only. An optional
 * `message` makes this behave like an item gift: it's stored on the ledger row and
 * surfaced via a celebratory popup (delivered live or on next connect). */
async function credit(userId, amount, reason, meta = {}, message = null) {
  const wholeAmount = Math.max(0, Math.floor(Number(amount) || 0));
  if (wholeAmount <= 0) return { credited: 0, balance: await getBalance(userId), ledgerId: null };
  await assertWalletWritable(userId, reason);
  const { balance, ledgerId } = await applyDeltaWithLedger(userId, wholeAmount, reason, meta, message);
  return { credited: wholeAmount, balance, ledgerId };
}

/** Debit for shop purchases / admin revokes. Throws INSUFFICIENT_BALANCE on overdraw. */
async function debit(userId, amount, reason, meta = {}) {
  const wholeAmount = Math.max(0, Math.floor(Number(amount) || 0));
  if (wholeAmount <= 0) throw new Error("INVALID_AMOUNT");
  await assertWalletWritable(userId, reason);
  const { balance } = await applyDeltaWithLedger(userId, -wholeAmount, reason, meta);
  return { debited: wholeAmount, balance };
}

/**
 * Server-authoritative, rate-limited earning. Callers pass a `reason` that
 * must already be call/message-verified (see socket handlers) — this
 * function's only job is enforcing the anti-farm caps before crediting.
 * Silently clamps to whatever room remains instead of erroring, so a
 * legitimate heartbeat right at the cap boundary still gets a partial coin
 * instead of nothing.
 */
async function creditCapped(userId, amount, reason, meta = {}) {
  const caps = CAPS[reason];
  if (!caps) throw new Error(`Unknown capped DesCoin reason: ${reason}`);

  const result = await withUserQueue(userId, async () => {
    if (await isWalletFrozen(userId)) {
      return { credited: 0, capped: "frozen", balance: await getBalance(userId) };
    }
    const [hourSum, daySum, globalDaySum] = await Promise.all([
      sumCreditsSince(userId, hourWindowStartIso(caps), reason),
      sumCreditsSince(userId, todayStartIso(), reason),
      sumCreditsSince(userId, todayStartIso()),
    ]);

    const hourRoom = caps.perHour != null ? caps.perHour - hourSum : Infinity;
    const dayRoom = caps.perDay != null ? caps.perDay - daySum : Infinity;
    const globalRoom = GLOBAL_DAILY_CAP - globalDaySum;

    const room = Math.floor(Math.min(amount, hourRoom, dayRoom, globalRoom));
    if (room <= 0) {
      const capped = hourRoom <= 0 ? "hour" : dayRoom <= 0 ? "day" : "global";
      return {
        credited: 0,
        capped,
        resetAt: capResetAt(caps, capped),
        used: capped === "hour" ? hourSum : capped === "day" ? daySum : globalDaySum,
        limit: capped === "hour" ? caps.perHour : capped === "day" ? caps.perDay : GLOBAL_DAILY_CAP,
        balance: await getBalance(userId),
      };
    }

    const { balance } = await applyDeltaWithLedger(userId, room, reason, meta);
    return { credited: room, capped: null, balance };
  });
  observeForAntibot(userId, reason, result);
  return result;
}

/**
 * DesCoin anti-bot Faz 0 (monitor only): report the *finished* credit
 * decision so cap hits and "would withhold" amounts can be counted. Runs after
 * the credit, never changes `result`, and can never throw into the caller.
 */
function observeForAntibot(userId, reason, result) {
  try {
    require("./descoinAntibot").observeCredit(userId, reason, result?.credited || 0, result?.capped || null);
  } catch {
    /* monitoring must never affect earning */
  }
}

async function getLedger(userId, { limit = 50 } = {}) {
  const capped = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const { data, error } = await supabase
    .from("descoin_ledger")
    .select("id, amount, reason, meta, balance_after, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(capped);
  if (error) throw error;
  return data || [];
}

/**
 * Admin DesCoin grants that carried a message and haven't shown their
 * celebratory popup yet — same deferred-delivery pattern as shop gifts
 * (grantedBy offline at grant time, or predating this feature).
 */
async function getUnnotifiedGrants(userId) {
  const { data, error } = await supabase
    .from("descoin_ledger")
    .select("id, amount, message, meta, created_at")
    .eq("user_id", userId)
    .eq("reason", "admin_grant")
    .not("message", "is", null)
    .is("notified_at", null)
    .order("created_at", { ascending: true });
  if (error) throw error;
  const rows = data || [];
  if (!rows.length) return [];

  const granterIds = [...new Set(rows.map((r) => r.meta?.by).filter(Boolean))];
  const { data: granters } = granterIds.length
    ? await supabase.from("users").select("id, username").in("id", granterIds)
    : { data: [] };
  const granterById = new Map((granters || []).map((u) => [u.id, u]));

  return rows.map((row) => ({
    ledgerId: row.id,
    amount: row.amount,
    message: row.message,
    from: row.meta?.by ? granterById.get(row.meta.by) || null : null,
  }));
}

async function markGrantsNotified(ledgerIds) {
  if (!ledgerIds || !ledgerIds.length) return;
  const { error } = await supabase
    .from("descoin_ledger")
    .update({ notified_at: new Date().toISOString() })
    .in("id", ledgerIds);
  if (error) throw error;
}

function utcDateString(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function yesterdayUtcDateString(d = new Date()) {
  const y = new Date(d.getTime() - 24 * 3600_000);
  return y.toISOString().slice(0, 10);
}

/**
 * Snapshot of daily claim + activity progress for the shop retention card.
 */
async function getDailyStatus(userId) {
  const { data: user, error } = await supabase
    .from("users")
    .select("descoin_balance, descoin_streak, descoin_last_daily_claim")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;

  const today = utcDateString();
  const lastClaim = user?.descoin_last_daily_claim || null;
  const claimedToday = lastClaim === today;
  const streak = Number(user?.descoin_streak) || 0;
  const nextStreak = claimedToday
    ? streak
    : lastClaim === yesterdayUtcDateString()
      ? streak + 1
      : 1;
  const streakBonus = Math.min(
    DAILY_STREAK_BONUS_CAP,
    Math.max(0, (claimedToday ? streak : nextStreak) - 1) * DAILY_STREAK_BONUS_PER_DAY
  );
  const claimAmount = DAILY_CLAIM_BASE + (claimedToday ? streakBonus : Math.min(
    DAILY_STREAK_BONUS_CAP,
    Math.max(0, nextStreak - 1) * DAILY_STREAK_BONUS_PER_DAY
  ));

  const [voiceToday, messageToday, screenshareToday, globalToday, messageHour] = await Promise.all([
    sumCreditsSince(userId, todayStartIso(), "voice_activity"),
    sumCreditsSince(userId, todayStartIso(), "message_activity"),
    sumCreditsSince(userId, todayStartIso(), "screenshare_activity"),
    sumCreditsSince(userId, todayStartIso()),
    sumCreditsSince(userId, hourWindowStartIso(CAPS.message_activity), "message_activity"),
  ]);

  return {
    balance: user?.descoin_balance ?? 0,
    streak,
    lastClaimDate: lastClaim,
    claimedToday,
    claimAmount: claimedToday ? 0 : claimAmount,
    baseAmount: DAILY_CLAIM_BASE,
    streakBonus: claimedToday ? 0 : Math.min(
      DAILY_STREAK_BONUS_CAP,
      Math.max(0, nextStreak - 1) * DAILY_STREAK_BONUS_PER_DAY
    ),
    goals: {
      voice: { earned: voiceToday, cap: CAPS.voice_activity.perDay },
      message: {
        earned: messageToday,
        cap: CAPS.message_activity.perDay,
        hourEarned: messageHour,
        hourCap: CAPS.message_activity.perHour,
        hourResetAt: nextClockHourIso(),
        resetAt: nextUtcMidnightIso(),
      },
      screenshare: { earned: screenshareToday, cap: CAPS.screenshare_activity.perDay },
      global: { earned: globalToday, cap: GLOBAL_DAILY_CAP },
    },
  };
}

/** Today's activity earnings (UTC day) per capped reason plus the global total. */
async function getTodayEarnings(userId) {
  const since = todayStartIso();
  const [voice, screenshare, global] = await Promise.all([
    sumCreditsSince(userId, since, "voice_activity"),
    sumCreditsSince(userId, since, "screenshare_activity"),
    sumCreditsSince(userId, since),
  ]);
  return { voice, screenshare, global };
}

const CALL_REASONS = ["voice_activity", "screenshare_activity"];
const CALL_STREAK_MAX_DAYS = 60;

/**
 * Call streak for the end-of-call summary: how many UTC days in a row, ending
 * today, have at least one voice / screen share earning. Days are checked in
 * parallel batches of 7 (one tiny indexed query each), at most 60 days back.
 */
async function getCallStreakDays(userId, { now = Date.now() } = {}) {
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);
  const startMs = dayStart.getTime();
  const DAY = 86_400_000;
  const hasEarning = async (i) => {
    const from = new Date(startMs - i * DAY).toISOString();
    const to = new Date(startMs - (i - 1) * DAY).toISOString();
    const { data, error } = await supabase
      .from("descoin_ledger")
      .select("id")
      .eq("user_id", userId)
      .in("reason", CALL_REASONS)
      .gt("amount", 0)
      .gte("created_at", from)
      .lt("created_at", to)
      .limit(1);
    if (error) throw error;
    return Array.isArray(data) && data.length > 0;
  };
  let streak = 0;
  for (let batch = 0; batch < CALL_STREAK_MAX_DAYS; batch += 7) {
    const days = [];
    for (let i = batch; i < Math.min(batch + 7, CALL_STREAK_MAX_DAYS); i += 1) days.push(i);
    const hits = await Promise.all(days.map(hasEarning));
    for (const hit of hits) {
      if (!hit) return streak;
      streak += 1;
    }
  }
  return streak;
}

/**
 * Claim once-per-UTC-day DesCoin. Continues streak if yesterday was claimed.
 */
async function claimDaily(userId) {
  return withUserQueue(userId, async () => {
    const { data: user, error } = await supabase
      .from("users")
      .select("descoin_streak, descoin_last_daily_claim")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw error;
    if (await isWalletFrozen(userId)) {
      const err = new Error("WALLET_FROZEN");
      err.code = "WALLET_FROZEN";
      throw err;
    }

    const today = utcDateString();
    const lastClaim = user?.descoin_last_daily_claim || null;
    if (lastClaim === today) {
      const status = await getDailyStatus(userId);
      return { claimed: false, alreadyClaimed: true, ...status };
    }

    const prevStreak = Number(user?.descoin_streak) || 0;
    const nextStreak = lastClaim === yesterdayUtcDateString() ? prevStreak + 1 : 1;
    const streakBonus = Math.min(
      DAILY_STREAK_BONUS_CAP,
      Math.max(0, nextStreak - 1) * DAILY_STREAK_BONUS_PER_DAY
    );
    const amount = DAILY_CLAIM_BASE + streakBonus;

    // Compare-and-swap on the stored claim date: the in-process queue does not cover
    // several backend instances (or a restart mid-claim), so two claims could both
    // credit. Only the request that moves the date from lastClaim to today credits.
    let claimQuery = supabase
      .from("users")
      .update({
        descoin_streak: nextStreak,
        descoin_last_daily_claim: today,
      })
      .eq("id", userId);
    claimQuery = lastClaim == null
      ? claimQuery.is("descoin_last_daily_claim", null)
      : claimQuery.eq("descoin_last_daily_claim", lastClaim);
    const { data: claimedRows, error: updateError } = await claimQuery.select("id");
    if (updateError) throw updateError;
    if (!(Array.isArray(claimedRows) ? claimedRows.length : claimedRows)) {
      const status = await getDailyStatus(userId);
      return { claimed: false, alreadyClaimed: true, ...status };
    }

    let result;
    try {
      result = await credit(userId, amount, "daily_claim", {
        streak: nextStreak,
        base: DAILY_CLAIM_BASE,
        streakBonus,
      });
    } catch (creditError) {
      // The date is already "today", so a failed credit would lock the user
      // out of the reward until tomorrow. Put the streak back and rethrow;
      // credit() has already reversed the balance if the ledger write failed.
      try {
        await supabase
          .from("users")
          .update({
            descoin_streak: prevStreak,
            descoin_last_daily_claim: lastClaim,
          })
          .eq("id", userId)
          .eq("descoin_last_daily_claim", today);
      } catch (rollbackError) {
        console.error(
          `[descoin] CRITICAL: daily claim credit failed for user ${userId} and streak rollback also failed.`,
          rollbackError
        );
      }
      throw creditError;
    }

    return {
      claimed: true,
      alreadyClaimed: false,
      credited: result.credited,
      balance: result.balance,
      streak: nextStreak,
      claimAmount: 0,
      baseAmount: DAILY_CLAIM_BASE,
      streakBonus,
      goals: (await getDailyStatus(userId)).goals,
      claimedToday: true,
      lastClaimDate: today,
    };
  });
}

/**
 * Idempotent writes (growth phase 4, Davet Merkezi; usable by every reward): the ledger row
 * carries meta.idempotencyKey and the database has one unique index on it
 * (20261125b_invite_rewards.sql), so the same key can never move a balance twice, even from
 * two backend nodes. A key already in the ledger returns { duplicate: true } without
 * touching the balance; a race lost inside the ledger insert (23505) is rolled back by
 * applyDeltaWithLedger and reported the same way.
 */
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9:_.-]{6,160}$/;

function isUniqueViolation(err) {
  return String(err?.code || "") === "23505" || /duplicate key/i.test(String(err?.message || ""));
}

async function findByIdempotencyKey(userId, key) {
  const { data, error } = await supabase
    .from("descoin_ledger")
    .select("id, amount, balance_after, created_at")
    .eq("user_id", userId)
    .eq("meta->>idempotencyKey", key)
    .limit(1);
  if (error) throw error;
  return Array.isArray(data) && data.length ? data[0] : null;
}

function assertIdempotencyKey(key) {
  if (!IDEMPOTENCY_KEY_RE.test(String(key || ""))) {
    const err = new Error("INVALID_IDEMPOTENCY_KEY");
    err.code = "INVALID_IDEMPOTENCY_KEY";
    throw err;
  }
}

/** credit() once per key. Returns { credited, balance, ledgerId, duplicate }. */
async function creditIdempotent(userId, amount, reason, idempotencyKey, meta = {}, message = null) {
  assertIdempotencyKey(idempotencyKey);
  return withUserQueue(userId, async () => {
    const prior = await findByIdempotencyKey(userId, idempotencyKey);
    if (prior) return { credited: 0, balance: await getBalance(userId), ledgerId: prior.id, duplicate: true };
    try {
      const out = await credit(userId, amount, reason, { ...meta, idempotencyKey }, message);
      return { ...out, duplicate: false };
    } catch (err) {
      if (isUniqueViolation(err)) return { credited: 0, balance: await getBalance(userId), ledgerId: null, duplicate: true };
      throw err;
    }
  });
}

/**
 * debit() once per key. `partial: true` takes what the wallet still holds instead of
 * failing with INSUFFICIENT_BALANCE (an admin taking back a reward that was partly spent).
 * Returns { debited, requested, balance, duplicate }.
 */
async function debitIdempotent(userId, amount, reason, idempotencyKey, meta = {}, { partial = false } = {}) {
  assertIdempotencyKey(idempotencyKey);
  const requested = Math.max(0, Math.floor(Number(amount) || 0));
  return withUserQueue(userId, async () => {
    const prior = await findByIdempotencyKey(userId, idempotencyKey);
    if (prior) return { debited: 0, requested, balance: await getBalance(userId), duplicate: true };
    let take = requested;
    if (partial) take = Math.min(requested, Math.max(0, await getBalance(userId)));
    if (take <= 0) return { debited: 0, requested, balance: await getBalance(userId), duplicate: false };
    try {
      const out = await debit(userId, take, reason, { ...meta, idempotencyKey, requested });
      return { debited: out.debited, requested, balance: out.balance, duplicate: false };
    } catch (err) {
      if (isUniqueViolation(err)) return { debited: 0, requested, balance: await getBalance(userId), duplicate: true };
      throw err;
    }
  });
}

module.exports = {
  CAPS,
  GLOBAL_DAILY_CAP,
  UNCAPPED_REASONS,
  DAILY_CLAIM_BASE,
  REFERRAL_INVITER_REWARD,
  REFERRAL_INVITEE_REWARD,
  getBalance,
  isWalletFrozen,
  setWalletFrozen,
  credit,
  debit,
  creditCapped,
  capResetAt,
  hourWindowStartIso,
  runSerialized: withUserQueue,
  getLedger,
  getUnnotifiedGrants,
  markGrantsNotified,
  getDailyStatus,
  getTodayEarnings,
  getCallStreakDays,
  claimDaily,
  creditIdempotent,
  debitIdempotent,
  findByIdempotencyKey,
};
