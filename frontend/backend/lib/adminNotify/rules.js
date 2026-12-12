"use strict";

/**
 * Yönetici bildirimleri (Dec 2026): pure rules for lib/adminNotify. No I/O here, so the
 * selftest drives every decision with fixed clocks:
 *
 *  - KINDS: every admin event the server can raise. Each kind names the panel section whose
 *    holders receive it (lib/adminPermissions sections), its default severity, the throttle
 *    window (one delivery per kind + dedupe key per window; the rest are counted and the next
 *    delivery says "+N more"), the default channels and the panel tab a tap opens.
 *  - recipientsFor(): admins whose sections include the kind's section; the owner always (an
 *    owner-only kind goes to the owner only, a "target" kind to the named admins only).
 *  - channelsFor(): inbox always, live (socket + in-app list) when in-app is on, push when push
 *    is on and the admin is outside their quiet hours; critical bypasses quiet hours.
 *  - createThrottle() / createRateDetector(): dedupe windows and spike detectors.
 *  - auditSignals(): admin audit entries that raise a notification (big DesCoin grant,
 *    unusual admin activity through the İşlem kaydı anomaly rules).
 *
 * Text never lives here: push copy is push.admn.* in backend/i18n (all live locales, from
 * backend/i18n/adminNotify.js), panel copy is admn.* in src/i18n/locales/admn.<locale>.js.
 * Push and inbox vars carry counts, percentages and fixed labels only: never a username,
 * an e-mail, an IP or message text.
 */

const perms = require("../adminPermissions");

const SEVERITIES = Object.freeze(["info", "warning", "critical"]);
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

/**
 * kind -> { section, severity, windowMs, push (default), tab, audience? ("owner" | "target"),
 *           external? (another module already pushes this one: no second push), vars }.
 * `vars` lists the variables the copy may use (selftest checks the catalogs against it).
 */
