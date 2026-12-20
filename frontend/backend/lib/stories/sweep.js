"use strict";

/**
 * In-app stories sweeper (opsJobs "storiesSweep"): leader only, skipped while the DB breaker is
 * open, never under NODE_ENV=test. Sleeps until the next expires_at (at most 15 minutes, at
 * least 5 seconds); a new story that expires sooner wakes it (wake()).
 *
 * One pass: expired rows lose their media objects (media + thumb in media-private), then the
 * rows go (their story_views cascade). Rows deleted by their owner whose media removal failed
 * get the removal retried. Bounded: 200 rows a pass, the next pass follows at once when full.
 */

const store = require("./store");

const MAX_SLEEP_MS = 15 * 60000;
const MIN_SLEEP_MS = 5000;
const BATCH = 200;

let timer = null;
let dueAt = 0;
let started = false;
let job = null;
let running = false;

/**
 * Descall Yılın: stories are gone after 24 h, so before expired rows of the recap period go
 * their view counts are kept (best one per person, lib/yearRecap noteStoryViews). Only rows of
 * the period cost a read; a failure never blocks the sweep.
 */
async function noteYearViews(rows) {
  try {
    const YM = require("../yearRecap/model");
    const from = Date.parse(YM.PERIOD.from);
    const to = Date.parse(YM.PERIOD.to);
    const inPeriod = rows.filter((r) => {
      const t = Date.parse(r.created_at || "");
      return !r.deleted_at && t >= from && t < to;
    });
    if (!inPeriod.length || typeof store.viewsOf !== "function") return;
    const views = await store.viewsOf(inPeriod.map((r) => r.id));
    const count = new Map();
    for (const v of views) count.set(String(v.story_id), (count.get(String(v.story_id)) || 0) + 1);
    const year = require("../yearRecap");
    for (const r of inPeriod) {
      const n = count.get(String(r.id)) || 0;
      if (n) await year.noteStoryViews(r.user_id, n, Date.parse(r.created_at));
    }
  } catch (e) {
    console.warn("[stories] year view count skipped:", e?.code || e?.message || e);
  }
}

/** One pass. Returns { removed, cleaned, full }. */
async function sweepOnce({ now = Date.now(), batch = BATCH } = {}) {
  if (!store.ready(now)) return { removed: 0, cleaned: 0, full: false, notReady: true };
  const nowIso = new Date(now).toISOString();
  const { expired, deletedWithMedia } = await store.dueForSweep(nowIso, batch);
  let removed = 0;
  let cleaned = 0;
  if (expired.length) {
    await noteYearViews(expired);
    const paths = expired.flatMap((r) => [r.media_path, r.thumb_path]).filter(Boolean);
    const ok = await store.removeObjects(paths);
    if (ok) {
      await store.deleteRows(expired.map((r) => r.id));
      removed = expired.length;
    }
  }
  const leftovers = deletedWithMedia.filter((r) => !expired.some((e) => e.id === r.id));
  if (leftovers.length) {
    const ok = await store.removeObjects(leftovers.flatMap((r) => [r.media_path, r.thumb_path]).filter(Boolean));
    if (ok) {
      await store.clearMedia(leftovers.map((r) => r.id));
      cleaned = leftovers.length;
    }
  }
  return { removed, cleaned, full: expired.length >= batch || deletedWithMedia.length >= batch };
}

/** How long to sleep after a pass. */
function sleepFor(nextExpiryMs, now = Date.now(), { full = false } = {}) {
  if (full) return MIN_SLEEP_MS;
  if (!Number.isFinite(nextExpiryMs)) return MAX_SLEEP_MS;
  return Math.max(MIN_SLEEP_MS, Math.min(MAX_SLEEP_MS, nextExpiryMs - now + 1000));
}

function schedule(ms) {
  if (!started) return;
  const at = Date.now() + ms;
  if (timer && dueAt <= at) return;
  if (timer) clearTimeout(timer);
  dueAt = at;
  timer = setTimeout(tick, ms);
  timer.unref?.();
}

async function tick() {
  timer = null;
  dueAt = 0;
  if (running) return schedule(MIN_SLEEP_MS);
  if (!job.gate({ leader: true, breaker: true })) return schedule(60000);
  if (!store.ready()) {
    job.skip("not_ready");
    return schedule(MAX_SLEEP_MS);
  }
  running = true;
  let next = MAX_SLEEP_MS;
  try {
    await job.run(async () => {
      const out = await sweepOnce();
      const nextExpiry = await store.nextExpiry(new Date().toISOString()).catch(() => null);
      next = sleepFor(nextExpiry, Date.now(), out);
      if (out.removed || out.cleaned) console.log(`[stories] sweep: ${out.removed} expired removed, ${out.cleaned} deleted cleaned`);
    }, { onError: (e) => console.warn("[stories] sweep failed:", e?.message || e) });
  } finally {
    running = false;
    schedule(next);
  }
}

/** A story expiring at `expiresAtMs` was created: make sure the sweeper is awake by then. */
function wake(expiresAtMs) {
  if (!started) return;
  const ms = Number.isFinite(expiresAtMs) ? expiresAtMs - Date.now() + 1000 : MIN_SLEEP_MS;
  schedule(Math.max(MIN_SLEEP_MS, Math.min(MAX_SLEEP_MS, ms)));
}

function start() {
  if (started || process.env.NODE_ENV === "test") return;
  started = true;
  job = require("../opsJobs").job("storiesSweep", { everyMs: MAX_SLEEP_MS, where: "leader" });
  schedule(30000);
}

function stop() {
  started = false;
  if (timer) clearTimeout(timer);
  timer = null;
}

module.exports = { MAX_SLEEP_MS, MIN_SLEEP_MS, sweepOnce, sleepFor, wake, start, stop };
