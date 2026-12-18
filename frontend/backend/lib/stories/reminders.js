"use strict";

/**
 * Story reminders (stickers polish, owner pick 18 Dec 2026: draft A look + draft C voice-invite
 * behaviour): the voice invite a viewer joined ("21:00'de hatırlatacağız" -> "Şimdi canlı · Sese
 * gir" at the start) and a countdown's Hatırlat (when it ends). Table `story_reminders`
 * (supabase/migrations/20261218h_story_reminders.sql), service role only.
 *
 * Before the migration the table is missing: the first such error pauses the feature for 10
 * minutes (ready() false: the viewer hides the reminder line / button, joining still works) so a
 * missing migration costs one request per 10 minutes.
 *
 * Sweeper (opsJobs "storyReminders"): leader only, skipped while the DB breaker is open, never
 * under NODE_ENV=test. Sleeps until the next remind_at (at most 5 minutes, at least 5 s); a new
 * reminder that is due sooner wakes it. One pass sends at most 200 due reminders (rows more than
 * 30 minutes late are marked sent without a notice: a "starting now" an hour late is noise) and
 * removes rows sent more than two days ago.
 */

const NOT_READY_PAUSE_MS = 10 * 60000;
const MAX_SLEEP_MS = 5 * 60000;
const MIN_SLEEP_MS = 5000;
const BATCH = 200;
const STALE_MS = 30 * 60000;
const KEEP_SENT_MS = 2 * 24 * 3600000;
const COLS = "story_id, sticker_id, user_id, owner_id, kind, title, remind_at, sent_at";

let notReadyUntil = 0;
let dbOverride = null;
let sendOverride = null;

function db() {
  return dbOverride || require("../../db/supabase");
}

function storeError(code, status) {
  const e = new Error(code);
  e.code = code;
  e.status = status;
  return e;
}

function ready(now = Date.now()) {
  return now >= notReadyUntil;
}

function isMissing(error) {
  const code = String(error?.code || "");
  if (["42P01", "PGRST205", "PGRST202"].includes(code)) return true;
  return /story_reminders/i.test(String(error?.message || "")) && /does not exist|could not find/i.test(String(error?.message || ""));
}

function check(res) {
  const error = res?.error;
  if (!error) return res;
  if (isMissing(error)) {
    notReadyUntil = Date.now() + NOT_READY_PAUSE_MS;
    throw storeError("not_ready", 503);
  }
  if (String(error.code || "") === "DB_CIRCUIT_OPEN") throw storeError("db_busy", 503);
  const e = storeError("db_error", 500);
  e.cause = error;
  throw e;
}

/** Set (or move) one reminder. row = { story_id, sticker_id, user_id, owner_id, kind, title, remind_at }. */
async function upsert(row) {
  if (!ready()) throw storeError("not_ready", 503);
  check(await db().from("story_reminders").upsert({ ...row, sent_at: null }, { onConflict: "story_id,sticker_id,user_id" }));
  wake(Date.parse(row.remind_at));
}

async function remove(storyId, stickerId, userId) {
  if (!ready()) return;
  check(await db().from("story_reminders").delete().eq("story_id", storyId).eq("sticker_id", stickerId).eq("user_id", userId));
}

/** The sticker ids of a story this person has a reminder still to come on. Empty when not ready. */
async function mineOn(storyId, userId) {
  if (!ready()) return new Set();
  try {
    const res = check(await db().from("story_reminders").select("sticker_id").eq("story_id", storyId).eq("user_id", userId).is("sent_at", null));
    return new Set((res.data || []).map((r) => String(r.sticker_id)));
  } catch (err) {
    if (err?.code === "not_ready") return new Set();
    throw err;
  }
}

async function due(nowIso, limit = BATCH) {
  const res = check(await db().from("story_reminders").select(COLS).is("sent_at", null).lte("remind_at", nowIso).order("remind_at", { ascending: true }).limit(limit));
  return res.data || [];
}