const KINDS = Object.freeze({
  // Raporlar
  reportNew: { section: "reports", severity: "info", windowMs: 10 * MIN, push: false, tab: "reports", vars: ["reason"] },
  reportUrgent: { section: "reports", severity: "critical", windowMs: 10 * MIN, push: true, tab: "reports", vars: ["reason"] },
  reportHot: { section: "reports", severity: "warning", windowMs: HOUR, push: true, tab: "reports", vars: ["count"] },
  queueOverdue: { section: "reports", severity: "warning", windowMs: HOUR, push: true, tab: "reports", vars: ["count"] },
  // Moderasyon / İtirazlar
  appealNew: { section: "moderation", severity: "info", windowMs: 10 * MIN, push: true, tab: "appeals", vars: [] },
  flaggedContent: { section: "moderation", severity: "info", windowMs: 15 * MIN, push: false, tab: "moderation", vars: [] },
  // Medya güvenliği (lib/mediaSafety): possible child abuse material blocked = owner, critical; other flagged uploads = moderation queue.
  mediaBlockedCsam: { section: "moderation", audience: "owner", severity: "critical", windowMs: MIN, push: true, tab: "moderation", vars: [] },
  mediaFlagged: { section: "moderation", severity: "info", windowMs: 15 * MIN, push: false, tab: "moderation", vars: [] },
  // Geri bildirim
  feedbackNew: { section: "feedback", severity: "info", windowMs: 10 * MIN, push: false, tab: "feedback", vars: [] },
  feedbackReply: { section: "feedback", severity: "info", windowMs: 10 * MIN, push: false, tab: "feedback", vars: [] },
  // Hata kayıtları
  errorSpike: { section: "errors", severity: "warning", windowMs: 30 * MIN, push: true, tab: "errors", vars: ["count", "minutes"] },
  errorIssueSpike: { section: "errors", severity: "warning", windowMs: HOUR, push: false, tab: "errors", vars: ["count"] },
  errorRegression: { section: "errors", severity: "warning", windowMs: 6 * HOUR, push: true, tab: "errors", vars: ["platform"] },
  // Sistem
  dbBreakerOpen: { section: "system", severity: "critical", windowMs: 10 * MIN, push: true, tab: "system", vars: [] },
  dbBreakerRecovered: { section: "system", severity: "info", windowMs: 10 * MIN, push: true, tab: "system", vars: [] },
  jobFailed: { section: "system", severity: "warning", windowMs: 30 * MIN, push: true, tab: "system", vars: ["job"] },
  voiceQualityDrop: { section: "system", severity: "warning", windowMs: HOUR, push: false, tab: "system", vars: [] },
  maintenanceStarted: { section: "maintenance", severity: "info", windowMs: 5 * MIN, push: true, tab: "maintenance", vars: [] },
  maintenanceEnded: { section: "maintenance", severity: "info", windowMs: 5 * MIN, push: true, tab: "maintenance", vars: [] },
  // Sunucu Ağı (owner only): the nodes monitor pushes it itself (lib/webPush sendAdminNodesPush).
  nodesAlert: { section: "nodes", audience: "owner", severity: "critical", windowMs: 5 * MIN, push: true, external: true, tab: "nodes", vars: ["node"] },
  // Performans: lib/perfJobs pushes the regression itself.
  perfRegression: { section: "perf", severity: "warning", windowMs: 30 * MIN, push: true, external: true, tab: "perf", vars: ["metric", "platform", "pct"] },
  // Güvenlik
  // Sağlık bildirimleri (lib/healthWatch): the owner's 3-hourly status report (quiet push when
  // all is well) and an instant alert when the database, the API, the site or storage is down.
  healthDigest: { section: "system", audience: "owner", severity: "info", windowMs: 2 * HOUR, push: true, quietWhenInfo: true, tab: "ops", vars: ["state", "db", "server", "site", "errors", "online"] },
  platformDown: { section: "system", audience: "owner", severity: "critical", windowMs: 30 * MIN, push: true, tab: "ops", vars: ["part", "minutes"] },
  platformRecovered: { section: "system", audience: "owner", severity: "info", windowMs: 5 * MIN, push: true, tab: "ops", vars: ["part", "minutes"] },

  rateLimitStorm: { section: "security", severity: "warning", windowMs: 30 * MIN, push: true, tab: "security", vars: ["count"] },
  stepUpFailures: { section: "security", severity: "warning", windowMs: 15 * MIN, push: true, tab: "security", vars: ["count"] },
  // Admin Token (owner only): new IP / new country / burst on an owner API token.
  tokenAlert: { section: "adminToken", audience: "owner", severity: "critical", windowMs: 10 * MIN, push: true, tab: "adminToken", vars: ["token"] },
  accessBanSpike: { section: "accessBans", severity: "warning", windowMs: 30 * MIN, push: false, tab: "accessBans", vars: ["count"] },
  // Şüpheli davranışlar: lib/descoinAntibot/alerts pushes the digest itself.
  antibotAlert: { section: "suspicious", severity: "warning", windowMs: 30 * MIN, push: true, external: true, tab: "suspicious", vars: ["count"] },
  // Kayıtlar
  signupSuspicious: { section: "signupStats", severity: "warning", windowMs: 15 * MIN, push: false, tab: "signupStats", vars: [] },
  signupSurge: { section: "signupStats", severity: "info", windowMs: HOUR, push: true, tab: "signupStats", vars: ["count"] },
  // Ekonomi / Mağaza
  economyBigGrant: { section: "economy", severity: "warning", windowMs: 10 * MIN, push: true, tab: "economy", vars: ["amount"] },
  shop2SetLive: { section: "shop", severity: "info", windowMs: 10 * MIN, push: false, tab: "shop2", vars: [] },
  // Descall+ ödemeleri
  premiumPaymentFailed: { section: "premium", severity: "info", windowMs: 30 * MIN, push: false, tab: "premiumFinance", vars: [] },
  premiumRefund: { section: "premium", severity: "warning", windowMs: 10 * MIN, push: true, tab: "premiumFinance", vars: [] },
  premiumWebhookFailed: { section: "premium", severity: "warning", windowMs: 30 * MIN, push: true, tab: "premiumFinance", vars: [] },
  // İşlem kaydı
  auditAnomaly: { section: "audit", severity: "critical", windowMs: 30 * MIN, push: true, tab: "audit", vars: ["rule", "count"] },
  auditChainBroken: { section: "audit", severity: "critical", windowMs: HOUR, push: true, tab: "audit", vars: [] },
  // KVKK talepleri (lib/privacyRequests: an account deletion request)
  kvkkRequest: { section: "privacyRequests", severity: "warning", windowMs: 10 * MIN, push: true, tab: "privacyRequests", vars: [] },
  // Yöneticiler: the admin whose access changed (sent by name, never by section).
  staffChanged: { section: "overview", audience: "target", severity: "info", windowMs: MIN, push: true, tab: "overview", vars: [] },
  staffAdded: { section: "overview", audience: "target", severity: "info", windowMs: MIN, push: true, tab: "overview", vars: [] },
  // "Test bildirimi gönder" in the Bildirimler card: only the admin who pressed it.
  test: { section: "overview", audience: "target", severity: "info", windowMs: 10 * 1000, push: true, tab: "overview", vars: [] },
});

