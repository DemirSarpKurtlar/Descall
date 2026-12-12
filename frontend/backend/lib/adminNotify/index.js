"use strict";

/**
 * Yönetici bildirimleri (Dec 2026): one place every admin-domain event goes through.
 *
 *   emit(kind, payload)            fire-and-forget (hooks call this; never throws, never awaits)
 *   notify(kind, payload)          the same, awaitable (tests, routes)
 *     payload = { vars, severity, dedupeKey, to: [userIds], ref }
 *
 * notify() resolves the recipients (admins holding the kind's section, the owner always;
 * rules.js), applies the per-kind throttle (one delivery per window, "+N more" on the next),
 * each admin's preferences (admin_notify_prefs: push / in-app per kind, quiet hours; critical
 * bypasses quiet hours) and delivers:
 *   - inbox: the admin's notification list in the panel bell (admin_notify_inbox, memory
 *     before the migration or while the database is away),
 *   - live: socket `admin:notify` to user:<id> + an entry in the in-app notification list
 *     (socket/handlers pushNotification, text rendered in the admin's language),
 *   - push: lib/webPush sendAdminNotifyPush (iOS APNs through lib/iosAlertPush, web push,
 *     Android FCM) unless the kind is pushed by its own module already (`external`).
 *
 * Detectors (counters in memory, per node) turn streams into one alert: client error spikes
 * and regressions, rate-limit storms, access ban hits, step-up failures, sign-up surges,
 * audit anomalies.
 *
 * Off under NODE_ENV=test unless a test calls __enableForTests(); ADMIN_NOTIFY=off turns
 * it off in production. Other branches (ops jobs registry, queue SLAs, KVKK requests, voice
 * quality aggregates, audit hash chain) call emit() with their kind, or expose
 * onAdminAlert(fn) and are picked up by attachOptionalSources() when their module exists.
 */

const R = require("./rules");

const PREFS = "admin_notify_prefs";
const INBOX = "admin_notify_inbox";
const ADMINS_TTL_MS = 60 * 1000;
const PREFS_TTL_MS = 60 * 1000;
const NOT_READY_RECHECK_MS = 10 * 60 * 1000;
const INBOX_MEMORY = 100;

let forced = false;
let deps = {};
let ioRef = null;
const throttle = R.createThrottle();
const memoryInbox = new Map(); // userId -> items (newest first)
let adminsCache = { at: 0, rows: null, pending: null };
const prefsCache = new Map(); // userId -> { at, rows }
const notReady = { [PREFS]: 0, [INBOX]: 0 };

function now() {
  return deps.now ? deps.now() : Date.now();
}
function db() {
  return deps.db || require("../../db/supabase");
}
function enabled() {
  if (String(process.env.ADMIN_NOTIFY || "").toLowerCase() === "off") return false;
  return forced || process.env.NODE_ENV !== "test";
}
function io() {
  return deps.io || ioRef;
}

function isMissingTable(err, table) {
  const code = String(err?.code || "");
  const msg = String(err?.message || err?.details || "");
  return code === "42P01" || code === "PGRST205" || (msg.includes(table) && /does not exist|not find/i.test(msg));
}
function tableReady(table) {
  return !notReady[table] || now() - notReady[table] > NOT_READY_RECHECK_MS;
}
function markMissing(table, err) {
  if (isMissingTable(err, table)) {
    if (!notReady[table]) console.warn(`[admin-notify] ${table} missing: apply supabase/migrations/20261206e_admin_notify_prefs.sql`);
    notReady[table] = now();
    return true;
  }
  return false;
}

/* ---------------- admins ---------------- */

async function loadAdminsFresh() {
  const cols = "id, username, is_admin, is_super_admin, admin_permissions, language";
  let res = await db().from("users").select(cols).eq("is_admin", true).limit(200);
  if (res?.error && /column|schema cache|PGRST204|42703/i.test(`${res.error.code} ${res.error.message}`)) {
    res = await db().from("users").select("id, username, is_admin").eq("is_admin", true).limit(200);
  }
  if (res?.error) throw new Error(res.error.message || "admins lookup failed");
  return res.data || [];
}

