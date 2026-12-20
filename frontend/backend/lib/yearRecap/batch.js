"use strict";

/**
 * Descall Yılın batch (opsJobs "yearRecapBatch"): computes one summary row per person for the
 * period (model.PERIOD). Leader only, skipped while the DB breaker is open, never under
 * NODE_ENV=test, YEAR_RECAP_BATCH=off disables it.
 *
 *   - sleeps (no database read) until the period is over (15 Dec 00:00 Istanbul)
 *   - runs only in the quiet hours (01:00-07:00 Istanbul) unless the owner started a run from
 *     Yönetici Paneli (runNow); between pages it rests PAGE_REST_MS
 *   - pages of PAGE people (year_recap_candidates: 10+ active days, no admins, no banned or
 *     deleted accounts), the cursor is kept in year_recap_runs so a restart or a new leader
 *     continues where the last one stopped
 *   - at the end: year_recap_rank (percent ranks), finished_at, then the notice job is woken
 *   - once finished it sleeps 6 hours at a time without reading anything (the `done` flag),
 *     and stops for good after the recap is no longer shown (31 Jan)
 */

const M = require("./model");

const PAGE = 25;
const PAGE_REST_MS = 3000;
const IDLE_MS = 6 * 3600_000;
const NOT_READY_MS = 10 * 60000;
const WAKE_CHANNEL = "yr:run";
const QUIET_FROM = 1;
const QUIET_TO = 7;

let D = {
  now: () => Date.now(),
  store: require("./store"),
  service: () => require("./index"),
  notify: () => require("./notify"),
};
let timer = null;
let dueAt = 0;
let started = false;
let job = null;
let running = false;
let done = false;
let forced = false;

function configure(over = {}) {
  D = { ...D, ...over };
}

/** Is `now` inside the quiet hours (Istanbul)? */
function inQuietHours(now) {
  const h = M.istHourOf(now);
  return h >= QUIET_FROM && h < QUIET_TO;
}

/** Ms until the next quiet-hours start (Istanbul 01:00). */
function untilQuiet(now) {
  const local = new Date(now + 3 * 3600_000);
  let at = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), QUIET_FROM, 0) - 3 * 3600_000;
  if (at <= now) at += 86400_000;
  return at - now;
}

/**
 * One page. Returns { computed, finished }. Pure enough to test with a fake store.
 */
async function runPage({ now = D.now() } = {}) {
  const run = (await D.store.getRun(M.YEAR)) || null;
  if (run?.finished_at && run?.ranked_at) return { computed: 0, finished: true, already: true };
  const nowIso = new Date(now).toISOString();
  if (!run) await D.store.saveRun(M.YEAR, { cursor_id: null, users_done: 0, started_at: nowIso, finished_at: null, ranked_at: null }, nowIso);
  const list = await D.store.candidates({ fromDay: M.PERIOD.fromDay, toDay: M.PERIOD.toDay, after: run?.cursor_id || null, limit: PAGE, minDays: M.MIN_ACTIVE_DAYS });
  let computed = 0;
  for (const c of list) {
    await D.service().computeOne(c.userId, { activeDays: c.activeDays });
    computed += 1;
  }
  const done0 = Number(run?.users_done) || 0;
  if (list.length >= PAGE) {
    await D.store.saveRun(M.YEAR, { cursor_id: list[list.length - 1].userId, users_done: done0 + computed }, new Date(D.now()).toISOString());
    return { computed, finished: false };
  }
  await D.store.rank(M.YEAR);
  const endIso = new Date(D.now()).toISOString();
  await D.store.saveRun(M.YEAR, { cursor_id: list.length ? list[list.length - 1].userId : run?.cursor_id || null, users_done: done0 + computed, finished_at: endIso, ranked_at: endIso }, endIso);
  return { computed, finished: true };
}

function schedule(ms) {
  if (!started) return;
  const at = Date.now() + ms;
  if (timer && dueAt <= at) return;
  if (timer) clearTimeout(timer);
  dueAt = at;
  timer = setTimeout(tick, Math.max(0, ms));
  timer.unref?.();
}

async function tick() {
  timer = null;
  dueAt = 0;
  const now = D.now();
  if (now >= M.SHOW_UNTIL_MS) return; // over for this year
  if (now < M.COMPUTE_FROM_MS) return schedule(Math.min(IDLE_MS, M.COMPUTE_FROM_MS - now + 1000));
  if (done && !forced) return schedule(IDLE_MS);
  if (!forced && !inQuietHours(now)) return schedule(Math.min(IDLE_MS, untilQuiet(now)));
  if (running) return schedule(PAGE_REST_MS);
  if (!job.gate({ leader: true, breaker: true })) return schedule(60000);
  if (!D.store.ready(now)) {
    job.skip("not_ready");
    return schedule(NOT_READY_MS);
  }
  running = true;
  let next = PAGE_REST_MS;
  try {
    await job.run(async () => {
      const out = await runPage({ now });
      if (out.computed) console.log(`[yearRecap] batch: ${out.computed} summaries`);
      if (out.finished) {
        done = true;
        forced = false;
        next = IDLE_MS;
        if (!out.already) console.log("[yearRecap] batch finished, ranks written");
        D.notify().wake();
      }
    }, { onError: (e) => {
      next = 60000;
      console.warn("[yearRecap] batch failed:", e?.code || e?.message || e);
    } });
  } finally {
    running = false;
    schedule(next);
  }
}

function onForce() {
  forced = true;
  done = false;
  schedule(1000);
}

/**
 * Owner action (Yönetici Paneli): run now, optionally from the start. Any node may call it; the
 * run row is reset here and the leader is woken through the cluster bus.
 */
async function runNow({ reset = false } = {}) {
  const now = D.now();
  if (now < M.COMPUTE_FROM_MS || now >= M.SHOW_UNTIL_MS) {
    const e = new Error("not_in_window");
    e.code = "not_in_window";
    e.status = 409;
    throw e;
  }
  const nowIso = new Date(now).toISOString();
  if (reset) await D.store.saveRun(M.YEAR, { cursor_id: null, users_done: 0, started_at: nowIso, finished_at: null, ranked_at: null }, nowIso);
  else await D.store.saveRun(M.YEAR, { finished_at: null, ranked_at: null }, nowIso);
  onForce();
  try {
    require("../cluster").publish?.(WAKE_CHANNEL, { at: now, reset: Boolean(reset) });
  } catch {
    /* single node */
  }
  return { ok: true };
}

function start() {
  if (started || process.env.NODE_ENV === "test" || process.env.YEAR_RECAP_BATCH === "off") return;
  started = true;
  job = require("../opsJobs").job("yearRecapBatch", { everyMs: IDLE_MS, where: "leader" });
  try {
    require("../cluster").subscribe?.(WAKE_CHANNEL, () => onForce());
  } catch {
    /* single node */
  }
  schedule(90000);
}

function stop() {
  started = false;
  if (timer) clearTimeout(timer);
  timer = null;
}

module.exports = { PAGE, configure, inQuietHours, untilQuiet, runPage, runNow, start, stop };
