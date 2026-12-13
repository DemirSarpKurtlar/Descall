/**
 * Toast rules (owner pick draft A "Cam kart", docs/design/toasts/draft-a.*).
 * Pure: no React, no DOM. ToastContext renders what these functions decide.
 *
 * - Kinds: success, error, info, warning, presence (friend online), progress.
 * - Lifetimes: success / info 3 s, warning 5 s, error and any toast with an
 *   action (Geri al, Tekrar dene) 7 s, presence 5 s, progress until it is done.
 *   `meta.duration` still wins (0 = stays until closed).
 * - At most 3 cards on screen, newest on top; the rest fold into
 *   "+N bildirim daha". Folded cards do not count down.
 * - The time line pauses while the pointer is over the card, focus is inside it
 *   or the window is in the background.
 */

export const TOAST_KINDS = ["success", "error", "info", "warning", "presence", "progress"];
export const MAX_VISIBLE = 3;
/** A burst (a failing loop) never grows the queue without bound: the oldest go first. */
export const MAX_QUEUE = 24;

export const DURATIONS = Object.freeze({
  success: 3000,
  info: 3000,
  warning: 5000,
  error: 7000,
  action: 7000,
  presence: 5000,
  progress: 0,
});

export function normalizeKind(type) {
  return TOAST_KINDS.includes(type) ? type : "info";
}

function has(meta, key) {
  return Boolean(meta) && Object.prototype.hasOwnProperty.call(meta, key);
}

/** True when the toast carries a named button (Geri al, Tekrar dene, İzin ver, Mesaj). */
export function hasAction(meta) {
  return Boolean(meta && typeof meta.onOpen === "function" && meta.actionLabel);
}

/** Lifetime in ms; 0 means it stays until closed (or, for progress, until done). */
export function toastDuration(kind, meta) {
  if (has(meta, "duration")) {
    const d = Number(meta.duration);
    return Number.isFinite(d) && d > 0 ? d : 0;
  }
  const k = normalizeKind(kind);
  if (k === "progress") {
    const p = progressValue(meta);
    return p != null && p >= 1 ? DURATIONS.success : 0;
  }
  if (k === "presence") return DURATIONS.presence;
  if (hasAction(meta)) return Math.max(DURATIONS.action, DURATIONS[k] || 0);
  return DURATIONS[k] || DURATIONS.info;
}

/** Errors and warnings interrupt (role="alert"), everything else waits its turn. */
export function toastRole(kind) {
  const k = normalizeKind(kind);
  return k === "error" || k === "warning" ? "alert" : "status";
}

/** Colour of the icon tile and the time line. `meta.tone: "neutral"` (e.g. "Mesaj silindi") = grey tile. */
export function toastTone(kind, meta) {
  if (meta?.tone === "neutral") return "neutral";
  const k = normalizeKind(kind);
  return k === "progress" ? "info" : k;
}

/** Solid brand button for undo-style actions; a quiet ghost for retries and the presence "Mesaj". */
export function actionVariant(kind, meta) {
  if (meta?.actionVariant === "solid" || meta?.actionVariant === "ghost") return meta.actionVariant;
  const k = normalizeKind(kind);
  return k === "error" || k === "warning" || k === "presence" ? "ghost" : "solid";
}

/** A card with a second line puts its action under the text (draft: "Tekrar dene"); one-liners keep it on the right. */
export function actionPlacement(meta, type) {
  // Presence keeps its short "Mesaj" button beside the name (draft A); other cards with
  // a second line put the action under the text.
  if (normalizeKind(type) === "presence") return "inline";
  return toastSubtitle(meta) ? "below" : "inline";
}

export function toastSubtitle(meta) {
  const s = meta?.subtitle ?? meta?.description ?? null;
  return typeof s === "string" ? (s.trim() ? s : null) : s || null;
}

/** 0..1, or null when unknown (indeterminate). */
export function progressValue(meta) {
  if (!meta || meta.progress == null) return null;
  const p = Number(meta.progress);
  if (!Number.isFinite(p)) return null;
  return Math.min(1, Math.max(0, p));
}

/** The text that makes two toasts "the same" (a repeated error refreshes the card instead of stacking). */
export function dedupeKey(item) {
  if (!item || item.type === "progress" || item.type === "presence") return null;
  if (hasAction(item.meta)) return null;
  if (typeof item.message !== "string" || !item.message) return null;
  const sub = toastSubtitle(item.meta);
  return `${item.type}\u0000${item.message}\u0000${typeof sub === "string" ? sub : ""}`;
}

/**
 * Adds a toast to the queue (oldest first). A duplicate of a queued toast
 * moves to the end (top of the stack) with a fresh `seq`, so its timer restarts.
 */
export function enqueue(list, item, { max = MAX_QUEUE } = {}) {
  const prev = Array.isArray(list) ? list : [];
  const key = dedupeKey(item);
  if (key) {
    const dup = prev.find((x) => dedupeKey(x) === key);
    if (dup) {
      const bumped = { ...dup, seq: (dup.seq || 0) + 1, bumpedAt: item.createdAt || dup.createdAt };
      return { list: [...prev.filter((x) => x.id !== dup.id), bumped], id: dup.id, deduped: true };
    }
  }
  let next = [...prev, item];
  if (next.length > max) next = next.slice(next.length - max);
  return { list: next, id: item.id, deduped: false };
}

