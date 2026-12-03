"use strict";

/**
 * Ayarlar v4 Hesabım + Güvenlik (draft A), mounted under /auth and /api/auth by routes/auth.js:
 *
 *   GET    /security/overview            everything both tabs need in one call (no secrets)
 *   PUT    /security/alerts              { newDevice?, failedAttempts?, channel? }
 *   POST   /security/trusted-device      { trust: bool }  this device skips the second step 30 days
 *   DELETE /security/trusted-devices     forget every trusted device
 *   POST   /security/link/:provider      google { credential } | apple { identityToken, nonce }
 *                                        + step-up { password } or { code } (e-mail reauth code)
 *   POST   /security/unlink/:provider    step-up; never the last way in (model.canUnlink)
 *   POST   /security/freeze              { password } | { confirmUsername }: sign out everywhere,
 *                                        profile shows as unavailable, the next sign-in wakes it up
 *
 * Every route: requireAuth, a per-account rate limit, validated input, only the caller's own
 * data. Before the migration the overview says ready:false and the writes answer 503 NOT_READY.
 */

const express = require("express");
const bcrypt = require("bcryptjs");
const supabase = require("../db/supabase");
const { requireAuth } = require("../middleware/auth");
const { peek, recordFailure, rejectIfLimited } = require("../lib/rateLimit");
const { apiError } = require("../lib/apiError");
const twoFactor = require("../lib/twoFactorService");
const security = require("../lib/accountSecurity");
const { listSessions, clearAllSessions } = require("../lib/sessions");

const { model, store } = security;
const router = express.Router();

const READ_LIMIT = { windowMs: 60 * 1000, max: 60 };
const WRITE_LIMIT = { windowMs: 15 * 60 * 1000, max: 30 };
const STEP_LIMIT = { windowMs: 15 * 60 * 1000, max: 10 };

function limited(res, key, opts) {
  if (rejectIfLimited(res, [peek(key, opts)])) return true;
  recordFailure(key, opts);
  return false;
}

const USER_COLS = "id, username, email, email_confirmed_at, password_hash, google_id, apple_sub, apple_refresh_token, auth_provider, two_factor_enabled, created_at, is_admin, reauthentication_token, reauthentication_sent_at";

async function loadUser(userId) {
  const { data, error } = await supabase.from("users").select(USER_COLS).eq("id", userId).maybeSingle();
  if (error) throw error;
  return data || null;
}

function authKit() {
  // Lazy: routes/auth.js requires this file while it is still loading.
  return require("./auth");
}

function googleClientId() {
  return process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || "";
}

function notReady(res) {
  return res.status(503).json(apiError("This setting is not available yet. Try again later.", null, { code: "NOT_READY" }));
}

/**
 * Proves it is the account owner before a sign-in method changes: the password when the
 * account has one, else the e-mail code from POST /email/reauth when the address is verified.
 * Sends the answer and returns false when the proof is missing or wrong.
 */
async function stepUp(req, res, user) {
  const { password, code } = req.body || {};
  const key = `acctsec:step:${user.id}`;
  if (rejectIfLimited(res, [peek(key, STEP_LIMIT)])) return false;
  if (user.password_hash) {
    if (typeof password !== "string" || !password) {
      res.status(400).json(apiError("Enter your password to continue.", null, { code: "password_required" }));
      return false;
    }
    const ok = await bcrypt.compare(password, user.password_hash).catch(() => false);
    if (!ok) {
      recordFailure(key, STEP_LIMIT);
      res.status(401).json(apiError("Incorrect password.", null, { code: "wrong_password" }));
      return false;
    }
    return true;
  }
  if (user.email && user.email_confirmed_at) {
    const clean = String(code || "").trim();
    if (!clean) {
      res.status(428).json(apiError("Enter the code we sent to your email.", null, { code: "reauth_required" }));
      return false;
    }
    const kit = authKit().reauthKit;
    const verdict = await kit.judgeCode({
      userId: user.id,
      purpose: "email_reauth",
      code: clean,
      storedHash: user.reauthentication_token,
      sentAtIso: user.reauthentication_sent_at,
    });
    if (!verdict.ok) {
      recordFailure(key, STEP_LIMIT);
      if (verdict.reason === "too_many_attempts") {
        res.status(429).json(await kit.codeLockedBody(user.id, "email_reauth"));
        return false;
      }
      res.status(401).json(apiError("Incorrect code.", null, { code: "wrong_code" }));
      return false;
    }
    await supabase.from("users").update({ reauthentication_token: null, reauthentication_sent_at: null }).eq("id", user.id);
    return true;
  }
  // No password and no verified e-mail: the signed-in session is the only proof there is.
  return true;
}

