/**
 * Entry point for "Etkinlik oluştur" in the server menus (server menu v2, draft A).
 * Server events are built separately; the menus show the row only while this flag is on
 * and the member has CREATE_EVENTS or MANAGE_EVENTS (lib/serverContextMenu.js). The
 * events feature listens for `descall:server-event-create` and opens its own editor.
 */
export const SERVER_EVENTS_ENABLED = false;

export function openCreateServerEvent(serverId) {
  window.dispatchEvent(new CustomEvent("descall:server-event-create", { detail: { serverId } }));
}