export function patchToast(list, id, patch) {
  let found = false;
  const next = (list || []).map((x) => {
    if (x.id !== id) return x;
    found = true;
    const meta = { ...(x.meta || {}), ...(patch?.meta || {}) };
    const type = patch?.type ? normalizeKind(patch.type) : x.type;
    const out = { ...x, ...patch, type, meta };
    // A finished progress toast (or one that changed kind) starts its own lifetime.
    const wasDone = progressValue(x.meta) >= 1;
    const isDone = progressValue(meta) >= 1;
    if ((type !== x.type) || (!wasDone && isDone) || has(patch?.meta, "duration")) out.seq = (x.seq || 0) + 1;
    return out;
  });
  return found ? next : list;
}

/**
 * Which cards are drawn. Newest first; with `expanded` every card shows,
 * otherwise MAX_VISIBLE and a "+N" count for the rest.
 */
export function layoutStack(list, { expanded = false, max = MAX_VISIBLE } = {}) {
  const newestFirst = [...(list || [])].reverse();
  if (expanded || newestFirst.length <= max) return { visible: newestFirst, hidden: [], more: 0 };
  return { visible: newestFirst.slice(0, max), hidden: newestFirst.slice(max), more: newestFirst.length - max };
}

/**
 * Countdown that can pause. `clock` = { now, setTimeout, clearTimeout } so the
 * selftest drives it with a fake clock.
 */
export function createCountdown(duration, onDone, clock = defaultClock()) {
  let remaining = duration > 0 ? duration : 0;
  let startedAt = 0;
  let handle = null;
  let done = false;
  const api = {
    get remaining() {
      if (handle == null) return remaining;
      return Math.max(0, remaining - (clock.now() - startedAt));
    },
    get running() { return handle != null; },
    get done() { return done; },
    start() {
      if (done || handle != null || !(duration > 0)) return api;
      startedAt = clock.now();
      handle = clock.setTimeout(() => {
        handle = null;
        remaining = 0;
        done = true;
        onDone?.();
      }, remaining);
      return api;
    },
    pause() {
      if (handle == null) return api;
      clock.clearTimeout(handle);
      handle = null;
      remaining = Math.max(0, remaining - (clock.now() - startedAt));
      return api;
    },
    stop() {
      if (handle != null) clock.clearTimeout(handle);
      handle = null;
      done = true;
      return api;
    },
  };
  return api;
}

function defaultClock() {
  return {
    now: () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h),
  };
}

/** A card counts down only while drawn, not hovered / focused, and the window is in front. */
export function shouldRun({ visible, hovered, focused, backgrounded, duration }) {
  return Boolean(visible && !hovered && !focused && !backgrounded && duration > 0);
}

/** Swipe to dismiss: right on desktop / touch, up on phones (draft: "sağa (iPhone'da yukarı)"). */
export function swipeDismisses({ offset = 0, velocity = 0, axis = "x" }) {
  const o = axis === "y" ? -offset : offset;
  const v = axis === "y" ? -velocity : velocity;
  return o > 72 || (o > 16 && v > 480);
}

/**
 * Top of the toast stack in px, or null to keep the CSS value. The stack sits 12 px
 * under the chat header pills; a top banner (notification permission) pushes the app
 * down, so the fixed CSS top would land on the pills. headerBottom = bottom of the
 * visible header pill group (null when there is none), bannerBottom = bottom of a top
 * banner (null when none), cssTop = the stylesheet value, viewport = window height.
 */
export function stackTopFor({ headerBottom = null, bannerBottom = null, cssTop = 84, viewport = 800 } = {}) {
  const gap = 12;
  const ok = (v) => Number.isFinite(v) && v > 0 && v < viewport * 0.5;
  if (ok(headerBottom)) return Math.round(headerBottom + gap);
  if (ok(bannerBottom) && bannerBottom + gap > cssTop) return Math.round(bannerBottom + gap);
  return null;
}

/**
 * Keep the stack off an open modal dialog. Toasts sit above every scrim, so a card
 * that lands on the dialog's own buttons takes their taps (iPad landscape: the
 * "Engellendi." toast of the report dialog covered its "Bitti" button). dialog =
 * the open dialog's rect, stack = { top, height, width, right } of the stack as laid
 * out, viewport = { w, h }. Returns null (no overlap, or nowhere better to go),
 * { width } (narrower, beside the dialog) or { top } (above it).
 */
export function stackDodge({ dialog, stack, viewport, gap = 12, minWidth = 260 } = {}) {
  if (!dialog || !stack || !viewport) return null;
  const right = Number.isFinite(stack.right) ? stack.right : 24;
  const width = stack.width;
  const top = stack.top;
  const height = Math.max(stack.height || 0, 58);
  if (![width, top, viewport.w, viewport.h, dialog.left, dialog.right, dialog.top, dialog.bottom].every(Number.isFinite)) return null;
  const sLeft = viewport.w - right - width;
  const sRight = viewport.w - right;
  const xOverlap = sLeft < dialog.right && sRight > dialog.left;
  const yOverlap = top < dialog.bottom && top + height > dialog.top;
  if (!xOverlap || !yOverlap) return null;
  const beside = Math.floor(viewport.w - right - dialog.right - gap);
  if (beside >= minWidth) return { width: Math.min(width, beside) };
  const above = Math.floor(dialog.top - gap - height);
  if (above >= 8) return { top: above };
  return null;
}
