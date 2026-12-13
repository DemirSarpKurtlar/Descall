/**
 * Abstract art for the official interest servers and the game tiles of the "Deneyimini
 * kişiselleştir" flow (draft A, docs/design/interest-servers/draft-a.html). A gradient and
 * a few shapes from a hue and a shape name: never a game's logo or picture (owner rule).
 *
 * Pure ESM, no DOM: the client draws it inline (src/components/onboarding/personalize) and
 * backend/scripts/seedInterestServers.cjs renders the same SVG to a PNG server icon (sharp).
 * Tests: lib/interestServers/art.selftest.mjs.
 */

export const SHAPES = Object.freeze(["rings", "bubbles", "target", "blocks", "phone", "wave", "brackets", "stars", "book", "grid", "stripes", "orbit"]);

/** Game tile palettes per genre: [hue, second hue offset]. */
const GENRE_HUE = Object.freeze({ shooter: 8, sandbox: 112, mobile: 36, strategy: 222, sports: 150, other: 262 });
const GENRE_SHAPES = Object.freeze({ shooter: ["target", "stripes", "orbit"], sandbox: ["blocks", "grid", "stars"], mobile: ["phone", "bubbles", "rings"], strategy: ["grid", "orbit", "rings"], sports: ["stripes", "rings", "orbit"], other: ["stars", "wave", "bubbles"] });

/** Small stable hash (FNV-1a) for picking variations from an id. */
export function hashOf(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text || "")) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function n(v) {
  return Math.round(v * 100) / 100;
}

function cleanId(raw) {
  return String(raw || "a").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "a";
}

