"use strict";

/**
 * Sağlık bildirimleri (Dec 2026, owner request). Leader only, one tick a minute:
 *
 *   - probes: the database (1 / min, one tiny read), the public API /health, the site
 *     (PUBLIC_APP_URL) and Supabase storage (every 2 / 2 / 5 min). A part that keeps failing
 *     sends the owner `platformDown` (critical: sound, time-sensitive, through Rahatsız etme
 *     and quiet hours) and `platformRecovered` once it is back (model.js observe()).
 *   - digest: at every Istanbul 3-hour slot (00, 03 ... 21) `healthDigest` to the owner:
 *     database, server, site, errors of the last hour and who is online. All well = a quiet
 *     push (iOS passive); something wrong = warning / critical.
 *
 * Every push goes through lib/adminNotify (owner-only kinds, inbox, prefs). An outage of the
 * database must still reach the owner: adminNotify keeps the last admin list and the iOS
 * pusher the last device tokens (lib/iosAlertPush.js loadTargets), and start() warms both.
 * The backend cannot report its own death: the 3-hourly digest is the heartbeat (no digest =
 * the server is down). HEALTH_WATCH=off disables it; never under NODE_ENV=test.
 */

const M = require("./model");

const TICK_MS = 60 * 1000;
const EVERY = Object.freeze({ database: 1, api: 2, site: 2, storage: 5 }); // in ticks
const HTTP_TIMEOUT_MS = 10_000;
const DB_TIMEOUT_MS = 5_000;
const WARM_DELAY_MS = 45_000;

let state = M.createState();
let lastSlot = null;
let tickNo = 0;
let timer = null;
let lastSite = { ok: null, ms: null };
let lastDb = { known: false, ms: null };
let deps = {};

function enabled(env = process.env) {
  return String(env.HEALTH_WATCH || "").toLowerCase() !== "off";
}

function now() {
  return deps.now ? deps.now() : Date.now();
}

function notify() {
  return deps.notify || require("../adminNotify");
}

function isLeader() {
  if (deps.isLeader) return deps.isLeader();
  try {
    const cluster = require("../cluster");
    return typeof cluster.isLeader === "function" ? cluster.isLeader() !== false : true;
  } catch {
    return true;
  }
}

function withTimeout(promise, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve({ error: { message: "timeout" } }), ms);
    t.unref?.();
    Promise.resolve(promise).then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        resolve({ error: e || { message: "error" } });
      }
    );
  });
}

function apiBase(env = process.env) {
  const raw = env.HEALTH_WATCH_API_URL || env.PUBLIC_API_URL || env.RENDER_EXTERNAL_URL || "https://des-call.onrender.com";
  return String(raw).replace(/\/+$/, "");
}

function siteUrl(env = process.env) {
  return `${String(env.HEALTH_WATCH_SITE_URL || env.PUBLIC_APP_URL || "https://descall.com").replace(/\/+$/, "")}/`;
}

/* ---------------- probes: resolve { ok, ms } and never throw ---------------- */

async function probeDatabase() {
  if (deps.probeDatabase) return deps.probeDatabase();
  const started = Date.now();
  const db = require("../../db/supabase");
  const res = await withTimeout(db.from("system_settings").select("id").limit(1), DB_TIMEOUT_MS);
  return { ok: !res?.error, ms: res?.error ? null : Date.now() - started };
}

async function probeHttp(url) {
  const started = Date.now();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), HTTP_TIMEOUT_MS);
  t.unref?.();
  try {
    const res = await fetch(url, { method: "GET", redirect: "follow", signal: ctrl.signal, headers: { "user-agent": "DescallHealthWatch/1" } });
    // Body not needed; release the socket.
    res.body?.cancel?.().catch?.(() => {});
    return { ok: res.status >= 200 && res.status < 400, ms: Date.now() - started };
  } catch {
    return { ok: false, ms: null };
  } finally {
    clearTimeout(t);
  }
}

async function probeApi() {
  if (deps.probeApi) return deps.probeApi();
  return probeHttp(`${apiBase()}/health`);
}

async function probeSite() {
  if (deps.probeSite) return deps.probeSite();
  return probeHttp(siteUrl());
}

async function probeStorage() {
  if (deps.probeStorage) return deps.probeStorage();
  const db = require("../../db/supabase");
  if (!db?.storage?.getBucket) return { ok: true, ms: null };
  const started = Date.now();
  const res = await withTimeout(db.storage.getBucket(process.env.HEALTH_WATCH_BUCKET || "media"), HTTP_TIMEOUT_MS);
  return { ok: !res?.error, ms: res?.error ? null : Date.now() - started };
}

