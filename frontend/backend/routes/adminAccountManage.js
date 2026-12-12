"use strict";

/**
 * Hesabı yönet (Dec 2026, owner request): the OWNER account (userIsSuperAdmin, username
 * "admin") fixes the sign-in details of a person who cannot get in. Other admins get 403.
 * Mounted inside routes/admin.js, so every request already passed requireAuth, requireAdmin,
 * the admin rate limit, the admin second factor, and every write the step-up
 * (middleware/adminSecondFactor.js requireStepUp, X-Admin-Step-Up).
 *
 *   GET   /admin/people/:id/account                 -> the account's sign-in details
 *   PATCH /admin/people/:id/account                 { username?, displayName?, email?, emailVerified? }
 *   POST  /admin/people/:id/account/temp-password   -> { password, expiresAt } (shown once)
 *
 * Hesap yönetimi tab (Dec 2026, owner pick draft A, docs/design/account-manage): the same
 * owner-only tools as its own admin section ("accounts", owner only), where the owner's own
 * account and other admins are allowed too:
 *
 *   GET   /admin/accounts?q=&filter=all|noEmail|unverified|temp|admins   -> list + counts
 *   GET   /admin/accounts/:id                       -> details + sessions, 2FA, history
 *   PATCH /admin/accounts/:id                       { username?, displayName?, email?, emailVerified? }
 *   POST  /admin/accounts/:id/temp-password         { password? } own choice or random
 *   POST  /admin/accounts/:id/sessions/revoke-all   (own account: every other session)
 *   POST  /admin/accounts/:id/two-factor/reset
 *   POST  /admin/accounts/me/password               { current, next, closeOthers }
 *
 * The owner's username ("admin") never changes here, and the owner gets no temporary
 * password (own password = current password + new one).
 *
 * The older /people/:id/account routes refuse admin and owner accounts (like adminTargetRefused, here even for the owner).
 * Existing sessions stay signed in (owner's choice). The person gets an in-app notice; no
 * e-mail is sent. Every change goes to the append-only admin audit (state.appendAudit),
 * never with the password.
 */

const express = require("express");
const bcrypt = require("bcryptjs");
const supabase = require("../db/supabase");
const state = require("../runtime/sharedState");
const banExperience = require("../lib/banExperience");
const forced = require("../lib/forcedPasswordChange");
const plan = require("../lib/adminAccountManage");
const { requireSuperAdmin } = require("../middleware/requireAdmin");
const { escapeLike } = require("../lib/usernamePolicy");
const { apiError } = require("../lib/apiError");

const router = express.Router();
const BCRYPT_ROUNDS = 12;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLS = "id, username, display_name, avatar_url, email, email_confirmed_at, password_hash, google_id, apple_sub, auth_provider, is_admin, is_super_admin";

function ownerOnly(req, res, next) {
  return requireSuperAdmin(req, res, next);
}

function fail(res, status, code, message, extra = {}) {
  return res.status(status).json({ ...apiError(message, null, { code }), ...extra });
}

async function loadTarget(req, res, { staff = false } = {}) {
  const id = String(req.params.id || "");
  if (!UUID.test(id)) {
    fail(res, 400, "INVALID_USER", "Invalid user.");
    return null;
  }
  if (!staff && id === String(req.user?.id)) {
    fail(res, 400, "SELF", "Use your own settings for your account.");
    return null;
  }
  const { data, error } = await supabase.from("users").select(COLS).eq("id", id).maybeSingle();
  if (error) {
    fail(res, 500, "DB_ERROR", "Could not load the account.");
    return null;
  }
  if (!data) {
    fail(res, 404, "NOT_FOUND", "User not found.");
    return null;
  }
  if (staff) return data;
  // Admins and the owner are never changed from here, by anyone.
  if (Boolean(data.is_admin) || data.username === "admin" || (await banExperience.targetProtected(id, { ownerMay: false }))) {
    res.status(403).json({ ...banExperience.ADMIN_TARGET_PROTECTED });
    return null;
  }
  return data;
}

