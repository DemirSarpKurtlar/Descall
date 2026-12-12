"use strict";

/**
 * Rules screening data + gate (draft A "Kapıda kabul"). Rules in ./model.js.
 *
 * DB load (AGENTS.md "Gentle on the database"): the servers row is cached 60 s per node
 * (single flight, stale-on-error) and dropped on a settings save; with the switch off the
 * gate reads nothing else. With it on, the membership row the caller already loaded
 * (resolveMemberPermissions now selects rules_pending) is reused; only a caller that has
 * none pays one membership read. The acceptance list is cached 30 s and dropped on accept.
 */

const { createCachedLoader } = require("../dbLoad/cachedLoader");
const model = require("./model");

const TEST = process.env.NODE_ENV === "test";
const ACCEPT_LIST_PAGE = 50;

function getDb() {
  return require("../../db/supabase");
}

function isMissingSchema(error) {
  const code = String(error?.code || "");
  return ["42703", "42P01", "PGRST204", "PGRST205"].includes(code) || /does not exist|schema cache|could not find/i.test(String(error?.message || ""));
}

/** Keep only what the gate and the public fields need (the row lives in memory). */
function slimServer(row) {
  if (!row) return null;
  const out = {
    id: row.id,
    owner_id: row.owner_id,
    community_enabled: row.community_enabled,
    rules_text: row.rules_text || null,
  };
  if (model.rowReady(row)) {
    out.rules_screening = Boolean(row.rules_screening);
    out.rules = Array.isArray(row.rules) ? row.rules : null;
    out.rules_version = Number(row.rules_version) || 0;
    out.rules_updated_at = row.rules_updated_at || null;
  }
  return out;
}

const serverRows = createCachedLoader({
  name: "rulesScreeningServer",
  ttlMs: TEST ? 0 : 60_000,
  staleMs: 10 * 60_000,
  max: 20_000,
  load: async (serverId, db) => {
    const { data, error } = await (db || getDb()).from("servers").select("*").eq("id", serverId).maybeSingle();
    if (error) throw error;
    return slimServer(data);
  },
});

const acceptLists = createCachedLoader({
  name: "rulesAcceptList",
  ttlMs: TEST ? 0 : 30_000,
  staleMs: 0,
  max: 2_000,
  load: (key, fn) => fn(),
});

function invalidateServer(serverId) {
  serverRows.invalidate(String(serverId));
  // Every cached acceptance page of that server.
  acceptKeys.get(String(serverId))?.forEach((k) => acceptLists.invalidate(k));
  acceptKeys.delete(String(serverId));
}

const acceptKeys = new Map(); // serverId -> Set(cache keys), so a change drops every page

function rulesRequiredError(message = "You must accept the server rules first.") {
  const err = new Error(message);
  err.status = 403;
  err.code = "RULES_REQUIRED";
  err.i18n = { errorKey: model.ERR.required, errorVars: {} };
  return err;
}

