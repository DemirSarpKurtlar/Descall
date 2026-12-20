/**
 * Yönetici Paneli › Operasyon: pure helpers (tested by ops.selftest.mjs).
 *   jobs      labels, status tones, filters, worst-first sort, skip summary
 *   limits    kind filter, kinds
 *   breaker   tones, trip durations
 *   time      "x ago", durations, intervals ({ key, vars } for t())
 *   migration state line, draft <-> patch with client checks (the server checks again),
 *             reason rule, error / decision / event keys, funnel
 */

/** Every background job the backend registers in lib/opsJobs.js (selftest keeps this in step). */
export const JOB_NAMES = Object.freeze([
  "accountDeletion",
  "adminAgentScheduler",
  "announcements",
  "antibotRetention",
  "antibotRisk",
  "autoBadges",
  "birthdayNotify",
  "dailyWheel",
  "chatGamesSweep",
  "descoinReconcile",
  "dmStreakNotify",
  "firstWeekReminders",
  "friendAnniversaryNotify",
  "healthWatch",
  "inviteCleanup",
  "livePopupEngine",
  "maintenanceTicker",
  "mediaSafetyRescan",
  "moderationSync",
  "nodesMonitor",
  "perfJobs",
  "pollSweeper",
  "premiumScheduler",
  "reengageEngine",
  "reengageLifecycle",
  "referralSweep",
  "scheduledMessages",
  "securityLockSweep",
  "serverEventReminders",
  "shop2Scheduler",
  "signupStatsPrune",
  "statusExpiry",
  "storiesSweep",
  "yearRecapBatch",
  "yearRecapNotify",
  "storyReminders",
  "tempMemberSweep",
  "tempVoiceRoomsSweep",
  "translationSweep",
  "voiceAfkScan",
]);

// Problems first, idle standby rows (jobs another node leads) last.
export const JOB_STATUSES = Object.freeze(["stuck", "failing", "late", "paused", "running", "skipped", "waiting", "ok", "standby"]);
const STATUS_RANK = Object.fromEntries(JOB_STATUSES.map((s, i) => [s, i]));
const STATUS_TONE = { stuck: "bad", failing: "bad", late: "warn", paused: "warn", skipped: "warn", running: "acc", waiting: "mute", standby: "mute", ok: "ok" };
export const SKIP_REASONS = Object.freeze(["not_leader", "breaker_open", "busy", "disabled", "not_ready"]);
export const JOB_FILTERS = Object.freeze(["all", "attention", "standby"]);
export const LIMIT_KINDS = Object.freeze(["http", "burst", "admin", "socket", "message"]);
export const BREAKER_STATES = Object.freeze(["closed", "half_open", "open", "unknown"]);
export const POLL_MS = 10_000;

export function statusTone(status) {
  return STATUS_TONE[status] || "mute";
}

export function jobLabelKey(name) {
  return JOB_NAMES.includes(name) ? `aops.job.${name}` : null;
}

export function sortJobs(jobs) {
  return [...(Array.isArray(jobs) ? jobs : [])].sort(
    (a, b) => (STATUS_RANK[a.status] ?? 99) - (STATUS_RANK[b.status] ?? 99) || String(a.name).localeCompare(String(b.name))
  );
}

export function filterJobs(jobs, filter = "all") {
  const list = sortJobs(jobs);
  if (filter === "attention") return list.filter((j) => ["stuck", "failing", "late", "paused"].includes(j.status));
  if (filter === "standby") return list.filter((j) => j.status === "standby");
  return list;
}

export function countJobs(jobs) {
  const out = { total: 0, attention: 0, standby: 0, ok: 0 };
  for (const j of Array.isArray(jobs) ? jobs : []) {
    out.total += 1;
    if (["stuck", "failing", "late", "paused"].includes(j.status)) out.attention += 1;
    else if (j.status === "standby") out.standby += 1;
    else out.ok += 1;
  }
  return out;
}