function view(row, flag) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || null,
    avatarUrl: row.avatar_url || null,
    email: row.email || null,
    emailVerified: Boolean(row.email && row.email_confirmed_at),
    hasPassword: Boolean(row.password_hash),
    google: Boolean(row.google_id),
    apple: Boolean(row.apple_sub),
    tempPassword: { ready: Boolean(flag?.ready), active: Boolean(flag?.required && !flag?.expired), expired: Boolean(flag?.required && flag?.expired), expiresAt: flag?.expiresAt || null },
  };
}

function audit(req, action, target, meta) {
  return state.appendAudit(req.user.id, req.user.username, action, target, meta);
}

/** In-app notice for the person (lib/accountSecurity uses the same channel). */
function tell(req, userId, kind, vars = {}) {
  const io = req.app.get("io");
  if (!io) return;
  try {
    const { pushNotification } = require("../socket/handlers");
    const cap = kind.charAt(0).toUpperCase() + kind.slice(1);
    pushNotification(io, String(userId), {
      type: "security_alert",
      titleKey: `bot.notify.securityAdmin${cap}Title`,
      bodyKey: `bot.notify.securityAdmin${cap}Body`,
      vars,
      meta: { kind: `admin_${kind}` },
    });
  } catch (err) {
    console.warn("[admin-account] notice failed:", err?.message || err);
  }
}

router.get("/people/:id/account", ownerOnly, async (req, res) => {
  try {
    const row = await loadTarget(req, res);
    if (!row) return;
    const flag = await forced.readFlag(row.id);
    res.set("Cache-Control", "no-store");
    res.json({ account: view(row, flag) });
  } catch (err) {
    console.error("[admin-account] read:", err?.message || err);
    fail(res, 500, "SERVER_ERROR", "Could not load the account.");
  }
});

router.patch("/people/:id/account", ownerOnly, async (req, res) => {
  const row = await loadTarget(req, res).catch(() => null);
  if (!row) return res.headersSent ? undefined : fail(res, 500, "SERVER_ERROR", "Could not save the changes.");
  return patchAccount(req, res, row);
});

async function patchAccount(req, res, row) {
  try {
    const out = plan.planChanges(req.body || {}, row);
    if (!out.ok) return fail(res, 400, out.code, out.message, { field: out.field });
    const c = out.changes;
    if (!Object.keys(c).length) return fail(res, 400, "NO_CHANGES", "Nothing to change.");

    if (c.username && c.username.toLowerCase() !== String(row.username || "").toLowerCase()) {
      const { data: taken, error } = await supabase.from("users").select("id").ilike("username", escapeLike(c.username)).neq("id", row.id).limit(1);
      if (error) return fail(res, 500, "DB_ERROR", "Could not check the username.");
      if (taken && taken.length) return fail(res, 409, "username_taken", "Username is already taken.", { field: "username" });
    }
    if (c.email && c.email !== plan.cleanEmail(row.email)) {
      const { data: taken, error } = await supabase.from("users").select("id").ilike("email", escapeLike(c.email)).neq("id", row.id).limit(1);
      if (error) return fail(res, 500, "DB_ERROR", "Could not check the email.");
      if (taken && taken.length) return fail(res, 409, "email_taken", "This email is already used by another account.", { field: "email" });
    }

    const prev = { username: row.username, email: row.email || null };
    const update = { updated_at: new Date().toISOString() };
    if (c.username !== undefined) update.username = c.username;
    if (c.displayName !== undefined) update.display_name = c.displayName;
    if (c.email !== undefined) {
      update.email = c.email;
      update.email_confirmed_at = c.emailVerified ? new Date().toISOString() : null;
    }
    const { data: updated, error: updateError } = await supabase.from("users").update(update).eq("id", row.id).select().single();
    if (updateError || !updated) {
      if (updateError?.code === "23505") {
        const field = /email/i.test(String(updateError.message || "")) ? "email" : "username";
        return fail(res, 409, `${field}_taken`, field === "email" ? "This email is already used by another account." : "Username is already taken.", { field });
      }
      console.error("[admin-account] update:", updateError?.message || updateError);
      return fail(res, 500, "DB_ERROR", "Could not save the changes.");
    }
    if (c.email !== undefined) {
      // A pending self-service e-mail change no longer applies (column may not exist yet).
      await supabase.from("users").update({ pending_email: null }).eq("id", row.id).then(() => {}, () => {});
    }

    try {
      const { cacheUserProfile, broadcastUserProfileUpdate } = require("../lib/userProfile");
      cacheUserProfile(updated);
      const io = req.app.get("io");
      if (io) await broadcastUserProfileUpdate(io, row.id).catch(() => {});
    } catch {
      /* the next profile load picks it up */
    }

    const fields = [];
    if (c.username !== undefined) {
      fields.push("username");
      tell(req, row.id, "username", { username: c.username });
    }
    if (c.displayName !== undefined) {
      fields.push("displayName");
      tell(req, row.id, "displayName", { name: c.displayName || c.username || prev.username });
    }
    if (c.email !== undefined) {
      fields.push("email");
      tell(req, row.id, "email", { email: c.email });
    }
    audit(req, "admin_account_update", row.id, {
      fields,
      ...(c.username !== undefined ? { fromUsername: prev.username, toUsername: c.username } : {}),
      ...(c.displayName !== undefined ? { toDisplayName: c.displayName } : {}),
      ...(c.email !== undefined ? { emailChanged: true, emailVerified: Boolean(c.emailVerified), hadEmail: Boolean(prev.email) } : {}),
    });

    const flag = await forced.readFlag(row.id);
    res.json({ ok: true, fields, account: view(updated, flag) });
  } catch (err) {
    console.error("[admin-account] patch:", err?.message || err);
    fail(res, 500, "SERVER_ERROR", "Could not save the changes.");
  }
}

