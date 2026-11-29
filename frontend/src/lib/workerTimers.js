/**
 * Timers that keep firing in a background tab (28 Nov 2026).
 *
 * Browsers throttle timers of hidden pages: Chrome / Edge align them to 1 s and,
 * after 5 minutes hidden, to once a minute for chained timers; Safari raises the
 * hidden-page throttle step by step (well past 10 s); Firefox throttles to 1 s
 * and further with its budget. LiveKit's signalling keepalive (ping every few
 * seconds, a ping timeout, the reconnect backoff) runs on such timers, so a
 * hidden voice tab could miss its pings and the SFU dropped the participant
 * ("arkaplandaki sekmede ses kopuyor"). A dedicated Worker's timers are not
 * throttled like page timers. LiveKit exposes CriticalTimers for exactly this.
 *
 * The worker is created from a Blob URL (CSP: worker-src 'self' blob:). When a
 * Worker cannot be created, the window timers are used, as before.
 */

const WORKER_SOURCE = `
const timers = new Map();
self.onmessage = (e) => {
  const d = e.data || {};
  if (d.op === "set") {
    const fire = () => self.postMessage({ id: d.id });
    timers.set(d.id, d.repeat ? setInterval(fire, d.ms) : setTimeout(() => { timers.delete(d.id); fire(); }, d.ms));
  } else if (d.op === "clear") {
    const t = timers.get(d.id);
    if (t != null) { clearTimeout(t); clearInterval(t); timers.delete(d.id); }
  }
};
`;

function defaultMakeWorker() {
  if (typeof Worker !== "function" || typeof Blob !== "function" || typeof URL === "undefined") return null;
  const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
  try {
    return new Worker(url);
  } finally {
    // The worker keeps its script; the URL is not needed after construction.
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }
}

export function createWorkerTimers({
  makeWorker = defaultMakeWorker,
  fallback = {
    setTimeout: (...a) => globalThis.setTimeout(...a),
    clearTimeout: (id) => globalThis.clearTimeout(id),
    setInterval: (...a) => globalThis.setInterval(...a),
    clearInterval: (id) => globalThis.clearInterval(id),
  },
} = {}) {
  let worker = null;
  try {
    worker = makeWorker();
  } catch {
    worker = null;
  }
  if (!worker) return { ...fallback, worker: false };

  const callbacks = new Map();
  const moved = new Map(); // worker id -> window timer id, after a worker error
  let seq = 0;
  worker.onmessage = (e) => {
    const entry = callbacks.get(e?.data?.id);
    if (!entry) return;
    if (!entry.repeat) callbacks.delete(e.data.id);
    try {
      entry.fn(...entry.args);
    } catch (err) {
      setTimeout(() => {
        throw err;
      }, 0);
    }
  };
  worker.onerror = () => {
    // A broken worker must not strand the callbacks: move them to window timers.
    const pending = [...callbacks.entries()];
    callbacks.clear();
    worker = null;
    for (const [id, entry] of pending) {
      moved.set(id, entry.repeat ? fallback.setInterval(entry.fn, entry.ms, ...entry.args) : fallback.setTimeout(entry.fn, entry.ms, ...entry.args));
    }
  };

  function set(fn, ms, args, repeat) {
    if (typeof fn !== "function") return 0;
    if (!worker) return repeat ? fallback.setInterval(fn, ms, ...args) : fallback.setTimeout(fn, ms, ...args);
    const id = `w${++seq}`;
    const delay = Math.max(0, Number(ms) || 0);
    callbacks.set(id, { fn, args, repeat, ms: delay });
    worker.postMessage({ op: "set", id, ms: delay, repeat });
    return id;
  }

  function clear(id) {
    if (typeof id === "string" && id.startsWith("w")) {
      callbacks.delete(id);
      if (moved.has(id)) {
        fallback.clearTimeout(moved.get(id));
        fallback.clearInterval(moved.get(id));
        moved.delete(id);
      }
      worker?.postMessage({ op: "clear", id });
      return;
    }
    if (id != null) {
      fallback.clearTimeout(id);
      fallback.clearInterval(id);
    }
  }

  return {
    worker: true,
    setTimeout: (fn, ms, ...args) => set(fn, ms, args, false),
    setInterval: (fn, ms, ...args) => set(fn, ms, args, true),
    clearTimeout: clear,
    clearInterval: clear,
  };
}

let installedFor = null;

/** Point LiveKit's CriticalTimers (ping, ping timeout, reconnect) at worker timers. */
export function installCriticalTimers(CriticalTimers, timers = null) {
  if (!CriticalTimers || installedFor === CriticalTimers) return false;
  const t = timers || createWorkerTimers();
  if (!t.worker) return false;
  CriticalTimers.setTimeout = t.setTimeout;
  CriticalTimers.setInterval = t.setInterval;
  CriticalTimers.clearTimeout = t.clearTimeout;
  CriticalTimers.clearInterval = t.clearInterval;
  installedFor = CriticalTimers;
  return true;
}

/** Test hook. */
export function __resetCriticalTimers() {
  installedFor = null;
}
