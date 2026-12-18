"use strict";

/**
 * Automatic special badges: the engine (rules in ./rules.js).
 *
 *  - Switches: public.auto_badge_rules (20261205_auto_badges.sql), one row per rule, default
 *    OFF. Read once a minute (cached); before the migration (or on any read error) every rule
 *    reads as off and nothing is granted or queried.
 *  - Grants: special_badge_auto_grant (batched, at most 100 per call here). The database refuses
 *    a rule that is off, a badge the person holds, a badge that was taken back, a full limited
 *    badge, deleted and banned accounts. New rows stay unnotified, so the usual deferred
 *    delivery (lib/specialBadgeNotify.js) shows them: `special-badge:granted` with
 *    `via: "auto"` and `reason: { key: "badges.auto.<id>", vars }` for the popup.
 *  - Event hooks (cheap): noteActive (auth middleware + socket connect), noteCallAnswered,
 *    noteDailyClaim, noteVoiceBeat. A pure window check comes first, then the cached switch,
 *    then a per-process "already tried" memory, so a hook that cannot grant costs no query.
 *  - Sweeper (never under NODE_ENV=test): every 10 minutes, skipped while the DB breaker is
 *    open. The leader runs each enabled rule's backfill when it is due (rule.everyMs, at most
 *    MAX_PER_RUN grants per rule per tick); every node grants the open date windows to the people
 *    connected to it (online sweep).
 */

const rules = require("./rules");

const SWITCH_TTL_MS = 60_000;
const SWEEP_MS = 10 * 60_000;
const BATCH = 100;
const MAX_PER_RUN = 200;
const PAGE = 1000;
const PAGE_CAP = 50_000;
const TRIED_MAX = 50_000;
const PREVIEW_TTL_MS = 5 * 60_000;

let deps = defaultDeps();
function defaultDeps() {
  return {
    db: () => require("../../db/supabase"),
    badges: () => require("../specialBadges"),
    notify: () => require("../specialBadgeNotify"),
    breakerOpen: () => {
      try {
        return require("../dbLoad/dbBreaker").breaker.isOpen();
      } catch {
        return false;
      }
    },
    isLeader: () => {
      try {
        const cluster = require("../cluster");
        return typeof cluster.isLeader === "function" ? cluster.isLeader() : true;
      } catch {
        return true;
      }
    },
    now: () => Date.now(),
    log: console,
  };
}

let ioRef = null;
function setIo(io) {
  if (io && typeof io.to === "function") ioRef = io;
}

// ---- switches -------------------------------------------------------------------------------------

let switches = { at: 0, ready: false, rows: new Map() };

function isMissing(error) {
  return /does not exist|schema cache|PGRST20[25]|42P01|42703/i.test(`${error?.code || ""} ${error?.message || ""}`);
}

async function loadSwitches({ fresh = false } = {}) {
  const now = deps.now();
  if (!fresh && now - switches.at < SWITCH_TTL_MS) return switches;
  try {
    const { data, error } = await deps.db().from("auto_badge_rules")
      .select("badge_id, enabled, updated_at, updated_by, last_run_at, last_granted, total_granted");
    if (error) {
      if (!isMissing(error)) deps.log.warn?.("[auto-badges] switch read failed:", error.message || error);
      switches = { at: now, ready: false, rows: new Map() };
      return switches;
    }
    const rows = new Map();
    for (const r of data || []) rows.set(String(r.badge_id), r);
    switches = { at: now, ready: true, rows };
  } catch (err) {
    deps.log.warn?.("[auto-badges] switch read failed:", err?.message || err);
    switches = { at: now, ready: false, rows: new Map() };
  }
  return switches;
}

async function isEnabled(ruleId) {
  const s = await loadSwitches();
  return Boolean(s.ready && s.rows.get(ruleId)?.enabled === true);
}

/** Turn a rule on or off. Returns the stored row; throws { code: "not_ready" } before the migration. */
async function setEnabled(ruleId, enabled, actorId = null) {
  if (!rules.ruleById(ruleId)) {
    const err = new Error("rule_not_found");
    err.code = "rule_not_found";
    throw err;
  }
  const row = { badge_id: ruleId, enabled: Boolean(enabled), updated_at: new Date(deps.now()).toISOString(), updated_by: actorId || null };
  const { data, error } = await deps.db().from("auto_badge_rules").upsert(row, { onConflict: "badge_id" }).select("*");
  if (error) {
    const err = new Error(isMissing(error) ? "not_ready" : "server_error");
    err.code = isMissing(error) ? "not_ready" : "server_error";
    err.cause = error;
    throw err;
  }
  switches.at = 0;
  lastRun.delete(ruleId);
  again.delete(ruleId);
  previewCache = { at: 0, data: null };
  return Array.isArray(data) ? data[0] || row : data || row;
}