/** Admin rows (60 s cache, stale on error: a database outage still reaches the admins we know). */
async function loadAdmins() {
  const t = now();
  if (adminsCache.rows && t - adminsCache.at < ADMINS_TTL_MS) return adminsCache.rows;
  if (adminsCache.pending) return adminsCache.pending;
  adminsCache.pending = (async () => {
    try {
      const rows = await loadAdminsFresh();
      adminsCache = { at: now(), rows, pending: null };
      return rows;
    } catch (err) {
      adminsCache.pending = null;
      if (adminsCache.rows) return adminsCache.rows;
      throw err;
    }
  })();
  return adminsCache.pending;
}

function invalidateAdmins() {
  adminsCache = { at: 0, rows: adminsCache.rows, pending: null };
}

/* ---------------- preferences ---------------- */

async function loadPrefRows(userId) {
  const id = String(userId);
  const hit = prefsCache.get(id);
  if (hit && now() - hit.at < PREFS_TTL_MS) return hit.rows;
  if (!tableReady(PREFS)) return [];
  try {
    const { data, error } = await db().from(PREFS).select("user_id, kind, push, in_app, quiet_start, quiet_end, tz").eq("user_id", id);
    if (error) {
      if (!markMissing(PREFS, error)) return hit?.rows || [];
      return [];
    }
    notReady[PREFS] = 0;
    const rows = data || [];
    prefsCache.set(id, { at: now(), rows });
    return rows;
  } catch {
    return hit?.rows || [];
  }
}

/** { ready, rows } for the settings card (ready = the table exists). */
async function readPrefs(userId) {
  prefsCache.delete(String(userId));
  if (!tableReady(PREFS)) return { ready: false, rows: [] };
  const rows = await loadPrefRows(userId);
  return { ready: tableReady(PREFS) && !notReady[PREFS], rows };
}

async function savePrefs(userId, rows) {
  if (!tableReady(PREFS)) throw Object.assign(new Error("not ready"), { code: "NOT_READY" });
  const id = String(userId);
  const stamp = new Date(now()).toISOString();
  for (const row of rows) {
    const { error } = await db().from(PREFS).upsert({ ...row, user_id: id, updated_at: stamp }, { onConflict: "user_id,kind" });
    if (error) {
      if (markMissing(PREFS, error)) throw Object.assign(new Error("not ready"), { code: "NOT_READY" });
      throw Object.assign(new Error(error.message || "save failed"), { code: "DB_ERROR" });
    }
  }
  prefsCache.delete(id);
  return readPrefs(id);
}

/* ---------------- inbox ---------------- */

function rememberLocal(userId, item) {
  const id = String(userId);
  const list = memoryInbox.get(id) || [];
  list.unshift(item);
  if (list.length > INBOX_MEMORY) list.length = INBOX_MEMORY;
  memoryInbox.set(id, list);
  if (memoryInbox.size > 500) memoryInbox.delete(memoryInbox.keys().next().value);
}

function fromRow(row) {
  return {
    id: String(row.id),
    kind: row.kind,
    severity: R.normSeverity(row.severity),
    section: R.KINDS[row.kind]?.section || null,
    tab: R.KINDS[row.kind]?.tab || "overview",
    vars: row.vars && typeof row.vars === "object" ? row.vars : {},
    more: Number(row.more) || 0,
    ref: row.ref || null,
    createdAt: row.created_at,
    read: Boolean(row.read_at),
  };
}

