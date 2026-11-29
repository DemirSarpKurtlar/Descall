"use strict";

/**
 * Connect-wave smoothing (DB incident 29 Nov 2026).
 *
 * A socket connect starts a dozen reads. Most of them are needed for the first screen
 * (friends, profile, unread), but some only deliver things that waited while the person was
 * offline: gift popups, admin DesCoin grants with a message, special badge notices, invite
 * return visits. Right after a deploy (process younger than BOOT_MS) or while many sockets
 * connect at once (WAVE_CONNECTS within WAVE_WINDOW_MS), that work waits a random 1-45 s,
 * so a reconnect wave does not run it for everybody in the same second. Nothing is lost:
 * the rows are marked delivered only after they were emitted, and a socket that is gone by
 * then simply gets them on its next connect.
 */

const WAVE_WINDOW_MS = 10_000;
const WAVE_CONNECTS = 40;
const BOOT_MS = 90_000;
const MIN_DELAY_MS = 1_000;
const MAX_DELAY_MS = 45_000;

const startedAt = Date.now();
const recent = []; // connect timestamps inside the window

function prune(now) {
  while (recent.length && now - recent[0] > WAVE_WINDOW_MS) recent.shift();
}

function noteConnect(now = Date.now()) {
  recent.push(now);
  prune(now);
  if (recent.length > 10_000) recent.splice(0, recent.length - 10_000);
}

// Off in tests (they connect right after start and expect the deliveries at once) unless a
// test turns it on; CONNECT_WAVE=off turns it off in production.
let enabled = process.env.NODE_ENV !== "test" && String(process.env.CONNECT_WAVE || "").toLowerCase() !== "off";

function inWave({ now = Date.now(), uptimeMs = now - startedAt, force = false } = {}) {
  if (!enabled && !force) return false;
  prune(now);
  return uptimeMs < BOOT_MS || recent.length >= WAVE_CONNECTS;
}

/** Delay for deferred work: 1-45 s, uniform. Pure with an injected rand. */
function waveDelayMs(rand = Math.random) {
  return Math.round(MIN_DELAY_MS + rand() * (MAX_DELAY_MS - MIN_DELAY_MS));
}

/**
 * Run `fn` now, or later during a wave. `stillWanted()` is checked before a deferred run
 * (e.g. () => socket.connected).
 */
function deferDuringWave(fn, { stillWanted = () => true, rand = Math.random, setT = setTimeout } = {}) {
  if (!inWave()) return fn();
  const t = setT(() => {
    try {
      if (stillWanted()) fn();
    } catch {
      /* best effort */
    }
  }, waveDelayMs(rand));
  t?.unref?.();
  return undefined;
}

function __reset({ enable = null } = {}) {
  recent.length = 0;
  if (enable != null) enabled = Boolean(enable);
}

module.exports = { WAVE_WINDOW_MS, WAVE_CONNECTS, BOOT_MS, noteConnect, inWave, waveDelayMs, deferDuringWave, __reset };
