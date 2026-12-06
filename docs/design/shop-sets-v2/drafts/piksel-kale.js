"use strict";
// Market 2.0 candidate set: Piksel Kale / Pixel Keep. An original 8-bit fantasy night: a stone
// keep on a hill, a pixel moon, twinkling pixel stars and flickering torches. Everything is drawn
// on a square cell grid (crispEdges), only the light (moon / torch glow) is soft.
// Palette [night navy, royal purple, lime, torch yellow].
const L = require("../../../../frontend/backend/catalog/shop2/c1-lib");
const { N } = require("../../../../frontend/backend/catalog/shop2/c1-frames");
const { badge: badgeArt } = require("../../../../frontend/backend/catalog/shop2/c1-badges");
const { f, rnd, lg, rg, blur, pulse, frameDoc, bannerDoc } = L;

const glow = (id, color, a = 0.7) => rg(id, [[0, color, a], [1, color, 0]]);
const breathe = (dur = 3, n = 3, lo = ".45") => pulse("opacity", `1;${lo};1`, dur, n);
/** Hard on/off swap (two flame frames, a flapping flag): finite, ends on frame A. */
const swap = (dur, n = 3, invert = false) =>
  `<animate attributeName='opacity' values='${invert ? "0;1;0;1;0" : "1;0;1;0;1"}' calcMode='discrete' dur='${dur}s' repeatCount='${n}'/>`;

/**
 * Pixel grid: cells keyed "i,j" -> colour, later writes win. `svg(px, ox, oy)` merges runs of one
 * colour (across, then down) and writes one path per colour, so a full scene stays small.
 */
function grid() {
  const m = new Map();
  const g = {
    set(i, j, c) { if (c) m.set(`${i},${j}`, c); else m.delete(`${i},${j}`); return g; },
    has: (i, j) => m.has(`${i},${j}`),
    rect(i, j, w, h, c) { for (let y = j; y < j + h; y++) for (let x = i; x < i + w; x++) g.set(x, y, c); return g; },
    /** Paint ASCII rows; key maps a character to a colour ("." = skip). */
    rows(i, j, rows, key) { rows.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) g.set(i + x, j + y, key[ch]); })); return g; },
    /** One-cell dark outline around everything painted so far (4-neighbourhood). */
    outline(c) {
      const add = [];
      for (const k of m.keys()) { const [x, y] = k.split(",").map(Number); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!m.has(`${x + dx},${y + dy}`)) add.push([x + dx, y + dy]); }
      add.forEach(([x, y]) => m.set(`${x},${y}`, c));
      return g;
    },
    svg(px, ox = 0, oy = 0, extra = "", inner = "") {
      const byRow = new Map();
      for (const [k, c] of m) { const [x, y] = k.split(",").map(Number); if (!byRow.has(y)) byRow.set(y, []); byRow.get(y).push([x, c]); }
      // horizontal runs, then stack identical runs of consecutive rows into one rect
      const runs = new Map();
      for (const [y, arr] of byRow) {
        arr.sort((a, b) => a[0] - b[0]);
        let run = null;
        for (let n = 0; n <= arr.length; n++) {
          const cur = arr[n];
          if (run && cur && cur[0] === run.x + run.w && cur[1] === run.c) { run.w++; continue; }
          if (run) runs.set(`${run.x},${y},${run.w},${run.c}`, { ...run, y, h: 1 });
          run = cur ? { x: cur[0], w: 1, c: cur[1] } : null;
        }
      }
      const ys = [...byRow.keys()].sort((a, b) => a - b);
      // one path per colour (keeps the data URI small)
      const byColour = new Map();
      for (const y of ys) for (const rr of runs.values()) {
        if (rr.y !== y || rr.done) continue;
        let h = 1;
        while (runs.has(`${rr.x},${y + h},${rr.w},${rr.c}`)) { runs.get(`${rr.x},${y + h},${rr.w},${rr.c}`).done = true; h++; }
        byColour.set(rr.c, (byColour.get(rr.c) || "") + `M${f(ox + rr.x * px)} ${f(oy + y * px)}h${f(rr.w * px)}v${f(h * px)}h${f(-rr.w * px)}z`);
      }
      let s = "";
      for (const [c, d] of byColour) s += `<path d='${d}' fill='${c}'/>`;
      return `<g shape-rendering='crispEdges'${extra}>${s}${inner}</g>`;
    },
  };
  return g;
}

