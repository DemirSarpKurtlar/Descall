/**
 * Deddy, the Descall robot: decorative pictures on the marketing pages. One size table for the
 * React component (components/Deddy.jsx) and the prerendered shell, so the box never moves.
 * Files: public/brand/deddy/<pose>.avif + .webp, trimmed, 560 px high (scripts/make-deddy.mjs).
 */
export const DEDDY_SIZES = {
  "celebrate": [495, 560],
  "headset": [428, 560],
  "point-right": [482, 560],
  "sleep": [355, 560],
  "wave": [406, 560],
};

export function deddyFiles(pose, base = "/") {
  return { avif: `${base}brand/deddy/${pose}.avif`, webp: `${base}brand/deddy/${pose}.webp` };
}

/** Prerendered twin of <Deddy />: empty alt, lazy unless it is on the first screen, never the LCP picture. */
export function deddyHtml(pose, place, { eager = false } = {}) {
  const [w, h] = DEDDY_SIZES[pose];
  const f = deddyFiles(pose);
  return `<picture class="seo-deddy is-${place}"><source type="image/avif" srcset="${f.avif}" /><img src="${f.webp}" alt="" aria-hidden="true" width="${w}" height="${h}" decoding="async" ${eager ? 'fetchpriority="low"' : 'loading="lazy"'} /></picture>`;
}
