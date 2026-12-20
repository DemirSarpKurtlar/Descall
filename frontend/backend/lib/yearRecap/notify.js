"use strict";

/**
 * Descall Yılın notices (opsJobs "yearRecapNotify"): "Descall Yılın hazır" once per person, at
 * the time the batch picked (model.notifyAtFor: their own busiest hour). Leader only,
 * breaker-aware, never under NODE_ENV=test.
 *
 * Sleeps until the earliest unsent notify_at (at most 6 hours; the batch wakes it when it
 * finishes). Each pass claims up to 100 due rows (notified_at set once, so a notice is never
 * sent twice, also across nodes) and sends socket `year:ready` to the open apps plus a push
 * (lock screen) to the devices.
 */

const M = require("./model");
const { yt } = require("../../i18n/yearRecap");

const MAX_SLEEP_MS = 6 * 3600_000;
const MIN_SLEEP_MS = 5000;
const BATCH = 100;

let D = {
  now: () => Date.now(),
  store: require("./store"),
  push: (ids, p) => require("../webPush").sendGrowthPush(ids, p),
  emit: (userId, ev, payload) => require("../reengage/io").emitToUser?.(userId, ev, payload),
};
let timer = null;
let dueAt = 0;
let started = false;
let job = null;
let running = false;

function configure(over = {}) {
  D = { ...D, ...over };
}

function pushPayload() {
  return {
    type: "year-recap",
    tag: `year-recap-${M.YEAR}`,
    deepLink: "/?year=1",
    texts: (lang) => ({ title: yt(lang, "readyTitle"), body: yt(lang, "readyBody", { year: M.YEAR }) }),
    actions: (lang) => [{ action: "open", title: yt(lang, "watch") }],
  };
}

/** One pass. Returns { sent, full }. */
async function sendDue({ now = D.now() } = {}) {
  if (now >= M.SHOW_UNTIL_MS || now < M.NOTIFY_FROM_MS) return { sent: 0, full: false };
  const nowIso = new Date(now).toISOString();
  const rows = await D.store.dueNotices(M.YEAR, nowIso, BATCH);
  let sent = 0;
  const payload = pushPayload();
  for (const r of rows) {
    const id = String(r.user_id);
    if (!(await D.store.claimNotice(id, M.YEAR, nowIso))) continue;
    sent += 1;
    try {
      D.emit(id, "year:ready", { year: M.YEAR });
    } catch {
      /* socket layer missing */
    }
    try {
      await D.push([id], payload);
    } catch (e) {
      console.warn("[yearRecap] push failed:", e?.message || e);
    }
  }
  return { sent, full: rows.length >= BATCH };
}

function sleepFor(nextAtMs, now, { full = false } = {}) {
  if (full) return MIN_SLEEP_MS;
  if (!Number.isFinite(nextAtMs)) return MAX_SLEEP_MS;
  return Math.max(MIN_SLEEP_MS, Math.min(MAX_SLEEP_MS, nextAtMs - now + 1000));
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
  const now = D.now();
  if (now >= M.SHOW_UNTIL_MS) return;
  if (now < M.NOTIFY_FROM_MS) return schedule(Math.min(MAX_SLEEP_MS, M.NOTIFY_FROM_MS - now + 1000));
  if (running) return schedule(MIN_SLEEP_MS);
  if (!job.gate({ leader: true, breaker: true })) return schedule(60000);
  if (!D.store.ready(now)) {
    job.skip("not_ready");
    return schedule(10 * 60000);
  }
  running = true;
  let next = MAX_SLEEP_MS;
  try {
    await job.run(async () => {
      const out = await sendDue({ now });
      const nextAt = await D.store.nextNoticeAt(M.YEAR).catch(() => null);
      next = sleepFor(nextAt, D.now(), out);
      if (out.sent) console.log(`[yearRecap] ${out.sent} notices sent`);
    }, { onError: (e) => {
      next = 60000;
      console.warn("[yearRecap] notices failed:", e?.code || e?.message || e);
    } });
  } finally {
    running = false;
    schedule(next);
  }
}

/** The batch finished (or the owner re-ran it): look at the schedule again soon. */
function wake() {
  schedule(MIN_SLEEP_MS);
}

function start() {
  if (started || process.env.NODE_ENV === "test" || process.env.YEAR_RECAP_BATCH === "off") return;
  started = true;
  job = require("../opsJobs").job("yearRecapNotify", { everyMs: MAX_SLEEP_MS, where: "leader" });
  schedule(120000);
}

function stop() {
  started = false;
  if (timer) clearTimeout(timer);
  timer = null;
}

module.exports = { configure, pushPayload, sendDue, sleepFor, wake, start, stop };
