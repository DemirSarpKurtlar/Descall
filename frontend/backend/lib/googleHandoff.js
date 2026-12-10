"use strict";

/**
 * "Google ile giriş" in the iPhone app (Dec 2026). Google Identity Services cannot run in the
 * WKWebView (capacitor://localhost is not a registered origin), so the app borrows the browser:
 *
 *   1. the app makes a PKCE pair (verifier stays in the app's memory, challenge =
 *      base64url(sha256(verifier))) and opens https://descall.com/app/google-signin?c=<challenge>
 *      in ASWebAuthenticationSession (callback scheme "descall");
 *   2. that page runs the normal GIS button (same web client id, same origin) and posts the
 *      Google credential with the challenge to POST /auth/google/handoff. The server checks the
 *      credential with Google and answers a 2 minute single-use code;
 *   3. the page goes to descall://auth/google?code=<code>; only the app that started the
 *      session receives that address (ASWebAuthenticationSession hands it to its completion);
 *   4. the app posts { code, verifier } to POST /auth/google/handoff/exchange and gets the
 *      Google credential back, then signs in with the usual POST /auth/google (sign-up gate,
 *      two-factor, bans: unchanged).
 *
 * The code is self-contained (AES-256-GCM, key derived from JWT_SECRET) so it works whichever
 * node the page and the app reach (Render / PC node routing). It carries the credential, the
 * challenge, a nonce and its expiry; nothing readable rides in the URL. Single use: the nonce
 * is spent on the node that exchanges it (kept as a keyed hash), and without the verifier,
 * which never leaves the app, a copied code is worthless anyway.
 */

const crypto = require("crypto");

const CODE_TTL_MS = 2 * 60 * 1000;
const VERSION = "g1";
const AAD = Buffer.from("descall-google-app-handoff-v1");
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER_RE = /^[A-Za-z0-9_-]{43,128}$/;
const CODE_RE = /^g1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{20,6000}$/;
const MAX_CREDENTIAL = 4096;

const spent = new Map(); // keyed hash of the nonce -> expiresAt

function baseSecret() {
  const s = String(process.env.GOOGLE_HANDOFF_SECRET || process.env.JWT_SECRET || "").trim();
  if (s.length < 16) throw new Error("JWT_SECRET is required for the Google app handoff");
  return s;
}

function key() {
  return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(baseSecret()), Buffer.from("descall-google-handoff"), Buffer.from("code-key-v1"), 32));
}

function b64(buf) {
  return Buffer.from(buf).toString("base64url");
}

/** base64url(sha256(verifier)), the PKCE S256 challenge. */
function challengeOf(verifier) {
  return b64(crypto.createHash("sha256").update(String(verifier || ""), "utf8").digest());
}

function validChallenge(c) {
  return typeof c === "string" && CHALLENGE_RE.test(c);
}

function nonceKey(nonce) {
  return crypto.createHmac("sha256", key()).update(`spent:${nonce}`).digest("hex");
}

function prune(now) {
  for (const [k, exp] of spent) if (exp <= now) spent.delete(k);
  if (spent.size > 20000) spent.clear();
}

/**
 * Step 2: a code for a credential the route already checked with Google.
 * @returns {{ code: string, expiresInSec: number } | null}
 */
function issueCode(credential, challenge, { now = Date.now() } = {}) {
  const cred = String(credential || "");
  if (!cred || cred.length > MAX_CREDENTIAL || !validChallenge(challenge)) return null;
  const nonce = b64(crypto.randomBytes(12));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(AAD);
  const body = JSON.stringify({ c: cred, ch: challenge, n: nonce, exp: now + CODE_TTL_MS });
  const enc = Buffer.concat([cipher.update(body, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { code: `${VERSION}.${b64(iv)}.${b64(tag)}.${b64(enc)}`, expiresInSec: CODE_TTL_MS / 1000 };
}

function open(code) {
  const s = String(code || "");
  if (!CODE_RE.test(s)) return null;
  const [, ivRaw, tagRaw, encRaw] = s.split(".");
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(ivRaw, "base64url"));
    decipher.setAAD(AAD);
    decipher.setAuthTag(Buffer.from(tagRaw, "base64url"));
    const out = Buffer.concat([decipher.update(Buffer.from(encRaw, "base64url")), decipher.final()]);
    const d = JSON.parse(out.toString("utf8"));
    if (!d || typeof d.c !== "string" || typeof d.ch !== "string" || typeof d.n !== "string" || !Number.isFinite(d.exp)) return null;
    return d;
  } catch {
    return null;
  }
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * Step 4: spend the code once against the app's verifier.
 * @returns {{ ok: true, credential: string } | { ok: false, status: number, code: string }}
 */
function exchangeCode(code, verifier, { now = Date.now() } = {}) {
  const d = open(code);
  if (!d) return { ok: false, status: 400, code: "HANDOFF_INVALID" };
  if (d.exp <= now) return { ok: false, status: 410, code: "HANDOFF_EXPIRED" };
  if (typeof verifier !== "string" || !VERIFIER_RE.test(verifier) || !safeEqual(challengeOf(verifier), d.ch)) {
    return { ok: false, status: 400, code: "HANDOFF_INVALID" };
  }
  prune(now);
  const k = nonceKey(d.n);
  if (spent.has(k)) return { ok: false, status: 410, code: "HANDOFF_USED" };
  spent.set(k, d.exp + 60 * 1000);
  return { ok: true, credential: d.c };
}

function _resetForTests() {
  spent.clear();
}

module.exports = {
  CODE_TTL_MS,
  challengeOf,
  validChallenge,
  issueCode,
  exchangeCode,
  _resetForTests,
};