const PROBES = { database: probeDatabase, api: probeApi, site: probeSite, storage: probeStorage };

/* ---------------- digest inputs (best effort) ---------------- */

async function clusterSummary() {
  if (deps.clusterSummary) return deps.clusterSummary();
  const opsReport = require("../opsReport");
  const at = now();
  const nodes = [{ ...opsReport.buildNodeReport({ now: at }), self: true }];
  try {
    const others = await require("../cluster").readReports("ops");
    for (const report of Object.values(others || {})) if (report && typeof report === "object") nodes.push({ ...report, self: false });
  } catch {
    /* single node */
  }
  return opsReport.summarize(nodes, { now: at });
}

async function errorsLastHour() {
  if (deps.errorsLastHour) return deps.errorsLastHour();
  const pulse = await require("../errorPulse").lastHour(require("../../db/supabase"));
  return pulse ? Number(pulse.events) || 0 : null;
}

async function buildDigest() {
  let sum = null;
  try {
    sum = await clusterSummary();
  } catch {
    sum = null;
  }
  let errors = null;
  try {
    errors = await errorsLastHour();
  } catch {
    errors = null;
  }
  const down = {};
  for (const p of M.PARTS) down[p] = M.isDown(state, p);
  return M.summarize({
    dbKnown: lastDb.known,
    dbMs: lastDb.ms,
    breakerOpen: Number(sum?.breakerOpen) > 0,
    siteOk: lastSite.ok,
    siteMs: lastSite.ms,
    down,
    staleNodes: sum?.staleNodes || 0,
    serverLevel: sum?.level || "ok",
    errors,
    online: sum?.sockets || 0,
  });
}

/* ---------------- tick ---------------- */

async function tick() {
  if (!enabled() || !isLeader()) return { skipped: true };
  tickNo += 1;
  const at = now();
  const events = [];
  await Promise.all(
    M.PARTS.filter((p) => (tickNo - 1) % EVERY[p] === 0).map(async (part) => {
      let r;
      try {
        r = await PROBES[part]();
      } catch {
        r = { ok: false, ms: null };
      }
      if (part === "database") lastDb = { known: true, ms: r.ok ? r.ms : null };
      if (part === "site") lastSite = { ok: Boolean(r.ok), ms: r.ms };
      const ev = M.observe(state, part, Boolean(r.ok), at);
      if (ev) events.push(ev);
    })
  );
  for (const ev of events) {
    notify().emit(ev.kind, { vars: { part: ev.part, minutes: ev.minutes }, dedupeKey: ev.part });
  }
  let digest = null;
  const slot = M.digestSlot(at, lastSlot);
  if (slot != null) {
    lastSlot = slot;
    digest = await buildDigest();
    notify().emit("healthDigest", { vars: digest.vars, severity: digest.severity, dedupeKey: String(slot) });
  }
  return { events, digest };
}

/** Load the admin list and the owner's device tokens while the database is up (outage alerts need them). */
async function warm() {
  try {
    const n = notify();
    if (typeof n.warmOwnerDelivery === "function") await n.warmOwnerDelivery();
  } catch {
    /* best effort */
  }
}

function start() {
  if (timer || !enabled() || process.env.NODE_ENV === "test") return;
  // A node that starts in a slot's first minutes still sends it: the digest is the heartbeat,
  // a missed one reads as "the server is down" (a deploy right after a slot can send it twice).
  lastSlot = null;
  const job = require("../opsJobs").job("healthWatch", { everyMs: TICK_MS, where: "leader" });
  timer = setInterval(() => {
    if (!job.gate({ leader: true })) return;
    job.run(() => tick(), { onError: (e) => console.warn("[health-watch] tick failed:", String(e?.message || e).slice(0, 160)) });
  }, TICK_MS);
  timer.unref?.();
  const w = setTimeout(() => warm(), WARM_DELAY_MS);
  w.unref?.();
}

function __setForTests(next = {}) {
  deps = { ...next };
  state = M.createState();
  lastSlot = next.lastSlot ?? null;
  tickNo = 0;
  lastSite = { ok: null, ms: null };
  lastDb = { known: false, ms: null };
}

module.exports = { start, tick, warm, buildDigest, apiBase, siteUrl, enabled, __setForTests };