// ---- per-process memory: who was already tried for which badge ---------------------------------

const tried = new Map(); // `${ruleId}:${userId}` -> ts
function wasTried(ruleId, userId) {
  return tried.has(`${ruleId}:${userId}`);
}
function markTried(ruleId, userId) {
  if (tried.size >= TRIED_MAX) tried.clear();
  tried.set(`${ruleId}:${userId}`, deps.now());
}

// ---- grants ---------------------------------------------------------------------------------------

/**
 * Grant `items` ([{ userId, facts }]) for one rule. Items that do not qualify are dropped here
 * (pure check); the database decides the rest. Returns { granted: [{ userId, serial, rowId }],
 * skipped: { reason: n }, stopped }.
 */
async function grantFor(ruleId, items, { io = ioRef } = {}) {
  const rule = rules.ruleById(ruleId);
  const out = { granted: [], skipped: {}, stopped: null };
  if (!rule || !items?.length) return out;
  const payload = [];
  const seen = new Set();
  for (const it of items) {
    const userId = String(it?.userId || "");
    if (!userId || seen.has(userId)) continue;
    seen.add(userId);
    const reason = rules.reasonFor(ruleId, it.facts || {});
    if (!reason) continue;
    payload.push({ u: userId, r: reason });
  }
  for (let i = 0; i < payload.length; i += BATCH) {
    const chunk = payload.slice(i, i + BATCH);
    const { data, error } = await deps.db().rpc("special_badge_auto_grant", { p_badge_id: ruleId, p_items: chunk });
    if (error) {
      out.stopped = isMissing(error) ? "not_ready" : "server_error";
      if (!isMissing(error)) deps.log.warn?.(`[auto-badges] ${rule.id} grant failed:`, error.message || error);
      break;
    }
    if (!data?.ok) {
      out.stopped = data?.error || "refused";
      if (out.stopped === "rule_disabled") switches.at = 0;
      break;
    }
    for (const r of data.results || []) {
      markTried(ruleId, r.u);
      if (r.granted) out.granted.push({ userId: String(r.u), serial: r.serial, rowId: r.rowId || null });
      else out.skipped[r.error || "unknown"] = (out.skipped[r.error || "unknown"] || 0) + 1;
    }
    const taken = (data.results || []).find((r) => !r.granted && ["taken", "badge_inactive", "badge_not_found"].includes(r.error));
    if (taken) {
      out.stopped = taken.error;
      break;
    }
  }
  if (out.granted.length) {
    try {
      deps.badges().invalidateCatalog();
    } catch {
      /* best effort */
    }
    if (io) {
      const notify = deps.notify();
      for (const g of out.granted) {
        // Online now: the popup goes out at once; otherwise on the next connect.
        await notify.deliverPending(io, g.userId).catch(() => {});
      }
    }
  }
  return out;
}

/** Event hook core: one person, one rule. Never throws; resolves to the grant result or null. */
async function note(ruleId, userId, facts, { io = ioRef } = {}) {
  try {
    if (!userId) return null;
    const rule = rules.ruleById(ruleId);
    if (!rule || !rule.qualifies(facts || {}).ok) return null;
    if (wasTried(ruleId, userId)) return null;
    if (!(await isEnabled(ruleId))) return null;
    if (deps.breakerOpen()) return null;
    markTried(ruleId, userId);
    const res = await grantFor(ruleId, [{ userId, facts }], { io });
    // A failed call is not an answer: let the next hook / sweep try again.
    if (res.stopped === "server_error" || res.stopped === "not_ready") tried.delete(`${ruleId}:${userId}`);
    return res;
  } catch (err) {
    deps.log.warn?.("[auto-badges] hook failed:", err?.message || err);
    return null;
  }
}

/** Active request / socket connect: open date windows (29 Ekim, Yılbaşı gecesi). */
function noteActive(userId, { io = ioRef, now = deps.now() } = {}) {
  if (!userId) return Promise.resolve([]);
  const jobs = [];
  for (const rule of rules.RULES) {
    if (!rule.hooks.includes("active") || !rule.windowOpen?.(now)) continue;
    if (wasTried(rule.id, userId)) continue;
    jobs.push(note(rule.id, userId, rule.onlineFacts(now), { io }));
  }
  return Promise.all(jobs);
}