/** Pixel disc (moon) of radius r cells around (ci, cj); fn(dx, dy, d) -> colour. */
function disc(g, ci, cj, r, fn) {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const d = Math.hypot(x, y); if (d <= r + 0.35) g.set(ci + x, cj + y, fn(x, y, d)); }
  return g;
}

/** Plus-shaped pixel star (centre + 4 arms) at cell (i, j). */
const plusStar = (g, i, j, core = "#fffbe0", arm = "#bfb4ff") => g.set(i, j, core).set(i - 1, j, arm).set(i + 1, j, arm).set(i, j - 1, arm).set(i, j + 1, arm);

// stone ramp (dark -> light), shared by ring, tower and castle
const ST = ["#121430", "#1f2448", "#30386a", "#485290", "#6874b4", "#97a3dc"];
const OUT = "#0a0a22";
const LIME = ["#2f5a14", "#4f8a1e", "#7cc42a", "#a6f23a"];
const FIRE = { o: "#ff7a1a", y: "#ffcf4a", w: "#fff6c8", r: "#d8461a" };

/** Two flame frames (3 cells wide) above cell (i, j); returns [frameA, frameB] grids. */
function flames(i, j) {
  const key = { r: FIRE.r, o: FIRE.o, y: FIRE.y, w: FIRE.w };
  const a = grid().rows(i - 1, j - 5, [".o.", ".o.", "oyo", "ywy", "ywy", "oyo"], key);
  const b = grid().rows(i - 1, j - 5, ["o..", "oo.", "oyo", "yyw", "ywy", "oyo"], key);
  return [a, b];
}

