/**
 * Abstract art squares of the interest servers and game tiles (backend/lib/interestServers/art.mjs,
 * the same generator the seed script uploads as server icons). Never a game's logo.
 */
import { useMemo } from "react";
import { artSvg, gameArtSpec, serverArtSpec } from "../../../../backend/lib/interestServers/art.mjs";

const cache = new Map();
function dataUri(spec, opts) {
  const key = JSON.stringify([spec, opts]);
  if (!cache.has(key)) {
    if (cache.size > 200) cache.clear();
    cache.set(key, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(artSvg(spec, opts))}`);
  }
  return cache.get(key);
}

/** A server icon: its uploaded icon when there is one, else the generated art of its key. */
export function ServerArt({ serverKey, iconUrl, size = 34, className = "" }) {
  const src = useMemo(() => iconUrl || dataUri(serverArtSpec(serverKey), { size: 96, radius: 0, bleed: true, id: `s-${serverKey}` }), [iconUrl, serverKey]);
  return <img className={`isv-art ${className}`.trim()} src={src} alt="" width={size} height={size} draggable="false" />;
}

/** The background art of a game tile. */
export function GameArt({ id, genre, className = "" }) {
  const src = useMemo(() => dataUri(gameArtSpec(id, genre), { size: 160, radius: 0, bleed: true, id: `g-${id}` }), [id, genre]);
  return <img className={`isv-art ${className}`.trim()} src={src} alt="" draggable="false" />;
}

/** A wide banner: the uploaded banner, else the server art stretched. */
export function BannerArt({ serverKey, bannerUrl, className = "" }) {
  const src = useMemo(() => bannerUrl || dataUri(serverArtSpec(serverKey), { size: 240, radius: 0, bleed: true, id: `b-${serverKey}` }), [bannerUrl, serverKey]);
  return <img className={`isv-art ${className}`.trim()} src={src} alt="" draggable="false" />;
}
