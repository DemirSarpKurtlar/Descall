"use strict";

/**
 * Yönetici güvenliği (3.2.0, owner request; passkeys Dec 2026):
 *  - requireAdmin2fa: every admin must have a second factor: the authenticator app on, or
 *    at least one registered (not suspended) passkey. With neither: 403 ADMIN_2FA_REQUIRED
 *    and the panel shows the setup screen (passkey or authenticator).
 *  - requireStepUp: every change (POST/PUT/PATCH/DELETE) needs a step-up token
 *    from a code entered in the last 15 minutes on this session
 *    (X-Admin-Step-Up header); otherwise 403 STEP_UP_REQUIRED and the panel asks
 *    for a code, then retries.
 *  - POST /step-up { code } (authenticator or recovery code) or { passkey: <assertion> }
 *    (answer to POST /step-up/passkey/options: this account's passkeys only, user
 *    verification required, challenge single use, 5 minutes, bound to the account, the
 *    session and the "admin_step_up" scope) issues that token.
 *  - GET /step-up/methods -> { totp, passkey }: which ways this admin can answer.
 *  - Admin Token (dsk_admin_…, lib/adminTokens): owner decision, a token acts directly,
 *    so both checks count as passed for a request authenticated with one.
 * Until supabase/migrations/20261031_totp_two_factor.sql is applied the TOTP
 * columns are missing and both checks stand down (one warning), so applying the
 * migration is what switches enforcement on.
 */

const { verifyToken, signStepUpToken } = require("../config/jwt");
const twoFactor = require("../lib/twoFactorService");
const { recordFailure, peek, rejectIfLimited } = require("../lib/rateLimit");
const { apiError } = require("../lib/apiError");
const { createCachedLoader } = require("../lib/dbLoad/cachedLoader");

const STEP_UP_HEADER = "x-admin-step-up";
const STEP_UP_LIMIT = { windowMs: 15 * 60 * 1000, max: 10 };
// The step-up call itself and a few panel areas that change nothing on the platform.
// Path suffixes are never an exemption (security audit 29 Nov 2026): "/search" and
// "/preview" used to pass every method, so DELETE /profanity/search (deleting the word
// "search") or DELETE /errors/search skipped the code. Reads (GET) never need the code;
// the few reads the panel sends as POST are listed one by one in READ_ONLY_POSTS below.
// Admin agent (phase 1): sending a chat message and deleting one's own conversation
// change nothing on the platform. Tool calls inside the chat still go through the admin
// routes, so a DM read still needs the step-up token.
// Admin agent (phase 2): ticking plan rows, the dry run, an admin edit (a new plan version),
// discarding a proposal and saved prompts change nothing on the platform either. Approving,
// pausing, cancelling, undoing and scheduled tasks still need the code (approval a fresh one).
const STEP_UP_EXEMPT = [
  /^\/step-up\/?$/, /^\/step-up\/renew\/?$/, /^\/step-up\/methods\/?$/, /^\/step-up\/passkey\/options\/?$/, /^\/agent\/chat\/?$/, /^\/agent\/threads\/[^/]+\/?$/,
  /^\/agent\/plans\/[^/]+\/(selection|dry-run|edit|discard)\/?$/, /^\/agent\/prompts(\/[^/]+(\/use)?)?\/?$/,
  // İşlem kaydı: saving / deleting one's own saved view changes nothing on the platform.
  /^\/audit\/views(\/[^/]+)?\/?$/,
  // Apple Watch games: syncing one's own best scores changes nothing on the platform.
  /^\/watch-games\/scores\/?$/,
  // Performans: saved views, hiding an alert banner and opening its Hata Kayıtları entry.
  /^\/perf\/(views(\/[^/]+)?|alerts\/[^/]+\/(hide|unhide|error-log))\/?$/,
  // Yönetici bildirimleri: one's own inbox read marks, own preferences, a test to oneself.
  /^\/notify\/(inbox\/read|prefs|test)\/?$/,
];
/**
 * Live previews the panel computes with POST (the body is too big or structured for a
 * query string). Each one only reads and answers an estimate; method and full path must
 * both match. Translation previews (they call the model and write the audit log) are not
 * here: they ask for the code like any other write.
 */
