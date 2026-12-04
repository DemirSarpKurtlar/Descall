'use strict';
/**
 * GPU process crashes (production: `child-process-gone: GPU: crashed (exit 34)` and
 * `(exit -2147483645)` = 0x80000003, Dec 2026, several users, mostly driver trouble).
 *
 * Chromium restarts the GPU process by itself, but a window can keep showing a stale or black
 * frame until something repaints it, and a machine whose driver keeps crashing stays unstable
 * for the whole session (Chromium drops to software compositing on its own only after
 * several crashes, and may give up). Main used to only log these. Pure rules here:
 *  - every GPU crash: repaint every window (webContents.invalidate) once the GPU process is
 *    back (REPAINT_DELAY_MS);
 *  - GPU_CRASH_LIMIT crashes within GPU_CRASH_WINDOW_MS while hardware acceleration is on:
 *    persist a fallback flag (next starts run with hardware acceleration off) and relaunch
 *    now, but only when no call / voice session is live (a call is never cut; the flag then
 *    applies on the next start);
 *  - the flag expires after FALLBACK_TTL_MS and is ignored by another Electron version (a
 *    driver or Chromium update may have fixed it), so hardware acceleration comes back.
 * With hardware acceleration already off nothing is escalated, so there is no relaunch loop.
 */

const GPU_FALLBACK_FILE = 'gpu-fallback.json';
const GPU_CRASH_WINDOW_MS = 10 * 60 * 1000;
const GPU_CRASH_LIMIT = 3;
const FALLBACK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const REPAINT_DELAY_MS = 1500;

const CRASH_REASONS = new Set(['crashed', 'oom', 'launch-failed', 'abnormal-exit', 'integrity-failure']);

function isGpuCrash(details) {
  return Boolean(details) && details.type === 'GPU' && CRASH_REASONS.has(String(details.reason || ''));
}

function recentCrashes(crashTimes, now) {
  return (Array.isArray(crashTimes) ? crashTimes : [])
    .filter((t) => Number.isFinite(t) && t <= now && now - t < GPU_CRASH_WINDOW_MS);
}

/**
 * One GPU crash at `now`. Returns the crash list to keep and what main should do:
 * `repaint` (always), `persistFallback` (limit reached with hardware acceleration on) and
 * `relaunch` (that, and no live session, and not already relaunching).
 */
function decideGpuRecovery({ crashTimes, now, hardwareAccelerationDisabled = false, busy = false, relaunching = false }) {
  const kept = [...recentCrashes(crashTimes, now), now];
  const overLimit = kept.length >= GPU_CRASH_LIMIT;
  const persistFallback = overLimit && !hardwareAccelerationDisabled;
  return {
    crashTimes: kept,
    repaint: true,
    persistFallback,
    relaunch: persistFallback && !busy && !relaunching,
  };
}

function serializeFallbackFlag({ now, electronVersion, crashes }) {
  return JSON.stringify({ v: 1, since: now, electron: String(electronVersion || ''), crashes: Number(crashes) || 0 });
}

/** True while a stored flag should keep hardware acceleration off. Anything unreadable = off. */
function fallbackFlagActive(text, { now, electronVersion }) {
  let flag;
  try { flag = JSON.parse(String(text || '')); } catch (_) { return false; }
  if (!flag || flag.v !== 1 || !Number.isFinite(flag.since)) return false;
  if (flag.since > now) return false; // clock moved back: do not trust it
  if (now - flag.since >= FALLBACK_TTL_MS) return false;
  return String(flag.electron || '') === String(electronVersion || '');
}

module.exports = {
  GPU_FALLBACK_FILE,
  GPU_CRASH_WINDOW_MS,
  GPU_CRASH_LIMIT,
  FALLBACK_TTL_MS,
  REPAINT_DELAY_MS,
  isGpuCrash,
  decideGpuRecovery,
  serializeFallbackFlag,
  fallbackFlagActive,
};