/** [{ reason, n }] busiest first; unknown reasons fold into "disabled". */
export function skipSummary(skips) {
  const out = new Map();
  for (const [k, v] of Object.entries(skips || {})) {
    const reason = SKIP_REASONS.includes(k) ? k : "disabled";
    out.set(reason, (out.get(reason) || 0) + (Number(v) || 0));
  }
  return [...out.entries()].filter(([, n]) => n > 0).map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n);
}

export function filterLimits(limits, kind = "all") {
  const list = Array.isArray(limits) ? limits : [];
  return kind === "all" ? list : list.filter((l) => l.kind === kind);
}

export function breakerTone(state) {
  if (state === "closed") return "ok";
  if (state === "half_open") return "warn";
  if (state === "open") return "bad";
  return "mute";
}

export function tripDurationMs(trip, now = Date.now()) {
  const at = Date.parse(trip?.at || "") || Number(trip?.at) || 0;
  if (!at) return null;
  const end = trip?.closedAt ? Date.parse(trip.closedAt) || Number(trip.closedAt) : now;
  return Math.max(0, end - at);
}

export function levelTone(level) {
  return level === "bad" ? "bad" : level === "warn" ? "warn" : "ok";
}

/* ---------- time ---------- */

export function agoLabel(at, now = Date.now()) {
  const ms = typeof at === "number" ? at : Date.parse(at || "");
  if (!Number.isFinite(ms) || ms <= 0) return { key: "aops.ago.never" };
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 5) return { key: "aops.ago.now" };
  if (s < 60) return { key: "aops.ago.s", vars: { n: s } };
  if (s < 3600) return { key: "aops.ago.m", vars: { n: Math.floor(s / 60) } };
  if (s < 86400) return { key: "aops.ago.h", vars: { n: Math.floor(s / 3600) } };
  return { key: "aops.ago.d", vars: { n: Math.floor(s / 86400) } };
}

/** A duration: 840 ms, 2.4 s, 3 min, 2 h, 1 d. */
export function durationLabel(ms) {
  const v = Number(ms);
  if (!Number.isFinite(v) || v < 0) return { key: "aops.dash" };
  if (v < 1000) return { key: "aops.dur.ms", vars: { n: Math.round(v) } };
  if (v < 60_000) return { key: "aops.dur.s", vars: { n: Math.round(v / 100) / 10 } };
  if (v < 3_600_000) return { key: "aops.dur.m", vars: { n: Math.round(v / 6000) / 10 } };
  if (v < 86_400_000) return { key: "aops.dur.h", vars: { n: Math.round(v / 360_000) / 10 } };
  return { key: "aops.dur.d", vars: { n: Math.round(v / 8_640_000) / 10 } };
}

/** "every 30 s" / "every 6 h". */
export function intervalLabel(ms) {
  const v = Number(ms);
  if (!Number.isFinite(v) || v <= 0) return { key: "aops.every.unknown" };
  if (v < 60_000) return { key: "aops.every.s", vars: { n: Math.round(v / 1000) } };
  if (v < 3_600_000) return { key: "aops.every.m", vars: { n: Math.round(v / 60_000) } };
  if (v < 86_400_000) return { key: "aops.every.h", vars: { n: Math.round(v / 3_600_000) } };
  return { key: "aops.every.d", vars: { n: Math.round(v / 86_400_000) } };
}

export function uptimeLabel(sec) {
  return durationLabel((Number(sec) || 0) * 1000);
}

/* ---------- desktop migration ---------- */

