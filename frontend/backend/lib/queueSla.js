"use strict";

/**
 * Kuyruk SLA'ları (admin gap analysis item 8, Dec 2026): pure rules for the four
 * work queues of the Yönetici Paneli. Every queue item has an age (now - created_at)
 * and a target (hours, owner editable in system_settings, flat keys so the settings
 * history diffs and reverts them like the other limits):
 *
 *   reports   user_reports       status = 'open'                      24 h
 *   appeals   ban_appeals        status = 'pending'                   48 h
 *   flagged   flagged_messages   status = 'pending'                   24 h
 *   feedback  user_feedback      status in ('new', 'in_progress')     72 h
 *
 * State of one open item: "ok" until DUE_SOON_SHARE of the target has passed,
 * then "soon", and "overdue" once the target is reached. The counts strip is
 * three index-backed counts per queue (open, created before the "soon" cutoff,
 * created before the "overdue" cutoff), never a scan.
 *
 * First-response and resolution times (median, p90) come from items created in
 * the last 7 / 30 days. First response per queue:
 *   reports   the first of: assigned, first timeline note on the account after
 *             the report, resolved
 *   appeals   decided (the decision is the answer)
 *   flagged   decided
 *   feedback  the first admin reply the sender sees or the first status change
 *             (internal notes do not count)
 * Resolution: reports resolved_at, appeals / flagged decided_at, feedback the
 * first status line that moved it to resolved / closed.
 *
 * Mirrored for the client in src/components/admin/queueSla.js (parity selftest).
 */

const QUEUES = Object.freeze(["reports", "appeals", "flagged", "feedback"]);
const DEFAULT_TARGET_HOURS = Object.freeze({ reports: 24, appeals: 48, flagged: 24, feedback: 72 });
const CONFIG_KEYS = Object.freeze({
  reports: "slaReportsHours",
  appeals: "slaAppealsHours",
  flagged: "slaFlaggedHours",
  feedback: "slaFeedbackHours",
});
const MIN_HOURS = 1;
const MAX_HOURS = 720;
const DUE_SOON_SHARE = 0.75;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const STATS_WINDOWS = Object.freeze([7, 30]);

/** Permission section that reads each queue, and the panel page that works it. */
const QUEUE_SECTION = Object.freeze({ reports: "reports", appeals: "moderation", flagged: "moderation", feedback: "feedback" });
const QUEUE_TAB = Object.freeze({ reports: "reports", appeals: "appeals", flagged: "moderation", feedback: "feedback" });

function isQueue(q) {
  return QUEUES.includes(q);
}

/** Whole hours in [MIN_HOURS, MAX_HOURS], or null when the value is not a number. */
function cleanHours(value) {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(MAX_HOURS, Math.max(MIN_HOURS, Math.round(n)));
}

/** Targets in hours from the live system config (missing / bad keys = defaults). */
function targetsFromConfig(config) {
  const c = config && typeof config === "object" ? config : {};
  const out = {};
  for (const q of QUEUES) out[q] = cleanHours(c[CONFIG_KEYS[q]]) ?? DEFAULT_TARGET_HOURS[q];
  return out;
}

/** A target the owner typed: whole hours in [MIN_HOURS, MAX_HOURS] (number or digit string), else null. */
function strictHours(value) {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\s*\d{1,4}\s*$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(n) && n >= MIN_HOURS && n <= MAX_HOURS ? n : null;
}

/**
 * system_settings patch for the targets an owner sent. Unknown queues are ignored;
 * a value that is not whole hours in range is an error (never clamped or replaced),
 * the same rule as the client form (targetsBody).
 * @returns {{ patch: object, errors: string[] }}
 */
function configPatch(targets) {
  const patch = {};
  const errors = [];
  const src = targets && typeof targets === "object" ? targets : {};
  for (const q of QUEUES) {
    if (!Object.prototype.hasOwnProperty.call(src, q)) continue;
    const h = strictHours(src[q]);
    if (h == null) errors.push(q);
    else patch[CONFIG_KEYS[q]] = h;
  }
  return { patch, errors };
}

