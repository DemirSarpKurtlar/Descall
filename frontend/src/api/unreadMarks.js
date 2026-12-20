import { apiBase, failoverOnTransportError } from "../lib/nodeRouting";
import { getToken } from "../lib/storage";

/**
 * "Okunmadı olarak işaretle" (draft A): the reader's own unread marks, /api/unread-marks.
 * Errors keep the server's `code` (503 not_ready before the migration must stay readable).
 */
async function call(method, body) {
  const token = getToken();
  const res = await fetch(`${apiBase()}/api/unread-marks`, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }).catch(failoverOnTransportError);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(String(data?.error || "Could not update the unread mark."));
    err.status = res.status;
    err.code = String(data?.code || "");
    throw err;
  }
  return data;
}

export const listUnreadMarks = () => call("GET");
export const putUnreadMark = (body) => call("PUT", body);
export const deleteUnreadMark = (body) => call("DELETE", body);
