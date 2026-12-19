"use strict";

/**
 * Chat game timers (opsJobs `chatGamesSweep`, leader only, breaker-aware): settles games whose
 * deadline passed while nobody looked at the card (invite / lobby expiry, turn timeout = loss,
 * quiz question / reveal steps). It sleeps until the earliest open deadline: the 1 s clock
 * reads nothing from the database before that time, an idle server checks once every
 * 10 minutes, and every write hints the next deadline in process and through the cluster bus
 * (`cgm:wake`). Reads and moves also tick lazily (lib/chatGames/index.js), so the sweeper is
 * only the "nobody is watching" path. Never under NODE_ENV=test; CHAT_GAMES_SWEEPER=off.
 */

const WAKE_CHANNEL = "cgm:wake";
const IDLE_RECHECK_MS = 10 * 60000;
const CLOCK_MS = 1000;

let timer = null;
let running = false;
let nextCheckAt = 0;

function hint(at) {
  if (Number.isFinite(at) && at < nextCheckAt) nextCheckAt = at;
}

async function planNext(store, now = Date.now()) {
  try {
    const at = await store.nextDeadline();
    nextCheckAt = at == null ? now + IDLE_RECHECK_MS : Math.min(Math.max(at, now + 250), now + IDLE_RECHECK_MS);
  } catch {
    nextCheckAt = now + 30000;
  }
}

async function sweep({ io, service, store, now = Date.now() }) {
  const due = await store.listDue(new Date(now).toISOString(), 50);
  let settled = 0;
  for (const row of due) {
    try {
      await service.tickRow(io, row, now);
      settled += 1;
    } catch (err) {
      console.warn("[chatGames] tick failed:", err?.message || err);
    }
  }
  return settled;
}

function start({ getIo } = {}) {
  if (timer || process.env.NODE_ENV === "test" || process.env.CHAT_GAMES_SWEEPER === "off") return;
  const service = require("./index");
  const store = require("./store");
  const job = require("../opsJobs").job("chatGamesSweep", { everyMs: IDLE_RECHECK_MS, where: "leader" });
  service.onDeadline((at) => {
    hint(at);
    try {
      require("../cluster").publish?.(WAKE_CHANNEL, { at });
    } catch {
      /* single node */
    }
  });
  try {
    require("../cluster").subscribe?.(WAKE_CHANNEL, (msg) => hint(Number(msg?.at) || 0));
  } catch {
    /* single node */
  }
  const run = async () => {
    if (Date.now() < nextCheckAt) return; // asleep: no database read
    if (!job.gate({ leader: true, breaker: true })) {
      nextCheckAt = Date.now() + 5000;
      return;
    }
    if (!store.ready()) {
      job.skip("not_ready");
      nextCheckAt = Date.now() + IDLE_RECHECK_MS;
      return;
    }
    if (running) return job.skip("busy");
    running = true;
    try {
      await job.run(() => sweep({ io: getIo?.(), service, store }), { onError: (err) => console.warn("[chatGames] sweep failed:", err?.message || err) });
      await planNext(store);
    } finally {
      running = false;
    }
  };
  timer = setInterval(run, CLOCK_MS);
  timer.unref?.();
}

module.exports = { WAKE_CHANNEL, IDLE_RECHECK_MS, start, sweep, planNext, hint, __nextCheckAt: () => nextCheckAt };
