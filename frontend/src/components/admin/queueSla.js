/**
 * Kuyruk SLA'ları, client side: the same rules as backend/lib/queueSla.js (parity is
 * checked by queueSla.selftest.mjs), plus the display helpers the queue pages share.
 * Server: GET /admin/queues/sla (targets + counts strip), GET /admin/queues/sla/stats,
 * PUT /admin/queues/sla/targets (owner only).
 */

export const QUEUES = Object.freeze(["reports", "appeals", "flagged", "feedback"]);
export const DEFAULT_TARGET_HOURS = Object.freeze({ reports: 24, appeals: 48, flagged: 24, feedback: 72 });
export const MIN_HOURS = 1;
export const MAX_HOURS = 720;
export const DUE_SOON_SHARE = 0.75;
export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
export const STATS_WINDOWS = Object.freeze([7, 30]);
/** Panel page that works each queue (Genel Bakış links there). */
export const QUEUE_TAB = Object.freeze({ reports: "reports", appeals: "appeals", flagged: "moderation", feedback: "feedback" });

export function cleanHours(value) {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(MAX_HOURS, Math.max(MIN_HOURS, Math.round(n)));
}

function toMs(value) {
  if (value == null || value === "") return NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  return Date.parse(String(value));
}

/** Targets from a /queues/sla answer (missing / bad = defaults). */
export function targetsOf(data) {
  const src = data?.targets || {};
  const out = {};
  for (const q of QUEUES) out[q] = cleanHours(src[q]) ?? DEFAULT_TARGET_HOURS[q];
  return out;
}

/** Same as the server: ok until 75 % of the target, then soon, overdue at the target. */
export function slaState(createdAt, targetHours, now = Date.now()) {
  const created = toMs(createdAt);
  const target = (cleanHours(targetHours) ?? 24) * HOUR_MS;
  if (!Number.isFinite(created)) return { ageMs: 0, dueAt: null, remainingMs: target, state: "unknown" };
  const ageMs = Math.max(0, now - created);
  const due = created + target;
  const remainingMs = due - now;
  const state = ageMs >= target ? "overdue" : ageMs >= target * DUE_SOON_SHARE ? "soon" : "ok";
  return { ageMs, dueAt: new Date(due).toISOString(), remainingMs, state };
}

/** Oldest first; items without a time go last. */
export function sortByAge(items, createdOf = (x) => x?.createdAt ?? x?.created_at) {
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

/** Oldest open report of a report case (its SLA clock), or null when nothing is open. */
export function oldestOpenAt(group) {
  let best = null;
  for (const r of group?.reports || []) {
    if (r?.status !== "open" || !r.createdAt) continue;
    if (best == null || toMs(r.createdAt) < toMs(best)) best = r.createdAt;
  }
  return best;
}

/** One to-do row per queue with overdue (bad) or due-soon (warn) work. */
export function overdueTodo(queues) {
  const out = [];
  for (const q of QUEUES) {
    const s = queues?.[q];
    if (!s || s.ready === false) continue;
    if (s.overdue > 0) out.push({ queue: q, level: "bad", n: s.overdue, tab: QUEUE_TAB[q] });
    else if (s.soon > 0) out.push({ queue: q, level: "warn", n: s.soon, tab: QUEUE_TAB[q] });
  }
  return out;
}

/**
 * Short duration as { key, n } for the catalog (qsla.dur.*): minutes under an hour,
 * hours under two days, then days. Never negative.
 */
export function durationParts(ms) {
  const v = Math.max(0, Number(ms) || 0);
  if (v < HOUR_MS) return { key: "qsla.dur.m", n: Math.max(1, Math.round(v / 60000)) };
  if (v < 48 * HOUR_MS) return { key: "qsla.dur.h", n: Math.round(v / HOUR_MS) };
  return { key: "qsla.dur.d", n: Math.round(v / DAY_MS) };
}

/** "3 h", "2 d", "—" through t(). */
export function formatDuration(ms, t) {
  if (ms == null || !Number.isFinite(Number(ms))) return "—";
  const p = durationParts(ms);
  return t(p.key, { n: p.n });
}

/** Target hours as "24 h" / "3 d" (whole days only). */
export function formatTarget(hours, t) {
  const h = cleanHours(hours) ?? 24;
  return h >= 48 && h % 24 === 0 ? t("qsla.dur.d", { n: h / 24 }) : t("qsla.dur.h", { n: h });
}

/**
 * Badge model of one open item: { state, label: [key, vars] }.
 * Overdue items read "overdue by 5 h", others "12 h old".
 */
export function ageBadge(createdAt, targetHours, now = Date.now()) {
  const s = slaState(createdAt, targetHours, now);
  if (s.state === "unknown") return { state: "unknown", label: null, ...s };
  if (s.state === "overdue") {
    const p = durationParts(-s.remainingMs);
    return { ...s, label: ["qsla.badge.overdue", { d: [p.key, { n: p.n }] }] };
  }
  const p = durationParts(s.ageMs);
  return { ...s, label: ["qsla.badge.age", { d: [p.key, { n: p.n }] }] };
}

/** Render a label from ageBadge with t() (nested duration first). */
export function sayBadge(label, t) {
  if (!label) return "";
  const [key, vars] = label;
  const d = vars?.d ? t(vars.d[0], vars.d[1]) : "";
  return t(key, { ...vars, d });
}

/** Strip numbers of one queue for the UI; null when the queue is not reported. */
export function stripOf(data, queue) {
  const s = data?.queues?.[queue];
  if (!s) return null;
  if (s.ready === false) return { ready: false, open: 0, ok: 0, soon: 0, overdue: 0, targetHours: targetsOf(data)[queue] };
  return {
    ready: true,
    open: Number(s.open) || 0,
    ok: Number(s.ok) || 0,
    soon: Number(s.soon) || 0,
    overdue: Number(s.overdue) || 0,
    oldestAt: s.oldestAt || null,
    partial: Boolean(s.partial),
    targetHours: cleanHours(s.targetHours) ?? targetsOf(data)[queue],
  };
}

/** Targets form -> PUT body, or the queue ids that are not whole hours in range. */
export function targetsBody(form) {
  const targets = {};
  const bad = [];
  for (const q of QUEUES) {
    const raw = String(form?.[q] ?? "").trim();
    if (!/^\d{1,4}$/.test(raw)) {
      bad.push(q);
      continue;
    }
    const n = Number(raw);
    if (n < MIN_HOURS || n > MAX_HOURS) bad.push(q);
    else targets[q] = n;
  }
  return { targets, bad };
}
