/**
 * Where the minimised call's "Aramaya dön" pill (CallOverlay `.call-return-bar`) is drawn.
 *
 * Classic layout, web and phones: nowhere registered, so the pill stays the fixed capsule at
 * the top centre of the window (under the 40 px title bar in the desktop apps).
 *
 * New desktop navigation (html.desknav, Tauri app + tablets): the top of the main area is the
 * page header strip (chat header pills, Arkadaşlar tabs, the store search), and a fixed pill
 * at the top centre covered it. There the bottom-left user + voice panel (`.uvp.is-desk`)
 * registers an in-flow slot at its top: the pill is portaled into it, the panel grows by the
 * pill's height and the column above shrinks (grid row minmax(0, 1fr)), so the pill never
 * covers anything and never sits under the title bar.
 *
 * Tiny external store (same shape as lib/callMinimize.js), no React import.
 */
let slot = null;
const listeners = new Set();

function emit() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore */
    }
  });
}

/** The registered slot element, or null (none, or no longer in the document). */
export function getCallReturnSlot() {
  if (!slot) return null;
  if (typeof slot.isConnected === "boolean" && !slot.isConnected) return null;
  return slot;
}

/**
 * Stable React ref callback for the slot element. React detaches the old element (null, in
 * the mutation phase) before it attaches the new one (layout phase), so a re-mounted panel
 * hands over cleanly.
 */
export function callReturnSlotRef(el) {
  if (el) {
    if (slot === el) return;
    slot = el;
    emit();
    return;
  }
  if (slot === null) return;
  slot = null;
  emit();
}

/** Test helper / explicit release. */
export function releaseCallReturnSlot(el) {
  if (el && slot !== el) return;
  if (slot === null) return;
  slot = null;
  emit();
}

export function subscribeCallReturnSlot(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