async function storeInbox(userIds, base, stamp = now()) {
  const items = new Map();
  for (const uid of userIds) items.set(uid, { ...base, id: `m-${stamp}-${Math.random().toString(36).slice(2, 8)}` });
  if (tableReady(INBOX)) {
    try {
      const rows = userIds.map((uid) => ({
        user_id: uid,
        kind: base.kind,
        severity: base.severity,
        vars: base.vars,
        more: base.more,
        ref: base.ref,
        created_at: base.createdAt,
      }));
      const { data, error } = await db().from(INBOX).insert(rows).select("id, user_id");
      if (error) markMissing(INBOX, error);
      else {
        notReady[INBOX] = 0;
        for (const r of data || []) {
          const it = items.get(String(r.user_id));
          if (it) it.id = String(r.id);
        }
      }
    } catch {
      /* memory keeps it */
    }
  }
  for (const [uid, it] of items) rememberLocal(uid, it);
  return items;
}

async function listInbox(userId, { limit = 50 } = {}) {
  const id = String(userId);
  const cap = Math.min(100, Math.max(1, Number(limit) || 50));
  const local = (memoryInbox.get(id) || []).slice(0, cap);
  if (!tableReady(INBOX)) return { ready: false, items: local, unread: local.filter((x) => !x.read).length };
  try {
    const { data, error } = await db().from(INBOX).select("id, kind, severity, vars, more, ref, created_at, read_at").eq("user_id", id).order("created_at", { ascending: false }).limit(cap);
    if (error) {
      markMissing(INBOX, error);
      return { ready: false, items: local, unread: local.filter((x) => !x.read).length };
    }
    const items = (data || []).filter((r) => R.isKind(r.kind)).map(fromRow);
    // Items stored while the table was unreachable (memory ids) come first if they are newer.
    const known = new Set(items.map((x) => x.id));
    const extra = local.filter((x) => String(x.id).startsWith("m-") && !known.has(x.id));
    const merged = [...extra, ...items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, cap);
    return { ready: true, items: merged, unread: merged.filter((x) => !x.read).length };
  } catch {
    return { ready: false, items: local, unread: local.filter((x) => !x.read).length };
  }
}

async function markRead(userId, ids = null) {
  const id = String(userId);
  const stamp = new Date(now()).toISOString();
  const want = Array.isArray(ids) ? new Set(ids.map(String)) : null;
  for (const it of memoryInbox.get(id) || []) if (!want || want.has(String(it.id))) it.read = true;
  if (!tableReady(INBOX)) return true;
  try {
    let q = db().from(INBOX).update({ read_at: stamp }).eq("user_id", id).is("read_at", null);
    const dbIds = want ? [...want].filter((x) => !x.startsWith("m-")) : null;
    if (dbIds) {
      if (!dbIds.length) return true;
      q = q.in("id", dbIds);
    }
    const { error } = await q;
    if (error) markMissing(INBOX, error);
  } catch {
    /* best effort */
  }
  return true;
}

/* ---------------- text (server side: in-app list entry) ---------------- */

function renderText(lang, kind, vars = {}, more = 0) {
  const { bt } = require("../i18n");
  const v = R.withLabelRefs(vars, "push.admn");
  const title = bt(lang, `push.admn.${kind}.title`, v);
  let body = bt(lang, `push.admn.${kind}.body`, v);
  if (more > 0) body = bt(lang, "push.admn.withMore", { text: body, count: more });
  return { title, body };
}

/* ---------------- delivery ---------------- */

function defaultPush(userIds, n) {
  const push = require("../webPush");
  if (typeof push.sendAdminNotifyPush === "function") return push.sendAdminNotifyPush(userIds, n);
  return null;
}

function defaultInApp(userId, entry) {
  const sock = io();
  if (!sock) return;
  const { pushNotification } = require("../../socket/handlers");
  if (typeof pushNotification === "function") pushNotification(sock, String(userId), entry);
}

/**
 * Deliver one event. Resolves to { delivered: { inbox, live, push }, recipients, skipped? }.
 * Never throws.
 */
