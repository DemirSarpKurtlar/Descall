/**
 * Phone connection pill: "You're offline" / "Reconnecting…" / "Back online".
 *
 * App.jsx always tracked the socket (isConnected, reconnectState) and built a
 * connectionLabel, but nothing rendered it: on a train or in a lift the phone
 * app sat on a silent, stale list while messages failed or queued. The pill is
 * the native pattern (Messages / Telegram "Waiting for network"): a small
 * glass capsule that only shows after the link has been down for a moment, so
 * a quick resume from the background or a node switch never flashes it, and
 * says "Back online" briefly once the socket is up again.
 *
 * Pure parts here (connectionPill.selftest.mjs); the component is
 * components/layout/ConnectionPill.jsx.
 */

/** Down at least this long before the pill shows (background resume reconnects faster). */
export const CONNECTION_PILL_DELAY_MS = 1500;
/** How long "Back online" stays after the socket is up again. */
export const CONNECTION_PILL_BACK_MS = 1800;

/**
 * What the link looks like right now, before any delay.
 * - "offline": the device has no network (navigator.onLine false).
 * - "reconnecting": the network is there but the socket is down after it had
 *   connected once (socket.io retries on its own).
 * - null: connected, or the first connect has not happened yet (the boot
 *   splash / skeleton covers that).
 */
export function connectionPillKind({ online = true, connected = false, everConnected = false } = {}) {
  if (online === false) return "offline";
  if (connected || !everConnected) return null;
  return "reconnecting";
}

/**
 * Next shown state. Idempotent: asking again at any time gives the same answer
 * for the same facts. `shown` is what the pill shows now (null | "offline" |
 * "reconnecting" | "back"), `kind` the live state (connectionPillKind),
 * `downForMs` how long the link has been down, `sinceBackMs` how long "Back
 * online" has been up. Returns { shown, wait }: wait = ms until the caller
 * should ask again (null = nothing pending).
 */
export function nextConnectionPill({ shown = null, kind = null, downForMs = 0, sinceBackMs = 0 } = {}) {
  if (kind) {
    // Already telling the user the link is down: follow it at once (offline <-> reconnecting).
    if (shown === "offline" || shown === "reconnecting") return { shown: kind, wait: null };
    if (downForMs >= CONNECTION_PILL_DELAY_MS) return { shown: kind, wait: null };
    // A short drop: "Back online" from the previous one stays, nothing new shows yet.
    return { shown: shown === "back" ? "back" : null, wait: CONNECTION_PILL_DELAY_MS - downForMs };
  }
  if (shown === "offline" || shown === "reconnecting") return { shown: "back", wait: CONNECTION_PILL_BACK_MS };
  if (shown === "back" && sinceBackMs < CONNECTION_PILL_BACK_MS) return { shown: "back", wait: CONNECTION_PILL_BACK_MS - sinceBackMs };
  return { shown: null, wait: null };
}

/** i18n keys (flat app strings, present in all 7 locales). */
export const CONNECTION_PILL_TEXT = Object.freeze({
  offline: "You're offline",
  reconnecting: "Reconnecting…",
  back: "Back online",
});
