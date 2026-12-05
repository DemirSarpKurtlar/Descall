/**
 * Local rows of a message request (sender side).
 *
 * The server stores every message sent as a request in dm_messages and answers
 * `dm:request:sent` with the stored id. The optimistic row takes that id (and the
 * server time), so the thread the server hands over after the accept merges into
 * it instead of showing the message twice. When the request is accepted, the
 * "message request" note goes away.
 */

/** `dm:request:sent`: keep the row, mark it as a request, adopt the stored id. */
export function markRequestRow(rows, tempId, { messageId = null, timestamp = null, requestName = "" } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  if (!tempId || !list.some((row) => row?.id === tempId)) return list;
  const realId = messageId && !list.some((row) => row?.id === messageId) ? messageId : null;
  return list.map((row) => {
    if (row?.id !== tempId) return row;
    const next = { ...row, sending: false, requestPending: true, requestName };
    if (realId) {
      next.id = realId;
      if (timestamp) next.timestamp = timestamp;
    }
    return next;
  });
}

/** `dm:request:accepted`: the rows are ordinary messages now. */
export function clearRequestPending(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.some((row) => row?.requestPending)) return list;
  return list.map((row) => {
    if (!row?.requestPending) return row;
    const { requestPending: _pending, requestName: _name, ...rest } = row;
    return rest;
  });
}
