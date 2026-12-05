"use strict";
// Market 2.0 draft set: Lale Çini / Tulip Tile. Iznik tile art: cobalt, turquoise and the
// coral (tomato) red on a cream glaze, with fine dark outlines.
const L = require("../../../../frontend/backend/catalog/shop2/c1-lib");
const { N } = require("../../../../frontend/backend/catalog/shop2/c1-frames");
const { badge: badgeArt } = require("../../../../frontend/backend/catalog/shop2/c1-badges");
const { f, rnd, lg, rg, lgU, rgU, blur, pol, arc, circ, band, at, sparkle, pulse, spin, scatter, frameDoc, bannerDoc } = L;

const sky = (id, stops) => ({ d: lg(id, stops, 0, 0, 0, 1), b: `<rect width='600' height='200' fill='url(#${id})'/>` });
const glow = (id, color, a = 0.7) => rg(id, [[0, color, a], [1, color, 0]]);
const breathe = (dur = 3, n = 3, lo = ".45") => pulse("opacity", `1;${lo};1`, dur, n);

const K = "lale-cini";
const P = ["#0e1d4a", "#1f52b8", "#e2452f", "#fbf5e6"];
const INK = "#0b1433"; // the fine dark outline of the tile painter
const TQ = "#2ab3b0"; // turquoise
const CORAL = "#e2452f";

// ---- Iznik motifs, drawn around 0,0 pointing up (base at 0,0) ----
/** Iznik tulip: almond cup with flared pointed petal tips. Height 15.6, width 13.2. */
const TULIP = "M0 0C-5 -.4 -6 -5.6 -5 -9.4C-4.8 -11.4 -5.6 -13 -6.6 -14.4C-4 -13.6 -2.4 -11.4 -1.8 -9.4C-1.4 -11.6 -.8 -13.8 0 -15.6C.8 -13.8 1.4 -11.6 1.8 -9.4C2.4 -11.4 4 -13.6 6.6 -14.4C5.6 -13 4.8 -11.4 5 -9.4C6 -5.6 5 -.4 0 0Z";
const tulip = (fill, sw = 0.9, stem = 0) =>
  (stem ? `<path d='M0 0V${stem}' stroke='${INK}' stroke-width='${f(sw * 2.4)}' stroke-linecap='round'/><path d='M0 0V${stem}' stroke='${TQ}' stroke-width='${f(sw * 1.2)}' stroke-linecap='round'/>` : "") +
  `<path d='${TULIP}' fill='${fill}' stroke='${INK}' stroke-width='${sw}' stroke-linejoin='round'/>` +
  `<path d='M-1.8 -9.4C-2 -6 -1.4 -2.6 0 -.9C1.4 -2.6 2 -6 1.8 -9.4' fill='none' stroke='${INK}' stroke-width='${f(sw * 0.6)}' stroke-opacity='.55'/>` +
  `<path d='M-3.6 -3C-4.2 -5.4 -4 -7.6 -3.3 -9' fill='none' stroke='#fff' stroke-width='${f(sw * 0.9)}' stroke-linecap='round' stroke-opacity='.65'/>`;

/** Iznik carnation: small calyx and a scalloped fan. */
const CARN = (() => {
  const cy = -5.4, R = 6.6, n = 5;
  const pt = (t) => [f(-R * Math.cos(t)), f(cy - R * Math.sin(t) * 0.9)];
  let d = `M-2.4 -4.2L${pt(0).join(" ")}`;
  for (let i = 0; i < n; i++) {
    const [x2, y2] = pt((Math.PI * (i + 1)) / n);
    d += `A1.9 1.9 0 0 1 ${x2} ${y2}`;
  }
  return d + "L2.4 -4.2Z";
})();
const carnation = (fan, cup, sw = 0.8) =>
  `<path d='${CARN}' fill='${fan}' stroke='${INK}' stroke-width='${sw}' stroke-linejoin='round'/>` +
  `<path d='M0 -4.6L0 -11M0 -4.6L-4.4 -9.6M0 -4.6L4.4 -9.6' stroke='#fff' stroke-width='${f(sw * 0.8)}' stroke-opacity='.7'/>` +
  `<path d='M-1.8 0L1.8 0L2.5 -4.6H-2.5Z' fill='${cup}' stroke='${INK}' stroke-width='${sw}' stroke-linejoin='round'/>`;

/** Saz leaf: long curving serrated blade (bends right by `bend`). */
const sazD = (Ln, W, bend) =>
  `M0 0C${f(W * 1.3)} ${f(-Ln * 0.3)} ${f(bend + W * 0.9)} ${f(-Ln * 0.72)} ${f(bend)} ${-Ln}C${f(bend - W * 0.5)} ${f(-Ln * 0.68)} ${f(-W * 0.9)} ${f(-Ln * 0.34)} 0 0Z`;