/** For lib/systemSettings.pickConfig: keep only valid SLA keys. */
function pickSlaConfig(input) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  for (const q of QUEUES) {
    const key = CONFIG_KEYS[q];
    if (input[key] === undefined) continue;
    const h = cleanHours(input[key]);
    if (h != null) out[key] = h;
  }
  return out;
}

function toMs(value) {
  if (value == null || value === "") return NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  return Date.parse(String(value));
}

/**
 * Age and state of one open item.
 * @returns {{ ageMs: number, dueAt: string|null, remainingMs: number, state: "ok"|"soon"|"overdue"|"unknown" }}
 */
function slaState(createdAt, targetHours, now = Date.now()) {
  const created = toMs(createdAt);
  const target = (cleanHours(targetHours) ?? 24) * HOUR_MS;
  if (!Number.isFinite(created)) return { ageMs: 0, dueAt: null, remainingMs: target, state: "unknown" };
  const ageMs = Math.max(0, now - created);
  const due = created + target;
  const remainingMs = due - now;
  const state = ageMs >= target ? "overdue" : ageMs >= target * DUE_SOON_SHARE ? "soon" : "ok";
  return { ageMs, dueAt: new Date(due).toISOString(), remainingMs, state };
}

/** created_at cutoffs for the count queries: older than soonBefore = due soon or later. */
function cutoffs(targetHours, now = Date.now()) {
  const target = (cleanHours(targetHours) ?? 24) * HOUR_MS;
  return {
    soonBefore: new Date(now - target * DUE_SOON_SHARE).toISOString(),
    overdueBefore: new Date(now - target).toISOString(),
  };
}

/**
 * Counts strip from the three counts. A failed count reads 0 and marks the strip
 * partial instead of failing the whole answer.
 * @returns {{ open: number, ok: number, soon: number, overdue: number }}
 */
function stripFromCounts({ open = 0, pastSoon = 0, pastDue = 0 } = {}) {
  const o = Math.max(0, Number(open) || 0);
  const due = Math.min(o, Math.max(0, Number(pastDue) || 0));
  const soonOrDue = Math.min(o, Math.max(due, Number(pastSoon) || 0));
  return { open: o, ok: o - soonOrDue, soon: soonOrDue - due, overdue: due };
}

/** Open items oldest first (the SLA order); items without a time go last. */
function sortByAge(items, createdOf = (x) => x?.createdAt ?? x?.created_at) {
  return [...(items || [])].sort((a, b) => {
    const ta = toMs(createdOf(a));
    const tb = toMs(createdOf(b));
    const fa = Number.isFinite(ta);
    const fb = Number.isFinite(tb);
    if (fa && fb) return ta - tb;
    if (fa) return -1;
    if (fb) return 1;
    return 0;
  });
}