async function notify(kind, payload = {}) {
  const out = { kind, recipients: [], delivered: { inbox: 0, live: 0, push: 0 } };
  try {
    if (!enabled()) return { ...out, skipped: "disabled" };
    if (!R.isKind(kind)) return { ...out, skipped: "unknown_kind" };
    const def = R.KINDS[kind];
    const t = now();
    const gate = throttle.allow(kind, String(payload.dedupeKey || ""), t, def.windowMs);
    if (!gate.ok) return { ...out, skipped: "throttled", held: gate.more };
    const severity = R.severityFor(kind, payload.severity);
    const vars = R.cleanVars(kind, payload.vars || {});
    const admins = await loadAdmins();
    const ids = R.recipientsFor(kind, admins, { to: payload.to });
    out.recipients = ids;
    if (!ids.length) return { ...out, skipped: "no_recipients" };

    const base = {
      kind,
      severity,
      section: def.section,
      tab: def.tab,
      vars,
      more: gate.more,
      ref: payload.ref ? String(payload.ref).slice(0, 80) : null,
      createdAt: new Date(t).toISOString(),
      read: false,
    };
    const items = await storeInbox(ids, base, t);
    out.delivered.inbox = ids.length;

    const langOf = new Map(admins.map((a) => [String(a.id), a.language || "tr"]));
    const pushIds = [];
    for (const uid of ids) {
      const pref = R.prefFor(await loadPrefRows(uid), kind);
      const ch = R.channelsFor({ severity, pref, nowMs: t });
      const publicItem = { ...items.get(uid) };
      if (ch.live) {
        try {
          io()?.to?.(`user:${uid}`)?.emit?.("admin:notify", publicItem);
          const text = renderText(langOf.get(uid), kind, vars, gate.more);
          (deps.inApp || defaultInApp)(uid, {
            type: "admin_notify",
            title: text.title,
            body: text.body,
            meta: { kind, severity, tab: def.tab, notifyId: publicItem.id },
          });
          out.delivered.live += 1;
        } catch (err) {
          console.warn("[admin-notify] live failed:", String(err?.message || err).slice(0, 160));
        }
      }
      if (ch.push && !def.external) pushIds.push(uid);
    }
    if (pushIds.length) {
      try {
        await (deps.push || defaultPush)(pushIds, { kind, severity, tab: def.tab, vars, more: gate.more });
        out.delivered.push = pushIds.length;
      } catch (err) {
        console.warn("[admin-notify] push failed:", String(err?.message || err).slice(0, 160));
      }
    }
    return out;
  } catch (err) {
    console.warn(`[admin-notify] ${kind} failed:`, String(err?.message || err).slice(0, 200));
    return { ...out, skipped: "error" };
  }
}

/**
 * Sağlık bildirimleri: read the admin list and the owner's iOS tokens while the database is up,
 * so a later "the database is down" alert still finds its recipient (both keep their last
 * good answer on a read error). Never throws.
 */
async function warmOwnerDelivery() {
  try {
    const admins = await loadAdmins();
    const ids = R.recipientsFor("platformDown", admins);
    if (!ids.length) return 0;
    const pusher = require("../iosAlertPush");
    if (typeof pusher.usersWithIosAlertTokens === "function") await pusher.usersWithIosAlertTokens(ids);
    return ids.length;
  } catch {
    return 0;
  }
}

/** Fire-and-forget: hooks call this. Never throws, never blocks the caller. */
function emit(kind, payload = {}) {
  try {
    if (!enabled()) return false;
    setImmediate(() => {
      notify(kind, payload).catch(() => {});
    });
    return true;
  } catch {
    return false;
  }
}

/* ---------------- detectors (sources that are streams) ---------------- */

