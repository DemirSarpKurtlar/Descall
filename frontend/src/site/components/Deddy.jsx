import { DEDDY_SIZES, deddyFiles } from "../seo/deddy.js";

/**
 * Deddy, the Descall robot. Decoration only (empty alt, hidden from screen readers), fixed box,
 * lazy unless it is on the first screen; `place` picks the spot (glass-public.css .mkt-deddy).
 * The prerendered twin is deddyHtml() in seo/deddy.js.
 */
export default function Deddy({ pose, place, eager = false }) {
  const [width, height] = DEDDY_SIZES[pose];
  const f = deddyFiles(pose, import.meta.env.BASE_URL);
  return (
    <picture className={`mkt-deddy is-${place}`}>
      <source type="image/avif" srcSet={f.avif} />
      <img
        src={f.webp}
        alt=""
        aria-hidden="true"
        width={width}
        height={height}
        decoding="async"
        loading={eager ? undefined : "lazy"}
        fetchpriority={eager ? "low" : undefined}
      />
    </picture>
  );
}