export const MIGRATION_EVENTS = Object.freeze([
  "offered",
  "unsupported_os",
  "downloaded",
  "handoff_ok",
  "handoff_failed",
  "started",
  "done",
  "skipped",
  "rollback_ok",
  "rollback_failed",
  "needs_help",
  "cleanup_done",
  "cleanup_failed",
]);
export const DECISION_REASONS = Object.freeze([
  "kill_switch",
  "unsupported_platform",
  "bad_install_id",
  "not_configured",
  "unsigned",
  "windows_too_old",
  "allowlist",
  "percent",
  "not_in_wave",
]);
export const MIGRATION_ERRORS = Object.freeze([
  "reason_required",
  "bad_percent",
  "bad_allowlist",
  "bad_min_build",
  "bad_salt",
  "bad_health_timeout",
  "bad_plan_ttl",
  "bad_retry_failed",
  "bad_artifact",
  "bad_artifact_url",
  "bad_artifact_sha256",
  "bad_artifact_size",
  "bad_setup_version",
  "bad_setup_args",
  "bad_kill_switch",
  "bad_op",
]);
const EVENT_TONE = {
  done: "ok",
  rollback_ok: "warn",
  cleanup_done: "ok",
  handoff_ok: "acc",
  started: "acc",
  downloaded: "acc",
  offered: "acc",
  unsupported_os: "mute",
  skipped: "mute",
  handoff_failed: "bad",
  rollback_failed: "bad",
  needs_help: "bad",
  cleanup_failed: "bad",
};
export const ARTIFACT_HOSTS = Object.freeze([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "descall.com",
  "www.descall.com",
  "api.descall.com",
  "cdn.descall.com",
]);
export const LIMITS = Object.freeze({
  percent: [0, 100],
  minWinBuild: [10240, 99999],
  healthTimeoutSec: [30, 900],
  planTtlSec: [300, 86400],
});

export function eventTone(event) {
  return EVENT_TONE[event] || "mute";
}

export function eventKey(event) {
  return MIGRATION_EVENTS.includes(event) ? `aops.dm.event.${event}` : null;
}

export function decisionKey(reason) {
  return DECISION_REASONS.includes(reason) ? `aops.dm.reason.${reason}` : "aops.dm.reason.other";
}

/** One word for the console header: kill > unsigned > notConfigured > off > live. */
export function migrationState(data) {
  const c = data?.config;
  if (!c) return "loading";
  if (c.killSwitch) return "kill";
  if (!data?.signing?.configured) return "unsigned";
  if (!c.migrator || !c.setup) return "notConfigured";
  if (!Number(c.percent) && !(c.allowlist || []).length) return "off";
  return "live";
}

export function reasonOk(text) {
  return String(text || "").trim().replace(/\s+/g, " ").length >= 3;
}

const blankArtifact = (setup) => ({ url: "", sha256: "", size: "", ...(setup ? { version: "" } : {}) });

/** Form state from a config (strings, so inputs stay controlled). */
export function draftOf(config) {
  const c = config || {};
  const art = (a, setup) =>
    a ? { url: a.url || "", sha256: a.sha256 || "", size: a.size != null ? String(a.size) : "", ...(setup ? { version: a.version || "" } : {}) } : blankArtifact(setup);
  return {
    percent: c.percent != null ? String(c.percent) : "0",
    minWinBuild: c.minWinBuild != null ? String(c.minWinBuild) : "19041",
    healthTimeoutSec: c.healthTimeoutSec != null ? String(c.healthTimeoutSec) : "180",
    planTtlSec: c.planTtlSec != null ? String(c.planTtlSec) : "3600",
    retryFailed: Boolean(c.retryFailed),
    migrator: art(c.migrator, false),
    setup: art(c.setup, true),
  };
}