function currentSession(list, sid) {
  return (list || []).find((s) => s && s.id === sid) || null;
}

router.get("/security/overview", requireAuth, async (req, res) => {
  try {
    if (limited(res, `acctsec:read:${req.user.id}`, READ_LIMIT)) return;
    const [user, totp, row, trusted, sessions] = await Promise.all([
      loadUser(req.user.id),
      twoFactor.loadTotp(req.user.id).catch(() => null),
      store.readRow(req.user.id),
      store.listTrusted(req.user.id),
      listSessions(req.user.id).catch(() => []),
    ]);
    if (!user) return res.status(404).json({ error: "User not found." });
    const current = currentSession(sessions, req.user.sid);
    const currentHash = current?.deviceHash || null;
    const method = twoFactor.methodFor(user, totp);
    res.set("Cache-Control", "no-store");
    return res.json({
      ready: Boolean(row.ready),
      prefs: model.prefsFromRow(row.row),
      account: {
        createdAt: user.created_at || null,
        emailVerifiedAt: user.email_confirmed_at || null,
        hasPassword: Boolean(user.password_hash),
        passwordChangedAt: row.row?.password_changed_at || null,
      },
      twoFactor: {
        method,
        totpAvailable: totp !== null,
        totpEnabled: Boolean(totp?.totp_enabled_at),
        enabledAt: totp?.totp_enabled_at || null,
        recoveryLeft: Array.isArray(totp?.totp_recovery_hashes) ? totp.totp_recovery_hashes.length : 0,
        emailOn: Boolean(user.two_factor_enabled),
        adminRequired: Boolean(user.is_admin) || user.username === "admin",
      },
      providers: {
        google: { linked: Boolean(user.google_id), available: Boolean(googleClientId()) },
        apple: { linked: Boolean(user.apple_sub), available: true },
      },
      trusted: {
        ready: Boolean(trusted.ready),
        currentAvailable: Boolean(currentHash),
        current: Boolean(currentHash && trusted.devices.some((d) => d.device_hash === currentHash)),
        devices: trusted.devices.map((d) => ({
          label: d.label || "Descall",
          createdAt: d.created_at,
          expiresAt: d.expires_at,
          lastUsedAt: d.last_used_at || null,
          current: Boolean(currentHash && d.device_hash === currentHash),
        })),
      },
      sessionPlaces: (sessions || []).map((s) => ({ id: s.id, place: s.place || null })),
    });
  } catch (err) {
    console.error("[accountSecurity] overview:", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.put("/security/alerts", requireAuth, async (req, res) => {
  try {
    if (limited(res, `acctsec:write:${req.user.id}`, WRITE_LIMIT)) return;
    const clean = model.cleanPrefsPatch(req.body);
    if (!clean.ok) return res.status(400).json(apiError("Invalid setting.", null, { code: "INVALID" }));
    const saved = await store.savePrefs(req.user.id, clean.patch);
    if (!saved.ok) {
      if (saved.error === "not_ready") return notReady(res);
      return res.status(500).json({ error: "Could not save. Try again." });
    }
    return res.json({ prefs: saved.prefs });
  } catch (err) {
    console.error("[accountSecurity] alerts:", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/security/trusted-device", requireAuth, async (req, res) => {
  try {
    if (limited(res, `acctsec:write:${req.user.id}`, WRITE_LIMIT)) return;
    const trust = req.body?.trust;
    if (typeof trust !== "boolean") return res.status(400).json(apiError("Invalid setting.", null, { code: "INVALID" }));
    const [user, totp, sessions] = await Promise.all([
      loadUser(req.user.id),
      twoFactor.loadTotp(req.user.id).catch(() => null),
      listSessions(req.user.id).catch(() => []),
    ]);
    if (!user) return res.status(404).json({ error: "User not found." });
    const current = currentSession(sessions, req.user.sid);
    if (!current?.deviceHash) {
      return res.status(400).json(apiError("This device can not be remembered. Sign in again from the app.", null, { code: "NO_DEVICE" }));
    }
    if (trust && !twoFactor.methodFor(user, totp)) {
      return res.status(400).json(apiError("Turn on two-step verification first.", null, { code: "NO_SECOND_FACTOR" }));
    }
    const out = trust
      ? await store.trustDevice(user.id, current.deviceHash, model.deviceLabel(current.userAgent))
      : await store.untrustDevice(user.id, current.deviceHash);
    if (!out.ok) {
      if (out.error === "not_ready") return notReady(res);
      return res.status(500).json({ error: "Could not save. Try again." });
    }
    return res.json({ trusted: trust, expiresAt: out.expiresAt || null });
  } catch (err) {
    console.error("[accountSecurity] trusted-device:", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.delete("/security/trusted-devices", requireAuth, async (req, res) => {
  try {
    if (limited(res, `acctsec:write:${req.user.id}`, WRITE_LIMIT)) return;
    const out = await store.clearTrusted(req.user.id);
    if (!out.ok) {
      if (out.error === "not_ready") return notReady(res);
      return res.status(500).json({ error: "Could not save. Try again." });
    }
    return res.json({ cleared: true });
  } catch (err) {
    console.error("[accountSecurity] clear trusted:", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/** Verifies the provider token and returns the provider's account id (or sends an error). */
async function providerSubject(req, res, provider) {
  if (provider === "google") {
    const clientId = googleClientId();
    if (!clientId) {
      res.status(503).json(apiError("Google sign-in is not set up on this server.", null, { code: "PROVIDER_UNAVAILABLE" }));
      return null;
    }
    const credential = req.body?.credential;
    if (typeof credential !== "string" || !credential || credential.length > 8192) {
      res.status(400).json(apiError("Sign in with Google failed. Try again.", null, { code: "BAD_TOKEN" }));
      return null;
    }
    try {
      const verify = security.__googleVerify || (async (token) => {
        const { OAuth2Client } = require("google-auth-library");
        const ticket = await new OAuth2Client(clientId).verifyIdToken({ idToken: token, audience: clientId });
        return ticket.getPayload();
      });
      const payload = await verify(credential);
      if (!payload?.sub) throw new Error("no sub");
      if (payload.email && payload.email_verified === false) throw new Error("unverified");
      return String(payload.sub);
    } catch {
      res.status(401).json(apiError("Sign in with Google failed. Try again.", null, { code: "BAD_TOKEN" }));
      return null;
    }
  }
  const token = req.body?.identityToken;
  if (typeof token !== "string" || !token || token.length > 8192) {
    res.status(400).json(apiError("Sign in with Apple failed. Try again.", null, { code: "BAD_TOKEN" }));
    return null;
  }
  try {
    const verify = security.__appleVerify || ((t, o) => require("../lib/appleAuth").verifyIdentityToken(t, o));
    const apple = await verify(token, { nonce: typeof req.body?.nonce === "string" && req.body.nonce ? req.body.nonce : undefined });
    if (!apple?.sub) throw new Error("no sub");
    return String(apple.sub);
  } catch {
    res.status(401).json(apiError("Sign in with Apple failed. Try again.", null, { code: "BAD_TOKEN" }));
    return null;
  }
}

router.post("/security/link/:provider", requireAuth, async (req, res) => {
  try {
    const provider = String(req.params.provider || "");
    if (!model.PROVIDERS.includes(provider)) return res.status(404).json({ error: "Not found." });
    if (limited(res, `acctsec:write:${req.user.id}`, WRITE_LIMIT)) return;
    const user = await loadUser(req.user.id);
    if (!user) return res.status(404).json({ error: "User not found." });
    const column = provider === "google" ? "google_id" : "apple_sub";
    if (user[column]) return res.status(409).json(apiError("This sign-in is already linked.", null, { code: "ALREADY_LINKED" }));
    if (!(await stepUp(req, res, user))) return;
    const sub = await providerSubject(req, res, provider);
    if (!sub) return;
    const { data: other } = await supabase.from("users").select("id").eq(column, sub).maybeSingle();
    if (other && other.id !== user.id) {
      return res.status(409).json(apiError("This account is already linked to another Descall account.", null, { code: "PROVIDER_IN_USE" }));
    }
    const { error } = await supabase
      .from("users")
      .update({ [column]: sub, auth_provider: model.providerAfter(user.auth_provider, provider, true) })
      .eq("id", user.id);
    if (error) {
      if (String(error.code) === "23505") return res.status(409).json(apiError("This account is already linked to another Descall account.", null, { code: "PROVIDER_IN_USE" }));
      return res.status(500).json({ error: "Could not save. Try again." });
    }
    void security.onProviderChange({ req, user, provider, linked: true });
    return res.json({ linked: true, provider });
  } catch (err) {
    console.error("[accountSecurity] link:", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/security/unlink/:provider", requireAuth, async (req, res) => {
  try {
    const provider = String(req.params.provider || "");
    if (!model.PROVIDERS.includes(provider)) return res.status(404).json({ error: "Not found." });
    if (limited(res, `acctsec:write:${req.user.id}`, WRITE_LIMIT)) return;
    const user = await loadUser(req.user.id);
    if (!user) return res.status(404).json({ error: "User not found." });
    const verdict = model.canUnlink(provider, {
      hasPassword: Boolean(user.password_hash),
      googleLinked: Boolean(user.google_id),
      appleLinked: Boolean(user.apple_sub),
    });
    if (!verdict.ok) {
      if (verdict.reason === "last_method") {
        return res.status(409).json(apiError("Keep at least one way to sign in. Set a password or link another account first.", null, { code: "LAST_METHOD" }));
      }
      return res.status(409).json(apiError("This sign-in is not linked.", null, { code: "NOT_LINKED" }));
    }
    if (!(await stepUp(req, res, user))) return;
    const patch = { auth_provider: model.providerAfter(user.auth_provider, provider, false) };
    if (provider === "google") patch.google_id = null;
    else {
      patch.apple_sub = null;
      if (user.apple_refresh_token) {
        try {
          await require("../lib/appleAuth").revokeRefreshToken(user.apple_refresh_token);
        } catch {
          /* the grant is dropped below either way */
        }
        patch.apple_refresh_token = null;
      }
    }
    const { error } = await supabase.from("users").update(patch).eq("id", user.id);
    if (error) return res.status(500).json({ error: "Could not save. Try again." });
    void security.onProviderChange({ req, user, provider, linked: false });
    return res.json({ linked: false, provider });
  } catch (err) {
    console.error("[accountSecurity] unlink:", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/security/freeze", requireAuth, async (req, res) => {
  try {
    const key = `acctsec:freeze:${req.user.id}`;
    if (rejectIfLimited(res, [peek(key, STEP_LIMIT)])) return;
    const user = await loadUser(req.user.id);
    if (!user) return res.status(404).json({ error: "User not found." });
    const { password, confirmUsername } = req.body || {};
    if (user.password_hash) {
      if (typeof password !== "string" || !password) {
        return res.status(400).json(apiError("Enter your password to continue.", null, { code: "password_required" }));
      }
      const ok = await bcrypt.compare(password, user.password_hash).catch(() => false);
      if (!ok) {
        recordFailure(key, STEP_LIMIT);
        return res.status(401).json(apiError("Incorrect password.", null, { code: "wrong_password" }));
      }
    } else if (String(confirmUsername || "").trim().toLowerCase() !== String(user.username).toLowerCase()) {
      recordFailure(key, STEP_LIMIT);
      return res.status(400).json(apiError("Type your username to confirm.", null, { code: "confirm_username" }));
    }
    const frozen = await security.freeze(user.id);
    if (!frozen.ok) {
      if (frozen.error === "not_ready") return notReady(res);
      return res.status(500).json({ error: "Could not save. Try again." });
    }
    security.noteFrozen(user.id, true);
    // Signed out everywhere, this session too; sockets close at once.
    const removed = await clearAllSessions(user.id);
    const ids = new Set([...(removed || []), req.user.sid].filter(Boolean));
    authKit().passkeyKit.revokeSessionIds(req, user.id, [...ids]);
    void security.onFrozen({ req, user });
    return res.json({ frozen: true });
  } catch (err) {
    console.error("[accountSecurity] freeze:", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

module.exports = router;
