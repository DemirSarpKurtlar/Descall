"use strict";

/**
 * Help center sign-in (support.descall.com).
 *
 * Signed-in accounts (cross-origin handoff, the app JWT never leaves descall.com):
 *   1. the help site sends the reader to descall.com/support/signin?lang=<id>;
 *   2. the app, signed in, asks POST /api/support/handoff (requireAuth) for a code:
 *      a 2 minute JWT with scope "support_handoff", the session id and a nonce;
 *   3. the app redirects to support.descall.com/<lang>/signin#code=<code> (fragment,
 *      never sent to a server or logged in a Referer);
 *   4. the help site posts the code to POST /api/support/session: the nonce is spent
 *      once, the session must still be active (sessionAllowed), and the answer is a
 *      7 day support token (scope "support", same sid) that only /api/support accepts.
 *      Signing out of that session in the app ends the support token at once.
 *
 * Guests (no account): e-mail -> 6 digit code (challenge JWT holds an HMAC of the
 * code, never the code) -> 24 h guest token (scope "support_guest") for that address.
 * Wrong codes are capped per challenge (5) and per address (10 an hour).
 */

const crypto = require("crypto");
const jwtCfg = require("../../config/jwt");
const { sessionAllowed } = require("../sessionGuard");
const model = require("./model");

const HANDOFF_TTL_MS = 2 * 60 * 1000;
const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_TRIES = 5;

const spentNonces = new Map(); // nonce -> expiresAt
const codeTries = new Map(); // challenge nonce -> wrong tries

function prune(now = Date.now()) {
  for (const [k, exp] of spentNonces) if (exp <= now) spentNonces.delete(k);
  if (codeTries.size > 5000) codeTries.clear();
}

function nonce() {
  return crypto.randomBytes(16).toString("hex");
}

function secret() {
  return String(process.env.SUPPORT_CODE_SECRET || process.env.JWT_SECRET || "descall-support");
}

function hashCode(code, n) {
  return crypto.createHmac("sha256", secret()).update(`${n}:${String(code)}`).digest("hex");
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function verify(token) {
  try {
    return jwtCfg.verifyToken(String(token || ""));
  } catch {
    return null;
  }
}

/** Step 2: a short single-use code for the signed-in app user. */
function issueHandoff(user) {
  if (!user?.id) return null;
  return { code: jwtCfg.signSupportHandoff({ id: user.id, sid: user.sid || null, nonce: nonce() }), expiresInSec: HANDOFF_TTL_MS / 1000 };
}

/** Step 4: spend the code once and hand out the support token. */
async function exchangeHandoff(code, { now = Date.now() } = {}) {
  const d = verify(code);
  if (!d || d.scope !== "support_handoff" || !d.sub || !d.nonce) return { ok: false, status: 401, code: "HANDOFF_INVALID" };
  prune(now);
  if (spentNonces.has(d.nonce)) return { ok: false, status: 401, code: "HANDOFF_USED" };
  spentNonces.set(d.nonce, now + HANDOFF_TTL_MS + 60 * 1000);
  const s = await sessionAllowed({ sub: d.sub, sid: d.sid || null });
  if (s.code === "SESSION_CHECK_FAILED") return { ok: false, status: 503, code: "SESSION_CHECK_FAILED" };
  if (!s.ok) return { ok: false, status: 401, code: s.code || "SESSION_REVOKED" };
  return { ok: true, userId: String(d.sub), token: jwtCfg.signSupportToken({ id: d.sub, sid: d.sid || null }) };
}

/** Bearer token of a help center request -> { kind: "user", userId } | { kind: "guest", email } | null. */
async function readAuth(req) {
  const h = String(req.get?.("authorization") || req.headers?.authorization || "").slice(0, 8192);
  const m = /^Bearer[ \t]+([^\s]+)[ \t]*$/i.exec(h);
  if (!m) return { auth: null };
  const d = verify(m[1]);
  if (!d) return { auth: null, invalid: true };
  if (d.scope === "support" && d.sub) {
    const s = await sessionAllowed({ sub: d.sub, sid: d.sid || null });
    if (s.code === "SESSION_CHECK_FAILED") return { auth: null, unavailable: true };
    if (!s.ok) return { auth: null, invalid: true };
    return { auth: { kind: "user", userId: String(d.sub), sid: d.sid || null } };
  }
  if (d.scope === "support_guest" && d.email) {
    const email = model.normalizeEmail(d.email);
    if (!email) return { auth: null, invalid: true };
    return { auth: { kind: "guest", email, ownerId: model.guestKey(email) } };
  }
  return { auth: null, invalid: true };
}

/** Express middleware: req.support = auth or 401. */
// English fallback per code; the help site shows its own text per code.
const DENY = Object.freeze({
  SESSION_CHECK_FAILED: "Could not verify your session. Try again.",
  SUPPORT_AUTH_REQUIRED: "Sign in to continue.",
});

function deny(res, status, code) {
  return res.status(status).json({ error: DENY[code], code });
}

function requireSupportAuth(req, res, next) {
  readAuth(req).then(({ auth, unavailable }) => {
    if (unavailable) return deny(res, 503, "SESSION_CHECK_FAILED");
    if (!auth) return deny(res, 401, "SUPPORT_AUTH_REQUIRED");
    req.support = auth;
    return next();
  }).catch(() => deny(res, 401, "SUPPORT_AUTH_REQUIRED"));
}

/** Guest step 1: code + challenge. The code goes only into the e-mail. */
function startGuest(email, { code } = {}) {
  const clean = model.normalizeEmail(email);
  if (!clean) return null;
  const n = nonce();
  const c = String(code || require("../mailer").generateCode());
  return { email: clean, code: c, challenge: jwtCfg.signSupportGuestChallenge({ email: clean, codeHash: hashCode(c, n), nonce: n }), expiresInSec: CHALLENGE_TTL_MS / 1000 };
}

/** Guest step 2: check the code against the challenge -> guest token. */
function verifyGuest(challenge, code, { now = Date.now() } = {}) {
  const d = verify(challenge);
  if (!d || d.scope !== "support_guest_challenge" || !d.email || !d.nonce || !d.ch) return { ok: false, status: 400, code: "CHALLENGE_INVALID" };
  prune(now);
  if (spentNonces.has(d.nonce)) return { ok: false, status: 400, code: "CHALLENGE_USED" };
  const tries = codeTries.get(d.nonce) || 0;
  if (tries >= MAX_CODE_TRIES) return { ok: false, status: 429, code: "TOO_MANY_TRIES" };
  const digits = String(code || "").replace(/\D/g, "");
  if (digits.length !== 6 || !safeEqual(hashCode(digits, d.nonce), d.ch)) {
    codeTries.set(d.nonce, tries + 1);
    return { ok: false, status: 400, code: "CODE_WRONG", left: Math.max(0, MAX_CODE_TRIES - tries - 1), email: d.email };
  }
  spentNonces.set(d.nonce, now + CHALLENGE_TTL_MS + 60 * 1000);
  codeTries.delete(d.nonce);
  const email = model.normalizeEmail(d.email);
  return { ok: true, email, token: jwtCfg.signSupportGuestToken({ email }) };
}

function _resetForTests() {
  spentNonces.clear();
  codeTries.clear();
}

module.exports = {
  issueHandoff,
  exchangeHandoff,
  readAuth,
  requireSupportAuth,
  startGuest,
  verifyGuest,
  hashCode,
  MAX_CODE_TRIES,
  _resetForTests,
};