const READ_ONLY_POSTS = [
  /^\/announcements\/audience\/preview\/?$/,
  /^\/announcements\/templates\/fill\/preview\/?$/,
  /^\/popup\/audience\/preview\/?$/,
  /^\/perf\/rules\/preview\/?$/,
];

/** True when this request may skip the step-up code (exact method + path rules only). */
function stepUpExempt(method, path) {
  const m = String(method || "GET").toUpperCase();
  const p = String(path || "");
  if (["GET", "HEAD", "OPTIONS"].includes(m)) return true;
  if (m === "POST" && READ_ONLY_POSTS.some((re) => re.test(p))) return true;
  return STEP_UP_EXEMPT.some((re) => re.test(p));
}
let warned = false;

async function totpEnabled(userId) {
  try {
    const row = await twoFactor.loadTotp(userId);
    if (row === null) {
      if (!warned) {
        warned = true;
        console.warn("[admin-2fa] TOTP columns missing; apply supabase/migrations/20261031_totp_two_factor.sql to enforce admin 2FA");
      }
      return null; // unknown: migration not applied
    }
    return Boolean(row.totp_enabled_at && row.totp_secret_enc);
  } catch {
    // A failed lookup is not "migration missing": never wave writes through on a DB error
    // (polish admin-b-05).
    return "error";
  }
}

/** Scope of the passkey challenges issued for the admin step-up (lib/passkeys/service.js). */
const PASSKEY_SCOPE = "admin_step_up";
const PASSKEY_OPTIONS_LIMIT = { windowMs: 15 * 60 * 1000, max: 30 };

/** The passkey service of routes/passkeys.js (same store, config and WebAuthn library). */
const passkeyDeps = {
  deps: () => require("../routes/passkeys")._deps(),
};

/**
 * true when the account has at least one passkey that is not suspended, false when it has
 * none (or passkeys are off / their tables are not migrated: then only the authenticator
 * counts), "error" when the lookup failed. Only "true" is cached (30 s): a passkey added
 * from the setup screen counts at once, a removed one stops counting within 30 s (its
 * step-up fails anyway).
 */
async function loadPasskeyState(userId) {
  try {
    const d = passkeyDeps.deps();
    if (!d?.config?.enabled) return false;
    if (!(await d.store.available())) return false;
    const rows = await d.store.listByUser(userId);
    return (Array.isArray(rows) ? rows : []).some((r) => r && !r.suspended_at);
  } catch (err) {
    if (err?.code === "PASSKEYS_UNAVAILABLE") return false;
    return "error";
  }
}
const passkeyCache = createCachedLoader({ name: "adminPasskeyState", ttlMs: 30_000, max: 2_000, load: (id) => loadPasskeyState(id), cacheIf: (v) => v === true });

function passkeyState(userId) {
  if (!userId) return Promise.resolve(false);
  return passkeyCache.get(userId);
}

async function requireAdmin2fa(req, res, next) {
  // Admin Token (owner decision): a token counts as an owner who already passed 2FA and
  // step-up; creating one needed the owner's code. requireStepUp lets it through below.
  if (req.apiToken) {
    req.adminTotpKnown = true;
    req.adminTotpCheckFailed = false;
    return next();
  }
  const on = await totpEnabled(req.user?.id);
  if (on === false) {
    // No authenticator: a registered passkey is the second factor instead (owner, Dec 2026).
    const pk = await passkeyState(req.user?.id);
    if (pk === true) {
      req.adminTotpKnown = true;
      req.adminTotpCheckFailed = false;
      req.adminSecondFactor = "passkey";
      return next();
    }
    if (pk === "error") {
      // Unknown, not "none": reads go on, writes answer 503 (never waved through).
      req.adminTotpKnown = false;
      req.adminTotpCheckFailed = true;
      return next();
    }
    return res.status(403).json({
      error: "The Admin Panel needs a passkey or an authenticator app. Add one in Settings > Security.",
      code: "ADMIN_2FA_REQUIRED",
      methods: ["passkey", "totp"],
    });
  }
  req.adminTotpKnown = on === true;
  req.adminTotpCheckFailed = on === "error";
  if (on === true) req.adminSecondFactor = "totp";
  return next();
}

