/**
 * Socket event storms (iPhone smoothness, Dec 2026). Presence changes
 * (`presence:delta`) and friends' activity (`activity:friend:update|clear`) each
 * set state high in the tree (App, AppLayout), and every one of them re-rendered
 * the whole app: the chat list, the open chat and every closed sheet. A busy
 * account gets several a second (friends coming online, games starting), and in
 * the iPhone profile (4x CPU, mock account with 300 friends) a steady 4 presence
 * + 2 activity events a second cost ~600 ms of main-thread time per second, so
 * every scroll and tap in between stuttered.
 *
 * `createEventBatch(flush, { ms })` queues the payloads and hands them to
 * `flush(items)` once per window (throttle, not debounce: the first event of a
 * burst is shown at most `ms` later, a steady stream never starves). Presence
 * and activity are not latency critical; messages, typing in the open chat and
 * calls never go through this.
 */

export const PRESENCE_BATCH_MS = 500;

export function createEventBatch(flush, {
  ms = PRESENCE_BATCH_MS,
  setTimer = (fn, delay) => setTimeout(fn, delay),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let queue = [];
  let timer = 0;
  const run = () => {
    timer = 0;
    if (!queue.length) return;
    const items = queue;
    queue = [];
    flush(items);
  };
  return {
    push(item) {
      queue.push(item);
      if (!timer) timer = setTimer(run, ms);
    },
    /** Apply what is queued now (e.g. before a full snapshot replaces it). */
    flushNow() {
      if (timer) clearTimer(timer);
      run();
    },
    /** Forget what is queued (a newer full snapshot supersedes it). */
    clear() {
      if (timer) clearTimer(timer);
      timer = 0;
      queue = [];
    },
    get size() {
      return queue.length;
    },
  };
}

/**
 * Friends' activity map after a batch of socket events, in arrival order.
 * `items` = [{ type: "update", data, at? } | { type: "clear", userId }]. `at` is
 * the arrival time stamped at push, so `receivedAt` does not drift by the batch
 * window; `now` is only the fallback. Returns `prev` when nothing changed, so
 * React can bail out.
 */
export function applyActivityEvents(prev, items, now = Date.now()) {
  let next = prev;
  for (const it of items || []) {
    if (it?.type === "update" && it.data?.userId) {
      if (next === prev) next = { ...prev };
      next[it.data.userId] = { ...it.data, receivedAt: Number.isFinite(it.at) ? it.at : now };
    } else if (it?.type === "clear" && it.userId && next && Object.prototype.hasOwnProperty.call(next, it.userId)) {
      if (next === prev) next = { ...prev };
      delete next[it.userId];
    }
  }
  return next;
}