async function readMembership(db, serverId, userId) {
  let { data, error } = await db
    .from("server_members")
    .select("*")
    .eq("server_id", serverId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

/**
 * { locked, row }. `resolved` ({ isOwner, bits, rulesPending }) and `membership`
 * (a server_members row) are reused when the caller has them.
 */
async function rulesGate(db, serverId, userId, { resolved = null, membership = null, isOwner } = {}) {
  if (!serverId || !userId) return { locked: false, row: null };
  const conn = db || getDb();
  const row = await serverRows.get(String(serverId), conn);
  if (!row) return { locked: false, row: null };
  const owner = isOwner === true || Boolean(resolved?.isOwner) || String(row.owner_id) === String(userId);
  if (!model.rowReady(row)) {
    // Before the migration: the old community gate (owner exempt).
    if (owner) return { locked: false, row };
    const legacyOn = Boolean(row.community_enabled) && Boolean(String(row.rules_text || "").trim());
    if (!legacyOn) return { locked: false, row };
    const m = membership || (await readMembership(conn, serverId, userId));
    return { locked: model.gateLocked(row, m, { isOwner: false }), row };
  }
  if (!row.rules_screening || owner) return { locked: false, row };
  if (!model.publicRules(row).length) return { locked: false, row };
  let res = resolved;
  if (!res || res.bits === undefined) {
    const { resolveMemberPermissions } = require("../serverPermissions");
    res = await resolveMemberPermissions(conn, serverId, userId);
  }
  if (!res?.isMember && res?.isMember !== undefined) return { locked: false, row };
  if (model.isExempt(res)) return { locked: false, row };
  let m = membership;
  if (!m || !Object.prototype.hasOwnProperty.call(m, "rules_pending")) {
    if (typeof res.rulesPending === "boolean") m = { rules_pending: res.rulesPending };
    else m = await readMembership(conn, serverId, userId);
  }
  return { locked: model.gateLocked(row, m, res), row };
}

/** Old export name (serverRulesGate.js): true when this member must accept first. */
async function needsRulesAcceptance(db, serverId, userId, opts = {}) {
  return (await rulesGate(db, serverId, userId, opts)).locked;
}

/** Throws RULES_REQUIRED when locked. */
async function assertRulesAccepted(db, serverId, userId, opts = {}) {
  if (await needsRulesAcceptance(db, serverId, userId, opts)) throw rulesRequiredError();
}

async function loadServerFresh(db, serverId) {
  serverRows.invalidate(String(serverId));
  return serverRows.get(String(serverId), db);
}

/**
 * Accept the rules (conditional, idempotent). Returns
 * { ok, acceptedAt, version } or { ok: false, code: "RULES_CHANGED", fields } or
 * { ok: false, code: "NOT_MEMBER" }.
 */
async function acceptRules(db, serverId, userId, clientVersion) {
  const conn = db || getDb();
  const membership = await readMembership(conn, serverId, userId);
  if (!membership) return { ok: false, code: "NOT_MEMBER" };
  const row = await loadServerFresh(conn, serverId);
  if (!row) return { ok: false, code: "NOT_FOUND" };
  const nowIso = new Date().toISOString();
  if (!model.rowReady(row)) {
    const acceptedAt = membership.rules_accepted_at || nowIso;
    if (!membership.rules_accepted_at) {
      const { error } = await conn.from("server_members").update({ rules_accepted_at: acceptedAt }).eq("server_id", serverId).eq("user_id", userId);
      if (error) throw error;
    }
    return { ok: true, acceptedAt, version: null, changed: !membership.rules_accepted_at, row };
  }
  const check = model.acceptCheck(row, clientVersion);
  if (!check.ok) return { ok: false, code: "RULES_CHANGED", row };
  if (!membership.rules_pending && membership.rules_accepted_at && Number(membership.rules_accepted_version) === check.version) {
    return { ok: true, acceptedAt: membership.rules_accepted_at, version: check.version, changed: false, row };
  }
  const { error } = await conn
    .from("server_members")
    .update({ rules_pending: false, rules_accepted_at: nowIso, rules_accepted_version: check.version })
    .eq("server_id", serverId)
    .eq("user_id", userId);
  if (error) throw error;
  // "Everyone accepts again" saved while this member was reading: hand the lock back.
  const after = await loadServerFresh(conn, serverId);
  if (after && model.rowReady(after) && (Number(after.rules_version) || 0) !== check.version) {
    await conn.from("server_members").update({ rules_pending: true }).eq("server_id", serverId).eq("user_id", userId);
    return { ok: false, code: "RULES_CHANGED", row: after };
  }
  invalidateServer(serverId);
  return { ok: true, acceptedAt: nowIso, version: check.version, changed: true, row };
}

/**
 * Members who never get locked: the owner and anyone holding a role with
 * ADMINISTRATOR or MANAGE_GUILD. allExempt = @everyone itself has one of them.
 */
async function exemptMembers(db, serverId, ownerId) {
  const { data: roles, error } = await db.from("server_roles").select("id, permissions, is_everyone").eq("server_id", serverId);
  if (error) throw error;
  const strong = (roles || []).filter((r) => model.isExempt({ bits: r.permissions }));
  if (strong.some((r) => r.is_everyone)) return { ids: null, allExempt: true };
  const ids = new Set(ownerId ? [String(ownerId)] : []);
  if (strong.length) {
    const { data: assigned, error: aErr } = await db
      .from("server_member_roles")
      .select("user_id, role_id")
      .eq("server_id", serverId)
      .in("role_id", strong.map((r) => r.id));
    if (aErr) throw aErr;
    for (const a of assigned || []) ids.add(String(a.user_id));
  }
  return { ids, allExempt: false };
}

/** Who sees "server:rules:member": owner + MANAGE_GUILD / KICK_MEMBERS / ADMINISTRATOR roles. */
async function acceptanceWatchers(db, serverId, ownerId) {
  const { data: roles, error } = await db.from("server_roles").select("id, permissions, is_everyone").eq("server_id", serverId);
  if (error) throw error;
  const watching = (roles || []).filter((r) => model.canViewAcceptance({ bits: r.permissions }) && !r.is_everyone);
  const ids = new Set(ownerId ? [String(ownerId)] : []);
  if (watching.length) {
    const { data: assigned } = await db
      .from("server_member_roles")
      .select("user_id, role_id")
      .eq("server_id", serverId)
      .in("role_id", watching.map((r) => r.id));
    for (const a of assigned || []) ids.add(String(a.user_id));
  }
  return [...ids];
}

/**
 * Save the settings form. body = { screening, rules, reaccept }. Returns
 * { ok, row, actions, affected } or { ok: false, status, code, index }.
 */
async function saveSettings(db, serverId, body) {
  const conn = db || getDb();
  const { data: full, error } = await conn.from("servers").select("*").eq("id", serverId).maybeSingle();
  if (error) throw error;
  if (!full) return { ok: false, status: 404, code: "NOT_FOUND" };
  const ready = model.rowReady(full);
  const before = model.publicRules(full);
  let rules = before;
  if (body?.rules !== undefined) {
    const n = model.normalizeRules(body.rules);
    if (!n.ok) return { ok: false, status: 400, code: n.code, index: n.index };
    rules = n.rules;
  }
  const rulesChanged = !model.sameRules(before, rules);
  const beforeScreening = ready ? Boolean(full.rules_screening) : false;
  let afterScreening = body?.screening === undefined ? beforeScreening : Boolean(body.screening);
  if (afterScreening && !rules.length) return { ok: false, status: 400, code: model.ERR.empty, index: -1 };
  const nowIso = new Date().toISOString();
  if (!ready) {
    // Before the migration only the text is stored (old clients keep working).
    if (!rulesChanged) return { ok: true, row: slimServer(full), actions: [], affected: 0, ready: false };
    const { data: updated, error: uErr } = await conn
      .from("servers")
      .update({ rules_text: model.rulesToText(rules), updated_at: nowIso })
      .eq("id", serverId)
      .select("*")
      .single();
    if (uErr) throw uErr;
    invalidateServer(serverId);
    return { ok: true, row: slimServer(updated), full: updated, actions: ["RULES_UPDATE"], affected: 0, ready: false };
  }
  const reaccept = Boolean(body?.reaccept) && afterScreening && rules.length > 0;
  const patch = {};
  if (rulesChanged) {
    patch.rules = rules;
    patch.rules_text = model.rulesToText(rules);
    patch.rules_updated_at = nowIso;
  }
  if (afterScreening !== beforeScreening) patch.rules_screening = afterScreening;
  if (reaccept) patch.rules_version = (Number(full.rules_version) || 0) + 1;
  if (!Object.keys(patch).length) return { ok: true, row: slimServer(full), full, actions: [], affected: 0, ready: true };
  patch.updated_at = nowIso;
  const { data: updated, error: uErr } = await conn.from("servers").update(patch).eq("id", serverId).select("*").single();
  if (uErr) throw uErr;
  let affected = 0;
  if (reaccept) {
    const ex = await exemptMembers(conn, serverId, full.owner_id);
    if (!ex.allExempt) {
      const { data: marked, error: mErr } = await conn
        .from("server_members")
        .update({ rules_pending: true })
        .eq("server_id", serverId)
        .select("user_id");
      if (mErr) throw mErr;
      const exemptIds = [...ex.ids];
      if (exemptIds.length) {
        const { error: xErr } = await conn
          .from("server_members")
          .update({ rules_pending: false })
          .eq("server_id", serverId)
          .in("user_id", exemptIds);
        if (xErr) throw xErr;
      }
      affected = (marked || []).filter((r) => !ex.ids.has(String(r.user_id))).length;
    }
  }
  invalidateServer(serverId);
  const actions = model.auditActions({ beforeScreening, afterScreening, rulesChanged, reaccept });
  return { ok: true, row: slimServer(updated), full: updated, actions, affected, reaccept, ready: true };
}

/** How many members "everyone accepts again" would lock now (members minus exempt). */
async function reacceptCount(db, serverId, ownerId) {
  const conn = db || getDb();
  const ex = await exemptMembers(conn, serverId, ownerId);
  if (ex.allExempt) return 0;
  const { count, error } = await conn.from("server_members").select("user_id", { count: "exact", head: true }).eq("server_id", serverId);
  if (error) throw error;
  // Exempt ids are members (owner + role holders); the owner always is.
  return Math.max(0, (count || 0) - ex.ids.size);
}

function userSummary(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name || null,
    avatarUrl: u.avatar_url || null,
  };
}

/**
 * Counts + one page of the pending / accepted list. Cached 30 s per server, status, cursor.
 */
async function acceptancePage(db, serverId, { status = "pending", cursor = 0 } = {}) {
  const conn = db || getDb();
  const st = status === "accepted" ? "accepted" : "pending";
  const from = Math.max(0, Math.min(100_000, Math.floor(Number(cursor) || 0)));
  const key = `${serverId}|${st}|${from}`;
  if (!acceptKeys.has(String(serverId))) acceptKeys.set(String(serverId), new Set());
  acceptKeys.get(String(serverId)).add(key);
  return acceptLists.get(key, async () => {
    const row = await serverRows.get(String(serverId), conn);
    if (!row || !model.rowReady(row)) return { ready: false, counts: { accepted: 0, pending: 0 }, items: [], nextCursor: null };
    const head = (q) => q.select("user_id", { count: "exact", head: true }).eq("server_id", serverId);
    const [pend, acc] = await Promise.all([
      head(conn.from("server_members")).eq("rules_pending", true),
      head(conn.from("server_members")).not("rules_accepted_at", "is", null),
    ]);
    if (pend.error) throw pend.error;
    if (acc.error) throw acc.error;
    let q = conn
      .from("server_members")
      .select("user_id, joined_at, rules_pending, rules_accepted_at, rules_accepted_version")
      .eq("server_id", serverId);
    q = st === "pending"
      ? q.eq("rules_pending", true).order("joined_at", { ascending: false })
      : q.not("rules_accepted_at", "is", null).order("rules_accepted_at", { ascending: false });
    const { data: page, error } = await q.range(from, from + ACCEPT_LIST_PAGE - 1);
    if (error) throw error;
    const ids = (page || []).map((m) => m.user_id);
    let users = [];
    if (ids.length) {
      const { data: u, error: uErr } = await conn.from("users").select("id, username, display_name, avatar_url").in("id", ids);
      if (uErr) throw uErr;
      users = u || [];
    }
    const byId = new Map(users.map((u) => [String(u.id), u]));
    const items = (page || []).map((m) => ({
      user: userSummary(byId.get(String(m.user_id))) || { id: m.user_id, username: null, displayName: null, avatarUrl: null },
      joinedAt: m.joined_at || null,
      acceptedAt: m.rules_accepted_at || null,
      acceptedVersion: m.rules_accepted_version == null ? null : Number(m.rules_accepted_version),
      pending: Boolean(m.rules_pending),
    }));
    return {
      ready: true,
      counts: { pending: pend.count || 0, accepted: acc.count || 0 },
      items,
      nextCursor: items.length === ACCEPT_LIST_PAGE ? from + ACCEPT_LIST_PAGE : null,
    };
  });
}

/** Insert fields for a new membership: pending when the switch is on. */
async function joinFields(db, serverId, fullRow = null) {
  const row = fullRow ? slimServer(fullRow) : await serverRows.get(String(serverId), db || getDb());
  if (!row || !model.rowReady(row) || !row.rules_screening) return {};
  if (!model.publicRules(row).length) return {};
  return { rules_pending: true };
}

module.exports = {
  model,
  isMissingSchema,
  slimServer,
  rulesGate,
  needsRulesAcceptance,
  assertRulesAccepted,
  rulesRequiredError,
  acceptRules,
  saveSettings,
  reacceptCount,
  acceptancePage,
  acceptanceWatchers,
  joinFields,
  invalidateServer,
  ACCEPT_LIST_PAGE,
  __serverRows: serverRows,
};