async function nextAt(nowIso) {
  const res = check(await db().from("story_reminders").select("remind_at").is("sent_at", null).gt("remind_at", nowIso).order("remind_at", { ascending: true }).limit(1));
  const t = Date.parse(res.data?.[0]?.remind_at || "");
  return Number.isFinite(t) ? t : null;
}

async function markSent(row, nowIso) {
  check(await db().from("story_reminders").update({ sent_at: nowIso }).eq("story_id", row.story_id).eq("sticker_id", row.sticker_id).eq("user_id", row.user_id).is("sent_at", null));
}

async function dropOldSent(beforeIso) {
  check(await db().from("story_reminders").delete().lt("sent_at", beforeIso));
}

/* ---- sweeper ------------------------------------------------------------- */

function sender() {
  return sendOverride || ((row, opts) => require("./voiceInvite").sendReminder(row, opts));
}

/** One pass. Returns { sent, skipped, full }. */
async function sweepOnce({ now = Date.now(), batch = BATCH } = {}) {
  if (!ready(now)) return { sent: 0, skipped: 0, full: false, notReady: true };
  const nowIso = new Date(now).toISOString();
  const rows = await due(nowIso, batch);
  let sent = 0;
  let skipped = 0;
  for (const row of rows) {
    // Mark first: a crash between the two never sends the same reminder twice.
    await markSent(row, nowIso);
    const late = now - Date.parse(row.remind_at);
    if (late > STALE_MS) {
      skipped += 1;
      continue;
    }
    try {
      if (await sender()(row, { now })) sent += 1;
      else skipped += 1;
    } catch (err) {
      skipped += 1;
      console.warn("[stories] reminder failed:", err?.message || err);
    }
  }
  await dropOldSent(new Date(now - KEEP_SENT_MS).toISOString()).catch(() => {});
  return { sent, skipped, full: rows.length >= batch };
}

function sleepFor(nextMs, now = Date.now(), { full = false } = {}) {
  if (full) return MIN_SLEEP_MS;
  if (!Number.isFinite(nextMs)) return MAX_SLEEP_MS;
  return Math.max(MIN_SLEEP_MS, Math.min(MAX_SLEEP_MS, nextMs - now + 500));
}

let timer = null;
let dueAt = 0;
let started = false;
let job = null;
let running = false;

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
  if (!ready()) {
    job.skip("not_ready");
    return schedule(MAX_SLEEP_MS);
  }
  running = true;
  let next = MAX_SLEEP_MS;
  try {
    await job.run(async () => {
      const out = await sweepOnce();
      const nextMs = await nextAt(new Date().toISOString()).catch(() => null);
      next = sleepFor(nextMs, Date.now(), out);
      if (out.sent || out.skipped) console.log(`[stories] reminders: ${out.sent} sent, ${out.skipped} skipped`);
    }, { onError: (e) => console.warn("[stories] reminders failed:", e?.message || e) });
  } finally {
    running = false;
    schedule(next);
  }
}

/** A reminder due at `atMs` was set: make sure the sweeper is awake by then. */
function wake(atMs) {
  if (!started) return;
  const ms = Number.isFinite(atMs) ? atMs - Date.now() + 500 : MIN_SLEEP_MS;
  schedule(Math.max(MIN_SLEEP_MS, Math.min(MAX_SLEEP_MS, ms)));
}

function start() {
  if (started || process.env.NODE_ENV === "test") return;
  started = true;
  job = require("../opsJobs").job("storyReminders", { everyMs: MAX_SLEEP_MS, where: "leader" });
  schedule(40000);
}

function stop() {
  started = false;
  if (timer) clearTimeout(timer);
  timer = null;
}

function __setForTests({ db: client, send } = {}) {
  dbOverride = client || null;
  sendOverride = send || null;
}

function __resetForTests() {
  notReadyUntil = 0;
  dbOverride = null;
  sendOverride = null;
}

module.exports = {
  STALE_MS,
  KEEP_SENT_MS,
  ready,
  upsert,
  remove,
  mineOn,
  due,
  nextAt,
  sweepOnce,
  sleepFor,
  wake,
  start,
  stop,
  __setForTests,
  __resetForTests,
};
