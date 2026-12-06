"use strict";
// Draft set "Neon Sahil" / Neon Shore: an invented 1980s beach town at dusk. Striped retro sun,
// teal sea, palm silhouettes, pastel art deco hotels with neon trim (no lettering), an empty
// coastal boulevard. Generic retro-coast mood only: no game, franchise, landmark or brand.
const L = require("../../../../frontend/backend/catalog/shop2/c1-lib");
const { N } = require("../../../../frontend/backend/catalog/shop2/c1-frames");
const { badge: badgeArt } = require("../../../../frontend/backend/catalog/shop2/c1-badges");
const { f, rnd, lg, rg, lgU, rgU, blur, pol, arc, circ, band, at, sparkle, pulse, ridge, waveLine, stars, twinkles, scatter, frameDoc, bannerDoc } = L;

const P = ["#1c0b33", "#e8407a", "#ff9a3c", "#4ff0d8"];
const sky = (id, stops) => ({ d: lg(id, stops, 0, 0, 0, 1), b: `<rect width='600' height='200' fill='url(#${id})'/>` });
const glow = (id, color, a = 0.7) => rg(id, [[0, color, a], [1, color, 0]]);
const breathe = (dur = 3, n = 3, lo = ".45") => pulse("opacity", `1;${lo};1`, dur, n);
/** Neon flicker: a couple of drop-outs, three passes, ends lit. */
const flicker = (begin = 0, dur = 1.6) => pulse("opacity", "1;.25;1;1;.6;1;1", dur, 3, begin);

/**
 * Palm frond pointing right from 0,0: a drooping spine with leaflets on both sides.
 * L = length, sag = droop at the tip, w = longest leaflet, sw = stroke width.
 */
function frond(Lh, sag, w, col, sw = 1.3, n = 11) {
  const cx = Lh * 0.48, cy = -Lh * 0.16;
  const P_ = (t) => [2 * (1 - t) * t * cx + t * t * Lh, 2 * (1 - t) * t * cy + t * t * sag];
  const D_ = (t) => [2 * (1 - t) * cx + 2 * t * (Lh - cx), 2 * (1 - t) * cy + 2 * t * (sag - cy)];
  // sawtooth silhouette: each leaflet is a sharp tooth swept toward the tip and hanging down
  const sideA = [], sideB = [];
  const k = Math.max(5, Math.round(n * 0.8));
  for (let i = 0; i < k; i++) {
    const t0 = 0.06 + (i / k) * 0.9, t1 = 0.06 + ((i + 0.55) / k) * 0.9;
    const [x, y] = P_(t0);
    const [dx, dy] = D_(t0);
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len, ty = dy / len, nx = -ty, ny = tx;
    const l = w * (0.6 + 0.4 * Math.sin(Math.PI * Math.min(1, t0 * 1.3))) * (1 - t0 * 0.45);
    const [xb, yb] = P_(t1);
    sideA.push([x, y], [x + (tx * 0.75 + nx * 0.62) * l, y + (ty * 0.75 + ny * 0.62) * l + l * 0.25], [xb, yb]);
    sideB.push([x, y], [x + (tx * 0.75 - nx * 0.62) * l, y + (ty * 0.75 - ny * 0.62) * l + l * 0.4], [xb, yb]);
  }
  const tip = P_(1);
  const pts = [[0, 0], ...sideA, tip, ...sideB.reverse()];
  const d = "M" + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join("L") + "Z";
  return `<path d='${d}' fill='${col}' stroke='${col}' stroke-width='${f(sw * 0.5)}' stroke-linejoin='round'/><path d='M0 0Q${f(cx)} ${f(cy)} ${f(Lh)} ${f(sag)}' fill='none' stroke='${col}' stroke-width='${f(sw * 1.3)}' stroke-linecap='round'/>`;
}

/** Frond aimed at SVG angle a (0 = right, 90 = down), always drooping downward. */
function frondAt(a, Lh, sag, w, col, sw, n) {
  const right = Math.cos((a * Math.PI) / 180) >= 0;
  const tr = right ? `rotate(${f(a)})` : `scale(-1 1) rotate(${f(180 - a)})`;
  return `<g transform='${tr}'>${frond(Lh, sag, w, col, sw, n)}</g>`;
}