router.post("/people/:id/account/temp-password", ownerOnly, async (req, res) => {
  try {
    const row = await loadTarget(req, res);
    if (!row) return;
    const password = forced.generateTempPassword();
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const set = await forced.setTemporary(row.id, hash);
    if (!set.ok) {
      if (set.code === "NOT_READY") {
        return fail(res, 503, "NOT_READY", "Apply supabase/migrations/20261210a_admin_temp_password.sql first.");
      }
      return fail(res, 500, "DB_ERROR", "Could not set the temporary password.");
    }
    tell(req, row.id, "password");
    audit(req, "admin_account_temp_password", row.id, { username: row.username, expiresAt: set.expiresAt, firstLocalSignIn: !row.password_hash });
    res.set("Cache-Control", "no-store");
    res.json({ ok: true, password, expiresAt: set.expiresAt, username: row.username });
  } catch (err) {
    console.error("[admin-account] temp password:", err?.message || err);
    fail(res, 500, "SERVER_ERROR", "Could not set the temporary password.");
  }
});

/* ---------- Hesap yönetimi tab (/admin/accounts, owner pick draft A) ---------- */

const { passwordLengthError } = require("../lib/passwordPolicy");
const { listSessions, clearAllSessions, removeOtherSessions } = require("../lib/sessions");
const twoFactor = require("../lib/twoFactorService");

const LIST_COLS = "id, username, display_name, avatar_url, email, email_confirmed_at, password_hash, google_id, apple_sub, is_admin, is_super_admin";
const FILTERS = Object.freeze(["all", "noEmail", "unverified", "temp", "admins"]);
const LIST_LIMIT = 40;
const HISTORY_LIMIT = 12;

function isOwnerRow(row) {
  return Boolean(row && (row.username === "admin" || row.is_super_admin));
}

