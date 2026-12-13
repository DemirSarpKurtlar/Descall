import { memo } from "react";

/**
 * Props comparator for sheets / modals that stay mounted while closed.
 *
 * Closed before and after: the parent's render is skipped, whatever else
 * changed (inline callbacks, a new friends array, a received message). A
 * closed sheet draws nothing, and many of them (the group sheets, "Yeni
 * oluştur", the GIF picker) used to rebuild their whole friend list on every
 * App render: on the phone that was most of the cost of a received message
 * or a presence change (e2e/perf/renderCount.perf.cjs).
 *
 * Opening (closed -> open) and closing (open -> closed, the exit animation
 * starts from the latest props) always render. While open it is a plain
 * shallow compare, so an open sheet updates exactly as before. Internal state
 * and context updates are not affected by a memo comparator.
 */
export function sameWhileClosed(openProp = "open") {
  return function sameProps(prev, next) {
    if (!prev[openProp] && !next[openProp]) return true;
    for (const k in next) {
      if (!Object.is(prev[k], next[k])) return false;
    }
    for (const k in prev) {
      if (!(k in next)) return false;
    }
    return true;
  };
}

/** `memo(Component)` that skips parent renders while the sheet stays closed. */
export function memoWhileClosed(Component, openProp = "open") {
  const M = memo(Component, sameWhileClosed(openProp));
  M.displayName = `WhileClosed(${Component.displayName || Component.name || "Component"})`;
  return M;
}

export default memoWhileClosed;