module.exports = {
  key: "piksel-kale",
  palette: ["#0f1033", "#5b2bb0", "#a6f23a", "#ffcf4a"],
  name: N("Piksel Kale", "Pixel Keep", "Pixelburg", "Fortaleza de píxeles", "Donjon pixel", "Fortaleza de pixels", "Пиксельная крепость"),
  pitch: "Tepede taş bir kale, kare kare yanan meşaleler ve göz kırpan piksel yıldızlarla 8-bit bir masal gecesi.",
  pieces: [
    {
      category: "avatar_frame", rarity: "mythic", price: 960,
      name: N("Burç Halkası", "Keep Ring", "Burgring", "Anillo del torreón", "Anneau du donjon", "Anel do torreão", "Кольцо башни"),
      desc: N("Piksel taş tuğlalardan bir halka; tepesinde bayraklı bir kale burcu, yanlarda titreyen meşaleler ve yosun.", "A ring of pixel stone bricks with a flagged keep tower on top, flickering torches and moss at the sides.", "Ein Ring aus Pixel-Steinziegeln mit beflaggtem Burgturm oben, flackernden Fackeln und Moos an den Seiten.", "Un aro de ladrillos de piedra en píxeles con un torreón con bandera arriba, antorchas que titilan y musgo.", "Un anneau de briques de pierre en pixels, un donjon à drapeau au sommet, des torches qui vacillent et de la mousse.", "Um aro de tijolos de pedra em pixels com um torreão com bandeira no topo, tochas tremulando e musgo.", "Кольцо из пиксельных каменных кирпичей с башней и флагом наверху, мерцающими факелами и мхом по бокам."),
      art: () => {
        const PX = 3, O = 1; // cell i covers x = 1 + 3i .. 4 + 3i, so 100 is a cell edge
        const cx = (i) => O + PX * i + PX / 2;
        const r = rnd(73);
        const polar = (i, j) => { const x = cx(i) - 100, y = cx(j) - 100; return { x, y, d: Math.hypot(x, y), deg: ((Math.atan2(y, x) * 180) / Math.PI + 90 + 360) % 360 }; };
        // stone brick ring: two courses of bricks, mortar between, dark outline both sides
        const ring = grid();
        const NB = 18, step = 360 / NB, MORTAR = "#1a1842";
        const tone = [];
        for (let k = 0; k < NB * 2; k++) tone.push(r() < 0.3 ? 2 : r() < 0.8 ? 3 : 4);
        const ROWS = [[78, 85.6, 0], [88, 95, 0.5]];
        for (let j = 0; j < 66; j++) for (let i = 0; i < 66; i++) {
          const { x, y, d, deg } = polar(i, j);
          if (d < 75.6 || d >= 97.6) continue;
          if (d < 78 || d >= 95) { ring.set(i, j, OUT); continue; }
          const ri = ROWS.findIndex(([a, b]) => d >= a && d < b);
          if (ri < 0) { ring.set(i, j, MORTAR); continue; } // mortar course
          const [a, b, off] = ROWS[ri];
          const pos = deg / step + off, ph = pos % 1, len = (((a + b) / 2) * Math.PI * 2) / NB;
          if (ph * len < 3.1) { ring.set(i, j, MORTAR); continue; } // mortar joint
          const lit = -(x / d) * 0.7 - (y / d) * 0.7; // light from the top left
          const base = tone[(Math.floor(pos) % NB) + ri * NB] + (lit > 0.35 ? 1 : 0) - (lit < -0.45 ? 1 : 0);
          // flat brick face, one lit cell row on its outer edge, one shade row on the inner edge
          const t = base + (d >= b - 2.4 && lit > -0.2 ? 1 : 0) - (d < a + 2 ? 1 : 0);
          ring.set(i, j, ST[Math.max(1, Math.min(5, t))]);
        }
        // moss on the lower bricks, vines hanging outside
        const moss = grid();
        for (let j = 38; j < 66; j++) for (let i = 0; i < 66; i++) {
          const { d, deg } = polar(i, j);
          if (deg < 134 || deg > 226 || d < 87 || d >= 98) continue;
          const v = r(), edge = Math.min(deg - 134, 226 - deg) / 20;
          if (v < (d >= 93 ? 0.85 : 0.25) * Math.min(1, edge)) moss.set(i, j, d >= 95.5 ? LIME[v < 0.45 ? 3 : 2] : LIME[v < 0.12 ? 2 : 1]);
        }
        const vine = (i, j, len) => { for (let k = 0; k < len; k++) moss.set(i, j + k, LIME[1]); moss.set(i - 1, j + 1, LIME[2]).set(i + 1, j + len - 2, LIME[3]).set(i, j + len, LIME[2]); };
        vine(18, 57, 4); vine(47, 57, 4); vine(12, 52, 3); vine(53, 52, 3);
        // keep tower on top, centred on x = 100 (cells 26..39)
        const T = { a: ST[5], b: ST[4], c: ST[3], d: ST[2], e: ST[1], y: "#ffcf4a", w: "#fff2a8", g: "#b98cff", m: "#7d48d8", k: "#5b2bb0", n: "#3e1d86" };
        // a tiny castle on top: two spired turrets and a crenellated keep, centred on x = 100
        const tower = grid().rows(24, 0, [
          "..gk..........gk..",
          ".gmkn........gmkn.",
          "ddddd.ab..ab.ddddd",
          ".abcd.abbbbc.abcd.",
          ".aywd.kmmmmk.aywd.",
          ".acydbbcwwcdbacyd.",
          ".abcdcbcyycdcabce.",
          ".abcdbbcyycdbabce.",
        ], T).outline(OUT);
        const pole = grid().rect(33, 0, 1, 2, "#e0b85a");
        const flagA = grid().rows(34, 0, ["llll", "ld."], { l: LIME[3], d: LIME[2] });
        const flagB = grid().rows(34, 0, ["lll.", "ldl"], { l: LIME[3], d: LIME[2] });
        // torches on iron brackets at the lower sides
        const torch = (i, j) => grid().rect(i, j, 1, 3, "#7a4a1e").set(i, j + 3, "#4a2a10").rect(i - 1, j, 3, 1, "#3a2f5a").set(i - 1, j - 1, "#5a4f86").set(i + 1, j - 1, "#5a4f86");
        const tL = [8, 47], tR = [57, 47];
        const [fLa, fLb] = flames(tL[0], tL[1] - 1), [fRa, fRb] = flames(tR[0], tR[1] - 1);
        const gx = (p) => O + PX * p[0] + 1.5, gy = (p) => O + PX * (p[1] - 3);
        // pixel crescent moon + stars in the upper corners
        const sky = grid();
        disc(sky, 6, 7, 4, (x, y, d) => (Math.hypot(x - 1.8, y - 1.4) < 3.3 ? null : d > 3.4 ? "#e9cc78" : x + y < -2 ? "#fffbe6" : "#ffefb0"));
        const tw = [grid(), grid()];
        plusStar(tw[0], 60, 5); plusStar(tw[1], 55, 13, "#fffbe0", "#a6f23a"); plusStar(tw[1], 14, 17); plusStar(tw[0], 62, 22);
        const dots = [[49, 3], [64, 13], [3, 16], [18, 4], [64, 33], [2, 33], [57, 60], [8, 61]].map(([i, j], k) => `<rect x='${O + PX * i}' y='${O + PX * j}' width='3' height='3' fill='${k % 3 ? "#e8e4ff" : "#ffefb0"}' opacity='.85'/>`).join("");
        const defs = glow("tg", "#ffb43a", 0.8) + glow("mg", "#fff3c4", 0.5) + glow("wg", "#ffcf4a", 0.7) + blur("b", 3);
        const body =
          `<circle cx='100' cy='100' r='87' fill='none' stroke='#5b2bb0' stroke-width='20' stroke-opacity='.45' filter='url(#b)'/>` +
          `<circle cx='${O + PX * 6.5}' cy='${O + PX * 7.5}' r='20' fill='url(#mg)'/>` + sky.svg(PX, O, O) + dots +
          tw.map((g, k) => g.svg(PX, O, O, "", pulse("opacity", "1;.15;1", 2 + k * 0.7, 3, k * 0.6))).join("") +
          ring.svg(PX, O, O) + moss.svg(PX, O, O) +
          `<circle cx='100' cy='18' r='16' fill='url(#wg)'>${breathe(2.4, 3, ".55")}</circle>` +
          tower.svg(PX, O, O) + pole.svg(PX, O, O) + flagA.svg(PX, O, O, "", swap(1.4, 3)) + flagB.svg(PX, O, O, " opacity='0'", swap(1.4, 3, true)) +
          [tL, tR].map((p) => `<circle cx='${gx(p)}' cy='${gy(p)}' r='19' fill='url(#tg)'>${breathe(1.2, 3, ".5")}</circle>`).join("") +
          torch(tL[0], tL[1]).svg(PX, O, O) + torch(tR[0], tR[1]).svg(PX, O, O) +
          fLa.svg(PX, O, O, "", swap(0.9, 3)) + fLb.svg(PX, O, O, " opacity='0'", swap(0.9, 3, true)) +
          fRa.svg(PX, O, O, "", swap(1.0, 3)) + fRb.svg(PX, O, O, " opacity='0'", swap(1.0, 3, true));
        return frameDoc(defs, body);
      },
    },
    {
      category: "banner", rarity: "legendary", price: 760,
      name: N("Tepedeki Kale", "Hilltop Keep", "Burg auf dem Hügel", "Castillo en la colina", "Château sur la colline", "Castelo na colina", "Замок на холме"),
      desc: N("Ay ışığında tepede yükselen piksel bir kale: yanan pencereler, meşaleler, katman katman tepeler ve süzülen bulutlar.", "A pixel castle rising on a moonlit hill: lit windows, torches, layered hills and drifting clouds.", "Eine Pixelburg auf einem mondhellen Hügel: erleuchtete Fenster, Fackeln, gestaffelte Hügel und ziehende Wolken.", "Un castillo de píxeles en una colina a la luz de la luna: ventanas encendidas, antorchas, colinas y nubes.", "Un château en pixels sur une colline au clair de lune : fenêtres éclairées, torches, collines et nuages.", "Um castelo de pixels numa colina ao luar: janelas acesas, tochas, colinas em camadas e nuvens à deriva.", "Пиксельный замок на холме под луной: светящиеся окна, факелы, слои холмов и плывущие облака."),
      art: () => {
        const PX = 4, W = 150, H = 50;
        const r = rnd(91);
        // ---- sky: flat bands joined by checker dither rows
        const bands = ["#07081f", "#0c0d2c", "#13133c", "#1c174b", "#28195a", "#371d69", "#4a2378"];
        let skyS = "", pats = "";
        const bh = 6;
        bands.forEach((c, k) => {
          skyS += `<rect x='0' y='${k * bh * PX}' width='600' height='${(k === bands.length - 1 ? H : bh) * PX}' fill='${c}'/>`;
          if (k) { pats += `<pattern id='d${k}' width='8' height='8' patternUnits='userSpaceOnUse'><rect width='4' height='4' fill='${c}'/><rect x='4' y='4' width='4' height='4' fill='${c}'/></pattern>`; skyS += `<rect x='0' y='${(k * bh - 1) * PX}' width='600' height='${PX}' fill='url(#d${k})'/>`; }
        });
        // ---- stars
        const st = grid();
        for (let n = 0; n < 70; n++) st.set(Math.floor(r() * W), Math.floor(r() * 28), r() < 0.2 ? "#ffefb0" : r() < 0.5 ? "#bfb4ff" : "#e8e4ff");
        const tw = [grid(), grid(), grid()];
        [[18, 5], [92, 4], [140, 9], [40, 13], [128, 3], [104, 15], [8, 18], [70, 7], [146, 22]].forEach(([i, j], k) => plusStar(tw[k % 3], i, j, "#fffbe0", k % 4 === 1 ? "#a6f23a" : "#bfb4ff"));
        // ---- moon (pixel disc with craters)
        const moon = grid();
        const mi = 62, mj = 12;
        disc(moon, mi, mj, 6, (x, y, d) => (d > 5.4 ? "#e9cc78" : x + y < -5 ? "#fffbe6" : (x - 1) * (x - 1) + (y - 2) * (y - 2) < 2.5 || (x + 3) * (x + 3) + (y + 1) * (y + 1) < 1.5 || (x - 3) * (x - 3) + (y + 3) * (y + 3) < 1 ? "#f0d98a" : "#ffefb0"));
        // pixel halo around the moon (two dithered rings)
        const halo = grid();
        for (let y = -11; y <= 11; y++) for (let x = -11; x <= 11; x++) {
          const d = Math.hypot(x, y);
          if (d > 7.2 && d < 8.4 && (x + y) % 2 === 0) halo.set(mi + x, mj + y, "#fff3c4");
          else if (d >= 9.4 && d < 10.4 && (x + y) % 2 === 0 && (x * 3 + y) % 4 === 0) halo.set(mi + x, mj + y, "#fff3c4");
        }
        // ---- clouds (stepped pixel puffs: lit top, body, shaded belly)
        const CL = { a: "#6a5cc0", b: "#43378e", c: "#2c2470", s: "#8f80e0" };
        const cloudG = (i, j, big) => grid().rows(i, j, big ? [
          ".......sa.............",
          "....aaabbaa...aa......",
          "..aabbbbbbbbaabbaa....",
          ".abbbbbbbbbbbbbbbbbaa.",
          "abbbbbbbbbbbbbbbbbbbbb",
          ".cccccccccccccccccccc.",
          "...cccc...ccccccc.....",
        ] : [
          "....sa.......",
          "..aabbaa.aa..",
          ".abbbbbbabba.",
          "abbbbbbbbbbbb",
          ".ccccccccccc.",
        ], CL);
        const c1 = cloudG(74, 16, true), c2 = cloudG(6, 9, false), c3 = cloudG(130, 15, false);
        // ---- hills
        const land = grid();
        const hillCols = (base, waves, color, top, tuft) => {
          for (let i = 0; i < W; i++) {
            let h = base; for (const [a, wl, ph] of waves) h += a * Math.sin((i / wl) * Math.PI * 2 + ph);
            const t = Math.round(h);
            for (let j = t; j < H; j++) land.set(i, j, color);
            if (top) land.set(i, t, top);
            if (tuft && r() < 0.28) land.set(i, t - 1, tuft);
          }
        };
        // far ridge: lighter, hazy purple, with a lit rim
        hillCols(32, [[3, 60, 0.4], [1.5, 23, 1.1]], "#2e2468", "#40338a");
        const pineG = (i, base, h, c, rim) => { for (let k = 0; k < h; k++) { const w = Math.floor((k + 1) / 2); land.rect(i - w, base - h + k, w * 2 + 1, 1, c); if (rim && w) land.set(i - w, base - h + k, rim); } land.set(i, base, c); };
        [6, 13, 19, 30, 44, 52, 141, 147].forEach((i, k) => pineG(i, 32 + Math.round(3 * Math.sin((i / 60) * 6.28 + 0.4)), 5 + (k % 3), "#251d58"));
        // middle hills: night blue, dim grass
        hillCols(38, [[2.4, 47, 2.1], [1, 17, 0.5]], "#1c1a4c", "#2f5a14", "#24461a");
        [24, 36, 58, 70].forEach((i, k) => pineG(i, 38 + Math.round(2.4 * Math.sin((i / 47) * 6.28 + 2.1) + Math.sin((i / 17) * 6.28 + 0.5)), 6 + (k % 2) * 2, "#16143e", "#2a2860"));
        // castle hill: a plateau for the castle, slopes lit by the moon on the left
        for (let i = 74; i < W; i++) {
          const o = Math.max(0, Math.abs(i - 115) - 18);
          const t = Math.round(31 + (o * o) / 22 + (o ? 0.7 * Math.sin(i / 2.3) : 0));
          if (t >= H) continue;
          for (let j = t; j < H; j++) land.set(i, j, "#17153f");
          land.set(i, t, i < 115 ? LIME[2] : LIME[1]);
          if (r() < 0.35) land.set(i, t - 1, i < 115 ? LIME[3] : LIME[2]);
          land.set(i, t + 1, LIME[0]);
          if (i < 100 && o) for (let k = 2; k < 5; k++) if (r() < 0.3) land.set(i, t + k, "#221f52");
        }
        // rocky foundation under the walls
        for (let i = 96; i < 134; i++) { land.set(i, 31, r() < 0.5 ? "#2a2560" : "#1f1b4a"); land.set(i, 32, r() < 0.3 ? "#2a2560" : "#17153f"); }
        [93, 94, 95, 96, 133, 134, 135].forEach((i) => land.set(i, 30, i < 115 ? LIME[3] : LIME[2]).set(i, 31, LIME[1]));
        // winding path up to the gate
        [[114, 31], [114, 32], [115, 33], [116, 34], [116, 35], [115, 36], [113, 37], [112, 38], [112, 39], [113, 40], [115, 41], [117, 42], [118, 43], [118, 44], [117, 45], [115, 46], [114, 47], [113, 48], [113, 49]].forEach(([i, j]) => land.rect(i - 1, j, 3, 1, "#2b2560").set(i, j, "#3e3478"));
        // near foreground (darkest), grass tufts, pines on the right
        hillCols(46, [[1.6, 31, 0.9], [0.8, 9, 2]], "#0b0a24", "#1f3d10", "#2f5a14");
        [134, 140, 146, 88, 95].forEach((i, k) => pineG(i, 46, 7 + (k % 3) * 2, "#0d0c2a", "#1c1a48"));
        // ---- castle
        const cs = grid();
        const K = { o: OUT, a: ST[5], b: ST[4], c: ST[3], d: ST[2], e: ST[1], k: "#5b2bb0", m: "#7d48d8", n: "#3e1d86", g: "#9a6ae8", y: "#ffcf4a", w: "#fff2a8", z: "#ff9a2a", p: "#1a1236", q: "#2a1f4a" };
        // keep (centre), cells 109..121
        cs.rows(108, 8, [
          "bb.bb.bb.bc.c",
          "bbcbbcbbccccd",
          "kmmmmmmmmmmmk",
          ".bcccccccccd.",
          ".bccywccywcd.",
          ".bccyyccyycd.",
          ".bcccccccccd.",
          ".abccdcccdcd.",
          ".bcccccccccd.",
          ".bccccywcccd.",
          ".bcdcczycccd.",
          ".bcccccccccd.",
          ".abcccccdccd.",
          ".bccccccccce.",
          ".bccdcccccce.",
          ".bccccccccde.",
          ".bccccccccde.",
          ".bcccccccdde.",
          ".bcccccccdde.",
          ".bccccccddde.",
          ".bccccccddde.",
          ".bcccccdddde.",
        ], K);
        // left tower with a purple spire, cells 97..105
        cs.rows(97, 3, [
          "....y....",
          "....m....",
          "...gmk...",
          "...gmk...",
          "..gmmkn..",
          "..gmmkn..",
          ".gmmmkkn.",
          ".gmmmkkn.",
          "gmmmmkknn",
          "ddddddddd",
          ".bccccdd.",
          ".bcywccd.",
          ".bcyyccd.",
          ".bccccdd.",
          ".abcccdd.",
          ".bcccdcd.",
          ".bcywcde.",
          ".bcyycde.",
          ".bccccde.",
          ".bcccdde.",
          ".bcccdde.",
          ".bccddde.",
          ".bccddde.",
          ".bccddde.",
          ".bccddde.",
          ".bcdddde.",
          ".bcdddde.",
        ], K);
        // right tower, cells 125..131
        cs.rows(125, 6, [
          "...y...",
          "...m...",
          "..gmk..",
          "..gmk..",
          ".gmmkn.",
          ".gmmkn.",
          "gmmmkkn",
          "ddddddd",
          "bccccdd",
          "bcywcdd",
          "bcyycde",
          "bccccde",
          "abccdde",
          "bccdcde",
          "bcccdde",
          "bcywdde",
          "bcyydde",
          "bcccdde",
          "bccddde",
          "bccddde",
          "bccddde",
          "bcdddde",
          "bcdddde",
          "bcdddde",
        ], K);
        // curtain walls with battlements and the gate
        cs.rows(105, 20, [
          "b.b...........b.b.b.b",
          "bcb...........bcbcbcb",
          "cccc..........ccccccc",
          "cccc..........cdcccdc",
          "ccdc..........ccccdcd",
          "cccc..........cdccccd",
          "cdcc..........ccccdcd",
          "cccc..........cccdddd",
          "ccdc..........ccddddd",
          "cccc..........cddddde",
        ], K);
        cs.rows(111, 22, ["..pppp..", ".pzyyzp.", ".pyyyyp.", ".pyyyyp.", ".pyyyyp.", ".pzyyzp."], K);
        cs.outline(OUT);
        // portcullis bars over the lit gate
        const bars = grid().rect(113, 23, 1, 5, "#3a2a5a").rect(115, 23, 1, 5, "#3a2a5a").rect(112, 25, 6, 1, "#3a2a5a");
        // pennants on the spires and the keep
        const pen = (i, j, mirror) => [grid().rows(i, j, mirror ? ["lll", ".dl"] : ["lll", "ld."], { l: LIME[3], d: LIME[2] }), grid().rows(i, j, mirror ? [".ll", "ldl"] : ["ll.", "ldl"], { l: LIME[3], d: LIME[2] })];
        const poles = grid().rect(101, -1 + 3, 1, 1, "#c9a24a").rect(128, 5, 1, 1, "#c9a24a").rect(114, 3, 1, 5, "#c9a24a").set(101, 1, "#c9a24a").set(101, 0, "#c9a24a").set(128, 4, "#c9a24a").set(128, 3, "#c9a24a");
        const flagsA = [pen(102, 0), pen(129, 3), pen(115, 3)];
        // torches by the gate
        const torch = (i, j) => grid().rect(i, j, 1, 3, "#7a4a1e").rect(i - 1, j, 3, 1, "#3a2a5a");
        const [aA, aB] = flames(109, 24), [bA, bB] = flames(120, 24);
        // fireflies
        const ff = [[124, 41], [138, 37], [96, 43], [146, 42], [104, 38], [131, 44], [88, 40]].map(([i, j], k) =>
          `<rect x='${i * PX}' y='${j * PX}' width='4' height='4' fill='${k % 2 ? "#a6f23a" : "#d8ff8a"}' opacity='.85'>${pulse("opacity", ".85;.1;.85", f(1.6 + (k % 3) * 0.5), 3, f(k * 0.4))}</rect>`).join("");
        // one shooting star crossing the upper sky once
        const sh = grid().set(0, 0, "#fffbe0").set(1, 0, "#fff3c4").set(2, -1, "#bfb4ff").set(3, -1, "#bfb4ff").set(4, -1, "#8f80e0").set(5, -2, "#6a5cc0").set(6, -2, "#4a3f96");
        const shoot = `<g opacity='0'>${sh.svg(PX, 0, 0)}<animateTransform attributeName='transform' type='translate' values='520 20;300 64' dur='1.6s' begin='2s' repeatCount='1' fill='freeze'/><animate attributeName='opacity' values='0;1;1;0' dur='1.6s' begin='2s' repeatCount='1' fill='freeze'/></g>`;
        const defs = pats + glow("mg", "#fff3c4", 0.42) + glow("tg", "#ffb43a", 0.7) + glow("wg", "#ffcf4a", 0.5) + glow("cg", "#7d48d8", 0.45) + glow("gg", "#ffcf4a", 0.55);
        const win = [[111.5, 12.5], [114.5, 12.5], [114.5, 18.5], [100, 14.5], [100, 19.5], [127, 15], [127, 21]].map(([i, j]) => `<circle cx='${i * PX}' cy='${j * PX}' r='12' fill='url(#wg)'/>`).join("");
        const body = skyS + st.svg(PX) +
          tw.map((g, k) => g.svg(PX, 0, 0, "", pulse("opacity", "1;.15;1", f(2.4 + k * 0.6), 3, f(k * 0.7)))).join("") +
          `<circle cx='${mi * PX + 2}' cy='${mj * PX + 2}' r='70' fill='url(#mg)'/>` + halo.svg(PX, 0, 0, " opacity='.35'") + moon.svg(PX) + shoot +
          `<g>${c2.svg(PX)}${c3.svg(PX)}<animateTransform attributeName='transform' type='translate' values='0 0;-16 0' dur='18s' repeatCount='1' fill='freeze'/></g>` +
          `<g>${c1.svg(PX)}<animateTransform attributeName='transform' type='translate' values='0 0;-24 0' dur='18s' repeatCount='1' fill='freeze'/></g>` +
          `<ellipse cx='460' cy='96' rx='120' ry='70' fill='url(#cg)'/>` +
          land.svg(PX) + win + `<circle cx='${114.5 * PX}' cy='${25 * PX}' r='26' fill='url(#gg)'>${breathe(2.2, 3, ".6")}</circle>` +
          cs.svg(PX) + bars.svg(PX) + poles.svg(PX) +
          flagsA.map(([a, b], k) => a.svg(PX, 0, 0, "", swap(1.2 + k * 0.2, 3)) + b.svg(PX, 0, 0, " opacity='0'", swap(1.2 + k * 0.2, 3, true))).join("") +
          [[109, 24], [120, 24]].map(([i, j]) => `<circle cx='${i * PX + 2}' cy='${(j - 3) * PX}' r='20' fill='url(#tg)'>${breathe(1.1, 3, ".5")}</circle>`).join("") +
          torch(109, 24).svg(PX) + torch(120, 24).svg(PX) +
          aA.svg(PX, 0, 0, "", swap(0.8, 3)) + aB.svg(PX, 0, 0, " opacity='0'", swap(0.8, 3, true)) +
          bA.svg(PX, 0, 0, "", swap(0.9, 3)) + bB.svg(PX, 0, 0, " opacity='0'", swap(0.9, 3, true)) + ff;
        return bannerDoc(defs, body, 0.35);
      },
    },
    {
      category: "profile_badge", rarity: "epic", price: 300,
      name: N("Piksel Taç", "Pixel Crown", "Pixelkrone", "Corona de píxeles", "Couronne pixel", "Coroa de pixels", "Пиксельная корона"),
      desc: N("Mor kalkanda limon yeşili taşlı, meşale sarısı bir piksel taç.", "A torch yellow pixel crown with lime gems on a purple shield.", "Eine fackelgelbe Pixelkrone mit limettengrünen Steinen auf violettem Schild.", "Una corona de píxeles amarillo antorcha con gemas lima sobre un escudo morado.", "Une couronne pixel jaune flambeau aux gemmes citron vert sur un écu violet.", "Uma coroa de pixels amarelo-tocha com gemas verde-limão em um escudo roxo.", "Пиксельная корона цвета факела с лаймовыми камнями на фиолетовом щите."),
      art: () => {
        const crown = (map) => grid().rows(1, 1, [
          "w...w...w",
          "y...y...y",
          "yy.yyy.yy",
          "yhyyyyyyy",
          "ylyypyyly",
          "yyyyyyyyy",
          "ddddddddd",
        ], map).outline(map.o);
        const g = crown({ w: "#fff6c8", y: "#ffcf4a", h: "#fff2a8", l: "#a6f23a", p: "#7d48d8", d: "#c9861a", o: "#0f1033" });
        const sh = crown({ w: "#0f1033", y: "#0f1033", h: "#0f1033", l: "#0f1033", p: "#0f1033", d: "#0f1033", o: "#0f1033" });
        const cell = 1.36, ox = 12 - (11 * cell) / 2, oy = 5;
        const shadow = sh.svg(cell, ox, oy + 0.9, " opacity='.5'");
        return badgeArt("shield", ["#b48cff", "#5b2bb0", "#0f1033"], null, "#fff", { ring: "#a6f23a", glyphSvg: shadow + g.svg(cell, ox, oy) });
      },
    },
  ],
  extras: {
    chat_bubble: { name: "Piksel Kale Balonu", desc: "Gece mavisinden kraliyet morina inen, limon yeşili piksel kenarlı bir balon.", gradient: ["#3a1f7a", "#15163f"], ink: "#f4f0ff", edge: "rgba(166,242,58,.5)" },
    profile_color: { name: "Kale Gecesi", desc: "Lacivert gece göğünden kraliyet moruna yükselen, meşale sarısı vurgulu bir renk.", stops: ["#12133a", "#5b2bb0"], angle: 160, accent: "#ffcf4a" },
    profile_aura: { name: "Meşale Işıltısı", desc: "Profilin çevresinde kare kare titreyen sıcak meşale ışığı ve süzülen piksel kıvılcımlar." },
    avatar_effect: { name: "Piksel Yıldızlar", desc: "Avatarın çevresinde sırayla yanıp sönen 8-bit artı yıldızlar ve limon yeşili ateş böcekleri." },
    voice_tile: { name: "Kale Kapısı", desc: "Konuşurken taş tuğlalı kenarı boyunca piksel meşale ışığı yürüyen bir kutu." },
    join_sound: { name: "Kale Borusu", desc: "Odaya girerken çalan kısa, 8-bit bir kale borusu ve tek bir parıltı sesi." },
  },
};
