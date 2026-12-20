/**
 * Marketing pages warm the big App chunk (~0.8 MB App.js + catalogs + CSS, about 1.3 MB
 * on the wire) so "Hesap aç" / "Uygulamayı aç" open fast. A first-time visitor on a slow
 * or metered phone connection pays for that download while still reading the page, so:
 *
 * - never on Save-Data or a 2G / 3G effective connection (the chunk then loads on demand,
 *   lazy() in main.jsx reuses the same promise);
 * - otherwise only after the window `load` event and an idle period, so it never competes
 *   with the page's own images and fonts.
 *
 * Dependency-free (main.jsx entry chunk).
 */

const SLOW = /^(slow-2g|2g|3g)$/;

/** False on Save-Data or a 2G / 3G effective connection; true when unknown. */
export function shouldPrefetchAppOnMarketing(nav = typeof navigator !== "undefined" ? navigator : null) {
  try {
    const c = nav && (nav.connection || nav.mozConnection || nav.webkitConnection);
    if (!c) return true;
    if (c.saveData === true) return false;
    return !SLOW.test(String(c.effectiveType || ""));
  } catch {
    return true;
  }
}

/** Run `run` once after the window load event and the next idle period (max ~12 s). */
export function afterLoadIdle(run, { win = typeof window !== "undefined" ? window : null, doc = typeof document !== "undefined" ? document : null, idleTimeoutMs = 4000 } = {}) {
  let done = false;
  const fire = () => {
    if (done) return;
    done = true;
    try {
      run();
    } catch {
      /* best effort */
    }
  };
  if (!win || !doc) {
    fire();
    return;
  }
  const idle = () => {
    if (typeof win.requestIdleCallback === "function") win.requestIdleCallback(fire, { timeout: idleTimeoutMs });
    else win.setTimeout(fire, 1500);
  };
  if (doc.readyState === "complete") idle();
  else win.addEventListener("load", idle, { once: true });
  // A page whose load event never comes (a hanging third-party tag) still warms up.
  win.setTimeout(fire, 12000);
}