/** Nearest-rank percentile of a sorted list (p in 0..100). */
function percentile(sorted, p) {
  if (!sorted.length) return null;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

/** { n, medianMs, p90Ms } of a list of durations (negative / bad values dropped). */
function durationStats(list) {
  const sorted = (list || []).filter((d) => Number.isFinite(d) && d >= 0).sort((a, b) => a - b);
  return { n: sorted.length, medianMs: percentile(sorted, 50), p90Ms: percentile(sorted, 90) };
}

function earliest(values) {
  let best = NaN;
  for (const v of values) {
    const t = toMs(v);
    if (Number.isFinite(t) && (!Number.isFinite(best) || t < best)) best = t;
  }
  return Number.isFinite(best) ? best : null;
}

/**
 * One sample per report: { createdAt, firstAt, resolvedAt } in ms (null when not yet).
 * notes: [{ target_id, created_at }] from user_report_notes (any kind: an admin wrote on the case).
 */
function reportSamples(rows, notes = []) {
  const byTarget = new Map();
  for (const n of notes || []) {
    const t = toMs(n?.created_at);
    if (!Number.isFinite(t)) continue;
    const key = String(n.target_id);
    if (!byTarget.has(key)) byTarget.set(key, []);
    byTarget.get(key).push(t);
  }
  for (const list of byTarget.values()) list.sort((a, b) => a - b);
  return (rows || []).map((r) => {
    const createdAt = toMs(r.created_at);
    const resolvedAt = r.status && r.status !== "open" ? earliest([r.resolved_at]) : null;
    const noteAt = (byTarget.get(String(r.target_id)) || []).find((t) => t >= createdAt) ?? null;
    const assignedAt = earliest([r.assigned_at]);
    const firstAt = earliest([assignedAt != null && assignedAt >= createdAt ? assignedAt : null, noteAt, resolvedAt]);
    return { createdAt, firstAt, resolvedAt };
  });
}

/** Appeals and flagged messages: the decision is the first response and the resolution. */
function decidedSamples(rows, openStatus = "pending") {
  return (rows || []).map((r) => {
    const createdAt = toMs(r.created_at);
    const decided = r.status && r.status !== openStatus ? earliest([r.decided_at]) : null;
    return { createdAt, firstAt: decided, resolvedAt: decided };
  });
}

const FEEDBACK_DONE = new Set(["resolved", "closed"]);

/** Feedback: first admin line the sender sees (reply or status change), first move to resolved / closed. */
function feedbackSamples(rows) {
  return (rows || []).map((r) => {
    const createdAt = toMs(r.created_at);
    const lines = Array.isArray(r.admin_replies) ? r.admin_replies : [];
    const firstAt = earliest(
      lines
        .filter((l) => l && (l.type === "system" ? Boolean(l.status) : l.isAdmin === true && l.internal !== true))
        .map((l) => l.created_at)
    );
    let resolvedAt = earliest(lines.filter((l) => l && l.type === "system" && FEEDBACK_DONE.has(l.status)).map((l) => l.created_at));
    // Rows closed before status lines existed: updated_at stands in for the decision time.
    if (resolvedAt == null && FEEDBACK_DONE.has(r.status)) resolvedAt = earliest([r.updated_at]);
    return { createdAt, firstAt: firstAt ?? resolvedAt, resolvedAt };
  });
}

/**
 * Stats of the samples created in the last `days` days.
 * @returns {{ total: number, waiting: number, firstResponse: object, resolution: object }}
 */
function windowStats(samples, { days = 7, now = Date.now() } = {}) {
  const since = now - days * DAY_MS;
  const inWindow = (samples || []).filter((s) => Number.isFinite(s.createdAt) && s.createdAt >= since && s.createdAt <= now);
  const first = [];
  const resolution = [];
  let waiting = 0;
  for (const s of inWindow) {
    if (s.firstAt != null) first.push(s.firstAt - s.createdAt);
    else waiting += 1;
    if (s.resolvedAt != null) resolution.push(s.resolvedAt - s.createdAt);
  }
  return { total: inWindow.length, waiting, firstResponse: durationStats(first), resolution: durationStats(resolution) };
}

function cleanDays(value) {
  const n = Number.parseInt(value, 10);
  return STATS_WINDOWS.includes(n) ? n : 7;
}

/** Overview to-do rows: one "bad" row per queue with overdue work, oldest first in the panel. */
function overdueTodo(queues) {
  const out = [];
  for (const q of QUEUES) {
    const s = queues?.[q];
    if (!s || s.ready === false) continue;
    if (s.overdue > 0) out.push({ queue: q, level: "bad", n: s.overdue, tab: QUEUE_TAB[q] });
    else if (s.soon > 0) out.push({ queue: q, level: "warn", n: s.soon, tab: QUEUE_TAB[q] });
  }
  return out;
}

module.exports = {
  QUEUES,
  DEFAULT_TARGET_HOURS,
  CONFIG_KEYS,
  MIN_HOURS,
  MAX_HOURS,
  DUE_SOON_SHARE,
  STATS_WINDOWS,
  QUEUE_SECTION,
  QUEUE_TAB,
  HOUR_MS,
  DAY_MS,
  isQueue,
  cleanHours,
  strictHours,
  targetsFromConfig,
  configPatch,
  pickSlaConfig,
  slaState,
  cutoffs,
  stripFromCounts,
  sortByAge,
  percentile,
  durationStats,
  reportSamples,
  decidedSamples,
  feedbackSamples,
  windowStats,
  cleanDays,
  overdueTodo,
};
