"use strict";

/**
 * Günlük çark background work (leader only, opsJobs job "dailyWheel", never under NODE_ENV=test,
 * skipped while the DB breaker is open). It sleeps until the next thing is due, never polls:
 *  - a try-on whose 24 h are over: the 'wheel_trial' inventory row is removed and the item taken
 *    off (only when it was not bought meanwhile; a bought copy is a normal row), status done;
 *  - "Hazır olunca bildir": from 09:00 Istanbul once a day a push to the people who switched it on
 *    and have not spun yet that day (daily_wheel_users.notified_day claims it, one per day).
 * The next wake-up is the earliest of: the next try-on end, the next 09:00, 30 minutes.
 */

const M = require("./model");
const { COPY } = require("../../i18n/dailyWheel");

const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);
const REMIND_FROM_HOUR = 9;
const REMIND_TO_HOUR = 22;
const MAX_SLEEP_MS = 30 * 60000;
const BATCH = 300;

function langOf(lang) {
  const l = String(lang || "").trim();
  if (LANGS.includes(l)) return l;
  const base = l.slice(0, 2).toLowerCase();
  if (base === "pt") return "pt-BR";
  return LANGS.includes(base) ? base : "tr";
}

function rt(lang, key) {
  const entry = COPY[key];
  if (!entry) return key;
  return String(entry[langOf(lang)] ?? entry.en);
}

function deps(over = {}) {
  return {
    now: over.now || (() => Date.now()),
    db: over.db || (() => require("../../db/supabase")),
    push: over.push || ((ids, p) => require("../webPush").sendGrowthPush(ids, p)),
    unequip: over.unequip || ((uid, ids) => require("../shop2/purchases").unequipIds(uid, ids)),
    broadcast: over.broadcast || (async (uid) => {
      const io = require("../reengage/io").getIo();
      if (io) await require("../shop2/people").broadcastProfile(io, uid);
    }),
    emit: over.emit || require("../reengage/io").emitToUser,
    log: over.log || console,
  };
}

/** Pure: should the reminder run now? (hour window, not run yet for this Istanbul day). */
function reminderDue(now, lastDay) {
  const h = M.istHour(now);
  return h >= REMIND_FROM_HOUR && h < REMIND_TO_HOUR && lastDay !== M.istDay(now);
}

/** Pure: next wake-up in ms from the next try-on end and the reminder state. */
function nextWakeMs(now, { nextTrialEnd = null, remindedDay = null } = {}) {
  const candidates = [now + MAX_SLEEP_MS];
  if (nextTrialEnd != null && Number.isFinite(nextTrialEnd)) candidates.push(Math.max(now + 1000, nextTrialEnd + 500));
  const nineToday = M.dayStartMs(M.istDay(now)) + REMIND_FROM_HOUR * M.HOUR_MS;
  const nextNine = remindedDay === M.istDay(now) || now >= nineToday + (REMIND_TO_HOUR - REMIND_FROM_HOUR) * M.HOUR_MS ? nineToday + M.DAY_MS : Math.max(now + 1000, nineToday);
  candidates.push(nextNine);
  return Math.min(...candidates);
}

/** End try-ons whose 24 h are over. Returns how many ended. */
async function endTrials(opts = {}) {
  const d = deps(opts);
  const nowIso = new Date(d.now()).toISOString();
  const { data, error } = await d.db().from("daily_wheel_spins").select("id, user_id, item_id, trial_until").eq("reward", "try").eq("status", "used").lte("trial_until", nowIso).order("trial_until", { ascending: true }).limit(100);
  if (error || !data?.length) return 0;
  let n = 0;
  for (const row of data) {
    try {
      const uid = String(row.user_id);
      if (row.item_id) {
        const del = await d.db().from("user_inventory").delete().eq("user_id", uid).eq("item_id", row.item_id).eq("acquired_via", "wheel_trial").select("id");
        const removed = Array.isArray(del.data) ? del.data.length : 0;
        if (removed > 0) {
          await d.unequip(uid, [String(row.item_id)]).catch(() => null);
          await d.broadcast(uid).catch(() => null);
        }
      }
      await d.db().from("daily_wheel_spins").update({ status: "done" }).eq("id", row.id).eq("status", "used");
      require("./index").invalidate(uid);
      d.emit(uid, "wheel:updated", { trialEnded: String(row.id) });
      n += 1;
    } catch (e) {
      d.log.warn("[daily-wheel] trial end failed:", e?.message || e);
    }
  }
  return n;
}