/** Palm crown at 0,0: fronds at the given angles [angle, lengthScale]. */
function crown(list, Lh, col, sw = 1.3, nuts = "#2a0e3a") {
  const fr = list.map(([a, s]) => frondAt(a, Lh * s, Lh * s * 0.28, Lh * s * 0.2, col, sw, 11)).join("");
  return fr + `<circle cx='-1.2' cy='1.6' r='${f(Lh * 0.05)}' fill='${nuts}'/><circle cx='1.4' cy='2.2' r='${f(Lh * 0.05)}' fill='${nuts}'/><circle cx='0' cy='0' r='${f(Lh * 0.06)}' fill='${col}'/>`;
}

/** Curved trunk from base to top with ring texture. */
function trunk(x0, y0, x1, y1, bend, w, col, rim) {
  const mx = (x0 + x1) / 2 + bend, my = (y0 + y1) / 2;
  const d = `M${f(x0)} ${f(y0)}Q${f(mx)} ${f(my)} ${f(x1)} ${f(y1)}`;
  return `<path d='${d}' fill='none' stroke='${col}' stroke-width='${w}' stroke-linecap='round'/><path d='${d}' fill='none' stroke='${col}' stroke-width='${f(w * 1.25)}' stroke-dasharray='${f(w * 0.35)} ${f(w * 0.9)}' stroke-opacity='.9'/>` +
    (rim ? `<path d='${d}' fill='none' stroke='${rim}' stroke-width='${f(Math.max(0.6, w * 0.16))}' stroke-opacity='.45' transform='translate(${f(w * 0.32)} 0)'/>` : "");
}

/** Retro sun disc with horizontal cut-out stripes in its lower half (mask). */
function stripeMask(id, cx, cy, r, cuts, clipY = null) {
  const rects = cuts.map(([y, h]) => `<rect x='${f(cx - r - 2)}' y='${f(cy + y)}' width='${f(2 * r + 4)}' height='${h}' fill='#000'/>`).join("");
  const clip = clipY != null ? `<rect x='0' y='${clipY}' width='600' height='400' fill='#000'/>` : "";
  return `<mask id='${id}' maskUnits='userSpaceOnUse' x='-10' y='-10' width='620' height='420'><rect x='-10' y='-10' width='620' height='420' fill='#fff'/>${rects}${clip}</mask>`;
}