function numIn(v, [lo, hi], decimals = 0) {
  const s = String(v ?? "").trim().replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < lo || n > hi) return null;
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function artifactUrlOk(u) {
  try {
    const url = new URL(String(u || ""));
    return url.protocol === "https:" && ARTIFACT_HOSTS.includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function artifactOf(d, setup, errors, key) {
  const filled = [d.url, d.sha256, d.size, setup ? d.version : ""].some((x) => String(x || "").trim());
  if (!filled) return null;
  const out = { url: String(d.url || "").trim(), sha256: String(d.sha256 || "").trim().toLowerCase(), size: Number(String(d.size || "").trim()) };
  if (!artifactUrlOk(out.url)) errors[`${key}.url`] = "bad_artifact_url";
  if (!/^[0-9a-f]{64}$/.test(out.sha256)) errors[`${key}.sha256`] = "bad_artifact_sha256";
  if (!Number.isInteger(out.size) || out.size <= 0) errors[`${key}.size`] = "bad_artifact_size";
  if (setup) {
    out.version = String(d.version || "").trim();
    if (!/^\d+\.\d+\.\d+([-.][0-9A-Za-z.-]+)?$/.test(out.version)) errors[`${key}.version`] = "bad_setup_version";
  }
  return out;
}

const sameArtifact = (a, b) =>
  (!a && !b) || (a && b && a.url === b.url && a.sha256 === b.sha256 && Number(a.size) === Number(b.size) && (a.version || "") === (b.version || ""));

/**
 * The changed fields only, checked like the server does (the server checks again and keeps
 * fields the console does not show, such as the setup arguments and the salt).
 * @returns {{ patch: object, errors: Record<string,string>, changed: string[] }}
 */
export function patchOf(config, draft) {
  const c = config || {};
  const errors = {};
  const patch = {};
  const percent = numIn(draft.percent, LIMITS.percent, 2);
  if (percent == null) errors.percent = "bad_percent";
  else if (percent !== Number(c.percent || 0)) patch.percent = percent;
  const build = numIn(draft.minWinBuild, LIMITS.minWinBuild);
  if (build == null || !Number.isInteger(build)) errors.minWinBuild = "bad_min_build";
  else if (build !== Number(c.minWinBuild)) patch.minWinBuild = build;
  const health = numIn(draft.healthTimeoutSec, LIMITS.healthTimeoutSec);
  if (health == null) errors.healthTimeoutSec = "bad_health_timeout";
  else if (health !== Number(c.healthTimeoutSec)) patch.healthTimeoutSec = health;
  const ttl = numIn(draft.planTtlSec, LIMITS.planTtlSec);
  if (ttl == null) errors.planTtlSec = "bad_plan_ttl";
  else if (ttl !== Number(c.planTtlSec)) patch.planTtlSec = ttl;
  if (Boolean(draft.retryFailed) !== Boolean(c.retryFailed)) patch.retryFailed = Boolean(draft.retryFailed);
  const migrator = artifactOf(draft.migrator || {}, false, errors, "migrator");
  if (!sameArtifact(migrator, c.migrator || null)) patch.migrator = migrator;
  const setup = artifactOf(draft.setup || {}, true, errors, "setup");
  // Keep the stored NSIS arguments: the console does not edit them.
  if (setup && c.setup?.args) setup.args = c.setup.args;
  if (!sameArtifact(setup, c.setup || null)) patch.setup = setup;
  return { patch, errors, changed: Object.keys(patch) };
}

export function errorKey(err) {
  const code = err?.code;
  if (code && MIGRATION_ERRORS.includes(code)) return `aops.err.${code}`;
  if (code === "ADMIN_PERMISSION_DENIED" || err?.status === 403) return "aops.err.denied";
  if (err?.status === 404) return "aops.err.notFound";
  if (code === "ADMIN_RATE_LIMITED" || err?.status === 429) return "aops.err.rateLimited";
  return "aops.err.generic";
}

/** Funnel rows with the share of "offered" (0-100, one decimal), for the bars. */
export function funnelRows(funnel) {
  const f = funnel || {};
  const steps = ["offered", "downloaded", "handoffOk", "started", "done"];
  const base = Number(f.offered) || 0;
  return steps.map((k) => {
    const n = Number(f[k]) || 0;
    return { key: k, n, pct: base ? Math.round((n / base) * 1000) / 10 : 0 };
  });
}

/** Sparkline path (0..w x 0..h) for a list of numbers; "" when fewer than two points. */
export function sparkPath(values, w = 120, h = 28) {
  const list = (Array.isArray(values) ? values : []).map((v) => (Number.isFinite(Number(v)) ? Number(v) : null)).filter((v) => v != null);
  if (list.length < 2) return "";
  const max = Math.max(...list, 1);
  const step = w / (list.length - 1);
  return list.map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)},${(h - (v / max) * (h - 2) - 1).toFixed(1)}`).join(" ");
}
