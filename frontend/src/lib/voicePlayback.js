/**
 * Browser layer for voice playback (28 Nov 2026, "tarayıcıda bazıları
 * birbirini duymuyor, bağlantı kopuyor").
 *
 * Root causes this handles, per browser:
 *   - Chrome / Edge / Firefox: `audio.play()` of a remote voice element is
 *     refused with NotAllowedError when the page has no user activation yet
 *     (voice re-joined by itself after a reload or a reconnect, a call
 *     answered from a notification, a tab restored in the background). Every
 *     caller swallowed the rejection (`.catch(() => {})`), so the element
 *     stayed paused and the user heard nobody.
 *   - Safari macOS / iOS: the same refusal for listen-only sessions (no live
 *     capture, e.g. a stage audience or a muted join), and AudioContexts that
 *     WebKit suspends ("suspended" / "interrupted") after a tab switch, a
 *     screen lock or a phone call. A suspended noise-suppression context sends
 *     silence; a suspended boost context plays nothing.
 *
 * What it does:
 *   play(el, meta)  plays a remote voice element; a NotAllowedError marks it
 *                   blocked, shows the "Sesi aç" prompt (snapshot.blocked) and
 *                   retries on the next user gesture. AbortError (srcObject
 *                   replaced mid-play) is not a block.
 *   registerContext(ctx)  resumes the context on the next gesture and when the
 *                   page comes back (visible, pageshow, resume, focus).
 *   onWake(fn)      called when the page comes back (visibility, bfcache
 *                   restore, Page Lifecycle resume, focus, online) after the
 *                   elements and contexts were re-kicked, so the hooks can
 *                   re-check their connection states.
 * A muted (deafened) element is only played, never unmuted.
 *
 * Pure: window / document are injected (voicePlayback.selftest.mjs).
 */

const GESTURE_EVENTS = ["pointerdown", "pointerup", "mousedown", "touchend", "keydown", "click"];
const WAKE_DEBOUNCE_MS = 300;

function errName(err) {
  return (err && (err.name || err.code)) || String(err || "Error");
}

/** Short lowercase token for the source of an element ("server", "group", "dm", "screen"). */
function sourceToken(source) {
  const s = String(source || "voice").toLowerCase().replace(/[^a-z_-]/g, "");
  return s.slice(0, 16) || "voice";
}

