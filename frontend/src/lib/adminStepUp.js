/**
 * Yönetici güvenliği on the client (3.2.0).
 * The server answers an admin change without a fresh code with
 * 403 STEP_UP_REQUIRED, and any admin call from an account without the
 * authenticator app with 403 ADMIN_2FA_REQUIRED. Every admin request path
 * (adminFetch, authedRequest on /api/admin, the few raw fetches) goes through
 * runWithStepUp / adminRawFetch: on STEP_UP_REQUIRED the mounted
 * <AdminStepUpHost/> asks for the code, stores the 15-minute token, and the
 * request is retried once; ADMIN_2FA_REQUIRED opens the setup gate.
 */

import { t } from "../i18n/runtime.js";

const HEADER = "X-Admin-Step-Up";
let token = null;
let expiresAt = 0;
let pending = null;

export const STEP_UP_EVENT = "descall:admin-step-up";
export const ADMIN_2FA_EVENT = "descall:admin-2fa-required";

/**
 * Desktop admin window (owner, Dec 2026: in the Tauri "Descall Yönetici" window the code is asked
 * once and not again until the window closes). The page turns this on with
 * configureWindowSession({ renew }); the step-up then asks the server for a renewable token
 * ({ window: "admin" }) and renews it RENEW_LEAD_SEC before it runs out. The token only ever
 * lives in this window's memory, so closing the window ends it; the server caps one code at
 * 12 hours. Everywhere else nothing changes (plain 15-minute token).
 */
const RENEW_LEAD_SEC = 180;
const RENEW_RETRY_MS = 30_000;
let windowSession = null; // { renew: () => Promise<{ token, expiresInSec, renewable }> }
let renewTimer = null;

function cancelRenew() {
  if (renewTimer) clearTimeout(renewTimer);
  renewTimer = null;
}

/** The extra body the step-up request carries ({ window: "admin" } in the desktop admin window). */
export function stepUpRequestExtra() {
  return windowSession ? { window: "admin" } : {};
}

export function configureWindowSession(opts) {
  cancelRenew();
  windowSession = opts && typeof opts.renew === "function" ? { renew: opts.renew } : null;
}

function scheduleRenew(expiresInSec, now) {
  cancelRenew();
  if (!windowSession || !token) return;
  const due = Math.max(5, expiresInSec - RENEW_LEAD_SEC) * 1000;
  const until = now + expiresInSec * 1000;
  renewTimer = setTimeout(() => runRenew(until), due);
}

async function runRenew(until) {
  renewTimer = null;
  const held = token;
  if (!windowSession || !held) return;
  try {
    const res = await windowSession.renew({ "X-Admin-Step-Up": held });
    if (token !== held) return; // a new code was entered meanwhile
    if (res?.token && res.renewable) setStepUpToken(res.token, res.expiresInSec || 900, Date.now(), { renewable: true });
    else clearStepUpToken();
  } catch (err) {
    if (token !== held) return;
    // Refused (chain over 12 h, session changed): the next change asks for the code.
    if (err?.code === "STEP_UP_REQUIRED" || (err?.status >= 400 && err?.status < 500 && err?.status !== 429)) {
      clearStepUpToken();
      return;
    }
    // Offline / server busy: try again while the token is still valid.
    const left = until - Date.now();
    if (left > RENEW_RETRY_MS + 5_000) renewTimer = setTimeout(() => runRenew(until), RENEW_RETRY_MS);
  }
}

export function setStepUpToken(value, expiresInSec = 900, now = Date.now(), opts = {}) {
  token = value || null;
  // Renew a minute early so a request never races the server-side expiry.
  expiresAt = value ? now + Math.max(0, expiresInSec - 60) * 1000 : 0;
  if (value && opts.renewable) scheduleRenew(expiresInSec, now);
  else cancelRenew();
}

export function clearStepUpToken() {
  token = null;
  expiresAt = 0;
  cancelRenew();
}

export function stepUpHeaders(now = Date.now()) {
  return token && now < expiresAt ? { [HEADER]: token } : {};
}

/** Ask the mounted host for a code. Rejects at once when no host is listening. */
export function requestStepUp() {
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    const detail = { resolve, reject, handled: false };
    if (typeof window === "undefined") return reject(new Error("no window"));
    window.dispatchEvent(new CustomEvent(STEP_UP_EVENT, { detail }));
    if (!detail.handled) reject(Object.assign(new Error(t("adminx.stepUp.required")), { code: "STEP_UP_REQUIRED" }));
  }).finally(() => {
    pending = null;
  });
  return pending;
}

export function notifyAdmin2faRequired() {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(ADMIN_2FA_EVENT));
}

/** `send(extraHeaders)` must throw an Error carrying `.code` on a 403. */
export async function runWithStepUp(send) {
  try {
    return await send(stepUpHeaders());
  } catch (err) {
    if (err?.code === "STEP_UP_REQUIRED") {
      clearStepUpToken();
      await requestStepUp();
      return send(stepUpHeaders());
    }
    if (err?.code === "ADMIN_2FA_REQUIRED") notifyAdmin2faRequired();
    throw err;
  }
}

/** fetch() for the few raw admin calls; returns the Response like fetch does. */
export async function adminRawFetch(url, init = {}) {
  const go = () => fetch(url, { ...init, headers: { ...(init.headers || {}), ...stepUpHeaders() } });
  let res = await go();
  if (res.status !== 403) return res;
  const data = await res.clone().json().catch(() => ({}));
  if (data?.code === "STEP_UP_REQUIRED") {
    clearStepUpToken();
    await requestStepUp();
    res = await go();
  } else if (data?.code === "ADMIN_2FA_REQUIRED") {
    notifyAdmin2faRequired();
  }
  return res;
}

export function isAdminApiPath(path) {
  return /^\/(api\/)?admin(\/|$)/.test(String(path || ""));
}