/** Search text -> a safe ilike pattern, or "" for none. */
function searchPattern(raw) {
  // Commas, brackets and quotes would end the PostgREST or() expression early.
  const q = String(raw || "").trim().replace(/^@/, "").replace(/[,()"'\\]/g, " ").trim().slice(0, 64);
  return q ? `%${escapeLike(q)}%` : "";
}

function applyFilter(query, filter) {
  switch (filter) {
    case "noEmail":
      return query.or("email.is.null,email.eq.");
    case "unverified":
      return query.not("email", "is", null).neq("email", "").is("email_confirmed_at", null);
    case "temp":
      return query.eq("must_change_password", true);
    case "admins":
      return query.or("is_admin.eq.true,is_super_admin.eq.true,username.eq.admin");
    default:
      return query;
  }
}

function listItem(row, me, tempIds) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || null,
    avatarUrl: row.avatar_url || null,
    hasEmail: Boolean(row.email),
    emailVerified: Boolean(row.email && row.email_confirmed_at),
    hasPassword: Boolean(row.password_hash),
    google: Boolean(row.google_id),
    apple: Boolean(row.apple_sub),
    isAdmin: Boolean(row.is_admin),
    isOwner: isOwnerRow(row),
    isSelf: String(row.id) === String(me),
    tempPending: tempIds.has(String(row.id)),
  };
}

async function countFor(filter) {
  try {
    const { count, error } = await applyFilter(supabase.from("users").select("id", { count: "exact", head: true }), filter).is("deleted_at", null);
    if (error) return null;
    return typeof count === "number" ? count : null;
  } catch {
    return null;
  }
}

async function tempIdsAmong(ids) {
  if (!ids.length) return new Set();
  try {
    const { data, error } = await supabase.from("users").select("id").in("id", ids).eq("must_change_password", true);
    if (error) return new Set();
    return new Set((data || []).map((r) => String(r.id)));
  } catch {
    return new Set();
  }
}

router.get("/accounts", ownerOnly, async (req, res) => {
  try {
    const filter = FILTERS.includes(String(req.query.filter)) ? String(req.query.filter) : "all";
    const pattern = searchPattern(req.query.q);
    const raw = String(req.query.q || "").trim();
    let query = supabase.from("users").select(LIST_COLS).is("deleted_at", null);
    query = applyFilter(query, filter);
    if (UUID.test(raw)) query = query.eq("id", raw);
    else if (pattern) query = query.or(`username.ilike.${pattern},display_name.ilike.${pattern},email.ilike.${pattern}`);
    // The owner and admins first when there is no search, then the newest accounts.
    const { data, error } = await query.order("is_admin", { ascending: false }).order("created_at", { ascending: false }).limit(LIST_LIMIT);
    if (error) return fail(res, 500, "DB_ERROR", "Could not load the accounts.");
    const rows = data || [];
    const temp = await tempIdsAmong(rows.map((r) => r.id));
    const items = rows.map((r) => listItem(r, req.user.id, temp));
    // The owner's own account is always reachable from the empty list.
    items.sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || Number(b.isOwner) - Number(a.isOwner) || Number(b.isAdmin) - Number(a.isAdmin));
    const [noEmail, unverified, tempCount, admins] = await Promise.all(["noEmail", "unverified", "temp", "admins"].map(countFor));
    res.set("Cache-Control", "no-store");
    res.json({ items, filter, counts: { noEmail, unverified, temp: tempCount, admins } });
  } catch (err) {
    console.error("[admin-account] list:", err?.message || err);
    fail(res, 500, "SERVER_ERROR", "Could not load the accounts.");
  }
});

async function loadStaffTarget(req, res) {
  return loadTarget(req, res, { staff: true });
}

async function history(id) {
  try {
    const { data, error } = await supabase
      .from("admin_audit")
      .select("id, at, actor_username, action, meta")
      .eq("target", id)
      .like("action", "admin_account%")
      .order("at", { ascending: false })
      .limit(HISTORY_LIMIT);
    if (error) return [];
    return (data || []).map((r) => {
      const m = r.meta && typeof r.meta === "object" ? r.meta : {};
      return {
        id: r.id,
        at: r.at,
        actor: r.actor_username || null,
        action: r.action,
        fields: Array.isArray(m.fields) ? m.fields : [],
        fromUsername: m.fromUsername || null,
        toUsername: m.toUsername || null,
        chosen: Boolean(m.chosen),
        sessions: typeof m.sessions === "number" ? m.sessions : null,
      };
    });
  } catch {
    return [];
  }
}