/** A voice call really connected (DM answered, or a group call with 2+ people). */
function noteCallAnswered(userIds, { io = ioRef } = {}) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
  return Promise.all(ids.map((id) => note("ilkarama", id, { calls: 1 }, { io })));
}

/** The daily reward was claimed; `streak` = users.descoin_streak after the claim. */
function noteDailyClaim(userId, streak, { io = ioRef } = {}) {
  if (Number(streak) < rules.HERGUN_DAYS) return Promise.resolve(null);
  return note("hergun", userId, { dailyStreak: Number(streak) }, { io });
}

/**
 * A verified voice moment (DesCoin heartbeat with someone else on the line): Gece Vardiyası
 * (03:xx), Gece Kuşu (exactly 03:33, hidden) and Sabah Kuşu (06:xx), Istanbul time.
 */
function noteVoiceBeat(userId, { io = ioRef, now = deps.now() } = {}) {
  const hour = rules.istHour(now);
  const jobs = [];
  if (hour === rules.NIGHT_HOUR) jobs.push(note("gece", userId, { voiceAt: now }, { io }));
  if (rules.isIstMinute(now, rules.OWL_HOUR, rules.OWL_MINUTE)) jobs.push(note("gecekusu", userId, { voiceAt: now }, { io }));
  if (hour === rules.MORNING_HOUR) jobs.push(note("sabahkusu", userId, { voiceAt: now }, { io }));
  if (!jobs.length) return Promise.resolve(null);
  return Promise.all(jobs).then((r) => r.find(Boolean) || null);
}

/** In-app secrets: the Konami code on a keyboard or 7 quick taps on the Descall logo (Gizli Geçit). */
const SECRET_CODES = Object.freeze(["konami", "logo7"]);
function noteSecret(userId, code, { io = ioRef } = {}) {
  if (!SECRET_CODES.includes(String(code || ""))) return Promise.resolve(null);
  return note("gizligecit", userId, { found: true }, { io });
}

// ---- vault progress ("18/25") ----------------------------------------------------------------------

const PROGRESS_TTL_MS = 2 * 60_000;
const PROGRESS_MAX = 5000;
const progressCache = new Map(); // userId -> { at, data }

/**
 * Progress of the switched-on counter rules for one person: { [ruleId]: { have, need } }.
 * Hidden and yes / no rules are left out. One SQL call (auto_badge_progress), cached 2 min;
 * before the migration (or on any error) it is {}.
 */
async function progressFor(userId) {
  if (!userId) return {};
  const s = await loadSwitches();
  if (!s.ready) return {};
  const on = rules.RULES.filter((r) => s.rows.get(r.id)?.enabled === true && rules.progressOf(r, {}));
  if (!on.length) return {};
  const now = deps.now();
  const hit = progressCache.get(userId);
  let values = hit && now - hit.at < PROGRESS_TTL_MS ? hit.data : null;
  if (!values) {
    try {
      const { data, error } = await deps.db().rpc("auto_badge_progress", { p_user_id: userId });
      if (error) return {};
      values = data && typeof data === "object" ? data : {};
    } catch {
      return {};
    }
    if (progressCache.size >= PROGRESS_MAX) progressCache.clear();
    progressCache.set(userId, { at: now, data: values });
  }
  const out = {};
  for (const r of on) out[r.id] = rules.progressOf(r, values);
  return out;
}

// ---- backfill runs --------------------------------------------------------------------------------

function makeCtx(now) {
  const memo = new Map();
  return {
    now,
    db: deps.db,
    memo(key, fn) {
      if (!memo.has(key)) memo.set(key, Promise.resolve().then(fn));
      return memo.get(key);
    },
    async pageAll(build) {
      const rows = [];
      for (let from = 0; from < PAGE_CAP; from += PAGE) {
        const { data, error } = await build().range(from, from + PAGE - 1);
        if (error) throw error;
        const page = Array.isArray(data) ? data : [];
        rows.push(...page);
        if (page.length < PAGE) break;
      }
      return rows;
    },
  };
}

/** Everyone who ever held the badge (live or taken back): userId -> live?. */
async function holdersEver(ctx, ruleId) {
  const rows = await ctx.pageAll(() => ctx.db().from("user_special_badges")
    .select("id, user_id, revoked_at").eq("badge_id", ruleId).order("id", { ascending: true }));
  const out = new Map();
  for (const r of rows) {
    const live = r.revoked_at == null;
    out.set(String(r.user_id), Boolean(out.get(String(r.user_id))) || live);
  }
  return out;
}

