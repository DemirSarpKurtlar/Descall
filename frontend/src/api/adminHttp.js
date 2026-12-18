import { primaryApiBase } from "../lib/nodeRouting";
import { getToken } from "../lib/storage";
import { serverErrorText } from "./httpError";
import { isTransientHttpStatus, isTransportError, transientFailureError, withReadRetry } from "./transportRetry";
import { runWithStepUp, stepUpRequestExtra } from "../lib/adminStepUp";

function makeHttpError(status, body) {
  const err = new Error(serverErrorText(body) || `HTTP ${status}`);
  err.serverText = body?.error || body?.message || "";
  err.status = status;
  if (body?.code) err.code = body.code;
  return err;
}

async function adminFetchOnce(path, options = {}) {
  const token = getToken();

  const isFormData = options.body instanceof FormData;
  const headers = {
    Authorization: `Bearer ${token}`,
    ...(options.headers || {}),
  };
  if (!isFormData && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const method = String(options.method || "GET").toUpperCase();
  let res;
  try {
    // Yönetici Paneli always talks to Render (owner report 17 Dec 2026): a window that the
    // hybrid router had put on the PC node kept yesterday's numbers and only Genel Bakış for a
    // day while the PC did not answer. Admin data and step-up stay on the primary; the PC only
    // serves app traffic.
    res = await withReadRetry(
      () => fetch(`${primaryApiBase()}/admin${path}`, { ...options, headers }),
      { method, signal: options.signal },
    );
  } catch (err) {
    if (isTransportError(err)) throw transientFailureError(0);
    throw err;
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (isTransientHttpStatus(res.status)) throw transientFailureError(res.status);
    throw makeHttpError(res.status, body);
  }
  return body;
}

/** Every admin call: a fresh-code prompt on STEP_UP_REQUIRED, then one retry (3.2.0). */
export async function adminFetch(path, options = {}) {
  return runWithStepUp((extra) => adminFetchOnce(path, { ...options, headers: { ...(options.headers || {}), ...extra } }));
}

/** POST /admin/step-up itself (never wrapped, or it would prompt for itself). */
export function adminStepUpRequest(code) {
  return adminFetchOnce("/step-up", { method: "POST", body: JSON.stringify({ code, ...stepUpRequestExtra() }) });
}

/** Desktop admin window: a still-valid renewable step-up token -> a fresh one (never wrapped). */
export function adminStepUpRenew(headers) {
  return adminFetchOnce("/step-up/renew", { method: "POST", headers, body: "{}" });
}

/** { totp, passkey }: which ways this admin can answer the step-up (never wrapped). */
export function adminStepUpMethods() {
  return adminFetchOnce("/step-up/methods", { method: "GET" });
}

/** WebAuthn assertion options for this admin's own passkeys (never wrapped). */
export function adminStepUpPasskeyOptions(platform) {
  return adminFetchOnce("/step-up/passkey/options", { method: "POST", body: JSON.stringify({ platform }) });
}

/** POST /admin/step-up with a passkey assertion instead of a code (never wrapped). */
export function adminStepUpPasskey(passkey, platform) {
  return adminFetchOnce("/step-up", { method: "POST", body: JSON.stringify({ passkey, platform, ...stepUpRequestExtra() }) });
}

export { isRetryableAdminError, isTransientAdminStatus } from "./adminHttpRetry";