const saz = (Ln, W, bend, fill, sw = 0.7) => {
  let ticks = "";
  for (let i = 1; i < 5; i++) { const t = i / 5; ticks += `M${f(bend * t * t + W * 1.1 * (1 - t) * 0.9)} ${f(-Ln * t)}l${f(W * 0.35)} ${f(Ln * 0.04)}`; }
  return `<path d='${sazD(Ln, W, bend)}' fill='${fill}' stroke='${INK}' stroke-width='${sw}' stroke-linejoin='round'/>` +
    `<path d='M0 0Q${f(bend * 0.35)} ${f(-Ln * 0.55)} ${f(bend)} ${-Ln}' fill='none' stroke='#fff' stroke-width='${f(sw * 0.8)}' stroke-opacity='.55'/>` +
    `<path d='${ticks}' stroke='${INK}' stroke-width='${f(sw * 0.7)}' stroke-opacity='.6'/>`;
};

/** Quatrefoil rosette (tile field ornament). */
const rosette = (r, fill, center) =>
  [0, 90, 180, 270].map((a) => `<ellipse cy='${f(-r * 0.55)}' rx='${f(r * 0.36)}' ry='${f(r * 0.55)}' transform='rotate(${a})' fill='${fill}' stroke='${INK}' stroke-width='.5'/>`).join("") +
  `<circle r='${f(r * 0.28)}' fill='${center}' stroke='${INK}' stroke-width='.5'/>`;

// ---------------------------------------------------------------- frame
const frame = () => {
  const defs =
    lgU("gz", ["#ffffff", "#fbf5e6", "#efe2c6", "#d8c39a"], 30, 18, 170, 182) +
    lgU("cb", ["#8fb4ff", "#2a63d0", "#0e1d4a", "#2a63d0", "#1f52b8", "#081233"], 20, 20, 180, 180) +
    lg("tp", ["#ffa58a", CORAL, "#a51f17"], 0, 0, 0, 1) +
    lg("lf", ["#9ff0e4", TQ, "#0d6670"], 0, 0, 1, 1) +
    rgU("md", [[0, "#ffffff"], [0.6, "#fbf5e6"], [1, "#e6d6b2"]], 100, 14, 18) +
    glow("tg", "#ff7a5a", 0.75) + glow("tq", TQ, 0.6) + blur("b", 2.2) + blur("b2", 1.2);

  // soft turquoise halo behind the glazed ring
  const halo = `<g filter='url(#b)' opacity='.75'>${circ(84, TQ, 10)}</g>`;
  // outer cobalt rim + glazed cream band + painter's outlines
  const rings =
    band(90, 4, "url(#cb)", { shadow: false, lip: "#bcd3ff", specOpacity: 0.4 }) +
    band(82, 11.6, "url(#gz)", { lip: "#fff", shadowOpacity: 0.5, specOpacity: 0.7 }) +
    circ(76.6, "#1f52b8", 1.6) + circ(75.7, INK, 0.8) + circ(87.9, INK, 0.9) + circ(92.1, INK, 0.7, " stroke-opacity='.8'") +
    circ(78.1, "#1f52b8", 1.1, " stroke-dasharray='1.6 1.8'");
  // running vine: cobalt stem with alternating little tulips and carnations, saz leaves between
  let vine = "";
  for (let a = 24; a <= 336; a += 4) {
    const [x, y] = pol(80.2 + 0.9 * Math.sin((a * Math.PI) / 15), a);
    vine += (a === 24 ? "M" : "L") + `${x} ${y}`;
  }
  let motifs = `<path d='${vine}' fill='none' stroke='#1f52b8' stroke-width='.9' stroke-linecap='round'/>`;
  const slots = [36, 60, 84, 108, 132, 156, 180, 204, 228, 252, 276, 300, 324];
  slots.forEach((a, i) => {
    motifs += i % 2 === 0
      ? at(79, a, `<g transform='scale(.5)'>${tulip("url(#tp)", 1.5)}</g>`)
      : at(79, a, `<g transform='scale(.56)'>${carnation("#1f52b8", CORAL, 1.3)}</g>`);
    if (i < slots.length - 1) motifs += at(83, a + 12, `<path d='M0 3.6C1.6 1.2 1.4 -1.6 0 -3.6C-1.4 -1.6 -1.6 1.2 0 3.6Z' fill='url(#lf)' stroke='${INK}' stroke-width='.45'/>`, 1);
  });
  // tile-border beads outside the rim
  let beads = "";
  for (let a = 30; a < 340; a += 15) { const [x, y] = pol(94.6, a); beads += `<circle cx='${x}' cy='${y}' r='1.15' fill='${a % 30 ? TQ : CORAL}' stroke='${INK}' stroke-width='.45'/>`; }

  // signature: a tulip on an ogee tile medallion at the top, saz leaves sweeping along the rim
  const med = `<path d='M100 1C109 6.4 114.4 12 114.4 18.6C114.4 25 108 28.6 100 32.6C92 28.6 85.6 25 85.6 18.6C85.6 12 91 6.4 100 1Z' fill='url(#md)' stroke='${INK}' stroke-width='1.2'/>` +
    `<path d='M100 4C107 8.6 111.4 13.2 111.4 18.6C111.4 23.6 106.4 26.4 100 29.6C93.6 26.4 88.6 23.6 88.6 18.6C88.6 13.2 93 8.6 100 4Z' fill='none' stroke='#1f52b8' stroke-width='1.5'/>` +
    `<path d='M100 6C105.4 9.6 109 13.4 109.2 18' fill='none' stroke='#fff' stroke-width='1.4' stroke-linecap='round' stroke-opacity='.95'/>`;
  const leaves =
    `<g transform='translate(96 28) rotate(-64)'>${saz(38, 4.2, 9, "url(#lf)", 0.85)}</g>` +
    `<g transform='translate(104 28) rotate(64) scale(-1 1)'>${saz(38, 4.2, 9, "url(#lf)", 0.85)}</g>` +
    `<g transform='translate(97.5 28) rotate(-36)'>${saz(20, 2.8, 3, "#1f52b8", 0.75)}</g>` +
    `<g transform='translate(102.5 28) rotate(36) scale(-1 1)'>${saz(20, 2.8, 3, "#1f52b8", 0.75)}</g>` +
    at(88, -24, `<g transform='scale(.62)'>${carnation(CORAL, "#1f52b8", 1.2)}</g>`) + at(88, 24, `<g transform='scale(.62)'>${carnation(CORAL, "#1f52b8", 1.2)}</g>`);
  const sig = `<circle cx='100' cy='18' r='17' fill='url(#tg)'>${breathe(2.4, 3, ".45")}</circle>` + leaves + med +
    `<g transform='translate(100 27.4) scale(1.18)'>${tulip("url(#tp)", 0.9, 2.6)}</g>`;
  // bottom: a small carnation fan with two saz leaves
  const foot = `<circle cx='100' cy='191' r='9' fill='url(#tq)'/>` +
    `<g transform='translate(98 187) rotate(-120)'>${saz(17, 2.6, 3, "url(#lf)", 0.7)}</g>` +
    `<g transform='translate(102 187) rotate(120) scale(-1 1)'>${saz(17, 2.6, 3, "url(#lf)", 0.7)}</g>` +
    `<g transform='translate(100 184.6) rotate(180) scale(1.05)'>${carnation(CORAL, "#1f52b8", 0.8)}</g>`;
  // glaze sheen: one light glint travels around the ring (finite)
  const sheen = `<g><path d='${arc(82, 300, 336)}' fill='none' stroke='#fff' stroke-width='5' stroke-linecap='round' stroke-opacity='.55' filter='url(#b2)'/>${spin(9, 2)}</g>`;
  const glints = [[22, 72], [176, 64], [150, 176], [44, 160]].map(([x, y], i) => `<path d='${sparkle(3.6)}' transform='translate(${x} ${y})' fill='#fff'>${pulse("opacity", "1;.1;1", 2 + i * 0.35, 3, i * 0.5)}</path>`).join("");
  return frameDoc(defs, halo + rings + motifs + sheen + beads + foot + sig + glints);
};