async function detail(row, me) {
  const [flag, sessions, extra, events] = await Promise.all([
    forced.readFlag(row.id),
    listSessions(row.id).catch(() => []),
    (async () => {
      try {
        const r = await supabase.from("users").select("created_at, last_seen, totp_enabled_at, two_factor_enabled").eq("id", row.id).maybeSingle();
        return (r && r.data) || {};
      } catch {
        return {};
      }
    })(),
    history(row.id),
  ]);
  return {
    ...view(row, flag),
    isAdmin: Boolean(row.is_admin),
    isOwner: isOwnerRow(row),
    isSelf: String(row.id) === String(me),
    createdAt: extra.created_at || null,
    lastSeen: extra.last_seen || null,
    sessions: Array.isArray(sessions) ? sessions.length : 0,
    totp: Boolean(extra.totp_enabled_at),
    emailTwoFactor: Boolean(extra.two_factor_enabled) && !extra.totp_enabled_at,
    history: events,
  };
}

router.get("/accounts/:id", ownerOnly, async (req, res) => {
  try {
    const row = await loadStaffTarget(req, res);
    if (!row) return;
    res.set("Cache-Control", "no-store");
    res.json({ account: await detail(row, req.user.id) });
  } catch (err) {
    console.error("[admin-account] detail:", err?.message || err);
    fail(res, 500, "SERVER_ERROR", "Could not load the account.");
  }
});

router.patch("/accounts/:id", ownerOnly, async (req, res, next) => {
  const row = await loadStaffTarget(req, res).catch(() => null);
  if (!row) return res.headersSent ? undefined : fail(res, 500, "SERVER_ERROR", "Could not load the account.");
  // The owner account is "admin" by name: that name never changes.
  if (isOwnerRow(row) && req.body && req.body.username !== undefined && String(req.body.username).trim() !== row.username) {
    return fail(res, 400, "owner_username_fixed", "The owner's username can't change.", { field: "username" });
  }
  req.accountRow = row;
  return next();
}, (req, res) => patchAccount(req, res, req.accountRow));

router.post("/accounts/me/password", ownerOnly, async (req, res) => {
  try {
    if (req.apiToken) return fail(res, 403, "NOT_ALLOWED", "Sign in to change your password.");
    const current = typeof req.body?.current === "string" ? req.body.current : "";
    const next = typeof req.body?.next === "string" ? req.body.next : "";
    const lenErr = passwordLengthError(next);
    if (lenErr) return fail(res, 400, "password_length", lenErr, { field: "next" });
    const { data: row, error } = await supabase.from("users").select("id, username, password_hash").eq("id", req.user.id).maybeSingle();
    if (error || !row) return fail(res, 500, "DB_ERROR", "Could not load the account.");
    if (row.password_hash) {
      const ok = current ? await bcrypt.compare(current, row.password_hash) : false;
      if (!ok) return fail(res, 400, "wrong_password", "The current password is wrong.", { field: "current" });
      if (await bcrypt.compare(next, row.password_hash)) return fail(res, 400, "same_password", "Pick a password you don't use now.", { field: "next" });
    }
    const hash = await bcrypt.hash(next, BCRYPT_ROUNDS);
    const { error: upErr } = await supabase.from("users").update({ password_hash: hash, updated_at: new Date().toISOString() }).eq("id", row.id);
    if (upErr) return fail(res, 500, "DB_ERROR", "Could not save the password.");
    await forced.clear(row.id).catch(() => {});
    try { await require("../lib/accountSecurity/store").notePasswordChanged(row.id); } catch { /* optional */ }
    let closed = 0;
    if (req.body?.closeOthers && req.user.sid) {
      const out = await removeOtherSessions(row.id, req.user.sid).catch(() => ({ removed: [] }));
      closed = out.removed.length;
      for (const sid of out.removed) dropSockets(req, row.id, sid);
    }
    audit(req, "admin_account_own_password", row.id, { sessions: closed });
    res.json({ ok: true, closedSessions: closed });
  } catch (err) {
    console.error("[admin-account] own password:", err?.message || err);
    fail(res, 500, "SERVER_ERROR", "Could not save the password.");
  }
});

