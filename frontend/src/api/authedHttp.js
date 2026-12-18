import { apiBase, failoverOnNodeDownResponse, failoverOnTransportError } from "../lib/nodeRouting";
import { getToken } from "../lib/storage";
import { httpError } from "./httpError";
import { isTransientHttpStatus, transientFailureError, withReadRetry } from "./transportRetry";
import { isAdminApiPath, runWithStepUp } from "../lib/adminStepUp";

/** Authenticated JSON request helper, shared by the security/blocking/shop API modules. */
export async function authedRequest(path, opts = {}) {
  // Admin API (shop gifts, DesCoin grants...): fresh-code step-up like adminFetch (3.2.0).
  if (isAdminApiPath(path)) return runWithStepUp((extra) => authedRequestOnce(path, opts, extra));
  return authedRequestOnce(path, opts, {});
}

async function authedRequestOnce(path, { method = "GET", body, signal } = {}, extraHeaders = {}) {
  const token = getToken();
  const send = () =>
    fetch(`${apiBase()}${path}`, {
      method,
      cache: "no-store",
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...extraHeaders,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }).catch(failoverOnTransportError).then(failoverOnNodeDownResponse);
  const res = await withReadRetry(send, { method, signal });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (isTransientHttpStatus(res.status)) throw transientFailureError(res.status);
    const err = httpError(data, res.status);
    if (data?.code) err.code = data.code;
    // Templated server errors (lib/apiError.js): callers translate them with serverMessage().
    if (typeof data?.errorKey === "string") err.errorKey = data.errorKey;
    if (data?.errorVars && typeof data.errorVars === "object") err.errorVars = data.errorVars;
    if (data?.action) err.action = data.action;
    if (data && typeof data.balance === "number") err.balance = data.balance;
    throw err;
  }
  return data;
}
