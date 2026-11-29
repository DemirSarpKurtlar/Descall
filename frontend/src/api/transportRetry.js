import { t } from "../i18n/runtime.js";

const RETRY_METHODS = new Set(["GET", "HEAD"]);
const TRANSIENT_STATUS = new Set([408, 502, 503, 504]);
/** Six tries, about fifteen seconds of backoff, then the caller may speak. */
const BACKOFF_MS = [400, 800, 1600, 3200, 6400];
const MAX_ATTEMPTS = BACKOFF_MS.length + 1;

export const TRANSPORT_RETRY_DELAY_MS = 600;
export const TRANSPORT_RETRY_BUDGET_MS = 15000;

/**
 * DB incident 29 Nov 2026: with every client retrying the same 503 on the same schedule a
 * slow database got its load multiplied in lock step. Retries are jittered (each wait is
 * 50-150 % of its step), and while the backend says its database is down
 * (`X-Descall-Db: down`, sent with `Retry-After` by backend/lib/dbLoad/dbBreaker.js) no
 * read is retried at all, by any caller, until that time has passed.
 */
const MAX_DB_DOWN_MS = 60_000;
let dbDownUntil = 0;

function headerOf(result, name) {
  try {
    return result?.headers?.get?.(name) ?? null;
  } catch {
    return null;
  }
}

/** Seconds from a Retry-After header (seconds or an HTTP date), else null. */
export function retryAfterMs(value, now = Date.now()) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (Number.isFinite(n) && n >= 0) return n * 1000;
  const at = Date.parse(String(value));
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

/** Remember a "database is down" answer; returns true when this result carried one. */
export function noteDbState(result, now = Date.now()) {
  if (String(headerOf(result, "x-descall-db") || "").toLowerCase() !== "down") return false;
  const wait = retryAfterMs(headerOf(result, "retry-after"), now) ?? 5000;
  dbDownUntil = Math.max(dbDownUntil, now + Math.min(MAX_DB_DOWN_MS, Math.max(1000, wait)));
  return true;
}

export function dbDownForMs(now = Date.now()) {
  return Math.max(0, dbDownUntil - now);
}

export function __resetDbState() {
  dbDownUntil = 0;
}

/**
 * fetch() rejects with a TypeError only for transport failures ("Load failed",
 * "Failed to fetch", "NetworkError …"), a dropped or stale connection on a
 * phone, never an HTTP error status.
 */
export function isTransportError(err) {
  return err?.name === "TypeError" || /load failed|failed to fetch|networkerror/i.test(String(err?.message || ""));
}

export function isTransientHttpStatus(status) {
  return TRANSIENT_STATUS.has(Number(status));
}

/** Calm copy for a blip. Callers should keep cached data and stay quiet until the budget is spent. */
export function transientFailureError(status = 0) {
  const err = new Error(t("The connection is slow. Saved data is still here. Retrying."));
  err.code = "transient";
  err.status = status || 0;
  return err;
}

/** Wait before try `attempt + 1`: the step, jittered to 50-150 % (never in lock step). */
export function retryDelayMs(attempt, { delayMs, rand = Math.random } = {}) {
  if (delayMs != null) return delayMs;
  const step = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
  return Math.round(step * (0.5 + rand()));
}

/**
 * Retry a read while the network or a gateway (408/502/503/504) is down.
 * Writes are never repeated. The loop stays silent for about 15 seconds.
 * A "database is down" answer is returned at once and stops retries everywhere for its
 * Retry-After.
 */
export async function withReadRetry(send, { method = "GET", signal, delayMs, budgetMs = TRANSPORT_RETRY_BUDGET_MS, rand = Math.random } = {}) {
  const retryable = RETRY_METHODS.has(String(method || "GET").toUpperCase());
  const started = Date.now();
  let attempt = 0;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  while (true) {
    let result;
    try {
      result = await send();
    } catch (err) {
      if (!retryable || signal?.aborted || !isTransportError(err)) throw err;
      if (attempt >= MAX_ATTEMPTS - 1 || Date.now() - started >= budgetMs) throw err;
      await wait(retryDelayMs(attempt, { delayMs, rand }));
      if (signal?.aborted) throw err;
      attempt += 1;
      continue;
    }
    if (noteDbState(result)) return result;
    if (retryable && result && isTransientHttpStatus(result.status) && !signal?.aborted) {
      if (dbDownForMs() > 0) return result;
      if (attempt >= MAX_ATTEMPTS - 1 || Date.now() - started >= budgetMs) return result;
      await wait(retryDelayMs(attempt, { delayMs, rand }));
      if (signal?.aborted) return result;
      attempt += 1;
      continue;
    }
    return result;
  }
}
