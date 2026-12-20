/**
 * Descall Yılın: which entry points show (banner, ring, notice card). Pure and tiny on purpose:
 * the eager gates (components/yearRecap/YearGate.jsx, the story strip) read it, and the deck
 * builder (model.js, which re-exports it) stays in the lazy entry / player chunks.
 *
 * view = GET /api/year; dismissedLocal = the banner was closed on this device (the server
 * keeps dismissed_at too).
 */
export function entryState(view, { dismissedLocal = false, now = Date.now() } = {}) {
  const has = Boolean(view && view.ready && view.recap && view.available !== false && view.until && now < Date.parse(view.until));
  if (!has) return { banner: false, ring: false, notice: false };
  return {
    banner: !view.dismissed && !dismissedLocal,
    ring: true,
    ringSeen: Boolean(view.seen),
    notice: !view.seen && !view.dismissed,
  };
}
