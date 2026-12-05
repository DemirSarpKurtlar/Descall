/** The toolbar button a GlassToolbarMenu hangs from (GlassListHeader "+"). */
export const TOOLBAR_MENU_ANCHOR = '[data-gid="toolbar-plus"]';

/**
 * Pure: does a press on `target` count as "outside" the open menu?
 * Presses on the anchor are left to its own click toggle: closing on the
 * touchstart / mousedown made that click open the menu again, so "+" could
 * never close it.
 */
export function isOutsideToolbarMenu(target, menuEl, anchorSelector = TOOLBAR_MENU_ANCHOR) {
  if (!target) return true;
  if (menuEl && typeof menuEl.contains === "function" && menuEl.contains(target)) return false;
  if (anchorSelector && typeof target.closest === "function" && target.closest(anchorSelector)) return false;
  return true;
}
