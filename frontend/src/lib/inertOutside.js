/**
 * inertOutside (hooks/useModalFocus.js re-exports it): React-free, so node selftests can run
 * it without the app's dependencies installed.
 */
// The Electron title bar (window controls) and the toast stack (painted above every scrim,
// its Undo / Retry must stay clickable) stay usable over every modal.
export const KEEP = ".titlebar, .t2-stack";

/**
 * Makes everything outside `el` inert (each ancestor's siblings, up to <body>), so Tab and a
 * screen reader's virtual cursor stay in the modal. Returns a function that restores exactly
 * what it changed. Layers added to the page later (a nested sheet, a toast) are left alone,
 * and so is anything matching `keep`.
 */
export function inertOutside(el, keep = KEEP) {
  const doc = el?.ownerDocument;
  if (!doc?.body || !doc.body.contains(el)) return () => {};
  const changed = [];
  const shield = (sib) => {
    if (sib.inert || sib.tagName === "SCRIPT" || sib.tagName === "STYLE") return;
    if (keep && sib.matches(keep)) return;
    if (keep && sib.querySelector(keep)) {
      for (const child of Array.from(sib.children)) shield(child);
      return;
    }
    sib.inert = true;
    changed.push(sib);
  };
  for (let node = el; node && node !== doc.body; node = node.parentElement) {
    const parent = node.parentElement;
    if (!parent) break;
    for (const sib of Array.from(parent.children)) {
      if (sib !== node) shield(sib);
    }
  }
  return () => {
    for (const sib of changed) sib.inert = false;
  };
}
