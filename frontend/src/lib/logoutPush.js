/**
 * Sign-out stops this device's notifications for the account (owner report, Dec 2026:
 * an iPhone kept getting the account's pushes after "Çıkış yap").
 *
 * Order, all with the session token that is being signed out (still valid):
 *   1. collect this device's push identities: APNs alert / FCM token, PushKit VoIP
 *      token (live or last registered), web push endpoint (the browser subscription
 *      is cancelled too);
 *   2. remove each one with its own DELETE (older servers);
 *   3. POST /auth/logout with `{ push: { tokens, endpoints } }`: the server deletes
 *      those rows and every row this session registered, then ends the session
 *      (backend lib/pushSessionTokens.js). A session that is revoked later from
 *      another device is cleaned up on the server alone.
 * Steps 1-2 are capped (`budgetMs`) so a dead network never holds sign-out; the
 * logout request always goes out (keepalive, so a page navigation cannot cancel it).
 * Signing in again re-registers: nativePush / iosCallKit forget what they uploaded
 * for the old session, and App.jsx syncs the tokens once `me` is set.
 */

export const LOGOUT_PUSH_BUDGET_MS = 2500;
const MAX_ITEMS = 8;

function uniq(values, max) {
  const out = [];
  for (const v of values || []) {
    const s = typeof v === "string" ? v.trim() : "";
    if (!s || out.includes(s)) continue;
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

/** Body part for POST /auth/logout; null when this device registered nothing. */
export function buildLogoutPushBody({ tokens = [], endpoints = [] } = {}) {
  const t = uniq(tokens, MAX_ITEMS);
  const e = uniq(endpoints, MAX_ITEMS);
  if (!t.length && !e.length) return null;
  return { push: { tokens: t, endpoints: e } };
}

function within(promise, ms) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).catch(() => undefined),
    new Promise((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * @param {string} authToken the session being signed out
 * @param {object} deps
 *   collect(): Promise<{ tokens: string[], endpoints: string[] }>
 *   unregister(authToken): Promise (per-token DELETEs, best effort)
 *   logout(authToken, body | null): Promise (POST /auth/logout)
 *   onSent?(body): called as soon as the logout request was started
 *   budgetMs?: number
 * @returns {Promise<{ body: object | null }>} resolves once the logout request was sent
 *   (or failed); never rejects.
 */
export async function signOutDevicePush(authToken, deps = {}) {
  const budget = Number.isFinite(deps.budgetMs) ? deps.budgetMs : LOGOUT_PUSH_BUDGET_MS;
  let body = null;
  if (authToken) {
    const started = Date.now();
    const found = await within(
      Promise.resolve()
        .then(() => deps.collect?.())
        .catch(() => null),
      budget,
    );
    body = buildLogoutPushBody(found || {});
    const left = Math.max(0, budget - (Date.now() - started));
    if (deps.unregister && left > 0) {
      await within(Promise.resolve().then(() => deps.unregister(authToken)), left);
    }
  }
  if (authToken && deps.logout) {
    let pending = null;
    try {
      pending = deps.logout(authToken, body);
    } catch {
      pending = null;
    }
    // The request is on the wire (keepalive): a web sign-out may navigate now.
    try {
      deps.onSent?.(body);
    } catch {
      /* ignore */
    }
    try {
      await pending;
    } catch {
      /* the session ends on the server anyway when it can; local sign-out goes on */
    }
  } else {
    try {
      deps.onSent?.(body);
    } catch {
      /* ignore */
    }
  }
  return { body };
}
