/**
 * Screen share start: the 12 s budget, the start card state and `screen:telemetry`
 * (Dec 2026, owner report "ekran paylaşınca bazen aşırı uzun sürüyor, bazen tekrar
 * basmam gerekiyor"; owner pick: give up after 12 s and offer "Tekrar dene").
 *
 * Shared by the three share starts (useServerVoice, useGroupCall, useCall):
 *
 *   const run = beginScreenStart({ kind: "server", retry: () => start(opts) });
 *   const stream = await run.race(captureScreenShareStream({ ..., onPicked: run.picked }), stopStream);
 *   run.captured();                     // web: the budget starts here (the browser picker is
 *                                       // part of getDisplayMedia and is the user's time)
 *   await run.race(optimizeScreenShareTrack(...));
 *   run.publishing();  ... announce + offers ...
 *   run.done({ peers, mode });          // or run.fail(err) in the catch
 *
 * The budget counts from the pick (Electron / Tauri glass picker) or from the stream (web)
 * to "ready to publish". Choosing a window is never timed. A capture that lands after the
 * budget is stopped at once (`onLate`), so a timed-out start never leaves a second capture.
 * Publishing is measured, not cut: the share is announced by then and offers are queued.
 *
 * Telemetry: one aggregate summary per start, no ids, names or source titles (tokens and
 * rounded numbers only, the same rules as `call:telemetry`). The backend
 * (backend/lib/screenTelemetry.js) logs it and writes slow (> 4 s) or failed starts to
 * error_logs (Hata Kayıtları). An old backend ignores the event.
 */
import { linkPlatformTag } from "./linkFailureReport.js";

export const SCREEN_START_BUDGET_MS = 12_000;
/** A start slower than this is worth a row in Hata Kayıtları. */
export const SCREEN_START_SLOW_MS = 4_000;
/** The failure card goes away by itself after this long (Tekrar dene stays a press away in the dock). */
export const SCREEN_START_FAIL_SHOW_MS = 20_000;

export const SCREEN_TELEMETRY_NUMBER_FIELDS = Object.freeze([
  "pickMs", "captureMs", "prepMs", "publishMs", "totalMs", "budgetMs", "peers", "nativeMs", "nativeAttempts", "tries",
]);
export const SCREEN_TELEMETRY_STRING_FIELDS = Object.freeze(["kind", "platform", "mode", "result", "phase", "errName", "audio", "lane"]);
export const SCREEN_TELEMETRY_BOOL_FIELDS = Object.freeze(["retry", "late"]);
const TOKEN_RE = /^[a-z][a-z0-9_-]{0,31}$/;

/** Whitelist + clamp (same rules as the backend; kept in sync by the selftest). */
export function sanitizeScreenTelemetry(input) {
  if (!input || typeof input !== "object") return null;
  const out = {};
  for (const key of SCREEN_TELEMETRY_NUMBER_FIELDS) {
    const v = input[key];
    if (typeof v === "number" && Number.isFinite(v)) out[key] = Math.max(-1, Math.min(600000, Math.round(v)));
  }
  for (const key of SCREEN_TELEMETRY_STRING_FIELDS) {
    const v = input[key];
    if (typeof v !== "string") continue;
    const s = v.trim().toLowerCase().slice(0, 32);
    if (TOKEN_RE.test(s)) out[key] = s;
  }
  for (const key of SCREEN_TELEMETRY_BOOL_FIELDS) {
    if (typeof input[key] === "boolean") out[key] = input[key];
  }
  return Object.keys(out).length ? out : null;
}

/** What went wrong, as one token (also picks the failure card's line). */
export function classifyScreenStartError(err) {
  if (!err) return "failed";
  const name = String(err.name || "");
  const code = String(err.code || "");
  // Chromium answers a cancelled browser picker with NotAllowedError as well.
  if (name === "AbortError" || name === "NotAllowedError") return "cancel";
  if (code === "SCREEN_SHARE_TIMEOUT" || name === "TimeoutError") return "timeout";
  if (code === "SCREEN_SHARE_UNSUPPORTED" || name === "NotSupportedError") return "unsupported";
  if (name === "NotReadableError" || name === "NotFoundError" || name === "OverconstrainedError") return "notreadable";
  return "failed";
}

