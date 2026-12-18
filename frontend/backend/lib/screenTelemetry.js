"use strict";

/**
 * Server side of `screen:telemetry` (Dec 2026, owner report "ekran paylaşımı bazen çok geç
 * açılıyor, bazen tekrar basmak gerekiyor"). One aggregate summary per screen share start
 * (frontend/src/lib/screenShareStart.js, same whitelist, kept in sync by its selftest):
 * phase timings (pick, capture, prepare, publish, total, Tauri native lane), result
 * (ok / cancel / timeout / failed / notreadable / unsupported), platform, lane, peers.
 * Tokens and rounded numbers only: no user ids, names, window titles or IPs.
 *
 * Every summary is one `[ScreenTelemetry]` line in the Render log. A start that failed or
 * took longer than SLOW_MS becomes one warning / info row in error_logs (admin
 * "Hata Kayıtları", source "call"), grouped by its shape and throttled per shape, so the
 * next slow or failed start is visible without Render logs.
 */

const NUMBER_FIELDS = Object.freeze([
  "pickMs", "captureMs", "prepMs", "publishMs", "totalMs", "budgetMs", "peers", "nativeMs", "nativeAttempts", "tries",
]);
const STRING_FIELDS = Object.freeze(["kind", "platform", "mode", "result", "phase", "errName", "audio", "lane"]);
const BOOL_FIELDS = Object.freeze(["retry", "late"]);
const TOKEN_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const MAX_PER_SOCKET = 40;
const SLOW_MS = 4000;
const THROTTLE_MS = 60_000;
const FAILED = new Set(["timeout", "failed", "notreadable", "unsupported"]);

function sanitizeScreenTelemetry(input) {
  if (!input || typeof input !== "object") return null;
  const out = {};
  for (const key of NUMBER_FIELDS) {
    const v = input[key];
    if (typeof v === "number" && Number.isFinite(v)) out[key] = Math.max(-1, Math.min(600000, Math.round(v)));
  }
  for (const key of STRING_FIELDS) {
    const v = input[key];
    if (typeof v !== "string") continue;
    const s = v.trim().toLowerCase().slice(0, 32);
    if (TOKEN_RE.test(s)) out[key] = s;
  }
  for (const key of BOOL_FIELDS) {
    if (typeof input[key] === "boolean") out[key] = input[key];
  }
  return Object.keys(out).length ? out : null;
}

/** Worth a row in Hata Kayıtları: failed, or slower than SLOW_MS (cancelled picks never). */
function isNotable(s) {
  if (!s) return false;
  if (FAILED.has(s.result)) return true;
  return s.result === "ok" && typeof s.totalMs === "number" && s.totalMs > SLOW_MS;
}

function where(s) {
  const kind = s.kind === "dm" ? "DM call" : s.kind === "group" ? "Group call" : "Server voice";
  return `${kind}${s.mode ? ` ${s.mode}` : ""} on ${s.platform || "?"}${s.lane ? `, lane ${s.lane}` : ""}`;
}

/** Grouping text: the shape only (times are in the stack JSON). */
function message(s) {
  if (s.result === "ok") return `Screen share start slow (> ${SLOW_MS / 1000} s): ${where(s)}`;
  if (s.result === "timeout") return `Screen share start timed out (${Math.round((s.budgetMs || 12000) / 1000)} s) in ${s.phase || "?"}: ${where(s)}`;
  return `Screen share start failed (${s.result}${s.errName ? `, ${s.errName}` : ""}) in ${s.phase || "?"}: ${where(s)}`;
}

function errorPlatform(s) {
  const p = String(s.platform || "");
  if (p === "ios-app") return "iphone-app";
  if (p === "android-app") return "android-app";
  if (p === "electron" || p === "tauri") return "windows-app";
  if (p === "web") return "desktop-web";
  return "other";
}

function createScreenTelemetryRecorder(deps = {}) {
  const getDb = deps.getDb || (() => require("../db/supabase"));
  const now = deps.now || (() => Date.now());
  const log = deps.log || console;
  const lastByShape = new Map();

  /** Never throws; resolves true when a row was written. */
  async function record(summary) {
    if (!isNotable(summary)) return false;
    const msg = message(summary);
    const t = now();
    if (t - (lastByShape.get(msg) || 0) < THROTTLE_MS) return false;
    lastByShape.set(msg, t);
    if (lastByShape.size > 200) lastByShape.clear();
    try {
      const errorGroups = require("./errorGroups");
      const base = {
        message: msg,
        stack: JSON.stringify(summary).slice(0, 4000),
        url: "/admin/panel?tab=errors",
        user_agent: "descall-screen-telemetry",
        user_id: "system",
        timestamp: new Date(t).toISOString(),
        resolved: false,
        severity: summary.result === "ok" ? "info" : "warning",
        source: "call",
      };
      const db = getDb();
      let res = await db
        .from("error_logs")
        .insert({ ...base, fingerprint: errorGroups.fingerprint(msg, null), platform: errorPlatform(summary), app_version: null })
        .select("id");
      // Before the error-groups migration (no fingerprint / platform columns).
      if (res?.error) res = await db.from("error_logs").insert(base).select("id");
      if (res?.error) {
        log.warn("[ScreenTelemetry] error_logs insert failed:", res.error.message || res.error);
        return false;
      }
      return true;
    } catch (err) {
      log.warn("[ScreenTelemetry] record failed:", err?.message || err);
      return false;
    }
  }

  return { record };
}

let defaultRecorder = null;
function recordScreenTelemetry(summary) {
  if (!defaultRecorder) defaultRecorder = createScreenTelemetryRecorder();
  return defaultRecorder.record(summary);
}

/** socket.on("screen:telemetry") body: sanitize, log, maybe one error_logs row. */
function handleScreenTelemetry(raw, { count = 0, log = console, record = recordScreenTelemetry } = {}) {
  if (!raw || typeof raw !== "object" || count > MAX_PER_SOCKET) return null;
  const pick = sanitizeScreenTelemetry(raw);
  if (!pick) return null;
  try {
    log.log("[ScreenTelemetry]", JSON.stringify(pick));
  } catch {
    /* never break signalling for a log line */
  }
  if (isNotable(pick)) void record(pick);
  return pick;
}

module.exports = {
  NUMBER_FIELDS,
  STRING_FIELDS,
  BOOL_FIELDS,
  MAX_PER_SOCKET,
  SLOW_MS,
  THROTTLE_MS,
  sanitizeScreenTelemetry,
  isNotable,
  message,
  errorPlatform,
  createScreenTelemetryRecorder,
  recordScreenTelemetry,
  handleScreenTelemetry,
};