/** Label variables: the value is a fixed code, the copy has one line per code. */
const LABELS = Object.freeze({
  reason: ["harassment", "hate_speech", "threats", "spam", "scam", "impersonation", "nsfw", "doxxing", "self_harm", "child_safety", "other"],
  node: ["pcDown", "kvFull", "kvDown", "render90", "test", "bootstrap"],
  token: ["new_ip", "new_country", "burst"],
  rule: ["ban_burst", "timeout_burst", "denied_repeat", "economy_burst", "sensitive_reads"],
  state: ["ok", "warn", "down"],
  db: ["ok", "slow", "busy", "down"],
  server: ["ok", "busy", "down"],
  site: ["ok", "slow", "down"],
  part: ["database", "api", "site", "storage"],
});

/** Report reasons that page the reports holders at once (critical). */
const URGENT_REASONS = Object.freeze(["threats", "doxxing", "self_harm", "child_safety"]);
/** One account with this many open reports gets its own alert. */
const HOT_REPORT_COUNT = 3;
/** A single admin DesCoin grant from this amount up is "large". */
const BIG_GRANT_AMOUNT = 5000;

const KIND_IDS = Object.freeze(Object.keys(KINDS));

function isKind(kind) {
  return Object.prototype.hasOwnProperty.call(KINDS, kind);
}

function normSeverity(value, fallback = "info") {
  return SEVERITIES.includes(value) ? value : fallback;
}

/** Severity of one event: the payload may raise it (never lower a critical kind). */
function severityFor(kind, requested) {
  const base = KINDS[kind]?.severity || "info";
  const want = normSeverity(requested, base);
  return SEVERITIES.indexOf(want) >= SEVERITIES.indexOf(base) ? want : base;
}

/** Panel deep link of a kind ("/admin/panel?tab=reports"). */
function deepLinkFor(kind) {
  const tab = KINDS[kind]?.tab || "overview";
  return `/admin/panel?tab=${encodeURIComponent(tab)}`;
}

/** Vars of one event, cleaned: listed names only, numbers clamped, labels from their list. */
function cleanVars(kind, vars = {}) {
  const allowed = KINDS[kind]?.vars || [];
  const out = {};
  for (const name of allowed) {
    const v = vars?.[name];
    if (v == null) continue;
    if (LABELS[name]) {
      const code = String(v);
      out[name] = LABELS[name].includes(code) ? code : name === "reason" ? "other" : null;
      if (out[name] == null) delete out[name];
    } else if (typeof v === "number" || /^-?\d+(\.\d+)?$/.test(String(v))) {
      const n = Math.round(Number(v));
      if (Number.isFinite(n)) out[name] = Math.max(0, Math.min(1e9, n));
    } else {
      // Short internal codes only (job names, platform ids, metric names).
      const s = String(v).replace(/[^A-Za-z0-9 ._:/-]/g, "").slice(0, 40).trim();
      if (s) out[name] = s;
    }
  }
  return out;
}

/**
 * Vars for the push / inbox copy: a label var becomes an i18n ref to its line
 * (`${prefix}.label.<name>.<code>`), bt() resolves it in the reader's language.
 */
