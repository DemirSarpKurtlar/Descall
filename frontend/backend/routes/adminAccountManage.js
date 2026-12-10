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
 * Admin and owner accounts are refused (like adminTargetRefused, here even for the owner).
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
const COLS = "id, username, display_name, email, email_confirmed_at, password_hash, google_id, apple_sub, auth_provider, is_admin";

function ownerOnly(req, res, next) {
  return requireSuperAdmin(req, res, next);
}

function fail(res, status, code, message, extra = {}) {
  return res.status(status).json({ ...apiError(message, null, { code }), ...extra });
}

async function loadTarget(req, res) {
  const id = String(req.params.id || "");
  if (!UUID.test(id)) {
    fail(res, 400, "INVALID_USER", "Invalid user.");
    return null;
  }
  if (id === String(req.user?.id)) {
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
  try {
    const row = await loadTarget(req, res);
    if (!row) return;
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
});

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

module.exports = router;
