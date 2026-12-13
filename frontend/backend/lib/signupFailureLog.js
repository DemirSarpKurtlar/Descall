"use strict";

/**
 * Sign-up failures in the server log, without the database (Dec 2026 sign-up drop analysis).
 *
 * signup_attempts lives in Postgres, so while the database was down or overloaded the
 * failures of those hours were simply missing from Kayıt İstatistikleri. This keeps a
 * per-process tally and prints ONE line a minute when something failed:
 *
 *   [signup-fail] 60s total=5 flow=card:4,classic:1 reason=terms_missing:2,password_short:1,...
 *     platform=web:3,ios:2 stage=client:3,server:2 dbWriteFailed=1
 *
 * Counts and closed codes only: never an email, a name, an IP, a user agent or an id.
 * Unknown values become "other". Silent under NODE_ENV=test (tests use createFailureLog).
 */

const FLUSH_MS = 60_000;
const CODE_RE = /^[a-z0-9_]{1,40}$/;
const FLOWS = new Set(["card", "classic"]);
const PLATFORMS = new Set(["web", "electron", "tauri", "ios", "android"]);
const STAGES = new Set(["client", "server"]);

function clean(value, allowed) {
  const v = String(value || "").toLowerCase();
  if (allowed) return allowed.has(v) ? v : "other";
  return CODE_RE.test(v) ? v : "other";
}

/** ipad -> ios, everything outside the list -> other. */
function platformOf(value) {
  const v = String(value || "").toLowerCase();
  if (v === "ipad") return "ios";
  return clean(v, PLATFORMS);
}

function createFailureLog({ log = (line) => console.warn(line), flushMs = FLUSH_MS, timers = true } = {}) {
  let state = null;
  let timer = null;

  const fresh = () => ({ total: 0, dbWriteFailed: 0, flow: new Map(), reason: new Map(), platform: new Map(), stage: new Map() });
  const bump = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  const fmt = (map) =>
    [...map.entries()]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .map(([k, n]) => `${k}:${n}`)
      .join(",");

  function line() {
    if (!state || (!state.total && !state.dbWriteFailed)) return "";
    const secs = Math.round(flushMs / 1000);
    return (
      `[signup-fail] ${secs}s total=${state.total}` +
      (state.flow.size ? ` flow=${fmt(state.flow)}` : "") +
      (state.reason.size ? ` reason=${fmt(state.reason)}` : "") +
      (state.platform.size ? ` platform=${fmt(state.platform)}` : "") +
      (state.stage.size ? ` stage=${fmt(state.stage)}` : "") +
      ` dbWriteFailed=${state.dbWriteFailed}`
    );
  }

  function flush() {
    timer = null;
    const out = line();
    state = null;
    if (out) {
      try {
        log(out);
      } catch {
        /* logging must never throw */
      }
    }
    return out;
  }

  function arm() {
    if (!timers || timer) return;
    timer = setTimeout(flush, flushMs);
    timer.unref?.();
  }

  /** One failed sign-up: { flow, reason, platform, stage }. */
  function note({ flow, reason, platform, stage } = {}) {
    if (!state) state = fresh();
    state.total += 1;
    bump(state.flow, clean(flow, FLOWS));
    bump(state.reason, clean(reason));
    bump(state.platform, platformOf(platform));
    bump(state.stage, clean(stage, STAGES));
    arm();
  }

  /** A signup_attempts row could not be written (database down, breaker open). */
  function noteDbWriteFailed() {
    if (!state) state = fresh();
    state.dbWriteFailed += 1;
    arm();
  }

  return { note, noteDbWriteFailed, flush, line };
}

const shared = createFailureLog({ log: process.env.NODE_ENV === "test" ? () => {} : undefined });

module.exports = {
  FLUSH_MS,
  createFailureLog,
  platformOf,
  note: shared.note,
  noteDbWriteFailed: shared.noteDbWriteFailed,
  flush: shared.flush,
};
