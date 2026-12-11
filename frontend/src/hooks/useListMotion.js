import { useLayoutEffect, useRef } from "react";
import {
  GHOST_CLASS,
  KEY_ATTR,
  MAX_ANIMATED_ROWS,
  animateEnter,
  animateMove,
  cancelRowAnimation,
  classifyChange,
  diffKeys,
  flipDelta,
  ghostOut,
  keysSignature,
  motionReduced,
  rectVisible,
  relativeDelta,
  staggerDelay,
  visibleRange,
} from "../lib/listMotion";

function viewportHeight() {
  return typeof window !== "undefined" ? window.innerHeight || 0 : 0;
}

function topRows(container) {
  if (!container) return [];
  // Fading copies of removed rows are not rows.
  return Array.from(container.children || []).filter((el) => !el.classList?.contains(GHOST_CLASS));
}

/**
 * Rows that can be on screen: the container's children (React keeps a row's
 * node while its key stays, so a row is followed by node identity) plus,
 * with `nested`, the matching elements inside them.
 */
function visibleRows(container, nested) {
  const rows = topRows(container);
  if (!rows.length) return [];
  const vh = viewportHeight();
  const rects = new Map();
  const rectAt = (i) => {
    let r = rects.get(i);
    if (!r) { r = rows[i].getBoundingClientRect(); rects.set(i, r); }
    return r;
  };
  const [first, last] = visibleRange(rows.length, rectAt, vh);
  const out = [];
  for (let i = Math.max(0, first - 1); i <= Math.min(rows.length - 1, last + 1); i += 1) {
    out.push(rows[i]);
    if (nested) rows[i].querySelectorAll(nested).forEach((n) => { if (!n.closest(`.${GHOST_CLASS}`)) out.push(n); });
    if (out.length > MAX_ANIMATED_ROWS * 3) break;
  }
  return out;
}

function rowOf(el, container) {
  let n = el;
  while (n && n.parentElement && n.parentElement !== container) n = n.parentElement;
  return n && n.parentElement === container ? n : null;
}

function snapshot(container, nested) {
  const entries = new Map();
  for (const el of visibleRows(container, nested)) {
    if (entries.has(el)) continue;
    const parent = el.parentElement;
    entries.set(el, {
      rect: el.getBoundingClientRect(),
      parent,
      // The row this nested element sits in (null for a top-level row).
      row: parent && parent !== container ? rowOf(parent, container) : null,
    });
  }
  return entries;
}

/**
 * Choreograph a keyed list (see lib/listMotion.js). Pass the list's keys in
 * render order; put `data-lm-key={key}` on a row where `enter` should find
 * it. The rows are the container's children, followed by node identity.
 *
 * Options:
 *  - enabled       : off → rows just appear (also off under reduced motion)
 *  - stagger       : first time rows show, fade them in one after another
 *  - enter         : rows inserted later fade in where they land
 *  - exit          : removed rows fade out over the gap (static copy)
 *  - move          : rows that moved glide from their old place (FLIP)
 *  - nested        : selector of rows inside rows (message bubbles in groups)
 *  - resetKey      : a new value means a new list (conversation, tab): no
 *                    choreography for that change; the stagger plays again
 *                    with `staggerOnReset`
 *  - when          : (diff) => boolean, which small changes to animate
 *                    (the chat: removals only; its new messages have their
 *                    own entrance)
 *  - beforeMeasure : runs right before the new layout is measured (the chat
 *                    re-pins its scroller here, so the measure sees the final
 *                    scroll position, not the one before the re-pin)
 */