/** Shape layers on a `s` x `s` square, white with alpha (seed varies the layout). */
function layers(shape, s, seed) {
  const w = (a) => `rgba(255,255,255,${a})`;
  const r = (k) => ((seed >>> k) & 255) / 255; // 0..1
  switch (shape) {
    case "rings":
      return `<circle cx="${n(s * 0.5)}" cy="${n(s * 0.5)}" r="${n(s * 0.36)}" fill="none" stroke="${w(0.5)}" stroke-width="${n(s * 0.13)}" stroke-dasharray="${n(s * 0.235)} ${n(s * 0.235)}"/><circle cx="${n(s * 0.5)}" cy="${n(s * 0.5)}" r="${n(s * 0.36)}" fill="none" stroke="${w(0.18)}" stroke-width="${n(s * 0.13)}"/>`;
    case "bubbles":
      return `<circle cx="${n(s * 0.38)}" cy="${n(s * 0.42)}" r="${n(s * 0.24)}" fill="${w(0.34)}"/><circle cx="${n(s * 0.66)}" cy="${n(s * 0.6)}" r="${n(s * 0.19)}" fill="${w(0.22)}"/><circle cx="${n(s * 0.7)}" cy="${n(s * 0.26)}" r="${n(s * 0.07)}" fill="${w(0.4)}"/>`;
    case "target":
      return `<circle cx="${n(s * 0.5)}" cy="${n(s * 0.5)}" r="${n(s * 0.34)}" fill="none" stroke="${w(0.3)}" stroke-width="${n(s * 0.06)}"/><circle cx="${n(s * 0.5)}" cy="${n(s * 0.5)}" r="${n(s * 0.16)}" fill="${w(0.42)}"/><path d="M${n(s * 0.5)} ${n(s * 0.02)}V${n(s * 0.26)}M${n(s * 0.5)} ${n(s * 0.74)}V${n(s * 0.98)}M${n(s * 0.02)} ${n(s * 0.5)}H${n(s * 0.26)}M${n(s * 0.74)} ${n(s * 0.5)}H${n(s * 0.98)}" stroke="${w(0.3)}" stroke-width="${n(s * 0.05)}"/>`;
    case "blocks": {
      const c = s / 4;
      let out = "";
      for (let i = 0; i < 4; i += 1) {
        for (let j = 0; j < 4; j += 1) {
          const a = [0.04, 0.34, 0.14, 0.44, 0.24][(i + j * 3 + (seed % 5)) % 5];
          out += `<rect x="${n(i * c + 1)}" y="${n(j * c + 1)}" width="${n(c - 2)}" height="${n(c - 2)}" rx="${n(s * 0.03)}" fill="${w(a)}"/>`;
        }
      }
      return out;
    }
    case "phone":
      return `<rect x="${n(s * 0.3)}" y="${n(s * 0.14)}" width="${n(s * 0.4)}" height="${n(s * 0.72)}" rx="${n(s * 0.09)}" fill="${w(0.16)}" stroke="${w(0.5)}" stroke-width="${n(s * 0.05)}"/><circle cx="${n(s * 0.5)}" cy="${n(s * 0.47)}" r="${n(s * 0.1)}" fill="${w(0.5)}"/><circle cx="${n(s * 0.18)}" cy="${n(s * 0.8)}" r="${n(s * 0.12)}" fill="${w(0.14)}"/>`;
    case "wave": {
      const bars = [0.3, 0.55, 0.8, 0.45, 0.65, 0.35];
      return bars
        .map((h, i) => {
          const bh = s * h * (0.85 + r(i * 3) * 0.3);
          const x = s * (0.14 + i * 0.13);
          return `<rect x="${n(x)}" y="${n((s - bh) / 2)}" width="${n(s * 0.08)}" height="${n(bh)}" rx="${n(s * 0.04)}" fill="${w(0.22 + (i % 3) * 0.1)}"/>`;
        })
        .join("");
    }
    case "brackets":
      return `<path d="M${n(s * 0.36)} ${n(s * 0.28)}L${n(s * 0.18)} ${n(s * 0.5)}L${n(s * 0.36)} ${n(s * 0.72)}M${n(s * 0.64)} ${n(s * 0.28)}L${n(s * 0.82)} ${n(s * 0.5)}L${n(s * 0.64)} ${n(s * 0.72)}" fill="none" stroke="${w(0.55)}" stroke-width="${n(s * 0.08)}" stroke-linecap="round" stroke-linejoin="round"/><path d="M${n(s * 0.55)} ${n(s * 0.24)}L${n(s * 0.45)} ${n(s * 0.76)}" stroke="${w(0.3)}" stroke-width="${n(s * 0.07)}" stroke-linecap="round"/>`;
    case "stars": {
      const star = (cx, cy, k, a) => `<path d="M${n(cx)} ${n(cy - k)}L${n(cx + k * 0.28)} ${n(cy - k * 0.28)}L${n(cx + k)} ${n(cy)}L${n(cx + k * 0.28)} ${n(cy + k * 0.28)}L${n(cx)} ${n(cy + k)}L${n(cx - k * 0.28)} ${n(cy + k * 0.28)}L${n(cx - k)} ${n(cy)}L${n(cx - k * 0.28)} ${n(cy - k * 0.28)}Z" fill="${w(a)}"/>`;
      return star(s * 0.42, s * 0.46, s * 0.3, 0.5) + star(s * 0.76, s * 0.24, s * 0.12, 0.4) + star(s * 0.74, s * 0.76, s * 0.09, 0.3);
    }
    case "book":
      return `<path d="M${n(s * 0.5)} ${n(s * 0.3)}C${n(s * 0.4)} ${n(s * 0.22)} ${n(s * 0.24)} ${n(s * 0.22)} ${n(s * 0.14)} ${n(s * 0.26)}V${n(s * 0.76)}C${n(s * 0.24)} ${n(s * 0.72)} ${n(s * 0.4)} ${n(s * 0.72)} ${n(s * 0.5)} ${n(s * 0.8)}C${n(s * 0.6)} ${n(s * 0.72)} ${n(s * 0.76)} ${n(s * 0.72)} ${n(s * 0.86)} ${n(s * 0.76)}V${n(s * 0.26)}C${n(s * 0.76)} ${n(s * 0.22)} ${n(s * 0.6)} ${n(s * 0.22)} ${n(s * 0.5)} ${n(s * 0.3)}Z" fill="${w(0.22)}" stroke="${w(0.55)}" stroke-width="${n(s * 0.05)}" stroke-linejoin="round"/><path d="M${n(s * 0.5)} ${n(s * 0.3)}V${n(s * 0.78)}" stroke="${w(0.5)}" stroke-width="${n(s * 0.04)}"/>`;
    case "grid": {
      let out = "";
      for (let i = 1; i < 4; i += 1) {
        out += `<path d="M${n((s * i) / 4)} 0V${n(s)}M0 ${n((s * i) / 4)}H${n(s)}" stroke="${w(0.16)}" stroke-width="${n(s * 0.025)}"/>`;
      }
      const cx = s * (0.25 + 0.5 * r(2));
      const cy = s * (0.25 + 0.5 * r(10));
      return out + `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(s * 0.16)}" fill="${w(0.38)}"/><rect x="${n(s * 0.58)}" y="${n(s * 0.58)}" width="${n(s * 0.22)}" height="${n(s * 0.22)}" rx="${n(s * 0.04)}" fill="${w(0.2)}"/>`;
    }
    case "stripes": {
      let out = "";
      for (let i = -2; i < 6; i += 1) {
        out += `<path d="M${n(i * s * 0.22)} ${n(s)}L${n(i * s * 0.22 + s * 0.6)} 0" stroke="${w(i % 2 ? 0.1 : 0.22)}" stroke-width="${n(s * 0.09)}"/>`;
      }
      return out + `<circle cx="${n(s * (0.3 + 0.4 * r(4)))}" cy="${n(s * 0.36)}" r="${n(s * 0.13)}" fill="${w(0.36)}"/>`;
    }
    case "orbit":
    default:
      return `<circle cx="${n(s * 0.72)}" cy="${n(s * 0.3)}" r="${n(s * 0.42)}" fill="none" stroke="${w(0.22)}" stroke-width="${n(s * 0.07)}"/><circle cx="${n(s * 0.72)}" cy="${n(s * 0.3)}" r="${n(s * 0.2)}" fill="${w(0.28)}"/><circle cx="${n(s * 0.18)}" cy="${n(s * 0.86)}" r="${n(s * 0.26)}" fill="${w(0.12)}"/>`;
  }
}