const ERROR_WINDOW_MIN = 10;
const detectors = {
  errors: R.createRateDetector({ windowMs: ERROR_WINDOW_MIN * 60 * 1000, threshold: 60 }),
  issue: R.createRateDetector({ windowMs: 10 * 60 * 1000, threshold: 25 }),
  rateLimit: R.createRateDetector({ windowMs: 10 * 60 * 1000, threshold: 300 }),
  accessBan: R.createRateDetector({ windowMs: 10 * 60 * 1000, threshold: 40 }),
  stepUp: R.createRateDetector({ windowMs: 15 * 60 * 1000, threshold: 3 }),
  signups: R.createRateDetector({ windowMs: 60 * 60 * 1000, threshold: 60 }),
};
const regressionChecked = new Map(); // fingerprint -> ms
let auditBuffer = [];

/** A new user report (lib/userReports createReport). */
function reportCreated({ reason, openCount, targetId } = {}) {
  for (const ev of R.reportEvents({ reason, openCount, targetId })) emit(ev.kind, ev);
}

/** A stored client error (routes/errors.js): spikes + resolved issues that came back. */
function noteClientError({ fingerprint, platform } = {}) {
  if (!enabled()) return;
  const t = now();
  const total = detectors.errors.note("all", t);
  if (total) emit("errorSpike", { vars: { count: total, minutes: ERROR_WINDOW_MIN } });
  if (!fingerprint) return;
  const one = detectors.issue.note(String(fingerprint), t);
  if (one) emit("errorIssueSpike", { vars: { count: one }, dedupeKey: String(fingerprint), ref: fingerprint });
  // Regression: at most one state read per issue per 30 minutes on this node.
  const last = regressionChecked.get(fingerprint) || 0;
  if (t - last < 30 * 60 * 1000) return;
  regressionChecked.set(fingerprint, t);
  if (regressionChecked.size > 3000) regressionChecked.clear();
  setImmediate(async () => {
    try {
      const { data, error } = await db().from("error_group_state").select("status").eq("fingerprint", String(fingerprint)).maybeSingle();
      if (!error && data?.status === "resolved") {
        emit("errorRegression", { vars: { platform: platform || "other" }, dedupeKey: String(fingerprint), ref: fingerprint });
      }
    } catch {
      /* state table optional */
    }
  });
}

/** lib/rateLimit rejectIfLimited answered 429. */
function noteRateLimited() {
  if (!enabled()) return;
  const n = detectors.rateLimit.note("all", now());
  if (n) emit("rateLimitStorm", { vars: { count: n } });
}

/** lib/accessBans recorded a hit. */
function noteAccessBanHit() {
  if (!enabled()) return;
  const n = detectors.accessBan.note("all", now());
  if (n) emit("accessBanSpike", { vars: { count: n } });
}

/** Admin step-up: a wrong code. Three in 15 minutes for one admin = one alert. */
function noteStepUp(userId, ok) {
  if (!enabled() || ok || !userId) return;
  const n = detectors.stepUp.note(String(userId), now());
  if (n) emit("stepUpFailures", { vars: { count: n }, dedupeKey: String(userId) });
}

/** A new account (lib/signupReport): suspicious signals + hourly surge. */
function noteSignup(model) {
  if (!enabled()) return;
  if (R.signupSuspicious(model)) emit("signupSuspicious", {});
  const n = detectors.signups.note("all", now());
  if (n) emit("signupSurge", { vars: { count: n } });
}

/** Every admin audit entry (lib/adminAuditStore persist). */
function noteAudit(entry) {
  if (!enabled() || !entry || !entry.action) return;
  for (const ev of R.auditSignals(entry)) emit(ev.kind, ev);
  const t = now();
  const at = Date.parse(entry.at || "") || t;
  auditBuffer.push({ id: String(entry.id || `${at}-${auditBuffer.length}`), at: new Date(at).toISOString(), action: entry.action, actorId: entry.actorId || null, actorUsername: entry.actorUsername || null, target: entry.target || null, meta: {} });
  auditBuffer = auditBuffer.filter((e) => t - Date.parse(e.at) < 24 * 60 * 60 * 1000).slice(-2000);
  const last = auditBuffer[auditBuffer.length - 1];
  for (const a of R.detectAuditAnomalies(auditBuffer, last)) {
    emit("auditAnomaly", { vars: { rule: a.rule, count: a.count }, dedupeKey: `${a.rule}:${a.actorId || a.actorUsername || ""}` });
  }
}

