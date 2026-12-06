"use strict";

/**
 * Durable copy of every admin audit entry (3.1.3). runtime/sharedState.appendAudit
 * keeps the in-memory list (fast, for the live overview) and hands each entry to
 * persist(); GET /admin/audit reads list() first. Writes are fire-and-forget: an
 * admin action never fails because the log write did. When the table is missing
 * (migration not applied yet) writes pause for 10 minutes and one warning is logged.
 */

const MAX_META_CHARS = 4000;
const PAUSE_MS = 10 * 60 * 1000;
const SECRET_KEY = /pass(word)?|token|secret|code|otp|hash|authorization|cookie/i;
const TOKEN_TAG_KEYS = new Set(["actor_via", "token_id", "token_name"]);

let pausedUntil = 0;
let warned = false;
let clientOverride = null;
// İşlem kaydı (Nov 2026): request columns (20261115_audit_console.sql). null = not tried yet,
// false = missing (the request facts then ride in meta._req until the migration is applied).
let reqColumns = null;
const BASE_COLS = "id, at, actor_id, actor_username, action, target, meta";
const EXT_COLS = `${BASE_COLS}, ip_masked, user_agent, request_id, endpoint, step_up`;

function db() {
  return clientOverride || require("../db/supabase");
}

function isMissingColumn(err) {
  const msg = String(err?.message || err?.details || "");
  return err?.code === "42703" || err?.code === "PGRST204" || /column .* does not exist|Could not find the .* column/i.test(msg);
}

function isMissingTable(err) {
  const msg = String(err?.message || err?.details || "");
  return err?.code === "42P01" || err?.code === "PGRST205" || /admin_audit/.test(msg) && /does not exist|not find/i.test(msg);
}

/** Drop secret-looking keys and cap the size; meta is for humans, not replay. */
function cleanMeta(meta) {
  if (!meta || typeof meta !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(meta)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    // Admin Token tag (token_id / token_name are ids and labels, never the secret).
    if (SECRET_KEY.test(k) && !TOKEN_TAG_KEYS.has(k)) continue;
    if (v === undefined || typeof v === "function") continue;
    out[k] = v;
  }
  let json = "";
  try { json = JSON.stringify(out); } catch { return { note: "unserializable" }; }
  if (json.length <= MAX_META_CHARS) return out;
  return { truncated: true, preview: json.slice(0, MAX_META_CHARS - 40) };
}

function toRow(entry, { columns = reqColumns !== false } = {}) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const row = {
    id: String(entry.id),
    at: entry.at || new Date().toISOString(),
    actor_id: uuid.test(String(entry.actorId || "")) ? entry.actorId : null,
    actor_username: entry.actorUsername ? String(entry.actorUsername).slice(0, 64) : null,
    action: String(entry.action || "unknown").slice(0, 80),
    target: entry.target == null ? null : String(entry.target).slice(0, 200),
    meta: cleanMeta(entry.meta),
  };
  // Who sent it (masked IP, user agent, request id, endpoint); only inside an admin request.
  const r = entry.request;
  if (r && (r.ipMasked || r.userAgent || r.requestId || r.endpoint)) {
    if (columns) {
      row.ip_masked = r.ipMasked ? String(r.ipMasked).slice(0, 64) : null;
      row.user_agent = r.userAgent ? String(r.userAgent).slice(0, 160) : null;
      row.request_id = r.requestId ? String(r.requestId).slice(0, 80) : null;
      row.endpoint = r.endpoint ? String(r.endpoint).slice(0, 160) : null;
      row.step_up = Boolean(r.stepUp);
    } else {
      row.meta = { ...row.meta, _req: { ip: r.ipMasked || null, ua: r.userAgent || null, rid: r.requestId || null, ep: r.endpoint || null, su: Boolean(r.stepUp) } };
    }
  }
  return row;
}

function fromRow(row) {
  const out = {
    id: row.id,
    at: row.at,
    actorId: row.actor_id,
    actorUsername: row.actor_username,
    action: row.action,
    target: row.target,
    meta: row.meta || {},
    durable: true,
  };
  const req = {
    ipMasked: row.ip_masked || row.meta?._req?.ip || null,
    userAgent: row.user_agent || row.meta?._req?.ua || null,
    requestId: row.request_id || row.meta?._req?.rid || null,
    endpoint: row.endpoint || row.meta?._req?.ep || null,
    stepUp: row.step_up ?? row.meta?._req?.su ?? null,
  };
  if (req.ipMasked || req.userAgent || req.requestId || req.endpoint) out.request = req;
  return out;
}

// ---------------------------------------------------------------------------
// Hash chain (Dec 2026, 20261206b_audit_chain.sql). Every row this process writes
// carries prev_hash (the row_hash of the row it wrote before) and
// row_hash = sha256(prev_hash + "\n" + canonical row). Writes are serialized so the
// chain is linear per process; several nodes fork it, which verification accepts
// (every prev_hash must be a stored row_hash). Missing columns = no chain, retried
// every PAUSE_MS so a migration applied while running is picked up.
// ---------------------------------------------------------------------------
const CHAIN_COLS = "prev_hash, row_hash";
const WRITE_TIMEOUT_MS = 10_000;
const HEX64 = /^[0-9a-f]{64}$/;
let chainColumns = null; // null = unknown, true, false = missing
let chainMissingAt = 0;
let tip = { loaded: false, hash: null };
let writeQueue = Promise.resolve();