module.exports = {
  key: "neon-sahil",
  palette: P,
  name: N("Neon Sahil", "Neon Shore", "Neonküste", "Costa de neón", "Côte néon", "Costa neon", "Неоновый берег"),
  pitch: "Seksenlerden kalma hayali bir sahil kasabasında akşamüstü: çizgili güneş denize iner, palmiyeler kararır, pastel otellerin neonları yanar.",
  pieces: [
    {
      category: "avatar_frame", rarity: "legendary", price: 940,
      name: N("Palmiye Ufku", "Palm Horizon", "Palmenhorizont", "Horizonte de palmeras", "Horizon de palmiers", "Horizonte de palmeiras", "Пальмовый горизонт"),
      desc: N("Gün batımından turkuaza dönen halka; tepede çizgili bir güneş, iki yanda palmiyeler ve titreyen pembe bir neon.", "A ring that turns from sunset to teal, a striped sun on top, palms on both sides and a flickering pink neon.", "Ein Ring, der vom Abendrot ins Türkis übergeht, oben eine gestreifte Sonne, Palmen an den Seiten und ein flackerndes pinkes Neon.", "Un aro que pasa del atardecer al turquesa, un sol a rayas arriba, palmeras a los lados y un neón rosa que parpadea.", "Un anneau qui passe du couchant au turquoise, un soleil rayé en haut, des palmiers sur les côtés et un néon rose qui clignote.", "Um aro que vai do pôr do sol ao turquesa, um sol listrado no topo, palmeiras dos lados e um neon rosa piscando.", "Кольцо от закатного к бирюзовому, полосатое солнце наверху, пальмы по бокам и мигающий розовый неон."),
      art: () => {
        const sx = 100, sy = 13, sr = 11.6;
        const defs = lgU("m", [[0, "#ffe08a"], [0.18, "#ff9a3c"], [0.42, "#e8407a"], [0.66, "#6a2a9a"], [0.86, "#1f9fb0"], [1, "#4ff0d8"]], 100, 14, 100, 186) +
          lgU("sn", [[0, "#fff6b8"], [0.45, "#ffc24a"], [0.8, "#ff7a3c"], [1, "#e8407a"]], 100, sy - sr, 100, sy + sr) +
          glow("sg", "#ffb04a", 0.75) + glow("bk1", "#ff5a7a", 0.85) + glow("bk2", "#ff8a5a", 0.75) + blur("b", 2.2) + blur("b2", 1.2) +
          stripeMask("sm", sx, sy, sr, [[1.2, 1.2], [4, 1.5], [6.8, 1.8]]);
        const halo = `<g filter='url(#b)' opacity='.55'>${circ(81, "#e8407a", 6)}</g>`;
        const neonD = arc(88.4, 16, 344);
        const neon = `<g>${`<path d='${neonD}' fill='none' stroke='#ff4f9a' stroke-width='4.6' stroke-linecap='round' stroke-opacity='.65' filter='url(#b)'/><path d='${neonD}' fill='none' stroke='#ff5fa2' stroke-width='1.9' stroke-linecap='round'/><path d='${neonD}' fill='none' stroke='#ffe0ee' stroke-width='.6' stroke-linecap='round'/>`}${flicker(0.4)}</g>`;
        const tealD = arc(77.6, 132, 228);
        const tealLine = `<path d='${tealD}' fill='none' stroke='#4ff0d8' stroke-width='3' stroke-opacity='.5' filter='url(#b2)'/><path d='${tealD}' fill='none' stroke='#bffff4' stroke-width='.8' stroke-linecap='round'/>`;
        // sea glitter under the ring
        const glit = scatter(12, 9, (r) => { const a = 152 + r() * 56; const [x, y] = pol(91 + r() * 5, a); const w = f(2 + r() * 3); return `<path d='M${f(x - w)} ${y}h${f(2 * w)}' stroke='${r() > 0.5 ? "#4ff0d8" : "#ffd27a"}' stroke-width='1.1' stroke-linecap='round' opacity='.85'>${pulse("opacity", ".9;.2;.9", f(1.6 + r() * 1.4), 3, f(r() * 1.5))}</path>`; });
        // sun
        const sun = `<circle cx='${sx}' cy='${sy + 3}' r='15' fill='url(#sg)'>${breathe(2.4, 3, ".55")}</circle><circle cx='${sx}' cy='${sy}' r='${sr + 1.4}' fill='none' stroke='#ffb04a' stroke-width='1.6' stroke-opacity='.45' filter='url(#b2)'/><circle cx='${sx}' cy='${sy}' r='${sr}' fill='url(#sn)' mask='url(#sm)'/><path d='M${f(sx - sr - 3)} ${f(sy + sr * 0.78)}H${f(sx + sr + 3)}' stroke='#4ff0d8' stroke-width='1.3' stroke-linecap='round'/><path d='M${f(sx - 6.5)} ${f(sy - 5.6)}A${sr - 1.8} ${sr - 1.8} 0 0 1 ${sx + 1} ${f(sy - sr + 1.6)}' fill='none' stroke='#fff' stroke-width='1.2' stroke-linecap='round' stroke-opacity='.75'/>`;
        // palms: big one on the left, small one on the right
        const ink = "#1e0a36";
        const rimmed = (inner, col) => `<g filter='url(#b2)' opacity='.9' stroke='${col}'>${inner.replace(/stroke='#1e0a36'/g, `stroke='${col}'`).replace(/fill='#1e0a36'/g, `fill='${col}'`)}</g>` + inner;
        const [b1x, b1y] = pol(93, 242), [c1x, c1y] = pol(93, 308);
        const bigIn = trunk(b1x, b1y, c1x, c1y, -7, 3.8, ink, null) +
          `<g transform='translate(${c1x} ${c1y})'><g>${crown([[188, 0.8], [214, 0.95], [244, 0.95], [274, 1], [302, 0.72], [330, 0.5], [160, 0.6]], 27, ink, 1.4)}<animateTransform attributeName='transform' type='rotate' values='0;-4;2;0' dur='5s' repeatCount='3'/></g></g>`;
        const big = `<circle cx='${c1x}' cy='${c1y}' r='30' fill='url(#bk1)'/>` + rimmed(bigIn, "#ff6a8a");
        const [b2x, b2y] = pol(93, 118), [c2x, c2y] = pol(93, 56);
        const smallIn = trunk(b2x, b2y, c2x, c2y, 5, 3, ink, null) +
          `<g transform='translate(${c2x} ${c2y})'><g>${crown([[-28, 1], [0, 0.95], [28, 0.75], [-60, 0.95], [-92, 0.7], [-122, 0.5], [56, 0.55]], 23, ink, 1.25)}<animateTransform attributeName='transform' type='rotate' values='0;3;-2;0' dur='5.6s' repeatCount='3'/></g></g>`;
        const small = `<circle cx='${c2x}' cy='${c2y}' r='26' fill='url(#bk2)'/>` + rimmed(smallIn, "#4ff0d8");
        const twk = [[28, 84], [174, 150], [150, 26], [46, 160]].map(([x, y], i) => `<path d='${sparkle(2.6)}' transform='translate(${x} ${y})' fill='${i % 2 ? "#4ff0d8" : "#ffe0ee"}'>${pulse("opacity", "1;.15;1", 1.8 + i * 0.3, 3, i * 0.5)}</path>`).join("");
        return frameDoc(defs, halo + band(81, 8.5, "url(#m)", { lip: "#ffe0ee" }) + circ(81, "#fff", 0.6, " stroke-dasharray='1 6' stroke-opacity='.35'") + tealLine + neon + glit + small + big + sun + twk);
      },
    },
    {
      category: "banner", rarity: "legendary", price: 780,
      name: N("Akşam Kıyısı", "Dusk Coastline", "Abendküste", "Costa al anochecer", "Côte au crépuscule", "Litoral ao entardecer", "Вечернее побережье"),
      desc: N("Çizgili güneş denize iner; palmiyeler, neon çizgili pastel oteller ve ışıkları uzayan boş bir sahil yolu.", "A striped sun sinks into the sea; palms, pastel hotels with neon trim and an empty coast road with streaking lights.", "Eine gestreifte Sonne sinkt ins Meer; Palmen, Pastellhotels mit Neonkanten und eine leere Küstenstraße mit Lichtspuren.", "Un sol a rayas se hunde en el mar; palmeras, hoteles pastel con neón y una carretera costera vacía con estelas de luz.", "Un soleil rayé plonge dans la mer ; palmiers, hôtels pastel bordés de néon et une route côtière vide aux traînées de lumière.", "Um sol listrado mergulha no mar; palmeiras, hotéis pastel com neon e uma estrada costeira vazia com rastros de luz.", "Полосатое солнце садится в море; пальмы, пастельные отели с неоном и пустая прибрежная дорога со следами огней."),
      art: () => {
        const HZ = 124;
        const s = sky("s", [[0, "#140726"], [0.28, "#3a1258"], [0.5, "#8a2468"], [0.68, "#e8407a"], [0.84, "#ff8a4a"], [1, "#ffc46a"]]);
        const SX = 418, SY = HZ - 2, SR = 64;
        const sunMask = stripeMask("sm", SX, SY, SR, [[-26, 2], [-16, 3], [-7, 4], [1, 5]], HZ);
        // sun + glow + retro cloud bars
        const sun = `<circle cx='${SX}' cy='${SY}' r='150' fill='url(#sg)'>${breathe(3.2, 3, ".7")}</circle><circle cx='${SX}' cy='${SY}' r='${SR}' fill='url(#sun)' mask='url(#sm)'/>`;
        const bar = (x, y, w, h, op) => `<rect x='${x}' y='${y}' width='${w}' height='${h}' rx='${f(h / 2)}' fill='#6a1a5a' opacity='${op}'/><rect x='${x + 6}' y='${y}' width='${w - 12}' height='1' rx='.5' fill='#ffb0c8' opacity='${f(op * 0.6)}'/>`;
        const clouds = `<g>${bar(300, 66, 120, 6, 0.55) + bar(452, 78, 140, 5, 0.5) + bar(350, 92, 90, 4, 0.45) + bar(200, 54, 80, 4, 0.35) + bar(500, 46, 70, 3, 0.35)}<animateTransform attributeName='transform' type='translate' values='0 0;-14 0;0 0' dur='12s' repeatCount='2'/></g>`;
        // far headland + islands on the horizon
        const islands = `<path d='M488 ${HZ}C500 ${HZ - 9} 520 ${HZ - 12} 540 ${HZ - 8}C560 ${HZ - 14} 585 ${HZ - 12} 600 ${HZ - 9}V${HZ}Z' fill='#5a1e5e'/><path d='M330 ${HZ}C338 ${HZ - 4} 350 ${HZ - 5} 362 ${HZ}Z' fill='#5a1e5e'/>`;
        const farTown = `<path d='${ridge(21, HZ - 4, 5, 0.5, HZ)}' fill='#4a1a56' opacity='.9'/>` + scatter(5, 18, (r) => `<rect x='${f(r() * 300)}' y='${f(HZ - 6 - r() * 14)}' width='${f(5 + r() * 9)}' height='20' fill='#4a1a56'/>`);
        // sea
        const sea = `<rect y='${HZ}' width='600' height='${160 - HZ}' fill='url(#sea)'/>` +
          [130, 137, 145, 153].map((y, i) => `<path d='${waveLine(y, 0.8 + i * 0.4, 40 + i * 12, i * 1.3, 320, 600)}' fill='none' stroke='#4ff0d8' stroke-opacity='${f(0.4 - i * 0.06)}' stroke-width='1'/>`).join("");
        const r = rnd(33);
        let glit = "";
        for (let i = 0; i < 26; i++) {
          const y = HZ + 2 + i * 1.3 + r() * 2;
          const spread = 28 + (y - HZ) * 1.6;
          const x = SX + (r() - 0.5) * 2 * spread;
          const w = 4 + r() * (10 - i * 0.2);
          const c = r() > 0.55 ? "#ffe08a" : r() > 0.4 ? "#ff8ab0" : "#ffb347";
          glit += `<path d='M${f(x - w)} ${f(y)}h${f(2 * w)}' stroke='${c}' stroke-width='${f(1 + r() * 0.8)}' stroke-linecap='round' opacity='${f(0.5 + r() * 0.5)}'>${i % 3 === 0 ? pulse("opacity", ".9;.15;.9", f(1.4 + r() * 1.6), 3, f(r() * 2)) : ""}</path>`;
        }
        const shimmer = `<g filter='url(#b1)' opacity='.6'><ellipse cx='${SX}' cy='${HZ + 14}' rx='60' ry='10' fill='#ffb347'>${breathe(2.6, 3, ".4")}</ellipse></g>`;
        // art deco hotels (no lettering), pastel tinted by the dusk, neon on the rooflines
        const neonPath = (d, c, beg) => `<g><path d='${d}' fill='none' stroke='${c}' stroke-width='4' stroke-linejoin='round' stroke-opacity='.75' filter='url(#b2)'/><path d='${d}' fill='none' stroke='${c}' stroke-width='1.6' stroke-linejoin='round'/><path d='${d}' fill='none' stroke='#fff' stroke-width='.5' stroke-linejoin='round' stroke-opacity='.8'/>${beg != null ? flicker(beg, 1.4) : ""}</g>`;
        const win = (x0, y0, cols, rows, dx, dy, w, h, seed, p = 0.55) => { const rr = rnd(seed); let d = "", dk = ""; for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const s_ = `M${x0 + i * dx} ${y0 + j * dy}h${w}v${h}h${-w}Z`; if (rr() < p) d += s_; else dk += s_; } return `<path d='${dk}' fill='#1c0b33' opacity='.45'/><path d='${d}' fill='#ffd88a'/>`; };
        const B = 154;
        // hotel A: stepped tower, lavender
        const hA = `<path d='M168 ${B}V100H176V92H184V84H204V92H212V100H220V${B}Z' fill='url(#hA)'/>` + `<path d='M192 84V70h4V84' fill='url(#hA)'/>` + win(173, 106, 5, 7, 9, 6.6, 4, 3, 3) +
          `<path d='M176 92H212M184 84H204' stroke='#2a1240' stroke-width='1'/>` + neonPath(`M168 100H176V92H184V84H204V92H212V100H220`, "#4ff0d8", 0.2) + neonPath(`M194 70V84`, "#ff5fa2", null);
        // hotel B: streamline corner, peach-pink, speed lines + portholes + fin
        const hB = `<path d='M226 ${B}V86A16 16 0 0 1 242 70H300V${B}Z' fill='url(#hB)'/>` +
          `<path d='M262 70V48H268V70Z' fill='url(#hB)'/><path d='M262 48L265 40L268 48Z' fill='#ffb0c8'/>` +
          `<path d='M226 96H300M226 112H300M226 128H300' stroke='#ffe0ea' stroke-width='1.4' stroke-opacity='.45'/>` +
          [233, 241, 249].map((x) => [80, 90].map((y) => `<circle cx='${x}' cy='${y + (x === 233 ? 6 : 0)}' r='2.2' fill='#ffd88a' stroke='#7a2a50' stroke-width='.6'/>`).join("")).join("") +
          win(256, 78, 6, 10, 7, 7.2, 3.5, 3.2, 9, 0.5) +
          neonPath(`M226 ${B - 2}V86A16 16 0 0 1 242 70H300`, "#ff5fa2", 0.9) + neonPath(`M265 40V70`, "#4ff0d8", null);
        // hotel C: low, mint, rounded parapet
        const hC = `<path d='M304 ${B}V108Q304 100 312 100H344Q352 100 352 108V${B}Z' fill='url(#hC)'/>` + `<path d='M318 100V92H338V100' fill='url(#hC)'/>` +
          win(310, 112, 6, 5, 6.6, 7, 3.4, 3.4, 15, 0.6) + `<path d='M304 120H352' stroke='#d0fff6' stroke-opacity='.4' stroke-width='1.2'/>` +
          neonPath(`M304 110Q304 100 312 100H318V92H338V100H344Q352 100 352 110`, "#ffb347", 1.6);
        // promenade, lamps, road, light streaks
        const lamps = [170, 236, 302, 368, 434, 500, 566].map((x) => `<path d='M${x} ${B}V138' stroke='#12061f' stroke-width='1.6'/><circle cx='${x}' cy='137' r='2' fill='#ffe0a0'/><circle cx='${x}' cy='137' r='9' fill='url(#lm)'/>`).join("");
        const promenade = `<rect x='150' y='${B}' width='450' height='5' fill='#2a0f3e'/><path d='M150 ${B}H600' stroke='#ff5fa2' stroke-width='1' stroke-opacity='.55'/>` + `<path d='${Array.from({ length: 45 }, (_, i) => `M${154 + i * 10} ${B - 4}v4`).join("")}' stroke='#12061f' stroke-width='1.4'/><path d='M150 ${B - 4}H600' stroke='#12061f' stroke-width='1.2'/>`;
        const road = `<rect y='159' width='600' height='24' fill='url(#rd)'/><path d='M0 171H600' stroke='#ffd27a' stroke-width='1.2' stroke-dasharray='14 12' stroke-opacity='.5'/>`;
        let sDefs = "";
        const streak = (y, x0, len, kind, dur, dir, beg) => {
          const id = `st${sDefs.length}`;
          const c = kind === "tl" ? "#ff3d5a" : "#fff2c0";
          const stops = kind === "tl" ? [[0, c, 0], [0.75, c, 0.75], [1, "#ffb0b8"]] : [[0, "#ffffff"], [0.2, "#ffd88a", 0.75], [1, "#ffd88a", 0]];
          sDefs += lgU(id, stops, x0, y, x0 + len, y);
          return `<g><path d='M${x0} ${y}h${len}' stroke='url(#${id})' stroke-width='2.4' stroke-linecap='round'/><path d='M${x0} ${y}h${len}' stroke='url(#${id})' stroke-width='7' stroke-linecap='round' opacity='.4' filter='url(#b2)'/><animateTransform attributeName='transform' type='translate' values='0 0;${dir * 60} 0;0 0' dur='${dur}s' repeatCount='3' begin='${beg}s'/></g>`;
        };
        const streaks = streak(165, 220, 150, "tl", 6, -1, 0) + streak(167, 430, 120, "tl", 7, -1, 1) + streak(176, 260, 170, "hl", 6.5, 1, 0.5) + streak(178, 470, 110, "hl", 5.5, 1, 1.2);
        // a generic low convertible silhouette, parked on the near lane
        const car = `<g transform='translate(372 177)'><path d='M-26 0V-5C-26 -7 -24 -8 -22 -8L-12 -9L-6 -13H4L10 -9L24 -8C26 -8 28 -6 28 -4V0Z' fill='url(#car)' stroke='#ff7aa8' stroke-width='.8'/><path d='M-5 -13L-1 -17' stroke='#4ff0d8' stroke-width='.9' stroke-opacity='.8'/><path d='M-24 -6H26' stroke='#ff5fa2' stroke-width='.8' stroke-opacity='.7'/><circle cx='-15' cy='0' r='4' fill='#0a0414' stroke='#3a1a4a' stroke-width='1'/><circle cx='17' cy='0' r='4' fill='#0a0414' stroke='#3a1a4a' stroke-width='1'/><circle cx='27' cy='-5' r='1.4' fill='#fff2c0'/><circle cx='27' cy='-5' r='8' fill='url(#lm)'/><rect x='-27' y='-6.5' width='2' height='1.6' fill='#ff3d5a'/></g>`;
        // foreground palms
        const ink = "#10051c";
        const palm = (bx, by, tx, ty, bend, w, Lh, list, dur, rim) => trunk(bx, by, tx, ty, bend, w, ink, rim) + `<g transform='translate(${tx} ${ty})'><g>${crown(list, Lh, ink, Math.max(1.6, Lh * 0.05))}<animateTransform attributeName='transform' type='rotate' values='0;-3;2;0' dur='${dur}s' repeatCount='3'/></g></g>`;
        const fullCrown = [[200, 1], [228, 0.95], [256, 0.8], [290, 0.85], [318, 0.95], [345, 1], [12, 0.9], [160, 0.85], [130, 0.6], [40, 0.6]];
        const palms = palm(204, 200, 186, 60, -16, 6, 44, fullCrown, 6, "#ff8a5a") + palm(512, 200, 520, 78, 10, 5, 38, fullCrown, 5.4, "#ffb347") + palm(598, 200, 560, 34, 22, 8, 60, fullCrown, 6.6, "#ff8a5a");
        const farPalms = [[34, 1, 0.6], [70, 0.8, 0.5], [104, 1.1, 0.7], [138, 0.75, 0.5]].map(([x, k, o]) => `<g opacity='${o + 0.25}'>${trunk(x, HZ + 2, x - 3 * k, HZ - 22 * k, -2, 1.6 * k, "#3a1450", null)}<g transform='translate(${f(x - 3 * k)} ${f(HZ - 22 * k)})'>${crown([[200, 1], [240, 0.9], [290, 0.9], [330, 1], [160, 0.7], [20, 0.7]], 11 * k, "#3a1450", 0.9)}</g></g>`).join("");
        const ground = `<rect y='183' width='600' height='17' fill='#0c0418'/><path d='M0 183H600' stroke='#4ff0d8' stroke-width='1' stroke-opacity='.35'/>`;
        const body = s.b + stars(11, 46, [0, 0, 600, 60], ["#ffe0ee", "#bffff4"], 0.9) + twinkles(4, 5, [40, 6, 520, 40], "#ffe0ee", 2.4, 3) + sun + clouds + islands + farTown + sea + farPalms + shimmer + glit +
          hA + hB + hC + lamps + promenade + road + streaks + car + palms + ground;
        const defs = s.d + sunMask + lg("sun", [[0, "#fff4b0"], [0.35, "#ffc24a"], [0.7, "#ff7a3c"], [1, "#e8407a"]]) + glow("sg", "#ff8a4a", 0.55) +
          lg("sea", [[0, "#ff8a7a"], [0.12, "#b04a7a"], [0.4, "#1f6a86"], [1, "#0c2a4a"]]) +
          lg("hA", [[0, "#b49ae6"], [0.5, "#7a5ab4"], [1, "#2a1450"]]) + lg("hB", [[0, "#ffb8a8"], [0.45, "#d8708a"], [1, "#4a1a4a"]]) + lg("hC", [[0, "#9ae8d4"], [0.5, "#4aa496"], [1, "#163a4a"]]) +
          lg("rd", ["#2a1040", "#120620"]) + lg("car", ["#2f6a80", "#141a3a"]) + glow("lm", "#ffd8a0", 0.6) +
          sDefs +
          blur("b1", 6) + blur("b2", 2.4);
        return bannerDoc(defs, body, 0.32);
      },
    },
    {
      category: "profile_badge", rarity: "epic", price: 300,
      name: N("Palmiye Güneşi", "Palm Sunset", "Palmensonne", "Palmera al ocaso", "Palmier au couchant", "Palmeira ao pôr do sol", "Пальма на закате"),
      desc: N("Pembe yuvarlakta çizgili güneşin önünde bir palmiye.", "A palm in front of a striped sun on a pink disc.", "Eine Palme vor einer gestreiften Sonne auf rosa Scheibe.", "Una palmera frente a un sol a rayas sobre un disco rosa.", "Un palmier devant un soleil rayé sur un disque rose.", "Uma palmeira diante de um sol listrado em um disco rosa.", "Пальма перед полосатым солнцем на розовом круге."),
      art: () => {
        const sun = `<path d='M5.8 15.6A6.2 6.2 0 0 1 18.2 15.6Z' fill='#ffc24a'/><path d='M7.6 10.8A6.2 6.2 0 0 1 16.4 10.8' fill='none' stroke='#fff4b0' stroke-width='1.2' stroke-linecap='round'/><path d='M5.6 13.2H18.4' stroke='#c22a6a' stroke-width='.9'/><path d='M5.4 14.6H18.6' stroke='#c22a6a' stroke-width='.7'/>`;
        const sea = `<path d='M3.4 16.4H20.6' stroke='#4ff0d8' stroke-width='1.6' stroke-linecap='round'/><path d='M6 18.6H11M13.6 18.6H17.6' stroke='#4ff0d8' stroke-width='1.1' stroke-linecap='round' stroke-opacity='.8'/>`;
        const ink = "#1c0b33";
        const palm = `<path d='M9.2 16.4Q10.4 11.6 13.4 7.6' fill='none' stroke='${ink}' stroke-width='1.7' stroke-linecap='round'/>` +
          `<path d='M13.4 7.6Q9.6 5.4 6.2 8.2Q9.6 6.8 13.4 7.6ZM13.4 7.6Q11.6 4.2 14.4 2.8Q13.2 5 13.4 7.6ZM13.4 7.6Q16.6 4.6 19.6 6.6Q16.4 6.2 13.4 7.6ZM13.4 7.6Q17.8 8 19 11.2Q16.4 8.8 13.4 7.6ZM13.4 7.6Q10.4 8.6 8.6 11.4Q10.4 8.2 13.4 7.6Z' fill='${ink}' stroke='${ink}' stroke-width='1' stroke-linejoin='round'/>`;
        return badgeArt("circle", ["#ffb07a", "#e8407a", "#1c0b33"], null, "#fff", { ring: "#4ff0d8", glyphSvg: sun + sea + palm });
      },
    },
  ],
  extras: {
    chat_bubble: { name: "Neon Sahil Balonu", desc: "Mor akşamdan pembe ufka geçen, kenarında ince turkuaz neon olan bir balon.", gradient: ["#3a1258", "#b02a66"], ink: "#fff4ec", edge: "rgba(79,240,216,.55)" },
    profile_color: { name: "Neon Sahil", desc: "Gece morundan gün batımı pembesine eğik bir geçiş, turkuaz vurgu.", stops: ["#24103f", "#8c1f52"], angle: 160, accent: "#4ff0d8" },
    profile_aura: { name: "Gün Batımı Pusu", desc: "Profilin arkasında pembe-turuncu bir akşam ışığı, altında turkuaz bir deniz parıltısı." },
    avatar_effect: { name: "Çizgili Güneş", desc: "Avatarın arkasından yavaşça yükselen çizgili bir güneş ve üç kez titreyen pembe neon." },
    voice_tile: { name: "Sahil Yolu", desc: "Konuşurken kutunun altından pembe ve turkuaz far izleri geçer." },
    join_sound: { name: "Akşam Dalgası", desc: "Yumuşak bir synth akoru ve arkasında kısa bir dalga sesi." },
  },
};