function withLabelRefs(vars = {}, prefix = "push.admn") {
  const out = {};
  for (const [name, value] of Object.entries(vars || {})) {
    if (LABELS[name] && LABELS[name].includes(String(value))) out[name] = { key: `${prefix}.label.${name}.${value}` };
    else out[name] = value;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* recipients                                                          */
/* ------------------------------------------------------------------ */

/**
 * @param {string} kind
 * @param {Array<{id: string, username?: string, is_admin?: boolean, is_super_admin?: boolean, admin_permissions?: string[]|null}>} admins
 * @param {{to?: string[]}} [opts] to = explicit recipients ("target" kinds)
 * @returns {string[]} user ids
 */
function recipientsFor(kind, admins, opts = {}) {
  const def = KINDS[kind];
  if (!def) return [];
  const list = Array.isArray(admins) ? admins : [];
  const isOwner = (a) => perms.isOwner(a, a);
  const isAdmin = (a) => isOwner(a) || Boolean(a?.is_admin);
  if (def.audience === "target") {
    const want = new Set((opts.to || []).map(String));
    return list.filter((a) => isAdmin(a) && want.has(String(a.id))).map((a) => String(a.id));
  }
  const out = [];
  for (const a of list) {
    if (!a?.id || !isAdmin(a)) continue;
    if (isOwner(a)) {
      out.push(String(a.id));
      continue;
    }
    if (def.audience === "owner") continue;
    if (perms.sectionsFor({ username: a.username }, a).includes(def.section)) out.push(String(a.id));
  }
  // An explicit list narrows the section holders (never widens it).
  if (Array.isArray(opts.to) && opts.to.length) {
    const want = new Set(opts.to.map(String));
    return out.filter((id) => want.has(id));
  }
  return [...new Set(out)];
}

/* ------------------------------------------------------------------ */
/* preferences + quiet hours                                           */
/* ------------------------------------------------------------------ */

const DEFAULT_TZ = "Europe/Istanbul";
const GLOBAL = "*";

/** Minutes after midnight in `tz` (Istanbul has no DST: UTC+3 fallback without Intl). */
function minutesIn(nowMs, tz = DEFAULT_TZ) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(nowMs));
    const h = Number(parts.find((p) => p.type === "hour")?.value);
    const m = Number(parts.find((p) => p.type === "minute")?.value);
    if (Number.isFinite(h) && Number.isFinite(m)) return (h % 24) * 60 + m;
  } catch {
    /* unknown zone: Istanbul */
  }
  const d = new Date(nowMs + 3 * HOUR);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** "HH:MM" or minutes -> minutes (0..1439), else null. */
