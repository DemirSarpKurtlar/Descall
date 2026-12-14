const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";

if (!JWT_SECRET) {
  throw new Error("Missing JWT_SECRET in environment variables.");
}

/**
 * 2.11.7 (scale S3, ES256 phase B). Optional asymmetric signing so the
 * Cloudflare edge can check tokens with a PUBLIC key (no shared secret at the edge).
 *   JWT_ES256_PRIVATE_KEY  PEM (P-256). Unset = HS256 only, exactly as before.
 *   JWT_SIGN_ALG=ES256     start signing new tokens with it (verify accepts both
 *                          from the moment the key is set, so roll the key first,
 *                          then flip the alg; old HS256 tokens stay valid to expiry).
 * Verify always pins the algorithm by header: HS256 → secret, ES256 → public key.
 */
function loadEs256() {
  const pem = String(process.env.JWT_ES256_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim();
  if (!pem) return null;
  try {
    const privateKey = crypto.createPrivateKey(pem);
    if (privateKey.asymmetricKeyType !== "ec" || privateKey.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
      console.warn("[jwt] JWT_ES256_PRIVATE_KEY is not a P-256 key; ES256 disabled");
      return null;
    }
    const publicKey = crypto.createPublicKey(privateKey);
    const jwk = publicKey.export({ format: "jwk" });
    // RFC 7638 thumbprint as kid.
    const kid = crypto
      .createHash("sha256")
      .update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }))
      .digest("base64url");
    return { privateKey, publicKey, kid, jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, kid, alg: "ES256", use: "sig" } };
  } catch (err) {
    console.warn("[jwt] JWT_ES256_PRIVATE_KEY unreadable; ES256 disabled:", err.message);
    return null;
  }
}

let es256 = loadEs256();

function signAlg() {
  return es256 && String(process.env.JWT_SIGN_ALG || "").toUpperCase() === "ES256" ? "ES256" : "HS256";
}

function sign(claims, expiresIn) {
  if (signAlg() === "ES256") {
    return jwt.sign(claims, es256.privateKey, { algorithm: "ES256", expiresIn, keyid: es256.kid });
  }
  return jwt.sign(claims, JWT_SECRET, { algorithm: "HS256", expiresIn });
}

function signToken(payload) {
  return sign({ sub: payload.id, username: payload.username, sid: payload.sid || null }, JWT_EXPIRES_IN);
}

/**
 * Short-lived token issued after a correct password when 2FA is enabled.
 * It cannot be used against requireAuth — only against the dedicated
 * /api/auth/2fa/verify-login endpoint — so a leaked "pending" token alone
 * never grants account access.
 */
function signPending2faToken(payload) {
  return sign({ sub: payload.id, username: payload.username, pending2fa: true }, "10m");
}

/**
 * Admin step-up (3.2.0): proof that this session entered a fresh second-factor
 * code. Bound to the session id; requireAuth / socket auth reject it as a login.
 */
function signStepUpToken({ id, sid, window: win = false, chainStart = null }) {
  const claims = { sub: id, sid: sid || null, stepUp: true };
  // Desktop admin window (Dec 2026): a token for that window can be renewed while it is
  // still valid; `cs` is when the code was entered (epoch seconds), capped by the server.
  if (win) {
    claims.win = 1;
    claims.cs = Number.isFinite(chainStart) ? Math.floor(chainStart) : Math.floor(Date.now() / 1000);
  }
  return sign(claims, "15m");
}

/**
 * Ban ticket (ban experience, 2026-11-14): issued with an ACCOUNT_BANNED answer
 * once the password, OAuth identity or 2FA code was verified. It proves account
 * ownership for the ban-scoped endpoints only (/api/auth/ban/*); requireAuth,
 * socket auth and step-up checks refuse any token that carries a scope.
 */
const BAN_TICKET_TTL = "30m";
function signBanTicket({ id }) {
  return sign({ sub: id, scope: "ban" }, BAN_TICKET_TTL);
}

/**
 * Passkey re-authentication proof (routes/passkeys.js): the password, an e-mail code, an
 * authenticator code or an existing passkey was just checked for this session. Bound to the
 * session id, 5 minutes; requireAuth and socket auth refuse it (it carries a scope).
 */
function signPasskeyReauthToken({ id, sid }) {
  return sign({ sub: id, sid: sid || null, scope: "passkey_reauth" }, "5m");
}

/**
 * Yardım merkezi (support.descall.com, lib/helpCenter/session.js). Every one carries a
 * scope, so requireAuth and socket auth refuse them; they only open /api/support/*.
 *   support_handoff          one-time code the signed-in app hands to the support site (2 min)
 *   support                  the support site's session for that account, bound to the app session (7 days)
 *   support_guest_challenge  a guest's e-mail code challenge: e-mail + keyed hash of the code (10 min)
 *   support_guest            a guest who proved the e-mail address (24 hours)
 */
function signSupportHandoff({ id, sid, nonce }) {
  return sign({ sub: id, sid: sid || null, nonce, scope: "support_handoff" }, "2m");
}
function signSupportToken({ id, sid }) {
  return sign({ sub: id, sid: sid || null, scope: "support" }, "7d");
}
function signSupportGuestChallenge({ email, codeHash, nonce }) {
  return sign({ email, ch: codeHash, nonce, scope: "support_guest_challenge" }, "10m");
}
function signSupportGuestToken({ email }) {
  return sign({ email, scope: "support_guest" }, "24h");
}

/**
 * Admin-set temporary password (Dec 2026, lib/forcedPasswordChange.js): after the right
 * temporary password the login answers this instead of a session. It only opens
 * POST /auth/password/change-required; `ph` is a fingerprint of the password hash it was
 * issued for, so it stops working once the password changes. Carries a scope, so
 * requireAuth and socket auth refuse it.
 */
function signPasswordChangeToken({ id, ph }) {
  return sign({ sub: id, ph, scope: "password_change" }, "15m");
}

// Each key accepts exactly one algorithm (no alg confusion). The token's own header is never
// used to pick the key: a key whose algorithm does not match fails with "invalid algorithm"
// before any other check, and only then is the next key tried; every other error (expired,
// bad signature, malformed) is thrown as is.
function verifyToken(token) {
  const keys = es256
    ? [[es256.publicKey, "ES256"], [JWT_SECRET, "HS256"]]
    : [[JWT_SECRET, "HS256"]];
  let last = null;
  for (const [key, alg] of keys) {
    try {
      return jwt.verify(token, key, { algorithms: [alg] });
    } catch (err) {
      if (!(err instanceof jwt.JsonWebTokenError) || err.message !== "invalid algorithm") throw err;
      last = err;
    }
  }
  throw last || new jwt.JsonWebTokenError("invalid algorithm");
}

/** Public keys for /.well-known/jwks.json (empty until a key is configured). */
function publicJwks() {
  return { keys: es256 ? [es256.jwk] : [] };
}

module.exports = {
  signToken,
  signPending2faToken,
  signStepUpToken,
  signBanTicket,
  signPasskeyReauthToken,
  signSupportHandoff,
  signSupportToken,
  signSupportGuestChallenge,
  signSupportGuestToken,
  signPasswordChangeToken,
  verifyToken,
  publicJwks,
  signAlg,
  _reloadEs256ForTests: () => (es256 = loadEs256()),
};