// ---------------------------------------------------------------- banner
const banner = () => {
  const s = sky("s", [[0, "#f7efdb"], [0.6, "#e9dbbb"], [1, "#b79c6e"]]);
  // glazed tile field (40 x 40 tiles): turquoise quarter rounds in the corners, cobalt rosette centre
  const tile = `<pattern id='tl' width='40' height='40' patternUnits='userSpaceOnUse' x='-6' y='-4'>` +
    `<rect width='40' height='40' fill='#fbf5e6'/>` +
    [[0, 0], [40, 0], [0, 40], [40, 40]].map(([x, y]) => `<circle cx='${x}' cy='${y}' r='11' fill='#2ab3b0' fill-opacity='.85' stroke='${INK}' stroke-width='.6'/><circle cx='${x}' cy='${y}' r='6' fill='#1f52b8' stroke='${INK}' stroke-width='.5'/>`).join("") +
    `<g transform='translate(20 20)'>${rosette(13, "#1f52b8", CORAL)}</g>` +
    `<path d='M20 4L22 8L20 12L18 8ZM20 28L22 32L20 36L18 32ZM4 20L8 18L12 20L8 22ZM28 20L32 18L36 20L32 22Z' fill='${CORAL}' stroke='${INK}' stroke-width='.4'/>` +
    `<rect width='40' height='40' fill='none' stroke='#cdb88f' stroke-width='1.2'/></pattern>`;
  // lower dado: plain turquoise glaze tiles under a coral and cobalt border, calm behind the avatar
  let dado = `<rect y='146' width='600' height='40' fill='url(#dd)'/><path d='M0 146H600' stroke='${INK}' stroke-width='1.2'/><rect y='147' width='600' height='5' fill='#1f52b8'/><path d='M0 149.5H600' stroke='${CORAL}' stroke-width='1.4' stroke-dasharray='6 4'/><path d='M0 152H600' stroke='${INK}' stroke-width='.8'/>`;
  for (let x = 0; x < 600; x += 20) dado += `<path d='M${x} 152V186' stroke='#0d6670' stroke-opacity='.45'/>`;
  dado += `<path d='M0 169H600' stroke='#0d6670' stroke-opacity='.45'/>` + scatter(23, 14, (r) => `<path d='M${f(r() * 600)} ${f(156 + r() * 26)}l6 -4' stroke='#fff' stroke-width='1.2' stroke-linecap='round' opacity='${f(0.3 + r() * 0.4)}'/>`);
  const wall = `<rect width='600' height='186' fill='#f6eedb'/><rect width='600' height='186' fill='url(#tl)' opacity='.55'/><rect width='600' height='186' fill='url(#shade)'/>` + dado + `<rect y='160' width='600' height='26' fill='url(#ao)'/>`;

  // top frieze: cobalt band with coral cartouches and white carnations
  let frieze = `<rect y='6' width='600' height='26' fill='#14348a'/><path d='M0 6H600M0 32H600' stroke='${INK}' stroke-width='1.4'/><path d='M0 9H600M0 29H600' stroke='${TQ}' stroke-width='1.2'/>`;
  for (let x = 10; x < 600; x += 56) {
    frieze += `<path d='M${x} 19C${x + 6} 12 ${x + 14} 12 ${x + 20} 19C${x + 14} 26 ${x + 6} 26 ${x} 19Z' fill='${CORAL}' stroke='${INK}' stroke-width='.8'/><path d='M${x + 5} 17.6C${x + 8} 15 ${x + 12} 15 ${x + 15} 17.6' fill='none' stroke='#fff' stroke-opacity='.6'/>` +
      `<g transform='translate(${x + 38} 25) scale(.95)'>${carnation("#fbf5e6", TQ, 0.7)}</g>`;
  }

  // arch helper: pointed ogee niche opening between x0..x1, apex at top, spring at y spr, floor at 186
  const archD = (x0, x1, top, spr) => { const cx = (x0 + x1) / 2, w = x1 - x0; return `M${x0} 186V${spr}C${x0} ${f(spr - (spr - top) * 0.55)} ${f(cx - w * 0.28)} ${f(top + (spr - top) * 0.2)} ${cx} ${top}C${f(cx + w * 0.28)} ${f(top + (spr - top) * 0.2)} ${x1} ${f(spr - (spr - top) * 0.55)} ${x1} ${spr}V186Z`; };

  // side arcade (left, receding): two smaller blind niches with dim tulip panels
  const sideNiche = (x0, x1, top, spr, k, op) => {
    const cx = (x0 + x1) / 2;
    return `<path d='${archD(x0 - 3, x1 + 9, top - 4, spr + 3)}' fill='#1a1206' opacity='.35' filter='url(#b3)'/><g opacity='${op}'><path d='${archD(x0 - 6, x1 + 6, top - 7, spr)}' fill='#fbf5e6' stroke='${INK}' stroke-width='1.2'/><path d='${archD(x0 - 2.5, x1 + 2.5, top - 3, spr)}' fill='none' stroke='${TQ}' stroke-width='2'/>` +
      `<path d='${archD(x0, x1, top, spr)}' fill='url(#nc2)' stroke='${INK}' stroke-width='1'/>` +
      `<g transform='translate(${cx} ${top + 26})'>${rosette(10, "#fbf5e6", CORAL)}</g><path d='M${x0 + 4} ${spr + 4}V176' stroke='#fff' stroke-width='1' stroke-opacity='.35'/>` +
      `<g transform='translate(${cx} 180) scale(${k})'>${saz(34, 4, 10, TQ, 0.9)}<g transform='scale(-1 1)'>${saz(34, 4, 10, TQ, 0.9)}</g><g transform='translate(0 -6)'>${tulip(CORAL, 1, 30)}</g><g transform='translate(0 -36)'>${tulip(CORAL, 1)}</g><g transform='translate(-12 -22) rotate(-24)'>${carnation("#fbf5e6", CORAL, 0.9)}</g><g transform='translate(12 -22) rotate(24)'>${carnation("#fbf5e6", CORAL, 0.9)}</g></g></g>`;
  };
  const column = (x, top) => `<rect x='${x - 4}' y='${top}' width='8' height='${186 - top}' fill='url(#col)' stroke='${INK}' stroke-width='.8'/><path d='M${x - 7} ${top}h14l-2 6h-10Z' fill='${TQ}' stroke='${INK}' stroke-width='.8'/><path d='M${x - 6} 180h12v6h-12Z' fill='#d8c39a' stroke='${INK}' stroke-width='.8'/>`;
  const arcade = sideNiche(232, 302, 70, 110, 0.9, 0.95) + sideNiche(548, 612, 74, 112, 0.85, 0.9) + column(222, 104) + column(318, 104) + column(538, 104);

  // the mihrab-like niche: alfiz frame, spandrels, deep cobalt hollow, hanging lamp, vase of flowers
  const nx0 = 362, nx1 = 518, ntop = 50, nspr = 98, ncx = 440;
  const alfiz = `<rect x='350' y='42' width='192' height='150' fill='#1a1206' opacity='.45' filter='url(#b3)'/><rect x='346' y='38' width='188' height='148' fill='#1f52b8' stroke='${INK}' stroke-width='1.6'/><rect x='351' y='43' width='178' height='143' fill='none' stroke='${TQ}' stroke-width='2.4'/><rect x='355' y='47' width='170' height='139' fill='#163f96'/>` +
    // spandrel ornament: saz leaves and rosettes on cobalt
    `<g transform='translate(364 58)'>${rosette(9, "#fbf5e6", CORAL)}</g><g transform='translate(516 58)'>${rosette(9, "#fbf5e6", CORAL)}</g>` +
    `<g transform='translate(372 92) rotate(40)'>${saz(30, 3, 6, TQ, 0.7)}</g><g transform='translate(508 92) rotate(-40) scale(-1 1)'>${saz(30, 3, 6, TQ, 0.7)}</g>`;
  const opening = `<path d='${archD(nx0 - 8, nx1 + 8, ntop - 9, nspr)}' fill='#fbf5e6' stroke='${INK}' stroke-width='1.4'/>` +
    `<path d='${archD(nx0 - 3.5, nx1 + 3.5, ntop - 4, nspr)}' fill='none' stroke='${CORAL}' stroke-width='2.2' stroke-dasharray='5 3'/>` +
    `<path d='${archD(nx0, nx1, ntop, nspr)}' fill='url(#nc)' stroke='${INK}' stroke-width='1.2'/>` +
    // concave depth: lit left jamb, shadowed right jamb, inner receding arch
    `<path d='M${nx0} 186V${nspr}L${nx0 + 14} ${nspr + 8}V186Z' fill='#4f86e8' opacity='.35'/><path d='M${nx1} 186V${nspr}L${nx1 - 14} ${nspr + 8}V186Z' fill='#040a1e' opacity='.4'/>` +
    `<path d='${archD(nx0 + 14, nx1 - 14, ntop + 12, nspr + 8)}' fill='url(#nd)' stroke='#2a63d0' stroke-opacity='.6' stroke-width='1'/>`;
  // inner glazed panel of the niche: stars of white rosettes on cobalt, faint
  const panel = `<g opacity='.35'>${scatter(31, 14, (r) => `<g transform='translate(${f(nx0 + 22 + r() * 112)} ${f(78 + r() * 80)})'>${rosette(3.4, "#fbf5e6", TQ)}</g>`)}</g>`;
  const lamp = `<path d='M${ncx} ${ntop + 2}V66' stroke='#c8a45a' stroke-width='.8'/><circle cx='${ncx}' cy='104' r='72' fill='url(#lg2)'/><circle cx='${ncx}' cy='78' r='30' fill='url(#lg)'>${breathe(3, 3, ".55")}</circle>` +
    `<path d='M${ncx - 6} 66h12l3 4h-18Z' fill='#c8a45a' stroke='${INK}' stroke-width='.6'/><path d='M${ncx - 9} 70h18c0 9 -4 14 -9 14s-9 -5 -9 -14Z' fill='url(#gl)' stroke='${INK}' stroke-width='.7'/><path d='M${ncx - 9} 74h18' stroke='${TQ}' stroke-width='1.4'/><circle cx='${ncx}' cy='77' r='2.6' fill='#fff6d8'/><path d='M${ncx - 3} 84l3 4 3 -4' fill='#c8a45a'/>`;
  // vase of tulips, carnations and saz leaves (the classic Iznik bouquet)
  const vase = `<g transform='translate(${ncx} 186)'>` +
    `<g transform='translate(-3 -24) rotate(-38)'>${saz(46, 5, 16, "url(#lf)", 1)}</g><g transform='translate(3 -24) rotate(38) scale(-1 1)'>${saz(46, 5, 16, "url(#lf)", 1)}</g>` +
    `<g transform='translate(-2 -26) rotate(-14)'>${saz(36, 3.6, 6, "#2a63d0", 0.9)}</g><g transform='translate(2 -26) rotate(14) scale(-1 1)'>${saz(36, 3.6, 6, "#2a63d0", 0.9)}</g>` +
    `<path d='M0 -26C-10 -40 -22 -46 -30 -50M0 -26C10 -40 22 -46 30 -50M0 -26C-4 -44 -12 -58 -16 -66M0 -26C4 -44 12 -58 16 -66' fill='none' stroke='${INK}' stroke-width='2.2'/><path d='M0 -26C-10 -40 -22 -46 -30 -50M0 -26C10 -40 22 -46 30 -50M0 -26C-4 -44 -12 -58 -16 -66M0 -26C4 -44 12 -58 16 -66' fill='none' stroke='${TQ}' stroke-width='1'/>` +
    `<g transform='translate(-30 -50) rotate(-50) scale(1.15)'>${carnation("#fbf5e6", CORAL, 0.8)}</g><g transform='translate(30 -50) rotate(50) scale(1.15)'>${carnation("#fbf5e6", CORAL, 0.8)}</g>` +
    `<g transform='translate(-16 -66) rotate(-20) scale(1.1)'>${tulip("url(#tp)", 0.9)}</g><g transform='translate(16 -66) rotate(20) scale(1.1)'>${tulip("url(#tp)", 0.9)}</g>` +
    `<g transform='translate(0 -30)'>${tulip("url(#tp)", 0.8, 0)}<path d='M0 0V-50' stroke='${INK}' stroke-width='2.2'/><path d='M0 0V-50' stroke='${TQ}' stroke-width='1'/></g>` +
    `<g transform='translate(0 -78) scale(1.45)'>${tulip("url(#tp)", 0.8)}</g>` +
    // hyacinth sprigs
    scatter(13, 10, (r, i) => { const sd = i % 2 ? 1 : -1, x = sd * (6 + r() * 14), y = -40 - r() * 26; return `<circle cx='${f(x)}' cy='${f(y)}' r='1.6' fill='#fbf5e6' stroke='${INK}' stroke-width='.4'/>`; }) +
    // vase body
    `<path d='M-7 -26H7L6 -22C16 -18 18 -8 13 -2L11 0H-11L-13 -2C-18 -8 -16 -18 -6 -22Z' fill='url(#vs)' stroke='${INK}' stroke-width='1'/><path d='M-14 -12H14' stroke='#1f52b8' stroke-width='2.6'/><path d='M-14 -12H14' stroke='${INK}' stroke-width='.4' stroke-dasharray='1 2'/><path d='M-10 -17C-12 -13 -12 -8 -9 -4' fill='none' stroke='#fff' stroke-width='1.4' stroke-linecap='round' stroke-opacity='.8'/></g>`;

  // light: a warm shaft from the upper left, glaze sheen streaks on the tiles, dust motes
  const shaft = `<g filter='url(#b)' opacity='.85'><path d='M60 -10L190 -10L360 200H170Z' fill='url(#sh)'/><path d='M150 -10L190 -10L300 200H250Z' fill='#fffaf0' opacity='.35'/></g>`;
  const streaks = scatter(21, 22, (r) => { const x = r() * 330, y = 40 + r() * 140; return `<path d='M${f(x)} ${f(y)}l${f(5 + r() * 6)} -${f(4 + r() * 4)}' stroke='#fff' stroke-width='1.4' stroke-linecap='round' opacity='${f(0.35 + r() * 0.45)}'/>`; });
  const motes = scatter(17, 16, (r) => { const x = 90 + r() * 170, y = 40 + r() * 140; return `<circle cx='${f(x)}' cy='${f(y)}' r='${f(0.7 + r() * 1.1)}' fill='#fff8e0'><animate attributeName='cy' values='${f(y)};${f(y - 10)};${f(y)}' dur='${f(6 + r() * 4)}s' repeatCount='2'/>${pulse("opacity", ".9;.2;.9", f(3 + r() * 2), 3)}</circle>`; });
  const sweep = `<g opacity='.0'><rect x='-120' y='0' width='70' height='186' fill='url(#sw)' transform='skewX(-20)'/><animate attributeName='opacity' values='0;.9;0' dur='4.5s' repeatCount='2'/><animateTransform attributeName='transform' type='translate' values='0 0;780 0' dur='4.5s' repeatCount='2'/></g>`;
  // drifting coral petals
  const petals = [[300, 40, 7], [470, 30, 8.5], [560, 60, 6.5]].map(([x, y, d], i) => `<g transform='translate(${x} ${y})'><g><path d='M0 0C2.4 -1.6 3 -4.4 0 -6.6C-3 -4.4 -2.4 -1.6 0 0Z' fill='${CORAL}' stroke='${INK}' stroke-width='.5' transform='rotate(${30 + i * 40})'/><animateTransform attributeName='transform' type='translate' values='0 0;-24 110' dur='${d}s' repeatCount='2'/></g></g>`).join("");
  // floor: a dark polished stone ledge with the lamp's reflection
  const floor = `<rect y='184' width='600' height='16' fill='url(#fl)'/><path d='M0 184.5H600' stroke='#fff' stroke-opacity='.35'/><ellipse cx='${ncx}' cy='192' rx='70' ry='5' fill='url(#rf)'/>`;

  const gloss = [[349, 60, 349, 176], [531, 60, 531, 120], [nx0 + 4, 104, nx0 + 4, 180]].map(([x1, y1, x2, y2]) => `<path d='M${x1} ${y1}L${x2} ${y2}' stroke='#fff' stroke-width='1.2' stroke-linecap='round' opacity='.45'/>`).join("") +
    `<path d='${archD(nx0 - 5.6, nx1 + 5.6, ntop - 6.6, nspr)}' fill='none' stroke='#fff' stroke-width='1.2' stroke-opacity='.5' stroke-dasharray='0 40 60 400'/>`;
  const bloom = `<circle cx='110' cy='20' r='150' fill='url(#bl)'/>`;
  const body = s.b + wall + bloom + shaft + streaks + frieze + arcade + alfiz + opening + panel + lamp + vase + gloss + motes + sweep + petals + floor;
  return bannerDoc(
    s.d + tile +
      lg("shade", [[0, "#3a2a10", 0], [0.6, "#3a2a10", 0.08], [1, "#1a1206", 0.35]], 0, 0, 1, 0.6) +
      lg("nc", [[0, "#060d26"], [0.45, "#0f2a6e"], [1, "#1f52b8"]]) +
      lg("nc2", [[0, "#0a1636"], [1, "#1f52b8"]]) +
      rg("nd", [[0, "#2f6ad8", 0.55], [0.7, "#0e1d4a", 0.3], [1, "#050c22", 0.6]], 0.5, 0.55, 0.65) +
      lg("col", ["#fbf5e6", "#e6d6b2", "#bfa77a"], 0, 0, 1, 0) +
      lg("tp", ["#ffa58a", CORAL, "#a51f17"], 0, 0, 0, 1) +
      lg("lf", ["#9ff0e4", TQ, "#0d6670"], 0, 0, 1, 1) +
      lg("vs", ["#ffffff", "#fbf5e6", "#d8c39a"], 0, 0, 1, 1) +
      lg("gl", [[0, "#fff1c8"], [0.6, "#ffcf7a"], [1, "#d88a2a"]]) +
      glow("lg", "#ffd48a", 0.75) +
      lg("sh", [[0, "#fffaf0", 0.9], [1, "#fffaf0", 0]]) +
      lg("sw", [[0, "#fff", 0], [0.5, "#fff", 0.45], [1, "#fff", 0]], 0, 0, 1, 0) +
      lg("fl", ["#3a2a18", "#120c06"]) +
      rg("rf", [[0, "#ffd48a", 0.45], [1, "#ffd48a", 0]]) +
      lg("dd", ["#3aa9a6", "#1d8f92", "#0d5f6a"]) +
      lg("ao", [[0, "#1a1206", 0], [1, "#1a1206", 0.45]]) +
      glow("lg2", "#ffc878", 0.62) + glow("bl", "#fff6dc", 0.55) +
      blur("b", 9) + blur("b3", 4) + blur("b4", 3),
    body,
    0.45,
  );
};