function stepUpValid(req) {
  if (req.apiToken) return true;
  return stepUpClaims(req) !== null;
}

function requireStepUp(req, res, next) {
  if (stepUpExempt(req.method, req.path)) return next();
  return requireStepUpAlways(req, res, next);
}

/** The step-up check for one route whatever its method (a GET that hands out private data). */
function requireStepUpAlways(req, res, next) {
  if (req.apiToken) return next();
  if (req.adminTotpCheckFailed) {
    return res.status(503).json(apiError("Could not check your verification code status. Try again.", null, { code: "ADMIN_2FA_CHECK_FAILED" }));
  }
  if (!req.adminTotpKnown) return next(); // migration not applied yet
  if (stepUpValid(req)) return next();
  return res.status(403).json({ error: "This action needs a verification code.", code: "STEP_UP_REQUIRED" });
}

/** Güvenlik Merkezi live feed: "Yönetici adım doğrulaması" (never breaks the call). */
function noteStepUp(req, ok, how) {
  try {
    require("../lib/securityEvents").note("admin_step_up", { req, userId: req.user?.id, username: req.user?.username, reason: ok ? "ok" : "fail", detail: { ok, how: how ? String(how).slice(0, 20) : null } });
  } catch {
    /* feed optional */
  }
  try {
    require("../lib/adminNotify").noteStepUp(req.user?.id, ok);
  } catch {
    /* notifications optional */
  }
}

/**
 * Desktop admin window (owner, Dec 2026: "Tauri'de yönetici penceresi kapanana kadar bir daha
 * kod istemesin"). The window asks for its token with { window: "admin" }; such a token can be
 * renewed with POST /step-up/renew while it is still valid, so the window keeps it alive in
 * memory and the code is asked again only after the window closed (the token is never stored)
 * or it sat unrenewed past its 15 minutes. One code keeps a window going for at most
 * WINDOW_CHAIN_MAX_SEC; other clients keep the plain 15-minute token.
 */
const WINDOW_CHAIN_MAX_SEC = 12 * 60 * 60;
const STEP_UP_RENEW_LIMIT = { windowMs: 15 * 60 * 1000, max: 30 };

function wantsWindowToken(req) {
  return req.body?.window === "admin";
}

function issueStepUp(req, res, via, extra = {}) {
  res.set("Cache-Control", "no-store");
  const win = wantsWindowToken(req);
  const token = signStepUpToken({ id: req.user.id, sid: req.user.sid, window: win });
  return res.json({ ok: true, token, expiresInSec: 15 * 60, via, ...(win ? { renewable: true, chainMaxSec: WINDOW_CHAIN_MAX_SEC } : {}), ...extra });
}

/** The verified step-up claims of this request, or null (wrong user / session, expired, not a step-up). */
function stepUpClaims(req) {
  const raw = req.get ? req.get(STEP_UP_HEADER) : req.headers?.[STEP_UP_HEADER];
  if (!raw) return null;
  try {
    const t = verifyToken(String(raw));
    if (!t.stepUp || t.sub !== req.user?.id || (t.sid || null) !== (req.user?.sid || null)) return null;
    return t;
  } catch {
    return null;
  }
}

/**
 * POST /step-up/renew: a still-valid window token -> a fresh 15-minute one with the same
 * chain start. Refused (403 STEP_UP_REQUIRED, the window then asks for the code) for a plain
 * token, an expired one or a chain older than WINDOW_CHAIN_MAX_SEC.
 */
