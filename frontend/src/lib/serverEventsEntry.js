/**
 * Entry point for "Etkinlik oluştur" in the server menus (server menu v2, draft A).
 * Server events (components/servers/events/) are on since 4.4.12. The menus show the row
 * only while events are on and the member has CREATE_EVENTS or MANAGE_EVENTS
 * (lib/serverContextMenu.js). The events feature (ServerEventsHost) listens for
 * `descall:server-event-create` and opens its own editor.
 *
 * Extra off switch on one device: localStorage "descall:server-events" = "0" hides the
 * events entry row in the channel list and the "Etkinlik oluştur" menu rows.
 */
export const SERVER_EVENTS_ENABLED = true;

/** SERVER_EVENTS_ENABLED and not switched off on this device. */
export function serverEventsOn() {
  if (!SERVER_EVENTS_ENABLED) return false;
  try {
    return typeof localStorage === "undefined" || localStorage.getItem("descall:server-events") !== "0";
  } catch {
    return true;
  }
}

export function openCreateServerEvent(serverId) {
  window.dispatchEvent(new CustomEvent("descall:server-event-create", { detail: { serverId } }));
}