/**
 * Who would get the badge right now: { eligible: [{ userId, facts }], holding, revoked }.
 * `holding` = live holders, `revoked` = people it was taken from (never given again).
 */
async function candidates(ruleId, ctx) {
  const rule = rules.ruleById(ruleId);
  if (!rule) return { eligible: [], holding: 0, revoked: 0 };
  const [list, ever] = await Promise.all([rule.backfill(ctx), holdersEver(ctx, ruleId)]);
  let holding = 0;
  let revoked = 0;
  for (const live of ever.values()) (live ? (holding += 1) : (revoked += 1));
  const eligible = [];
  const seen = new Set();
  for (const it of list || []) {
    const id = String(it?.userId || "");
    if (!id || seen.has(id) || ever.has(id)) continue;
    seen.add(id);
    if (rule.qualifies(it.facts || {}).ok) eligible.push({ userId: id, facts: it.facts || {} });
  }
  return { eligible, holding, revoked };
}

const lastRun = new Map(); // ruleId -> ms (this process)
const again = new Set(); // rules whose last run left people waiting: due on the next tick

/**
 * Run one rule's backfill and grant (at most `limit`). `dryRun` only counts. Refuses a rule that
 * is off ({ error: "rule_disabled" }) unless dryRun.
 */
async function runRule(ruleId, { io = ioRef, dryRun = false, limit = MAX_PER_RUN, ctx = null } = {}) {
  const rule = rules.ruleById(ruleId);
  if (!rule) return { ok: false, error: "rule_not_found" };
  const s = await loadSwitches({ fresh: !dryRun });
  if (!s.ready && !dryRun) return { ok: false, error: "not_ready" };
  if (!dryRun && s.rows.get(ruleId)?.enabled !== true) return { ok: false, error: "rule_disabled" };
  const now = deps.now();
  const c = await candidates(ruleId, ctx || makeCtx(now));
  if (dryRun) return { ok: true, id: ruleId, eligible: c.eligible.length, holding: c.holding, revoked: c.revoked };
  lastRun.set(ruleId, now);
  const picked = c.eligible.slice(0, Math.max(0, limit));
  const res = await grantFor(ruleId, picked, { io });
  try {
    await deps.db().from("auto_badge_rules")
      .update({ last_run_at: new Date(now).toISOString(), last_granted: res.granted.length })
      .eq("badge_id", ruleId);
  } catch {
    /* best effort */
  }
  switches.at = 0;
  previewCache = { at: 0, data: null };
  return {
    ok: true,
    id: ruleId,
    eligible: c.eligible.length,
    holding: c.holding + res.granted.length,
    revoked: c.revoked,
    granted: res.granted.length,
    remaining: Math.max(0, c.eligible.length - res.granted.length - Object.values(res.skipped).reduce((a, b) => a + b, 0)),
    skipped: res.skipped,
    stopped: res.stopped,
  };
}

// ---- admin listing ---------------------------------------------------------------------------------

let previewCache = { at: 0, data: null };

/** Rules with their switch state; `counts` adds the dry-run numbers (one shared read per call, cached 5 min). */
async function listRules({ counts = false, fresh = false } = {}) {
  const s = await loadSwitches({ fresh: true });
  let previews = null;
  if (counts && s.ready) {
    const now = deps.now();
    if (!fresh && previewCache.data && now - previewCache.at < PREVIEW_TTL_MS) previews = previewCache.data;
    else {
      const ctx = makeCtx(now);
      previews = {};
      for (const rule of rules.RULES) {
        try {
          previews[rule.id] = await runRule(rule.id, { dryRun: true, ctx });
        } catch (err) {
          previews[rule.id] = { ok: false, error: "server_error" };
          deps.log.warn?.(`[auto-badges] preview ${rule.id} failed:`, err?.message || err);
        }
      }
      previewCache = { at: now, data: previews };
    }
  }
  return {
    ready: s.ready,
    rules: rules.RULES.map((rule) => {
      const row = s.rows.get(rule.id) || null;
      const p = previews?.[rule.id];
      return {
        id: rule.id,
        kind: rule.kind,
        enabled: Boolean(row?.enabled),
        hooks: [...rule.hooks],
        online: Boolean(rule.online),
        everyMs: rule.everyMs,
        windowOpen: rule.windowOpen ? Boolean(rule.windowOpen(deps.now())) : null,
        lastRunAt: row?.last_run_at || null,
        lastGranted: Number(row?.last_granted) || 0,
        totalGranted: Number(row?.total_granted) || 0,
        updatedAt: row?.updated_at || null,
        eligible: p?.ok ? p.eligible : null,
        holding: p?.ok ? p.holding : null,
        revoked: p?.ok ? p.revoked : null,
      };
    }),
    skipped: Object.entries(rules.SKIPPED).map(([id, why]) => ({ id, why })),
  };
}