// ---------------------------------------------------------------- badge
const badge = () =>
  badgeArt("square", ["#8fb4ff", "#1f52b8", "#0e1d4a"], null, "#fff", {
    ring: TQ,
    glyphSvg:
      `<path d='M12 13.6V19.6' stroke='${INK}' stroke-width='2.2' stroke-linecap='round'/><path d='M12 13.6V19.6' stroke='${TQ}' stroke-width='1' stroke-linecap='round'/>` +
      `<path d='M12 19.4C10.6 17 8.4 15.8 5.8 16.2C7.2 18.6 9.6 19.8 12 19.4Z' fill='${TQ}' stroke='${INK}' stroke-width='.8' stroke-linejoin='round'/>` +
      `<path d='M12 19.4C13.4 17 15.6 15.8 18.2 16.2C16.8 18.6 14.4 19.8 12 19.4Z' fill='${TQ}' stroke='${INK}' stroke-width='.8' stroke-linejoin='round'/>` +
      `<g transform='translate(12 14.4) scale(.66)'><path d='${TULIP}' fill='#ff6a4c' stroke='${INK}' stroke-width='1.3' stroke-linejoin='round'/><path d='M-1.8 -9.4C-2 -6 -1.4 -2.6 0 -.9C1.4 -2.6 2 -6 1.8 -9.4' fill='none' stroke='${INK}' stroke-width='.9' stroke-opacity='.6'/><path d='M-3.6 -3C-4.2 -5.4 -4 -7.6 -3.3 -9' fill='none' stroke='#fff' stroke-width='1.3' stroke-linecap='round' stroke-opacity='.75'/></g>`,
  });