/** lib/dbLoad/dbBreaker onChange: closed -> open once, then the recovery. */
let breakerAlerted = false;
function noteBreaker({ from, to } = {}) {
  if (!enabled()) return;
  if (to === "open" && from === "closed" && !breakerAlerted) {
    breakerAlerted = true;
    emit("dbBreakerOpen", {});
  } else if (to === "closed" && breakerAlerted) {
    breakerAlerted = false;
    emit("dbBreakerRecovered", {});
  }
}

/* ---------------- optional sources from other branches ---------------- */

/**
 * Modules other branches are building. When one exists and exposes onAdminAlert(fn), its
 * alerts arrive here as (kind, payload). A missing module is skipped quietly.
 */
const OPTIONAL_SOURCES = Object.freeze([
  { path: "../opsJobs", kind: "jobFailed" },
  { path: "../queueSla", kind: "queueOverdue" },
  { path: "../kvkkRequests", kind: "kvkkRequest" },
  { path: "../voiceQuality", kind: "voiceQualityDrop" },
  { path: "../auditChain", kind: "auditChainBroken" },
]);

function attachOptionalSources(requireFn = require) {
  const attached = [];
  for (const src of OPTIONAL_SOURCES) {
    let mod = null;
    try {
      mod = requireFn(src.path);
    } catch {
      continue;
    }
    if (!mod || typeof mod.onAdminAlert !== "function") continue;
    try {
      mod.onAdminAlert((kind, payload) => emit(R.isKind(kind) ? kind : src.kind, payload || {}));
      attached.push(src.path);
    } catch {
      /* the source stays silent */
    }
  }
  return attached;
}

/* ---------------- sweep (sources that are state, not streams) ---------------- */

const SWEEP_MS = 10 * 60 * 1000;
const CHAIN_EVERY_MS = 60 * 60 * 1000;
const JOB_FAIL_STREAK = 3;
let lastChainCheck = 0;
const jobAlerted = new Map(); // job name -> failure count already alerted

function isLeaderNode() {
  try {
    const cluster = require("../cluster");
    return typeof cluster.isLeader === "function" ? cluster.isLeader() !== false : true;
  } catch {
    return true;
  }
}

/**
 * Leader-only, every 10 min: overdue queue items (queueOverdue), background jobs failing
 * JOB_FAIL_STREAK times in a row (jobFailed, once per streak), and once an hour the last
 * 200 rows of the audit hash chain (auditChainBroken). Every read is best effort.
 */