function stepUpRenewHandler(req, res, now = Date.now()) {
  const key = `admin:stepup-renew:${req.user?.id}`;
  if (rejectIfLimited(res, [peek(key, STEP_UP_RENEW_LIMIT)])) return undefined;
  recordFailure(key, STEP_UP_RENEW_LIMIT);
  const t = stepUpClaims(req);
  const nowSec = Math.floor(now / 1000);
  const cs = Number(t?.cs);
  if (!t || t.win !== 1 || !Number.isFinite(cs) || cs > nowSec + 60 || nowSec - cs >= WINDOW_CHAIN_MAX_SEC) {
    return res.status(403).json({ error: "This action needs a verification code.", code: "STEP_UP_REQUIRED" });
  }
  res.set("Cache-Control", "no-store");
  const token = signStepUpToken({ id: req.user.id, sid: req.user.sid, window: true, chainStart: cs });
  return res.json({ ok: true, token, expiresInSec: 15 * 60, renewable: true, chainEndsInSec: Math.max(0, cs + WINDOW_CHAIN_MAX_SEC - nowSec) });
}

/** Passkeys must be on and migrated; answers 503 and returns false otherwise. */
async function passkeysReady(res) {
  let d = null;
  let ok = false;
  try {
    d = passkeyDeps.deps();
    ok = Boolean(d?.config?.enabled) && (await d.store.available());
  } catch {
    ok = false;
  }
  if (!ok) {
    res.status(503).json(apiError("Passkeys are not available right now.", null, { code: "PASSKEYS_UNAVAILABLE" }));
    return null;
  }
  return d;
}

const PASSKEY_FAIL_TEXT = {
  CHALLENGE_EXPIRED: "This passkey request expired. Try again.",
  CHALLENGE_MISMATCH: "This passkey request belongs to another sign-in.",
  WRONG_ACCOUNT: "This passkey belongs to another account.",
  UNKNOWN_CREDENTIAL: "This passkey is not registered on Descall. Sign in with your password.",
  SUSPENDED: "This passkey was turned off because it may have been copied. Sign in with your password and remove it.",
  CLONED: "This passkey was turned off because it may have been copied. Sign in with your password and remove it.",
  REPLAY: "This passkey was just used. Try again.",
  UV_REQUIRED: "Your device did not confirm it is you (PIN, fingerprint or face).",
};

/** POST /step-up { passkey }: the assertion for a challenge from /step-up/passkey/options. */
async function passkeyStepUp(req, res, key) {
  if (req.apiToken) return res.status(403).json(apiError("Passkeys can only be managed from a signed-in device.", null, { code: "SESSION_REQUIRED" }));
  const d = await passkeysReady(res);
  if (!d) return undefined;
  const fail = (code) => {
    recordFailure(key, STEP_UP_LIMIT);
    noteStepUp(req, false, "passkey");
    const text = PASSKEY_FAIL_TEXT[code] || "The passkey could not be verified.";
    return res.status(400).json(apiError(text, null, { code: code || "VERIFY_FAILED" }));
  };
  let result;
  try {
    result = await d.service.verifyAuthentication({
      response: req.body.passkey,
      purpose: "reauth",
      scope: PASSKEY_SCOPE,
      userId: req.user.id,
      sessionId: req.user.sid || null,
      platform: req.body?.platform || req.get?.("x-descall-platform") || "web",
    });
  } catch (err) {
    if (err?.code === "PASSKEYS_UNAVAILABLE") return res.status(503).json(apiError("Passkeys are not available right now.", null, { code: "PASSKEYS_UNAVAILABLE" }));
    const { PasskeyError } = require("../lib/passkeys/service");
    if (!(err instanceof PasskeyError) || err.status >= 500) {
      console.error("[admin-step-up] passkey", err?.message || err);
      return res.status(500).json(apiError("Internal server error.", null, { code: "SERVER_ERROR" }));
    }
    if (err.code === "SUSPENDED" || err.code === "CLONED") passkeyCache.invalidate(req.user.id);
    return fail(err.code);
  }
  if (!result?.userVerified || result.userId !== req.user.id) return fail("UV_REQUIRED");
  noteStepUp(req, true, "passkey");
  return issueStepUp(req, res, "passkey");
}