/**
 * The SVG markup (string) of one art square.
 * @param {{ hue: number, shape: string, seed?: string|number }} spec
 * @param {{ size?: number, radius?: number, id?: string, bleed?: boolean }} opt
 *   radius: corner radius in px (0 = square, for icons the app clips itself)
 *   bleed: no clip path at all (PNG server icons: the app draws its own rounded mask)
 */
export function artSvg(spec, { size = 64, radius = null, id = "isv", bleed = false } = {}) {
  const s = Math.max(8, Number(size) || 64);
  const hue = ((Number(spec?.hue) || 0) % 360 + 360) % 360;
  const shape = SHAPES.includes(spec?.shape) ? spec.shape : "orbit";
  const seed = hashOf(`${spec?.seed ?? ""}${shape}${hue}`);
  const gid = cleanId(id);
  const rx = radius == null ? Math.round(s * 0.29) : Math.max(0, Number(radius) || 0);
  const grad = `<linearGradient id="${gid}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 78% 62%)"/><stop offset="1" stop-color="hsl(${(hue + 330) % 360} 70% 40%)"/></linearGradient>`;
  const clip = bleed ? "" : `<clipPath id="${gid}c"><rect width="${s}" height="${s}" rx="${rx}"/></clipPath>`;
  const body = `<rect width="${s}" height="${s}" fill="url(#${gid}g)"/>${layers(shape, s, seed)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}"><defs>${grad}${clip}</defs>${bleed ? body : `<g clip-path="url(#${gid}c)">${body}</g>`}</svg>`;
}

/** Art spec of a game tile: genre palette, a shape picked from the id. */
export function gameArtSpec(gameId, genre) {
  const g = GENRE_HUE[genre] != null ? genre : "other";
  const h = hashOf(gameId);
  const shapes = GENRE_SHAPES[g];
  return { hue: (GENRE_HUE[g] + (h % 46) - 23 + 360) % 360, shape: shapes[h % shapes.length], seed: gameId };
}

/** Art spec of a catalog server by key (the seed's spec, mirrored for the client fallback). */
export const SERVER_ART = Object.freeze({
  community: { hue: 228, shape: "orbit" },
  help: { hue: 168, shape: "rings" },
  meet: { hue: 330, shape: "bubbles" },
  shooter: { hue: 6, shape: "target" },
  minecraft: { hue: 118, shape: "blocks" },
  mobile: { hue: 38, shape: "phone" },
  music: { hue: 268, shape: "wave" },
  code: { hue: 205, shape: "brackets" },
  anime: { hue: 300, shape: "stars" },
  study: { hue: 48, shape: "book" },
  openworld: { hue: 24, shape: "grid" },
  strategy: { hue: 222, shape: "grid" },
  sports: { hue: 150, shape: "stripes" },
});

export function serverArtSpec(key) {
  return SERVER_ART[key] || { hue: hashOf(key) % 360, shape: "orbit", seed: key };
}