async function sweep({ at = now(), deps: inj = {} } = {}) {
  if (!enabled() || !isLeaderNode()) return [];
  const fired = [];
  const fire = (kind, payload) => {
    if (emit(kind, payload)) fired.push(kind);
  };
  try {
    const queueSla = inj.queueSla || require("../queueSla");
    const store = inj.queueSlaStore || require("../queueSlaStore");
    const cfg = inj.systemConfig || require("../../runtime/sharedState").systemConfig;
    const res = await store.counts(queueSla.targetsFromConfig(cfg));
    const overdue = Object.values(res?.queues || {}).reduce((sum, q) => sum + (Number(q?.overdue) || 0), 0);
    if (overdue > 0) fire("queueOverdue", { count: overdue });
  } catch {
    /* queues unreadable: no alert */
  }
  try {
    const ops = inj.opsJobs || require("../opsJobs");
    for (const job of ops.list({ at })) {
      const streak = Number(job.consecutiveFailures) || 0;
      if (streak < JOB_FAIL_STREAK) {
        jobAlerted.delete(job.name);
        continue;
      }
      if (jobAlerted.get(job.name) === job.failures) continue;
      jobAlerted.set(job.name, job.failures);
      fire("jobFailed", { job: String(job.name).slice(0, 60) });
    }
  } catch {
    /* no job registry */
  }
  if (at - lastChainCheck >= CHAIN_EVERY_MS) {
    lastChainCheck = at;
    try {
      // Ses kalitesi: link success of the last 2 hours 10+ points under the 24 hours before.
      const cq = inj.callQuality || require("../callQuality");
      const res = await cq.store().load({ sinceIso: new Date(at - 26 * 3600e3).toISOString() });
      if (res?.ready && voiceQualityDropped(res.rows, at, cq.model)) fire("voiceQualityDrop", {});
    } catch {
      /* no voice data: no alert */
    }
    try {
      const store = inj.adminAuditStore || require("../adminAuditStore");
      const chain = await store.verifyChain({ limit: 200 });
      if (chain?.ready && chain.started && chain.brokenCount > 0) fire("auditChainBroken", {});
    } catch {
      /* chain unreadable: no alert */
    }
  }
  return fired;
}

const VQ_MIN_ATTEMPTS = 30;
const VQ_DROP_POINTS = 10;
function voiceQualityDropped(rows, at, model) {
  const cut = at - 2 * 3600e3;
  const ms = (r) => Date.parse(r?.hour || "") || 0;
  const recent = (rows || []).filter((r) => ms(r) >= cut);
  const base = (rows || []).filter((r) => ms(r) < cut);
  const a = model.kpisOf(recent);
  const b = model.kpisOf(base);
  if (!(a.linkAttempts >= VQ_MIN_ATTEMPTS) || !(b.linkAttempts >= VQ_MIN_ATTEMPTS)) return false;
  if (a.linkSuccess == null || b.linkSuccess == null) return false;
  return b.linkSuccess - a.linkSuccess >= VQ_DROP_POINTS;
}

let started = false;
let sweepTimer = null;
function start(ioInstance) {
  if (ioInstance) ioRef = ioInstance;
  if (started) return;
  started = true;
  attachOptionalSources();
  if (process.env.NODE_ENV !== "test") {
    sweepTimer = setInterval(() => {
      sweep().catch(() => {});
    }, SWEEP_MS);
    sweepTimer.unref?.();
  }
}

function setIo(ioInstance) {
  if (ioInstance && typeof ioInstance.to === "function") ioRef = ioInstance;
}

/* ---------------- tests ---------------- */

function __resetSweepForTests() {
  lastChainCheck = 0;
  jobAlerted.clear();
}

function __enableForTests(next = {}) {
  forced = true;
  deps = { ...next };
  throttle.clear();
  memoryInbox.clear();
  prefsCache.clear();
  adminsCache = { at: 0, rows: null, pending: null };
  notReady[PREFS] = 0;
  notReady[INBOX] = 0;
  for (const d of Object.values(detectors)) d.clear();
  regressionChecked.clear();
  auditBuffer = [];
  breakerAlerted = false;
}
function __disableForTests() {
  forced = false;
  deps = {};
}

module.exports = {
  warmOwnerDelivery,
  KINDS: R.KINDS,
  notify,
  emit,
  start,
  setIo,
  loadAdmins,
  invalidateAdmins,
  readPrefs,
  savePrefs,
  listInbox,
  markRead,
  renderText,
  reportCreated,
  noteClientError,
  noteRateLimited,
  noteAccessBanHit,
  noteStepUp,
  noteSignup,
  noteAudit,
  noteBreaker,
  attachOptionalSources,
  OPTIONAL_SOURCES,
  sweep,
  voiceQualityDropped,
  enabled,
  __enableForTests,
  __disableForTests,
  __resetSweepForTests,
};
