/**
 * Channel settings window tabs (components/servers/tempRooms/TempCreatorSettings.jsx, desktop).
 * One window for every tab: the left menu only swaps the right pane, so the scrim and the
 * window are never unmounted and re-mounted between tabs (owner report, Dec 2026: changing a
 * tab closed the window and opened another one with its own open animation).
 */

export const CHANNEL_SETTINGS_TABS = Object.freeze(["overview", "perms", "temp", "delete"]);

/**
 * The tab to show after a press on `requested` while `current` is shown.
 * Unknown tabs and a press on the shown tab keep `current`; `canLeave()` returning false
 * (a pane with unsaved edits) keeps `current` too.
 */
export function nextChannelSettingsTab(current, requested, { canLeave } = {}) {
  const from = CHANNEL_SETTINGS_TABS.includes(current) ? current : "temp";
  if (!CHANNEL_SETTINGS_TABS.includes(requested) || requested === from) return from;
  if (typeof canLeave === "function" && canLeave() === false) return from;
  return requested;
}