/** err.name as a short token ("notreadableerror"), "" when there is none. */
function errNameToken(err) {
  const s = String(err?.name || "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 32);
  return TOKEN_RE.test(s) ? s : "";
}

export function screenStartTimeoutError(ms = SCREEN_START_BUDGET_MS) {
  const err = new Error(`Screen share did not start in ${Math.round(ms / 1000)} s`);
  err.name = "TimeoutError";
  err.code = "SCREEN_SHARE_TIMEOUT";
  return err;
}

/* ------------------------------------------------------------------ the start card store */

const IDLE = Object.freeze({ phase: "idle" });
let state = IDLE;
const listeners = new Set();
let failTimer = null;

function setState(next) {
  state = next;
  for (const fn of [...listeners]) {
    try {
      fn(state);
    } catch {
      /* a listener must never break the share */
    }
  }
}

/** Current card state: { phase: idle | preparing | publishing | failed, kind, step, startedAt, budgetMs, reason, retry, id }. */
export function getScreenStartState() {
  return state;
}

export function subscribeScreenStart(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Close the failure card (Kapat, Escape, or the share started some other way). */
export function dismissScreenStart(id) {
  if (state.phase !== "failed") return;
  if (id != null && state.id !== id) return;
  if (failTimer) clearTimeout(failTimer);
  failTimer = null;
  setState(IDLE);
}

/** The call / voice session of `kind` ended: its failure card has nothing left to retry. */
export function dismissScreenStartFor(kind) {
  if (state.phase === "failed" && state.kind === kind) dismissScreenStart();
}

/** "Tekrar dene" on the failure card: runs the same start again (same quality, a new pick). */
export function retryScreenStart(id) {
  const s = state;
  if (s.phase !== "failed" || typeof s.retry !== "function") return false;
  if (id != null && s.id !== id) return false;
  dismissScreenStart();
  try {
    void Promise.resolve(s.retry({ retry: true })).catch(() => {});
  } catch {
    /* the start shows its own failure */
  }
  return true;
}

let nextId = 0;

/**
 * One start attempt. `deps` are for tests (`now`, `setTimer`, `clearTimer`, `emit`,
 * `platform`, `nativeShare`).
 */
export function beginScreenStart({
  kind = "server",
  retry = null,
  isRetry = false,
  budgetMs = SCREEN_START_BUDGET_MS,
  emit = null,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (t) => clearTimeout(t),
  platform = () => linkPlatformTag(),
  nativeShare = () => (typeof window !== "undefined" ? window.__descallNativeShare || null : null),
} = {}) {
  const id = ++nextId;
  const t0 = now();
  // A new start (dock button, Tekrar dene) replaces an old failure card at once.
  if (state.phase === "failed") dismissScreenStart();
  const marks = { begin: t0 };
  let armedAt = null;
  let timer = null;
  let expired = false;
  let finished = false;
  const waiters = new Set();

  const mine = () => state.id === id;
  const show = (patch) => {
    if (finished) return;
    if (failTimer) clearTimeout(failTimer);
    failTimer = null;
    setState({ ...(mine() ? state : {}), phase: "preparing", kind, id, budgetMs, startedAt: armedAt ?? now(), retry, ...patch });
  };

  function arm() {
    if (armedAt != null || finished) return;
    armedAt = now();
    timer = setTimer(() => {
      timer = null;
      expired = true;
      const err = screenStartTimeoutError(budgetMs);
      for (const w of [...waiters]) w(err);
      waiters.clear();
    }, budgetMs);
    show({ step: "capture", startedAt: armedAt });
  }

  /**
   * Await `promise` within the budget (unbounded until armed). After the budget, rejects
   * with a TimeoutError; if `promise` still resolves later, `onLate(value)` gets it (stop
   * the capture there).
   */
  function race(promise, onLate) {
    if (expired) {
      Promise.resolve(promise).then((v) => { try { onLate?.(v); } catch { /* ignore */ } }, () => {});
      return Promise.reject(screenStartTimeoutError(budgetMs));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const onExpire = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };
      waiters.add(onExpire);
      Promise.resolve(promise).then(
        (v) => {
          waiters.delete(onExpire);
          if (settled) {
            try { onLate?.(v); } catch { /* ignore */ }
            return;
          }
          settled = true;
          resolve(v);
        },
        (err) => {
          waiters.delete(onExpire);
          if (settled) return;
          settled = true;
          reject(err);
        }
      );
    });
  }

  function stopTimer() {
    if (timer != null) clearTimer(timer);
    timer = null;
  }

  function summary(result, extra = {}) {
    const end = now();
    const ns = nativeShare();
    const last = ns && ns.lastStart && typeof ns.lastStart === "object" ? ns.lastStart : null;
    const from = armedAt ?? marks.captured ?? t0;
    return sanitizeScreenTelemetry({
      kind,
      platform: platform(),
      result,
      retry: Boolean(isRetry),
      budgetMs,
      pickMs: marks.picked != null ? marks.picked - t0 : undefined,
      captureMs: marks.captured != null ? marks.captured - (marks.picked ?? t0) : undefined,
      prepMs: marks.publishing != null && marks.captured != null ? marks.publishing - marks.captured : undefined,
      publishMs: marks.publishing != null && result === "ok" ? end - marks.publishing : undefined,
      totalMs: end - from,
      phase: marks.publishing != null ? "publish" : marks.captured != null ? "prepare" : marks.picked != null ? "capture" : "pick",
      lane: ns && typeof ns.lane === "string" ? ns.lane : undefined,
      nativeMs: last ? last.ms : undefined,
      nativeAttempts: last ? last.attempts : undefined,
      ...extra,
    });
  }

  function send(summaryObj) {
    if (!summaryObj || typeof emit !== "function") return;
    try {
      emit(summaryObj);
    } catch {
      /* telemetry never breaks the share */
    }
  }

  const run = {
    id,
    get expired() {
      return expired;
    },
    race,
    /** The user picked a window / screen in the glass picker: the budget starts. */
    picked() {
      if (marks.picked == null) marks.picked = now();
      arm();
    },
    /** The capture stream is here (web: the budget starts now). */
    captured() {
      if (marks.captured == null) marks.captured = now();
      arm();
      show({ step: "prepare" });
    },
    /** Announcing and sending the offers. */
    publishing() {
      if (marks.publishing == null) marks.publishing = now();
      stopTimer();
      show({ phase: "publishing", step: "publish" });
    },
    /** The share is live. */
    done(extra = {}) {
      if (finished) return;
      stopTimer();
      const s = summary("ok", extra);
      finished = true;
      if (mine()) setState(IDLE);
      send(s);
    },
    /** The start failed: the card offers "Tekrar dene" unless the user cancelled. */
    fail(err, extra = {}) {
      if (finished) return "cancel";
      stopTimer();
      const reason = classifyScreenStartError(err);
      const s = summary(reason, { errName: errNameToken(err) || undefined, ...extra });
      finished = true;
      if (reason === "cancel") {
        if (mine()) setState(IDLE);
        // A cancelled picker is not interesting, unless the budget had started.
        if (armedAt != null) send(s);
        return reason;
      }
      send(s);
      if (failTimer) clearTimeout(failTimer);
      setState({ phase: "failed", kind, id, reason, retry, budgetMs, startedAt: armedAt ?? t0 });
      failTimer = setTimeout(() => {
        failTimer = null;
        if (state.id === id && state.phase === "failed") setState(IDLE);
      }, SCREEN_START_FAIL_SHOW_MS);
      return reason;
    },
    /** The start ended without a share and without an error (e.g. the track ended at once). */
    abandon() {
      if (finished) return;
      stopTimer();
      finished = true;
      if (mine()) setState(IDLE);
    },
  };
  return run;
}

/** Tests: back to idle, no timers. */
export function _resetScreenStartForTests() {
  if (failTimer) clearTimeout(failTimer);
  failTimer = null;
  listeners.clear();
  state = IDLE;
}