export function useListMotion(containerRef, keys, {
  enabled = true,
  stagger = true,
  enter = true,
  exit = true,
  move = true,
  nested = null,
  resetKey = undefined,
  staggerOnReset = false,
  when = null,
  beforeMeasure = null,
} = {}) {
  const state = useRef({ keys: null, sig: null, resetKey, mounted: false, snap: null, snapSig: null });
  const sig = keysSignature(keys);
  const s = state.current;

  // Render phase: the DOM still shows the last commit. Measure it once per
  // new key list so the commit can be compared with it.
  if (enabled && s.mounted && s.sig !== sig && s.snapSig !== sig && s.resetKey === resetKey) {
    const container = containerRef.current;
    s.snap = null;
    s.snapSig = null;
    // Not a change this list animates: skip the measuring too.
    const wanted = !when || when(diffKeys(s.keys || [], Array.isArray(keys) ? keys : []));
    if (wanted && container && container.isConnected && !motionReduced()) {
      try {
        s.snap = snapshot(container, nested);
        s.snapSig = sig;
      } catch {
        s.snap = null;
      }
    }
  }

  const beforeRef = useRef(beforeMeasure);
  beforeRef.current = beforeMeasure;
  const whenRef = useRef(when);
  whenRef.current = when;

  useLayoutEffect(() => {
    const st = state.current;
    const prevKeys = st.keys || [];
    const nextKeys = Array.isArray(keys) ? keys.map(String) : [];
    const snap = st.snapSig === sig ? st.snap : null;
    st.snap = null;
    st.snapSig = null;
    st.keys = nextKeys;
    st.sig = sig;
    const reset = st.resetKey !== resetKey;
    st.resetKey = resetKey;
    const container = containerRef.current;
    if (reset) st.mounted = staggerOnReset ? false : nextKeys.length > 0;

    const off = !enabled || !container || motionReduced() || (typeof document !== "undefined" && document.hidden);

    if (!st.mounted) {
      if (!nextKeys.length) return;
      st.mounted = true;
      if (off || !stagger) return;
      try {
        let i = 0;
        const vh = viewportHeight();
        for (const el of visibleRows(container, nested)) {
          // A section that holds rows: its rows come in one by one instead.
          if (nested && !el.matches?.(nested) && el.querySelector?.(nested)) continue;
          if (!rectVisible(el.getBoundingClientRect(), vh, 0)) continue;
          animateEnter(el, { delay: staggerDelay(i) });
          i += 1;
          if (i >= MAX_ANIMATED_ROWS) break;
        }
      } catch { /* motion never breaks the list */ }
      return;
    }
    if (reset || off || !snap) return;

    const diff = diffKeys(prevKeys, nextKeys);
    if (classifyChange(diff) !== "small") return;
    if (whenRef.current && !whenRef.current(diff)) return;

    try {
      beforeRef.current?.();
      const vh = viewportHeight();
      // Rest first, then measure: a running glide would be measured mid-way.
      const kept = [];
      snap.forEach((entry, el) => {
        if (el.isConnected && container.contains(el)) { cancelRowAnimation(el); kept.push(el); }
      });
      const deltas = new Map();
      const rects = new Map();
      if (move) {
        for (const el of kept) {
          const r = el.getBoundingClientRect();
          rects.set(el, r);
          const d = flipDelta(snap.get(el).rect, r);
          if (d) deltas.set(el, d);
        }
      }
      let budget = MAX_ANIMATED_ROWS;
      deltas.forEach((d, el) => {
        if (budget <= 0) return;
        const row = snap.get(el).row;
        const own = relativeDelta(d, row ? deltas.get(row) || null : null);
        if (!own) return;
        if (!rectVisible(rects.get(el), vh) && !rectVisible(snap.get(el).rect, vh)) return;
        animateMove(el, own);
        budget -= 1;
      });
      if (exit) {
        snap.forEach((entry, el) => {
          if (budget <= 0 || el.isConnected) return;
          // Its row left too: the row's copy already shows it.
          if (entry.row && !entry.row.isConnected && snap.has(entry.row)) return;
          if (!rectVisible(entry.rect, vh, 0)) return;
          if (ghostOut(el, entry.rect, entry.parent)) budget -= 1;
        });
      }
      if (enter && diff.added.length && !diff.appendedTail) {
        for (const k of diff.added) {
          if (budget <= 0) break;
          const el = container.querySelector(`[${KEY_ATTR}="${cssEscape(k)}"]`);
          if (!el || snap.has(el) || !rectVisible(el.getBoundingClientRect(), vh, 0)) continue;
          animateEnter(el, { y: 0, scale: 0.97 });
          budget -= 1;
        }
      }
    } catch { /* motion never breaks the list */ }
    // keys / options are read through `sig` and refs on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, resetKey, enabled]);
}

function cssEscape(v) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(v);
  return String(v).replace(/["\\]/g, "\\$&");
}

export default useListMotion;