module.exports = {
  key: K,
  palette: P,
  name: N("Lale Çini", "Tulip Tile", "Tulpenfliese", "Azulejo de tulipán", "Carreau aux tulipes", "Azulejo de tulipa", "Тюльпановый изразец"),
  pitch: "İznik atölyesinden çıkmış gibi: krem sır üstünde kobalt, turkuaz ve mercan kırmızısı laleler, ince siyah konturlar ve ışıkta parlayan cam gibi bir yüzey.",
  pieces: [
    {
      category: "avatar_frame", rarity: "legendary", price: 940,
      name: N("Lale Madalyonu", "Tulip Medallion", "Tulpenmedaillon", "Medallón de tulipán", "Médaillon à la tulipe", "Medalhão de tulipa", "Тюльпановый медальон"),
      desc: N("Krem sırlı çini halkada lale ve karanfil sarmalı; tepede madalyonda tek bir lale, sırda gezinen bir ışık.", "A cream glazed tile ring with a vine of tulips and carnations, a single tulip on a medallion on top and a glint gliding over the glaze.", "Ein cremefarben glasierter Fliesenring mit Tulpen- und Nelkenranke, oben eine Tulpe auf einem Medaillon, ein Lichtschimmer gleitet über die Glasur.", "Un aro de azulejo con esmalte crema y una guirnalda de tulipanes y claveles, un tulipán en un medallón arriba y un brillo que recorre el esmalte.", "Un anneau de céramique à glaçure crème orné de tulipes et d'œillets, une tulipe sur un médaillon au sommet et un reflet qui glisse sur l'émail.", "Um aro de azulejo com esmalte creme e uma ramagem de tulipas e cravos, uma tulipa em um medalhão no topo e um brilho deslizando pelo esmalte.", "Кольцо из кремового глазурованного изразца с лозой тюльпанов и гвоздик, наверху тюльпан на медальоне, по глазури скользит блик."),
      art: frame,
    },
    {
      category: "banner", rarity: "legendary", price: 760,
      name: N("Çinili Mihrap", "Tiled Niche", "Gekachelte Nische", "Nicho de azulejos", "Niche de faïence", "Nicho de azulejos", "Изразцовая ниша"),
      desc: N("Çini kaplı bir duvarda kemerli niş: kandil ışığında vazodan yükselen laleler, karanfiller ve saz yaprakları, sırda gezen ışık.", "An arched niche in a tiled wall: tulips, carnations and saz leaves rising from a vase in lamplight, light gliding over the glaze.", "Eine Bogennische in einer Fliesenwand: Tulpen, Nelken und Saz-Blätter wachsen im Lampenlicht aus einer Vase, Licht gleitet über die Glasur.", "Un nicho arqueado en una pared de azulejos: tulipanes, claveles y hojas saz que brotan de un jarrón a la luz de una lámpara.", "Une niche en arc dans un mur de faïence : tulipes, œillets et feuilles saz jaillissent d'un vase à la lueur d'une lampe.", "Um nicho em arco numa parede de azulejos: tulipas, cravos e folhas saz saindo de um vaso à luz de uma lamparina.", "Арочная ниша в изразцовой стене: тюльпаны, гвоздики и листья саз поднимаются из вазы в свете лампады, по глазури скользит свет."),
      art: banner,
    },
    {
      category: "profile_badge", rarity: "epic", price: 300,
      name: N("Lale", "Tulip", "Tulpe", "Tulipán", "Tulipe", "Tulipa", "Тюльпан"),
      desc: N("Kobalt bir çini karoda mercan kırmızısı bir lale.", "A coral red tulip on a cobalt tile.", "Eine korallenrote Tulpe auf einer Kobaltfliese.", "Un tulipán rojo coral sobre un azulejo cobalto.", "Une tulipe rouge corail sur un carreau cobalt.", "Uma tulipa vermelho-coral em um azulejo cobalto.", "Коралловый тюльпан на кобальтовом изразце."),
      art: badge,
    },
  ],
  extras: {
    chat_bubble: { name: "Kobalt Sır", desc: "Kobalt mavisi sırlı, turkuaz kenarlı bir çini baloncuk.", gradient: ["#2a63d0", "#0e1d4a"], ink: "#fbf5e6", edge: "rgba(42,179,176,.6)" },
    profile_color: { name: "İznik Mavisi", desc: "Kobalttan gece mavisine akan, mercan vurgulu kart rengi.", stops: ["#1f52b8", "#0e1d4a"], angle: 155, accent: "#e2452f" },
    profile_aura: { name: "Sır Işıltısı", desc: "Profilin çevresinde krem sır üstünde gezinen yumuşak bir ışık ve turkuaz bir hare." },
    avatar_effect: { name: "Lale Sarmalı", desc: "Avatarın çevresinde açan küçük laleler ve karanfiller, bir tur dönüp duran ince bir sarmaşık." },
    voice_tile: { name: "Çini Pano", desc: "Konuşurken kenarında lale motifli çini bordür parlayan ses kutusu." },
    join_sound: { name: "Çini Çınlaması", desc: "Sırlı bir çini kaseye dokunulmuş gibi kısa, berrak bir çınlama." },
  },
};