export function createVoicePlayback({
  win = typeof window !== "undefined" ? window : null,
  doc = typeof document !== "undefined" ? document : null,
  now = () => Date.now(),
  log = (...args) => console.info("[VoicePlayback]", ...args),
  report = () => {},
} = {}) {
  /** @type {Map<any, {source: string, peerId: string, receiver?: any, getReceiver?: Function, getPc?: Function}>} */
  const elements = new Map();
  const blocked = new Set();
  const contexts = new Map(); // ctx -> statechange handler
  const listeners = new Set();
  const wakeListeners = new Set();
  const reported = new Set();
  let gestureArmed = false;
  let installed = false;
  let lastWakeAt = 0;
  let snapshot = Object.freeze({ blocked: 0, sources: [], suspended: 0, lastWake: "", unlocks: 0 });
  let unlocks = 0;
  let lastWakeReason = "";

  function emit() {
    let suspended = 0;
    for (const ctx of contexts.keys()) {
      if (ctx && (ctx.state === "suspended" || ctx.state === "interrupted")) suspended += 1;
    }
    const sources = [...new Set([...blocked].map((el) => elements.get(el)?.source || "voice"))].sort();
    const next = { blocked: blocked.size, sources, suspended, lastWake: lastWakeReason, unlocks };
    if (
      next.blocked === snapshot.blocked &&
      next.suspended === snapshot.suspended &&
      next.lastWake === snapshot.lastWake &&
      next.unlocks === snapshot.unlocks &&
      next.sources.join(",") === snapshot.sources.join(",")
    ) {
      return;
    }
    snapshot = Object.freeze(next);
    for (const fn of listeners) {
      try {
        fn(snapshot);
      } catch {
        /* a listener must not stop the others */
      }
    }
  }

  function reportOnce(result, source) {
    const key = `${result}:${source}`;
    if (reported.has(key)) return;
    reported.add(key);
    try {
      report({ result, media: sourceToken(source) });
    } catch {
      /* never break playback for telemetry */
    }
  }

  function prune() {
    for (const el of [...elements.keys()]) {
      if (el && el.isConnected === false && !el.srcObject) {
        elements.delete(el);
        blocked.delete(el);
      }
    }
    for (const ctx of [...contexts.keys()]) {
      if (!ctx || ctx.state === "closed") unregisterContext(ctx);
    }
  }

  function needsGesture() {
    if (blocked.size) return true;
    for (const ctx of contexts.keys()) {
      if (ctx && (ctx.state === "suspended" || ctx.state === "interrupted")) return true;
    }
    return false;
  }

  function onGesture() {
    unlock("gesture");
  }

  function armGesture() {
    if (gestureArmed || !win?.addEventListener) return;
    gestureArmed = true;
    for (const type of GESTURE_EVENTS) win.addEventListener(type, onGesture, { capture: true, passive: true });
  }

  function disarmGesture() {
    if (!gestureArmed || !win?.removeEventListener) return;
    gestureArmed = false;
    for (const type of GESTURE_EVENTS) win.removeEventListener(type, onGesture, { capture: true });
  }

  function settleGesture() {
    if (needsGesture()) armGesture();
    else disarmGesture();
    emit();
  }

  function register(el, meta = {}) {
    if (!el) return;
    const prev = elements.get(el);
    elements.set(el, {
      source: meta.source || prev?.source || "voice",
      peerId: meta.peerId != null ? String(meta.peerId) : prev?.peerId || "",
      receiver: meta.receiver || prev?.receiver || null,
      getReceiver: meta.getReceiver || prev?.getReceiver || null,
      getPc: meta.getPc || prev?.getPc || null,
    });
  }

  function markBlocked(el, err) {
    const meta = elements.get(el);
    const wasBlocked = blocked.has(el);
    blocked.add(el);
    if (!wasBlocked) log("playback blocked until a tap", { source: meta?.source, error: errName(err) });
    reportOnce("autoplay_blocked", meta?.source || "voice");
    settleGesture();
  }

  function clearBlocked(el) {
    if (!blocked.delete(el)) return;
    unlocks += 1;
    settleGesture();
  }

  /**
   * Play a remote voice element. Resolves "playing" | "blocked" | "aborted" |
   * "error" | "none"; never rejects.
   */
  function play(el, meta = {}) {
    if (!el || typeof el.play !== "function") return Promise.resolve("none");
    register(el, meta);
    let p;
    try {
      p = el.play();
    } catch (err) {
      if (errName(err) === "NotAllowedError") {
        markBlocked(el, err);
        return Promise.resolve("blocked");
      }
      return Promise.resolve("error");
    }
    if (!p || typeof p.then !== "function") {
      clearBlocked(el);
      return Promise.resolve("playing");
    }
    return p.then(
      () => {
        clearBlocked(el);
        return "playing";
      },
      (err) => {
        const name = errName(err);
        if (name === "NotAllowedError") {
          markBlocked(el, err);
          return "blocked";
        }
        // AbortError: srcObject replaced / element paused while play() was pending.
        return name === "AbortError" ? "aborted" : "error";
      }
    );
  }

  function forget(el) {
    if (!el) return;
    elements.delete(el);
    if (blocked.delete(el)) settleGesture();
  }

  function resumeContext(ctx) {
    if (!ctx || typeof ctx.resume !== "function") return;
    if (ctx.state !== "suspended" && ctx.state !== "interrupted") return;
    try {
      const p = ctx.resume();
      if (p && typeof p.then === "function") p.then(() => settleGesture(), () => settleGesture());
    } catch {
      /* resume() can throw while the context is closing */
    }
  }

  function registerContext(ctx) {
    if (!ctx || contexts.has(ctx)) return () => unregisterContext(ctx);
    const onState = () => {
      if (ctx.state === "closed") {
        unregisterContext(ctx);
        return;
      }
      if ((ctx.state === "suspended" || ctx.state === "interrupted") && doc?.visibilityState !== "hidden") {
        resumeContext(ctx);
      }
      settleGesture();
    };
    contexts.set(ctx, onState);
    try {
      ctx.addEventListener?.("statechange", onState);
    } catch {
      /* old webkitAudioContext */
    }
    if (ctx.state === "suspended" || ctx.state === "interrupted") resumeContext(ctx);
    settleGesture();
    return () => unregisterContext(ctx);
  }

  function unregisterContext(ctx) {
    const handler = contexts.get(ctx);
    if (!contexts.delete(ctx)) return;
    try {
      ctx.removeEventListener?.("statechange", handler);
    } catch {
      /* ignore */
    }
    settleGesture();
  }

  /** Retry every blocked element and resume every suspended context. */
  function unlock(reason = "gesture") {
    prune();
    for (const ctx of contexts.keys()) resumeContext(ctx);
    const pending = [];
    for (const el of [...blocked]) {
      pending.push(play(el, elements.get(el) || {}));
    }
    if (!pending.length) settleGesture();
    return Promise.all(pending).then((results) => {
      if (results.length) log("unlock", { reason, results });
      return results;
    });
  }

  /** The page is back: re-kick paused elements, resume contexts, then tell the hooks. */
  function wake(reason = "visible") {
    const t = now();
    if (t - lastWakeAt < WAKE_DEBOUNCE_MS && reason !== "bfcache") return false;
    lastWakeAt = t;
    lastWakeReason = reason;
    prune();
    for (const ctx of contexts.keys()) resumeContext(ctx);
    for (const [el, meta] of elements) {
      if (el.srcObject && el.paused) void play(el, meta);
    }
    for (const fn of wakeListeners) {
      try {
        fn({ reason });
      } catch {
        /* a hook must not stop the others */
      }
    }
    emit();
    return true;
  }

  function onVisibility() {
    if (doc?.visibilityState === "hidden") return;
    wake("visible");
  }
  function onPageShow(event) {
    wake(event?.persisted ? "bfcache" : "pageshow");
  }
  function onResume() {
    wake("resume");
  }
  function onFocus() {
    wake("focus");
  }
  function onOnline() {
    wake("online");
  }

  function install() {
    if (installed || !win?.addEventListener) return api;
    installed = true;
    doc?.addEventListener?.("visibilitychange", onVisibility);
    // Page Lifecycle (Chromium): a frozen tab gets "resume" when it runs again.
    doc?.addEventListener?.("resume", onResume);
    win.addEventListener("pageshow", onPageShow);
    win.addEventListener("focus", onFocus);
    win.addEventListener("online", onOnline);
    return api;
  }

  function uninstall() {
    if (!installed) return;
    installed = false;
    doc?.removeEventListener?.("visibilitychange", onVisibility);
    doc?.removeEventListener?.("resume", onResume);
    win?.removeEventListener?.("pageshow", onPageShow);
    win?.removeEventListener?.("focus", onFocus);
    win?.removeEventListener?.("online", onOnline);
    disarmGesture();
  }

  function onWake(fn) {
    if (typeof fn !== "function") return () => {};
    wakeListeners.add(fn);
    return () => wakeListeners.delete(fn);
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /** Registered voice elements with their peer (for the inbound-audio health check). */
  function peers() {
    const out = [];
    for (const [el, meta] of elements) {
      if (!meta.peerId || !el.srcObject) continue;
      let receiver = meta.receiver || null;
      if (!receiver && meta.getReceiver) {
        try {
          receiver = meta.getReceiver() || null;
        } catch {
          receiver = null;
        }
      }
      let pc = null;
      try {
        pc = meta.getPc ? meta.getPc() || null : null;
      } catch {
        pc = null;
      }
      out.push({ el, source: meta.source, peerId: meta.peerId, receiver, pc, blocked: blocked.has(el) });
    }
    return out;
  }

  const api = {
    play,
    forget,
    registerContext,
    unlock,
    wake,
    onWake,
    install,
    uninstall,
    subscribe,
    peers,
    getSnapshot: () => snapshot,
    isGestureArmed: () => gestureArmed,
    setReporter(fn) {
      report = typeof fn === "function" ? fn : () => {};
    },
  };
  return api;
}

// ── App singleton ───────────────────────────────────────────────────────

let shared = null;

function debugEnabled() {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem("descall:voice-debug") === "1";
  } catch {
    return false;
  }
}

export function voicePlayback() {
  if (!shared) {
    shared = createVoicePlayback();
    shared.install();
    // Support / e2e only (localStorage descall:voice-debug=1): read the state, play a test element.
    if (typeof window !== "undefined" && debugEnabled()) {
      window.__descallVoiceDebug = {
        snapshot: () => shared.getSnapshot(),
        peers: () => shared.peers().map((p) => ({ source: p.source, blocked: p.blocked, paused: Boolean(p.el?.paused) })),
        play: (el, meta) => shared.play(el, meta),
      };
    }
  }
  return shared;
}

/** Play a remote voice element through the guard (see createVoicePlayback().play). */
export function playVoiceElement(el, meta) {
  return voicePlayback().play(el, meta);
}

export function forgetVoiceElement(el) {
  if (shared) shared.forget(el);
}

export function registerVoiceContext(ctx) {
  return voicePlayback().registerContext(ctx);
}

export function onVoiceWake(fn) {
  return voicePlayback().onWake(fn);
}
