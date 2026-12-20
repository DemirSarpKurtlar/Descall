/**
 * Run a chunk preload when the main thread is idle (requestIdleCallback, else a short
 * timeout). Used by the lazy feature UIs (whiteboard, chat game card, call handoff, ...):
 * the App chunk stays small, and the chunk is in before the user opens the feature.
 * Returns a cancel function, so it fits a useEffect cleanup.
 */
export function idlePreload(preload, { timeout = 4000, fallbackMs = 1500 } = {}) {
  if (typeof preload !== "function") return () => {};
  const run = () => {
    try {
      const p = preload();
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch {
      /* a failed preload is retried by the real render */
    }
  };
  if (typeof window === "undefined") return () => {};
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout });
    return () => window.cancelIdleCallback?.(id);
  }
  const id = setTimeout(run, fallbackMs);
  return () => clearTimeout(id);
}