/** Same value for the row we insert and the row PostgREST hands back. */
function canonicalValue(v) {
  if (Array.isArray(v)) return v.map(canonicalValue);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) {
      if (v[k] === undefined) continue;
      out[k] = canonicalValue(v[k]);
    }
    return out;
  }
  return v;
}

function isoAt(at) {
  const t = Date.parse(at);
  return Number.isFinite(t) ? new Date(t).toISOString() : String(at ?? "");
}

/** Fixed field order; meta keys sorted; request columns null when absent. */
function canonicalRow(row) {
  let meta = {};
  try {
    meta = canonicalValue(JSON.parse(JSON.stringify(row.meta ?? {})));
  } catch {
    meta = {};
  }
  const step = row.step_up;
  return JSON.stringify([
    String(row.id ?? ""),
    isoAt(row.at),
    row.actor_id ?? null,
    row.actor_username ?? null,
    String(row.action ?? ""),
    row.target ?? null,
    meta,
    row.ip_masked ?? null,
    row.user_agent ?? null,
    row.request_id ?? null,
    row.endpoint ?? null,
    step === undefined || step === null ? null : Boolean(step),
  ]);
}

function chainHash(prevHash, row) {
  return require("crypto").createHash("sha256").update(`${prevHash || ""}\n${canonicalRow(row)}`).digest("hex");
}

function mentionsChain(err) {
  return /prev_hash|row_hash/.test(String(err?.message || err?.details || err?.hint || ""));
}

function chainEnabled(now) {
  if (chainColumns === false && now - chainMissingAt > PAUSE_MS) chainColumns = null;
  return chainColumns !== false;
}

/** The newest stored row_hash (once per process; the in-process tip moves after that). */
async function loadTip() {
  if (tip.loaded) return tip.hash;
  try {
    const res = await db().from("admin_audit").select("row_hash, at").order("at", { ascending: false }).limit(20);
    if (res?.error) {
      if (isMissingColumn(res.error) && mentionsChain(res.error)) {
        chainColumns = false;
        chainMissingAt = Date.now();
      }
      return null;
    }
    const hit = (res?.data || []).find((r) => typeof r.row_hash === "string" && HEX64.test(r.row_hash));
    tip = { loaded: true, hash: hit ? hit.row_hash : null };
    return tip.hash;
  } catch {
    return null;
  }
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve({ error: { code: "TIMEOUT", message: "admin_audit_write_timeout" } }), ms);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

async function writeEntry(entry, now) {
  let useReq = reqColumns !== false;
  let useChain = chainEnabled(now);
  const prev = useChain ? await loadTip() : null;
  if (chainColumns === false) useChain = false;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const row = toRow(entry, { columns: useReq });
    if (useChain) {
      row.prev_hash = prev;
      row.row_hash = chainHash(prev, row);
    }
    let res;
    try {
      res = await withTimeout(Promise.resolve(db().from("admin_audit").insert(row)), WRITE_TIMEOUT_MS);
    } catch {
      return false;
    }
    if (!res?.error) {
      if (entry.request && useReq && reqColumns === null) reqColumns = true;
      if (useChain) {
        chainColumns = true;
        tip = { loaded: true, hash: row.row_hash };
      }
      return true;
    }
    if (isMissingColumn(res.error)) {
      if (useChain && mentionsChain(res.error)) {
        chainColumns = false;
        chainMissingAt = now;
        useChain = false;
        continue;
      }
      if (entry.request && useReq) {
        reqColumns = false;
        useReq = false;
        continue;
      }
    }
    if (isMissingTable(res.error)) {
      pausedUntil = now + PAUSE_MS;
      if (!warned) {
        warned = true;
        console.warn("[admin-audit] table admin_audit missing; apply supabase/migrations/20261030_admin_audit.sql");
      }
    }
    return false;
  }
  return false;
}

/** Fire-and-forget write. Returns the promise so tests can await it. */
function persist(entry, { now = Date.now() } = {}) {
  if (!entry) return Promise.resolve(false);
  if (!entry.request) {
    try {
      const ctx = require("./auditRuntime").current();
      if (ctx) entry.request = { ...ctx };
    } catch {
      /* no request context */
    }
  }
  // İşlem kaydı live stream: open console pages fetch the new row themselves.
  try {
    require("./auditRuntime").publish(entry);
  } catch {
    /* io not ready */
  }
  // Yönetici bildirimleri: large grants and unusual admin activity (İşlem kaydı rules).
  try {
    require("./adminNotify").noteAudit(entry);
  } catch {
    /* optional */
  }
  if (now < pausedUntil) return Promise.resolve(false);
  // One write at a time, so prev_hash is always the row written just before.
  const run = writeQueue.then(() => writeEntry(entry, now)).catch(() => false);
  writeQueue = run.then(() => undefined, () => undefined);
  return run;
}

