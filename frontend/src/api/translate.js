import { apiBase, failoverOnTransportError } from "../lib/nodeRouting";
import { getToken } from "../lib/storage";

/**
 * Message translation (draft A): ids go out, the server reads and translates the text.
 * Errors keep the server's `code` and `retryAfter` (the shared helper turns 503 into a
 * generic transport error, which would lose "translation is off").
 */
async function call(path, { method = "GET", body } = {}) {
  const token = getToken();
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }).catch(failoverOnTransportError);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(String(data?.error || "Could not translate this message."));
    err.status = res.status;
    err.code = String(data?.code || (res.status === 429 ? "TRANSLATE_RATE_LIMITED" : "TRANSLATE_FAILED"));
    if (data?.retryAfter) err.retryAfter = Number(data.retryAfter) || null;
    throw err;
  }
  return data;
}

export const getTranslateStatus = () => call("/api/translate/status");
export const translateMessageRequest = (body) => call("/api/translate/message", { method: "POST", body });