// ---- sweeper ------------------------------------------------------------------------------------------

/** People connected to this node (user:<id> rooms). */
function localOnlineUserIds(io) {
  const out = [];
  const rooms = io?.sockets?.adapter?.rooms;
  if (!rooms || typeof rooms.keys !== "function") return out;
  for (const [name, members] of rooms) {
    if (typeof name === "string" && name.startsWith("user:") && members?.size) out.push(name.slice(5));
  }
  return out;
}

/** Open date windows: everyone connected to this node right now. */
async function sweepOnline({ io = ioRef, now = deps.now() } = {}) {
  const open = rules.RULES.filter((r) => r.online && r.windowOpen?.(now));
  if (!open.length || !io) return 0;
  let granted = 0;
  const online = localOnlineUserIds(io);
  for (const rule of open) {
    if (!(await isEnabled(rule.id))) continue;
    const todo = online.filter((id) => !wasTried(rule.id, id)).map((userId) => ({ userId, facts: rule.onlineFacts(now) }));
    for (let i = 0; i < todo.length; i += MAX_PER_RUN) {
      if (deps.breakerOpen()) return granted;
      const res = await grantFor(rule.id, todo.slice(i, i + MAX_PER_RUN), { io });
      granted += res.granted.length;
      if (res.stopped) break;
    }
  }
  return granted;
}

/** One sweeper tick. Leader: due backfills of enabled rules. Every node: the online sweep. */
async function tick({ io = ioRef, now = deps.now() } = {}) {
  const out = { online: 0, rules: {} };
  if (deps.breakerOpen()) return out;
  const s = await loadSwitches({ fresh: true });
  if (!s.ready) return out;
  const enabled = rules.RULES.filter((r) => s.rows.get(r.id)?.enabled === true);
  if (!enabled.length) return out;
  out.online = await sweepOnline({ io, now });
  if (!deps.isLeader()) return out;
  const ctx = makeCtx(now);
  for (const rule of enabled) {
    if (!rule.everyMs) continue;
    const stored = Date.parse(s.rows.get(rule.id)?.last_run_at || "") || 0;
    const last = Math.max(lastRun.get(rule.id) || 0, stored);
    if (!again.has(rule.id) && now - last < rule.everyMs) continue;
    if (deps.breakerOpen()) break;
    again.delete(rule.id);
    try {
      const res = await runRule(rule.id, { io, ctx });
      out.rules[rule.id] = res.granted || 0;
      // More people waiting than one run gives: come back on the next tick, not in 6 hours.
      if (res.ok && res.remaining > 0 && !res.stopped) again.add(rule.id);
    } catch (err) {
      deps.log.warn?.(`[auto-badges] ${rule.id} run failed:`, err?.message || err);
    }
  }
  return out;
}

let timer = null;
function start(io) {
  setIo(io);
  if (timer || process.env.NODE_ENV === "test") return;
  // Every node grants open date windows to its own connected people; the leader runs backfills.
  const job = require("../opsJobs").job("autoBadges", { everyMs: SWEEP_MS, where: "every" });
  timer = setInterval(() => {
    job.run(() => tick(), { onError: (e) => deps.log.warn?.("[auto-badges] sweep failed:", e?.message || e) });
  }, SWEEP_MS);
  timer.unref?.();
}

function _setDeps(over = {}) {
  deps = { ...defaultDeps(), ...over };
}
function _reset() {
  switches = { at: 0, ready: false, rows: new Map() };
  tried.clear();
  lastRun.clear();
  again.clear();
  previewCache = { at: 0, data: null };
  progressCache.clear();
}

module.exports = {
  SWEEP_MS,
  BATCH,
  MAX_PER_RUN,
  setIo,
  start,
  tick,
  sweepOnline,
  loadSwitches,
  isEnabled,
  setEnabled,
  grantFor,
  note,
  noteActive,
  noteCallAnswered,
  noteDailyClaim,
  noteVoiceBeat,
  noteSecret,
  SECRET_CODES,
  progressFor,
  candidates,
  runRule,
  listRules,
  localOnlineUserIds,
  _setDeps,
  _reset,
};
