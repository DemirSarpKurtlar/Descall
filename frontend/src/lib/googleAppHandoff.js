/**
 * "Google ile devam et" in the iPhone app (Dec 2026). Google sign-in cannot run in the
 * WKWebView (capacitor://localhost is not a Google origin and Google refuses embedded web
 * views), so the app borrows Safari:
 *
 *   app   makes a PKCE pair (the verifier stays in memory here), opens
 *         https://descall.com/app/google-signin?c=<challenge> in ASWebAuthenticationSession
 *         (ios/App/App/DescallGoogleSignInPlugin.swift, callback scheme "descall");
 *   page  (components/auth/GoogleHandoffPage.jsx) sends the browser to Google's sign-in with
 *         nonce = state = the challenge and comes back with the ID token in the fragment
 *         (no pop-up window: those do not work in that sheet), then trades it at
 *         POST /auth/google/handoff for a 2 minute single-use code (the server checks the token
 *         with Google and that its nonce is the challenge) and goes to
 *         descall://auth/google?code=<code>; only the session that the app opened gets it;
 *   app   trades { code, verifier } at POST /auth/google/handoff/exchange for the Google
 *         credential and signs in through the usual POST /auth/google (two-factor, bans and
 *         the 428 google_signup_required -> SocialSignupStep path unchanged).
 *
 * Backend: backend/lib/googleHandoff.js, routes/auth.js.
 */
import { registerPlugin } from "@capacitor/core";
import { isGoogleAppHandoffOffered } from "./googleSignInOffer.js";

export const GOOGLE_HANDOFF_PATH = "/app/google-signin";
export const GOOGLE_HANDOFF_ORIGIN = "https://descall.com";
export const GOOGLE_HANDOFF_CALLBACK = "descall://auth/google";
export const GOOGLE_OIDC_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const HANDOFF_ROUTES = Object.freeze({
  issue: "/auth/google/handoff",
  exchange: "/auth/google/handoff/exchange",
});

const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
const CALLBACK_ERRORS = new Set(["canceled", "failed", "expired", "unavailable"]);

export function base64url(bytes) {
  let bin = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isValidChallenge(c) {
  return typeof c === "string" && CHALLENGE_RE.test(c);
}

/** PKCE S256 pair: 32 random bytes as the verifier (43 chars), base64url(sha256) as the challenge. */
export async function makePkcePair(cryptoImpl = globalThis.crypto) {
  const raw = new Uint8Array(32);
  cryptoImpl.getRandomValues(raw);
  const verifier = base64url(raw);
  const digest = await cryptoImpl.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

/** The address the app opens in ASWebAuthenticationSession. */
export function handoffStartUrl(challenge, origin = GOOGLE_HANDOFF_ORIGIN) {
  return `${origin}${GOOGLE_HANDOFF_PATH}?c=${encodeURIComponent(challenge)}`;
}

/** Page: the challenge from "?c=…", or "". */
export function challengeFromSearch(search) {
  try {
    const c = new URLSearchParams(String(search || "")).get("c") || "";
    return isValidChallenge(c) ? c : "";
  } catch {
    return "";
  }
}

/** Page: what Google put in the fragment on the way back, or null when it is not that return. */
export function parseGoogleReturn(hash) {
  const raw = String(hash || "").replace(/^#/, "");
  if (!raw) return null;
  let p;
  try {
    p = new URLSearchParams(raw);
  } catch {
    return null;
  }
  const state = p.get("state") || "";
  const idToken = p.get("id_token") || "";
  const error = p.get("error") || "";
  if (!idToken && !error) return null;
  return {
    challenge: isValidChallenge(state) ? state : "",
    idToken,
    error,
  };
}

/**
 * Page: Google's own sign-in page, returning to this page with the ID token in the fragment.
 * nonce = state = the app's challenge: the server refuses a token whose nonce is not it.
 */
export function googleAuthUrl({ clientId, challenge, origin = GOOGLE_HANDOFF_ORIGIN }) {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}${GOOGLE_HANDOFF_PATH}`,
    response_type: "id_token",
    scope: "openid email profile",
    nonce: challenge,
    state: challenge,
    prompt: "select_account",
  });
  return `${GOOGLE_OIDC_AUTH_URL}?${q.toString()}`;
}

/** Page: where the browser goes at the end (the app's session catches descall://). */
export function callbackUrl({ code, error } = {}) {
  if (code) return `${GOOGLE_HANDOFF_CALLBACK}?code=${encodeURIComponent(String(code))}`;
  const e = CALLBACK_ERRORS.has(error) ? error : "failed";
  return `${GOOGLE_HANDOFF_CALLBACK}?error=${e}`;
}

/** App: { code } or { error } from the descall://auth/google… address, or null when it is another address. */
export function parseCallbackUrl(url) {
  const m = /^descall:\/\/auth\/google\/?(?:\?([^#]*))?(?:#.*)?$/i.exec(String(url || ""));
  if (!m) return null;
  let p;
  try {
    p = new URLSearchParams(m[1] || "");
  } catch {
    return { error: "failed" };
  }
  const code = p.get("code") || "";
  if (code) return { code };
  const error = p.get("error") || "failed";
  return { error: CALLBACK_ERRORS.has(error) ? error : "failed" };
}

// ---- app side ---------------------------------------------------------------------------

let pluginBox = null;
/** Boxed: a Capacitor proxy returned from an async function never settles (thenable adoption). */
function googlePlugin() {
  if (!pluginBox) pluginBox = { plugin: registerPlugin("DescallGoogleSignIn") };
  return pluginBox;
}

/** True when this native iOS build has the plugin (older builds hide the button). */
export const nativeGoogleHandoffAvailable = isGoogleAppHandoffOffered;

function codeError(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

/**
 * Runs the whole app side and resolves with the Google credential for POST /auth/google.
 * Rejects with err.code "canceled" when the person closed the sheet (callers stay silent).
 * `deps` is for the selftest.
 */
export async function runNativeGoogleSignIn(deps = {}) {
  const request = deps.request || (await import("../api/http.js")).httpRequest;
  const plugin = deps.plugin || googlePlugin().plugin;
  const { verifier, challenge } = await makePkcePair(deps.crypto);
  let result;
  try {
    result = await plugin.start({ url: handoffStartUrl(challenge) });
  } catch (err) {
    const code = err?.code || err?.data?.code;
    throw codeError(code === "canceled" ? "canceled" : "failed", err?.message);
  }
  const back = parseCallbackUrl(result?.url);
  if (!back) throw codeError("failed");
  if (back.error) throw codeError(back.error === "canceled" ? "canceled" : back.error);
  const out = await request(HANDOFF_ROUTES.exchange, {
    method: "POST",
    body: JSON.stringify({ code: back.code, verifier }),
  });
  if (!out?.credential || typeof out.credential !== "string") throw codeError("failed");
  return out.credential;
}
