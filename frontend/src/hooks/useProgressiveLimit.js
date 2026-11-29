import { startTransition, useEffect, useState } from "react";

/**
 * Long sidebar lists (300 chats, 300 friends) mount in steps.
 *
 * Opening the Sohbetler / Arkadaşlar tab mounted every row in the tap's own
 * frame: 300 rows of avatar, badges and framer wrappers, about 5000
 * components, 600 to 900 ms from tap to paint at 2x / 4x CPU (Nov 2026
 * baseline, e2e/perf/listMount.perf.cjs). Now the first rows (more than a tall
 * window shows) paint with the tap, the rest follow a frame later in
 * transitions that React interrupts for input. The finished list is the same
 * DOM as before, and once a list is complete it stays complete: a chat that
 * arrives later is not held back a frame.
 */
export const PROGRESSIVE_FIRST = 40;
export const PROGRESSIVE_STEP = 80;

/** Next limit after one step: Infinity once the step reaches the end. */
export function nextProgressiveLimit(limit, total, step = PROGRESSIVE_STEP) {
  if (limit === Infinity) return Infinity;
  const next = limit + step;
  return next >= total ? Infinity : next;
}

/** Rows a list of `total` may render now: everything, or the first `limit`. */
export function progressiveSlice(items, limit) {
  if (!Array.isArray(items)) return [];
  return limit === Infinity || items.length <= limit ? items : items.slice(0, limit);
}

export function useProgressiveLimit(total, { first = PROGRESSIVE_FIRST, step = PROGRESSIVE_STEP } = {}) {
  const [limit, setLimit] = useState(first);
  const count = Number(total) || 0;
  useEffect(() => {
    // Nothing loaded yet: wait, the data may still be long.
    if (limit === Infinity || count === 0) return undefined;
    if (count <= limit) {
      setLimit(Infinity);
      return undefined;
    }
    if (typeof requestAnimationFrame !== "function") {
      setLimit(Infinity);
      return undefined;
    }
    let timer = 0;
    // After the frame with the first rows has painted.
    const raf = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        startTransition(() => setLimit((l) => nextProgressiveLimit(l, count, step)));
      }, 0);
    });
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [limit, count, step]);
  return limit;
}
