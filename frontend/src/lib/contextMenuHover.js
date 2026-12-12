/**
 * Which root rows of a context menu are lit.
 *
 * The row under the pointer is always lit at once. An open submenu stays
 * open for a short grace while the pointer crosses other rows on its way
 * to it, but its parent row only keeps the highlight while nothing else is
 * hovered (or the pointer is inside the submenu, which sets `active` back to
 * the parent). Before, the parent kept the highlight and the hovered row
 * stayed dark until the grace ran out, so the highlight lagged behind.
 *
 * @param {number} i         row index
 * @param {number} active    hovered / keyboard row index (-1 = none)
 * @param {number|null} subIndex index of the row whose submenu is open
 * @returns {{ active: boolean, open: boolean }}
 */
export function rowHighlight(i, active, subIndex) {
  const hasSub = subIndex != null && subIndex >= 0;
  const isActive = i === active;
  const open = hasSub && subIndex === i && (active === i || active < 0);
  return { active: isActive, open };
}
