/**
 * Small art of Descall Yılın used outside the player too (banners, ring, notice): Phosphor
 * icons (fill weight, lib/yearRecap/icons.generated.js) and the real Descall mark. No canvas,
 * no story renderer, so the entry points stay light.
 */
import { YEAR_ICONS } from "../../lib/yearRecap/icons.generated.js";

export function ic(name, size = 20, color = "currentColor") {
  const ds = YEAR_ICONS[name] || [];
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 256 256" fill="${color}" aria-hidden="true">${ds.map((d) => `<path d="${d}"/>`).join("")}</svg>`;
}

const MARK_D = "M67.58 62.5A27.25 27.25 0 1 1 37.5 32.42A5.75 5.75 0 0 1 38.76 43.85A15.75 15.75 0 1 0 56.15 61.24A5.75 5.75 0 0 1 67.58 62.5ZM32.42 37.5A27.25 27.25 0 1 1 62.5 67.58A5.75 5.75 0 0 1 61.24 56.15A15.75 15.75 0 1 0 43.85 38.76A5.75 5.75 0 0 1 32.42 37.5ZM44.25 50a5.75 5.75 0 1 0 11.5 0a5.75 5.75 0 1 0 -11.5 0Z";
/** The real Descall tile (public/brand/descall-mark.svg). */
export function markTile(size) {
  return `<svg class="mk" width="${size}" height="${size}" viewBox="0 0 1024 1024" aria-hidden="true"><rect width="1024" height="1024" rx="230" fill="#393C4D"/><path transform="translate(87.07 87.07) scale(8.5)" fill="#587AF5" d="${MARK_D}"/></svg>`;
}
/** The symbol alone (same path), any colour. */
export function markGlyph(size, color = "#587AF5") {
  return `<svg class="mk" width="${size}" height="${size}" viewBox="9 9 82 82" aria-hidden="true"><path fill="${color}" d="${MARK_D}"/></svg>`;
}