/**
 * "Zincir doğrulama": recompute the newest `limit` rows. ready:false = columns missing
 * (migration not applied) or the table is unreadable. broken[] lists each problem with
 * its position (1 = newest): "hash" = the row changed after it was written,
 * "missing_prev" = the row it follows is gone.
 */
async function verifyChain({ limit = 200 } = {}) {
  const n = Math.min(2000, Math.max(1, Number(limit) || 200));
  const checkedAt = new Date().toISOString();
  try {
    const run = (cols) => db().from("admin_audit").select(`${cols}, ${CHAIN_COLS}`).order("at", { ascending: false }).limit(n);
    let res = await run(reqColumns === false ? BASE_COLS : EXT_COLS);
    if (res?.error && isMissingColumn(res.error) && !mentionsChain(res.error) && reqColumns !== false) {
      reqColumns = false;
      res = await run(BASE_COLS);
    }
    if (res?.error) {
      if (isMissingColumn(res.error) || isMissingTable(res.error)) return { ready: false, reason: "not_ready", checkedAt };
      return { ready: false, reason: "unavailable", checkedAt };
    }
    const rows = res.data || [];
    const known = new Set(rows.filter((r) => r.row_hash).map((r) => r.row_hash));
    const broken = [];
    let chained = 0;
    let unchained = 0;
    let starts = 0;
    let oldestChained = -1;
    rows.forEach((r, i) => {
      if (r.row_hash) oldestChained = i;
    });
    let unchainedRecent = 0;
    const needPrev = new Map();
    rows.forEach((r, i) => {
      const position = i + 1;
      if (!r.row_hash) {
        unchained += 1;
        if (i < oldestChained) unchainedRecent += 1;
        return;
      }
      chained += 1;
      if (chainHash(r.prev_hash, r) !== r.row_hash) broken.push({ position, id: r.id, at: r.at, action: r.action, kind: "hash" });
      if (!r.prev_hash) starts += 1;
      else if (!known.has(r.prev_hash)) needPrev.set(r.prev_hash, { position, id: r.id, at: r.at, action: r.action });
    });
    // The oldest rows of the window follow rows outside it: one bounded lookup.
    if (needPrev.size) {
      const hashes = [...needPrev.keys()].filter((h) => HEX64.test(h)).slice(0, 200);
      const found = new Set();
      if (hashes.length) {
        const look = await db().from("admin_audit").select("row_hash").in("row_hash", hashes).limit(hashes.length);
        if (look?.error) return { ready: false, reason: "unavailable", checkedAt };
        for (const r of look.data || []) found.add(r.row_hash);
      }
      for (const [h, info] of needPrev) if (!found.has(h)) broken.push({ ...info, kind: "missing_prev" });
    }
    broken.sort((a, b) => a.position - b.position);
    return {
      ready: true,
      started: chained > 0,
      checkedAt,
      checked: rows.length,
      chained,
      unchained,
      unchainedRecent,
      starts,
      ok: broken.length === 0,
      broken: broken.slice(0, 50),
      brokenCount: broken.length,
    };
  } catch {
    return { ready: false, reason: "unavailable", checkedAt };
  }
}

/** Chain state for the console without a read: true / false (missing) / null (unknown). */
function chainState() {
  return chainColumns;
}

/** Newest first. Missing table / error → null (caller falls back to memory). */
async function list({ limit = 200, action = null, actorId = null, before = null, target = null } = {}) {
  try {
    const run = (cols) => {
      let q = db().from("admin_audit").select(cols);
      if (action) q = q.eq("action", action);
      if (actorId) q = q.eq("actor_id", actorId);
      if (target) q = q.eq("target", String(target));
      if (before) q = q.lt("at", before);
      return q.order("at", { ascending: false }).limit(Math.min(500, Math.max(1, limit)));
    };
    let res = await run(reqColumns === false ? BASE_COLS : EXT_COLS);
    if (res?.error && reqColumns !== false && isMissingColumn(res.error)) {
      reqColumns = false;
      res = await run(BASE_COLS);
    }
    if (res?.error) return null;
    return (res.data || []).map(fromRow);
  } catch {
    return null;
  }
}

function __setClientForTests(client) {
  clientOverride = client;
  pausedUntil = 0;
  warned = false;
  reqColumns = null;
  chainColumns = null;
  chainMissingAt = 0;
  tip = { loaded: false, hash: null };
  writeQueue = Promise.resolve();
}

/** Request columns state for the console: true / false (missing) / null (not known yet). */
function requestColumns() {
  return reqColumns;
}

function setRequestColumns(v) {
  reqColumns = v;
}

module.exports = {
  persist,
  list,
  verifyChain,
  chainState,
  canonicalRow,
  chainHash,
  cleanMeta,
  toRow,
  fromRow,
  isMissingColumn,
  requestColumns,
  setRequestColumns,
  BASE_COLS,
  EXT_COLS,
  __setClientForTests,
};