function toMinutes(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") return Number.isInteger(value) && value >= 0 && value < 1440 ? value : null;
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(value).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function validTz(tz) {
  if (!tz || typeof tz !== "string" || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** True inside [start, end) (wraps midnight); equal or missing bounds = no quiet hours. */
function inQuietHours(nowMs, quiet = {}) {
  const start = toMinutes(quiet.start);
  const end = toMinutes(quiet.end);
  if (start == null || end == null || start === end) return false;
  const m = minutesIn(nowMs, validTz(quiet.tz) ? quiet.tz : DEFAULT_TZ);
  return start < end ? m >= start && m < end : m >= start || m < end;
}

/**
 * Effective preference of one admin for one kind from their rows (admin_notify_prefs):
 * the kind's own row, else the defaults; quiet hours and the master push switch come from
 * the "*" row.
 * @returns {{push: boolean, inApp: boolean, quiet: {start: number|null, end: number|null, tz: string}}}
 */
function prefFor(rows, kind) {
  const list = Array.isArray(rows) ? rows : [];
  const def = KINDS[kind] || {};
  const own = list.find((r) => r.kind === kind) || null;
  const global = list.find((r) => r.kind === GLOBAL) || null;
  const masterPush = global ? global.push !== false : true;
  const masterInApp = global ? global.in_app !== false : true;
  return {
    push: masterPush && (own && own.push != null ? Boolean(own.push) : Boolean(def.push)),
    inApp: masterInApp && (own && own.in_app != null ? Boolean(own.in_app) : true),
    quiet: {
      start: toMinutes(global?.quiet_start),
      end: toMinutes(global?.quiet_end),
      tz: validTz(global?.tz) ? global.tz : DEFAULT_TZ,
    },
  };
}

/**
 * Which channels one delivery uses.
 * @returns {{inbox: true, live: boolean, push: boolean, quiet: boolean}}
 */
function channelsFor({ severity = "info", pref, nowMs = Date.now() } = {}) {
  const p = pref || { push: false, inApp: true, quiet: {} };
  const quiet = inQuietHours(nowMs, p.quiet || {});
  const critical = severity === "critical";
  return {
    inbox: true,
    // A critical event always reaches the open panel, whatever the in-app switch says.
    live: Boolean(p.inApp) || critical,
    push: Boolean(p.push) && (!quiet || critical),
    quiet,
  };
}

/** Rows to write for a PUT /notify/prefs body; throws { code } on a bad body. */
function normalizePrefsBody(body = {}) {
  const rows = [];
  const kinds = body && typeof body.kinds === "object" && body.kinds ? body.kinds : {};
  for (const [kind, v] of Object.entries(kinds)) {
    if (!isKind(kind) || !v || typeof v !== "object") throw Object.assign(new Error("bad kind"), { code: "BAD_KIND" });
    const row = { kind };
    if (v.push != null) row.push = Boolean(v.push);
    if (v.inApp != null) row.in_app = Boolean(v.inApp);
    rows.push(row);
  }
  if (body.global && typeof body.global === "object") {
    const g = body.global;
    const row = { kind: GLOBAL };
    if (g.push != null) row.push = Boolean(g.push);
    if (g.inApp != null) row.in_app = Boolean(g.inApp);
    if ("quietStart" in g || "quietEnd" in g) {
      const s = g.quietStart == null || g.quietStart === "" ? null : toMinutes(g.quietStart);
      const e = g.quietEnd == null || g.quietEnd === "" ? null : toMinutes(g.quietEnd);
      if ((g.quietStart != null && g.quietStart !== "" && s == null) || (g.quietEnd != null && g.quietEnd !== "" && e == null)) {
        throw Object.assign(new Error("bad time"), { code: "BAD_TIME" });
      }
      row.quiet_start = s;
      row.quiet_end = e;
    }
    if (g.tz != null) {
      if (!validTz(g.tz)) throw Object.assign(new Error("bad tz"), { code: "BAD_TZ" });
      row.tz = g.tz;
    }
    rows.push(row);
  }
  return rows;
}

/** The prefs view the panel reads: every kind this admin can receive, with its state. */
function prefsView(rows, kinds) {
  const list = Array.isArray(rows) ? rows : [];
  const global = list.find((r) => r.kind === GLOBAL) || null;
  return {
    global: {
      push: global ? global.push !== false : true,
      inApp: global ? global.in_app !== false : true,
      quietStart: toMinutes(global?.quiet_start),
      quietEnd: toMinutes(global?.quiet_end),
      tz: validTz(global?.tz) ? global.tz : DEFAULT_TZ,
    },
    kinds: (kinds || KIND_IDS).filter(isKind).map((kind) => {
      const own = list.find((r) => r.kind === kind) || null;
      const def = KINDS[kind];
      return {
        kind,
        section: def.section,
        tab: def.tab,
        severity: def.severity,
        push: own && own.push != null ? Boolean(own.push) : Boolean(def.push),
        inApp: own && own.in_app != null ? Boolean(own.in_app) : true,
      };
    }),
  };
}

/** Kinds an admin can receive at all (for the settings card). Target kinds are listed for everyone. */
function kindsForAdmin(admin) {
  return KIND_IDS.filter((kind) => {
    const def = KINDS[kind];
    if (def.audience === "target") return kind !== "test";
    return recipientsFor(kind, [admin]).length > 0;
  });
}

/* ------------------------------------------------------------------ */
/* throttle + detectors                                                */
/* ------------------------------------------------------------------ */

/**
 * One delivery per kind + key per window. allow() answers { ok, more } where `more` is how
 * many events of the same key were held back since the last delivery.
 */
function createThrottle({ max = 5000 } = {}) {
  const seen = new Map(); // key -> { at, held }
  return {
    allow(kind, dedupeKey = "", nowMs = Date.now(), windowMs = KINDS[kind]?.windowMs ?? 10 * MIN) {
      const key = `${kind}|${dedupeKey}`;
      const prev = seen.get(key);
      if (prev && nowMs - prev.at < windowMs) {
        prev.held += 1;
        return { ok: false, more: prev.held };
      }
      const more = prev ? prev.held : 0;
      seen.set(key, { at: nowMs, held: 0 });
      if (seen.size > max) {
        for (const [k, v] of seen) if (nowMs - v.at > 24 * HOUR) seen.delete(k);
        if (seen.size > max) seen.clear();
      }
      return { ok: true, more };
    },
    clear() {
      seen.clear();
    },
    size() {
      return seen.size;
    },
  };
}

/**
 * Sliding window counter: note() returns the count when it crosses `threshold` (once per
 * crossing; it fires again only after the count fell below the threshold), else 0.
 */
function createRateDetector({ windowMs = 10 * MIN, threshold = 50, maxKeys = 2000 } = {}) {
  const buckets = new Map(); // key -> { times: number[], fired: boolean }
  return {
    note(key = "", nowMs = Date.now(), n = 1) {
      let b = buckets.get(key);
      if (!b) {
        if (buckets.size >= maxKeys) buckets.clear();
        b = { times: [], fired: false };
        buckets.set(key, b);
      }
      for (let i = 0; i < n; i += 1) b.times.push(nowMs);
      while (b.times.length && nowMs - b.times[0] >= windowMs) b.times.shift();
      if (b.times.length > threshold * 4) b.times.splice(0, b.times.length - threshold * 4);
      const count = b.times.length;
      if (count < threshold) {
        b.fired = false;
        return 0;
      }
      if (b.fired) return 0;
      b.fired = true;
      return count;
    },
    count(key = "", nowMs = Date.now()) {
      const b = buckets.get(key);
      if (!b) return 0;
      return b.times.filter((t) => nowMs - t < windowMs).length;
    },
    clear() {
      buckets.clear();
    },
  };
}

/* ------------------------------------------------------------------ */
/* event mapping                                                       */
/* ------------------------------------------------------------------ */

/** A new user report -> kinds to raise. */
function reportEvents({ reason, openCount, targetId } = {}) {
  const r = LABELS.reason.includes(String(reason)) ? String(reason) : "other";
  const out = [];
  if (URGENT_REASONS.includes(r)) out.push({ kind: "reportUrgent", vars: { reason: r }, dedupeKey: `t:${targetId || ""}` });
  else out.push({ kind: "reportNew", vars: { reason: r }, dedupeKey: "" });
  if (Number(openCount) >= HOT_REPORT_COUNT) out.push({ kind: "reportHot", vars: { count: Number(openCount) }, dedupeKey: `t:${targetId || ""}`, ref: targetId || null });
  return out;
}

/** Sign-up report model (lib/signupReport signupModel) -> suspicious when a bad signal shows. */
function signupSuspicious(model) {
  const signals = Array.isArray(model?.signals) ? model.signals : [];
  return signals.some((s) => s && s.tone === "bad");
}

/**
 * Admin audit entries that raise a notification: a large DesCoin grant, a staff change of
 * another admin. (Anomalies use the İşlem kaydı rules: see detectAuditAnomalies.)
 */
function auditSignals(entry = {}) {
  const out = [];
  const action = String(entry.action || "");
  const meta = entry.meta || {};
  if (action === "descoin_grant") {
    const amount = Math.abs(Number(meta.amount) || 0);
    if (amount >= BIG_GRANT_AMOUNT) out.push({ kind: "economyBigGrant", vars: { amount }, dedupeKey: String(entry.actorId || "") });
  }
  return out;
}

/**
 * Live anomaly check over the recent audit buffer with the İşlem kaydı default rules
 * (lib/auditConsoleModel). Returns the anomalies whose window ends with `entry`.
 */
function detectAuditAnomalies(buffer, entry, model = require("../auditConsoleModel")) {
  if (!entry || !Array.isArray(buffer) || !model?.detectAnomalies) return [];
  const rules = typeof model.effectiveRules === "function" ? model.effectiveRules([]) : [];
  const found = model.detectAnomalies(buffer, rules, { history: buffer });
  return found.filter((a) => Array.isArray(a.entryIds) && a.entryIds.includes(entry.id));
}

module.exports = {
  SEVERITIES,
  KINDS,
  KIND_IDS,
  LABELS,
  URGENT_REASONS,
  HOT_REPORT_COUNT,
  BIG_GRANT_AMOUNT,
  GLOBAL,
  DEFAULT_TZ,
  isKind,
  normSeverity,
  severityFor,
  deepLinkFor,
  cleanVars,
  withLabelRefs,
  recipientsFor,
  minutesIn,
  toMinutes,
  validTz,
  inQuietHours,
  prefFor,
  channelsFor,
  normalizePrefsBody,
  prefsView,
  kindsForAdmin,
  createThrottle,
  createRateDetector,
  reportEvents,
  signupSuspicious,
  auditSignals,
  detectAuditAnomalies,
};