router.post("/accounts/:id/temp-password", ownerOnly, async (req, res) => {
  try {
    const row = await loadStaffTarget(req, res);
    if (!row) return;
    if (String(row.id) === String(req.user.id) || isOwnerRow(row)) {
      return fail(res, 400, "SELF", "Change your own password with your current password.");
    }
    const chosen = typeof req.body?.password === "string" && req.body.password.length > 0;
    const password = chosen ? req.body.password : forced.generateTempPassword();
    if (chosen) {
      const lenErr = passwordLengthError(password);
      if (lenErr) return fail(res, 400, "password_length", lenErr, { field: "password" });
      if (/^\s|\s$/.test(password)) return fail(res, 400, "password_spaces", "The password can't start or end with a space.", { field: "password" });
    }
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const set = await forced.setTemporary(row.id, hash);
    if (!set.ok) {
      if (set.code === "NOT_READY") return fail(res, 503, "NOT_READY", "Apply supabase/migrations/20261210a_admin_temp_password.sql first.");
      return fail(res, 500, "DB_ERROR", "Could not set the temporary password.");
    }
    tell(req, row.id, "password");
    audit(req, "admin_account_temp_password", row.id, { username: row.username, expiresAt: set.expiresAt, firstLocalSignIn: !row.password_hash, chosen, targetAdmin: Boolean(row.is_admin) });
    res.set("Cache-Control", "no-store");
    res.json({ ok: true, password, chosen, expiresAt: set.expiresAt, username: row.username });
  } catch (err) {
    console.error("[admin-account] temp password:", err?.message || err);
    fail(res, 500, "SERVER_ERROR", "Could not set the temporary password.");
  }
});

function dropSockets(req, userId, sessionId) {
  try {
    const io = req.app.get("io");
    if (!io) return;
    for (const [, sock] of io.sockets.sockets) {
      if (sock.user?.id === userId && (sessionId == null || sock.user?.sid === sessionId)) {
        sock.emit("session:revoked", { sessionId: sock.user?.sid || null });
        sock.disconnect(true);
      }
    }
  } catch (err) {
    console.warn("[admin-account] socket drop failed:", err?.message || err);
  }
}

router.post("/accounts/:id/sessions/revoke-all", ownerOnly, async (req, res) => {
  try {
    const row = await loadStaffTarget(req, res);
    if (!row) return;
    const self = String(row.id) === String(req.user.id);
    let removed = [];
    if (self) {
      // Your own account: every other device; this one stays signed in.
      removed = req.user.sid ? (await removeOtherSessions(row.id, req.user.sid)).removed : [];
      for (const sid of removed) dropSockets(req, row.id, sid);
    } else {
      removed = await clearAllSessions(row.id);
      dropSockets(req, row.id, null);
      tell(req, row.id, "sessions");
    }
    audit(req, "admin_account_sessions_revoke", row.id, { username: row.username, sessions: removed.length, self });
    res.json({ ok: true, removed: removed.length });
  } catch (err) {
    console.error("[admin-account] revoke:", err?.message || err);
    fail(res, 500, "SERVER_ERROR", "Could not close the sessions.");
  }
});

router.post("/accounts/:id/two-factor/reset", ownerOnly, async (req, res) => {
  try {
    const row = await loadStaffTarget(req, res);
    if (!row) return;
    await twoFactor.disableTotp(row.id);
    if (String(row.id) !== String(req.user.id)) tell(req, row.id, "twoFactor");
    audit(req, "admin_account_2fa_reset", row.id, { username: row.username });
    res.json({ ok: true });
  } catch (err) {
    console.error("[admin-account] 2fa reset:", err?.message || err);
    fail(res, 500, "SERVER_ERROR", "Could not reset two-step verification.");
  }
});

router.__test = { searchPattern, isOwnerRow, FILTERS };
module.exports = router;