/** POST /step-up/passkey/options: assertion options for this admin's own passkeys. */
async function stepUpPasskeyOptionsHandler(req, res) {
  if (req.apiToken) return res.status(403).json(apiError("Passkeys can only be managed from a signed-in device.", null, { code: "SESSION_REQUIRED" }));
  // Every call stores a challenge row: counted, and refused while code step-up is locked too.
  const optKey = `admin:stepup:opt:${req.user.id}`;
  if (rejectIfLimited(res, [peek(`admin:stepup:${req.user.id}`, STEP_UP_LIMIT), peek(optKey, PASSKEY_OPTIONS_LIMIT)])) return undefined;
  recordFailure(optKey, PASSKEY_OPTIONS_LIMIT);
  const d = await passkeysReady(res);
  if (!d) return undefined;
  try {
    const options = await d.service.authenticationOptions({ purpose: "reauth", scope: PASSKEY_SCOPE, userId: req.user.id, sessionId: req.user.sid || null });
    res.set("Cache-Control", "no-store");
    return res.json(options);
  } catch (err) {
    if (err?.code === "NO_PASSKEYS") return res.status(400).json(apiError("This account has no passkey yet.", null, { code: "NO_PASSKEYS" }));
    if (err?.code === "PASSKEYS_UNAVAILABLE") return res.status(503).json(apiError("Passkeys are not available right now.", null, { code: "PASSKEYS_UNAVAILABLE" }));
    console.error("[admin-step-up] passkey options", err?.message || err);
    return res.status(500).json(apiError("Internal server error.", null, { code: "SERVER_ERROR" }));
  }
}

/** GET /step-up/methods -> { totp, passkey }: which ways this admin can answer the step-up. */
async function stepUpMethodsHandler(req, res) {
  const [totp, pk] = await Promise.all([totpEnabled(req.user?.id), passkeyState(req.user?.id)]);
  res.set("Cache-Control", "no-store");
  return res.json({ totp: totp === true, passkey: pk === true });
}

async function stepUpHandler(req, res) {
  const key = `admin:stepup:${req.user.id}`;
  if (rejectIfLimited(res, [peek(key, STEP_UP_LIMIT)])) return undefined;
  if (req.body?.passkey && typeof req.body.passkey === "object") return passkeyStepUp(req, res, key);
  const v = await twoFactor.verifySecondFactor(req.user.id, req.body?.code);
  if (!v.ok) {
    recordFailure(key, STEP_UP_LIMIT);
    noteStepUp(req, false, v.reason);
    const msg = v.reason === "replay" ? "This code was already used. Wait for the next code." : "Wrong code.";
    return res.status(400).json({ error: msg, code: v.reason });
  }
  noteStepUp(req, true, v.via);
  return issueStepUp(req, res, v.via, { recoveryLeft: v.recoveryLeft });
}

/** Test seam: replace the passkey deps (routes/passkeys.js _deps shape) and clear the cache. */
function __setPasskeyDepsForTests(fn) {
  passkeyDeps.deps = fn;
  passkeyCache.clear();
}

module.exports = {
  requireAdmin2fa,
  requireStepUp,
  requireStepUpAlways,
  stepUpHandler,
  stepUpRenewHandler,
  WINDOW_CHAIN_MAX_SEC,
  stepUpPasskeyOptionsHandler,
  stepUpMethodsHandler,
  stepUpValid,
  stepUpExempt,
  passkeyState,
  STEP_UP_HEADER,
  STEP_UP_EXEMPT,
  READ_ONLY_POSTS,
  PASSKEY_SCOPE,
  __setPasskeyDepsForTests,
};
