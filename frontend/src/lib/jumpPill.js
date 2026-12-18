/**
 * Draft A "Yumuşak kaybolma" (message area redesign, Dec 2026, owner pick).
 *
 * On the desktop glass floating composer (html.glass-desktop, ChatPanel
 * .main-panel.is-floating-header) the message list fades out before the
 * composer through a mask on the scroller (styles/glass-desktop/floatingHeader.css
 * section 5). The mask would also hide the round jump-to-bottom button that
 * lives inside the list, so the button becomes a pill on the composer
 * container (MessageList renders it through a portal).
 *
 * The host is only returned where that mask applies: the scroller is a direct
 * child of a floating-header main panel that also has a composer container.
 * Everywhere else (phone, classic layout, no composer) the old round button stays.
 */
export function floatingJumpHost(scroller, doc = typeof document !== "undefined" ? document : null) {
  if (!scroller || !doc) return null;
  if (!doc.documentElement?.classList?.contains("glass-desktop")) return null;
  const panel = scroller.parentElement;
  if (!panel || !panel.classList?.contains("main-panel") || !panel.classList.contains("is-floating-header")) return null;
  if (!scroller.classList?.contains("messages-container")) return null;
  for (const child of panel.children || []) {
    if (child.classList?.contains("composer-container")) return child;
  }
  return null;
}

/** Pill label key: a count of unseen messages, or the plain "newest" label. */
export function jumpPillLabel(unseen) {
  const n = Number(unseen) || 0;
  if (n <= 0) return { key: "chatx.jumpLatest", vars: undefined };
  if (n > 99) return { key: "chatx.newMessagesPillMany", vars: undefined };
  return { key: "chatx.newMessagesPill", vars: { count: n } };
}