async function nextTrialEnd(opts = {}) {
  const d = deps(opts);
  const { data, error } = await d.db().from("daily_wheel_spins").select("trial_until").eq("reward", "try").eq("status", "used").order("trial_until", { ascending: true }).limit(1);
  if (error || !data?.length || !data[0].trial_until) return null;
  const t = Date.parse(data[0].trial_until);
  return Number.isFinite(t) ? t : null;
}

/** "Günlük çarkın hazır": one push per person per day, only before their first spin. */
async function remind(opts = {}) {
  const d = deps(opts);
  const now = d.now();
  const day = M.istDay(now);
  let sent = 0;
  for (let round = 0; round < 20; round += 1) {
    const { data, error } = await d.db().from("daily_wheel_users").select("user_id, notified_day").eq("notify_ready", true).or(`notified_day.is.null,notified_day.lt.${day}`).limit(BATCH);
    if (error || !data?.length) break;
    const ids = data.map((r) => String(r.user_id));
    // Claim first (one push per day even with two nodes racing), then skip those who spun today.
    await d.db().from("daily_wheel_users").update({ notified_day: day }).in("user_id", ids);
    const spun = await d.db().from("daily_wheel_spins").select("user_id").eq("day", day).in("user_id", ids);
    const done = new Set((spun.data || []).map((r) => String(r.user_id)));
    const to = ids.filter((id) => !done.has(id));
    if (to.length) {
      try {
        await d.push(to, {
          type: "daily-wheel-ready",
          tag: `daily-wheel-${day}`,
          deepLink: "/?wheel=1",
          texts: (l) => ({ title: rt(l, "readyTitle"), body: rt(l, "readyBody") }),
        });
        sent += to.length;
      } catch (e) {
        d.log.warn("[daily-wheel] ready push failed:", e?.message || e);
      }
    }
    if (data.length < BATCH) break;
  }
  return sent;
}

let timer = null;
let remindedDay = null;
let started = false;

function schedule(at) {
  if (!started) return;
  clearTimeout(timer);
  const wait = Math.max(1000, Math.min(MAX_SLEEP_MS, at - Date.now()));
  timer = setTimeout(run, wait);
  timer.unref?.();
}

async function run() {
  const job = require("../opsJobs").job("dailyWheel", { everyMs: MAX_SLEEP_MS, where: "leader" });
  let nextEnd = null;
  if (job.gate({ leader: true, breaker: true }) && require("./index").ready()) {
    await job.run(async () => {
      await endTrials();
      const now = Date.now();
      if (reminderDue(now, remindedDay)) {
        await remind();
        remindedDay = M.istDay(now);
      }
      nextEnd = await nextTrialEnd();
    }, { onError: (e) => console.warn("[daily-wheel] sweep failed:", e?.message || e) });
  }
  schedule(nextWakeMs(Date.now(), { nextTrialEnd: nextEnd, remindedDay }));
}

/** A new try-on on this node: wake up for its end if that is sooner. */
function wake(at) {
  if (!started || !Number.isFinite(at)) return;
  schedule(nextWakeMs(Date.now(), { nextTrialEnd: at, remindedDay }));
}

function start() {
  if (started || process.env.NODE_ENV === "test" || process.env.DAILY_WHEEL_SWEEPER === "off") return;
  started = true;
  schedule(Date.now() + 45_000);
}

module.exports = { LANGS, rt, langOf, reminderDue, nextWakeMs, endTrials, nextTrialEnd, remind, start, wake, REMIND_FROM_HOUR, REMIND_TO_HOUR, MAX_SLEEP_MS };
