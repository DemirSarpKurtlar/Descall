import { useEffect, useRef } from "react";

/** Below this many messages the list is cheap enough to lay out in full. */
export const OFFSCREEN_MIN_MESSAGES = 48;
/** A few groups are enough when they are long (one sender, hundreds of bubbles). */
export const OFFSCREEN_MIN_GROUPS = 4;
const ROW_SELECTOR = ".message-group";
const OFFSCREEN = "is-offscreen";

/**
 * One IntersectionObserver entry: hide a row far outside the scrollport
 * (content-visibility: auto via .is-offscreen), show it again near it.
 *
 * The row's real height is frozen into its placeholder size first, so hiding
 * it changes no layout. Before (send bug, Nov 2026): the placeholder was the
 * stylesheet's 88 px, so every hide / show moved everything below it, the
 * browser clamped scrollTop when the list sat at the bottom, and rows at the
 * margin flip-flopped as the shift moved them across it.
 */
export function applyOffscreen(entry, readStyle = defaultReadStyle) {
  const el = entry?.target;
  if (!el?.classList) return;
  const off = !entry.isIntersecting;
  if (off === el.classList.contains(OFFSCREEN)) return;
  if (off) {
    const box = Number(entry.boundingClientRect?.height) || 0;
    // Not laid out (0): keep the stylesheet placeholder.
    if (box > 0 && el.style) el.style.containIntrinsicHeight = `auto ${placeholderHeight(box, readStyle(el))}px`;
  }
  el.classList.toggle(OFFSCREEN, off);
}

/**
 * contain-intrinsic-height sizes the content box: padding and border come on
 * top. Desktop / iPad rows have 6 px padding, so the border-box height would
 * add 12 px per hidden row.
 */
export function placeholderHeight(borderBoxHeight, cs) {
  const n = (v) => parseFloat(v) || 0;
  const chrome = cs ? n(cs.paddingTop) + n(cs.paddingBottom) + n(cs.borderTopWidth) + n(cs.borderBottomWidth) : 0;
  // Not rounded: a half pixel per row adds up over a long history.
  return Math.max(0, Math.round(((Number(borderBoxHeight) || 0) - chrome) * 100) / 100);
}

/**
 * One observer batch, reads before writes. applyOffscreen per entry read a
 * row's computed style right after the previous entry toggled a class, so
 * every hidden row forced its own style recalc (iPhone scroll profile: one
 * observer callback took 100 to 260 ms at 4x CPU). Now every measurement
 * happens first, on a clean style tree, then every size and class is
 * written. A row reported twice in one batch takes its last entry, as the
 * per-entry loop did.
 */
export function applyOffscreenBatch(entries, readStyle = defaultReadStyle) {
  const latest = new Map();
  for (const entry of entries || []) {
    const el = entry?.target;
    if (el?.classList) latest.set(el, entry);
  }
  const writes = [];
  for (const [el, entry] of latest) {
    const off = !entry.isIntersecting;
    if (off === el.classList.contains(OFFSCREEN)) continue;
    let size = null;
    if (off) {
      const box = Number(entry.boundingClientRect?.height) || 0;
      if (box > 0 && el.style) size = `auto ${placeholderHeight(box, readStyle(el))}px`;
    }
    writes.push([el, off, size]);
  }
  for (const [el, off, size] of writes) {
    if (size) el.style.containIntrinsicHeight = size;
    el.classList.toggle(OFFSCREEN, off);
  }
  return writes.length;
}

function defaultReadStyle(el) {
  try {
    return typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
  } catch {
    return null;
  }
}

/**
 * Mark message groups that sit well outside the scrollport so the browser
 * can skip their layout. Rows inside the margin stay fully painted, which
 * keeps avatar frames (they overflow the row) unclipped.
 *
 * One observer lives for the list element. New rows (a new message, the
 * tail-first open filling in the older history, a loaded page) are observed
 * as they mount; rows already marked keep their class. Re-creating the
 * observer per message used to strip `is-offscreen` from every row first,
 * which laid out the whole history again on each incoming message.
 * Each hidden row keeps its real height as its placeholder (applyOffscreen),
 * so hiding and showing rows never moves the list.
 */
export function useOffscreenRows(listRef, rowCount) {
  const stateRef = useRef(null);

  useEffect(() => {
    const list = listRef.current;
    const current = stateRef.current;
    const usable = Boolean(list) && rowCount >= OFFSCREEN_MIN_MESSAGES && typeof IntersectionObserver === "function";
    if (!usable) {
      if (current) destroyOffscreenTracker(current);
      stateRef.current = null;
      return;
    }
    const root = list.closest?.(".messages-container") || null;
    let st = current;
    if (st && (st.list !== list || st.root !== root)) {
      destroyOffscreenTracker(st);
      st = null;
    }
    if (!st) {
      if (list.querySelectorAll(ROW_SELECTOR).length < OFFSCREEN_MIN_GROUPS) return;
      st = createOffscreenTracker(list, root);
      stateRef.current = st;
    }
    syncOffscreenTracker(st);
  }, [listRef, rowCount]);

  useEffect(() => () => {
    if (stateRef.current) destroyOffscreenTracker(stateRef.current);
    stateRef.current = null;
  }, []);
}

export function createOffscreenTracker(list, root) {
  const st = { list, root, nodes: new Set(), io: null, mo: null, raf: 0 };
  st.io = new IntersectionObserver(
    (entries) => {
      applyOffscreenBatch(entries);
    },
    { root, rootMargin: "700px 0px", threshold: 0 }
  );
  // Rows that mount without a message-count change (tail-first open, regrouping).
  if (typeof MutationObserver === "function") {
    st.mo = new MutationObserver(() => {
      if (st.raf || typeof requestAnimationFrame !== "function") return;
      st.raf = requestAnimationFrame(() => {
        st.raf = 0;
        syncOffscreenTracker(st);
      });
    });
    st.mo.observe(list, { childList: true });
  }
  return st;
}

export function syncOffscreenTracker(st) {
  for (const node of st.nodes) {
    if (node.parentNode !== st.list) {
      st.io.unobserve(node);
      st.nodes.delete(node);
    }
  }
  for (const node of st.list.querySelectorAll(`:scope > ${ROW_SELECTOR}`)) {
    if (st.nodes.has(node)) continue;
    st.nodes.add(node);
    st.io.observe(node);
  }
}

export function destroyOffscreenTracker(st) {
  if (st.raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(st.raf);
  st.mo?.disconnect();
  st.io.disconnect();
  st.nodes.forEach((node) => node.classList.remove(OFFSCREEN));
  st.nodes.clear();
}
