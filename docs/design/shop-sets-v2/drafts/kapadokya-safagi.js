"use strict";
// Candidate set: Kapadokya Şafağı / Cappadocia Dawn. Hot air balloons rising at dawn over
// fairy chimneys: lavender sky warming to rose and apricot, sandstone valleys, soft haze.
const L = require("../../../../frontend/backend/catalog/shop2/c1-lib");
const { N } = require("../../../../frontend/backend/catalog/shop2/c1-frames");
const { badge: badgeArt } = require("../../../../frontend/backend/catalog/shop2/c1-badges");
const { f, rnd, lg, rg, lgU, rgU, blur, pol, arc, circ, band, at, sparkle, pulse, ridge, hills, stars, cloud, scatter, frameDoc, bannerDoc } = L;

const sky = (id, stops) => ({ d: lg(id, stops, 0, 0, 0, 1), b: `<rect width='600' height='200' fill='url(#${id})'/>` });
const glow = (id, color, a = 0.7) => rg(id, [[0, color, a], [1, color, 0]]);
const breathe = (dur = 3, n = 3, lo = ".45") => pulse("opacity", `1;${lo};1`, dur, n);

const K = "kapadokya-safagi";
const P = ["#2e2142", "#c0607a", "#ffb38a", "#ffe4cc"];

/** Shared balloon gradients: top-left sheen and right-side shade (object bounding box). */
const balloonDefs = () =>
  rg("bh", [[0, "#fff", 0.6], [0.45, "#fff", 0.12], [1, "#fff", 0]], 0.32, 0.26, 0.55) +
  lg("bsd", [[0, "#2e2142", 0], [0.55, "#2e2142", 0], [1, "#2e2142", 0.5]], 0, 0, 1, 0.3);

/**
 * Hot air balloon drawn around 0,0 (envelope centre), R = envelope half width.
 * Gores: outer `b`, wide `a`, centre `b`; skirt, ropes and a wicker basket under the throat.
 */
function balloon(R, a, b, opt = {}) {
  const k = (n) => f(n * R);
  const ink = opt.ink || "#3a2236";
  const env = `M0 ${k(-1)}C${k(0.62)} ${k(-1)} ${k(1.02)} ${k(-0.6)} ${k(1)} ${k(-0.08)}C${k(0.98)} ${k(0.38)} ${k(0.5)} ${k(0.62)} ${k(0.24)} ${k(0.92)}H${k(-0.24)}C${k(-0.5)} ${k(0.62)} ${k(-0.98)} ${k(0.38)} ${k(-1)} ${k(-0.08)}C${k(-1.02)} ${k(-0.6)} ${k(-0.62)} ${k(-1)} 0 ${k(-1)}Z`;
  const wide = `M0 ${k(-1)}C${k(0.46)} ${k(-1)} ${k(0.76)} ${k(-0.56)} ${k(0.75)} ${k(-0.07)}C${k(0.74)} ${k(0.36)} ${k(0.38)} ${k(0.64)} ${k(0.17)} ${k(0.92)}H${k(-0.17)}C${k(-0.38)} ${k(0.64)} ${k(-0.74)} ${k(0.36)} ${k(-0.75)} ${k(-0.07)}C${k(-0.76)} ${k(-0.56)} ${k(-0.46)} ${k(-1)} 0 ${k(-1)}Z`;
  const mid = `M0 ${k(-1)}C${k(0.22)} ${k(-1)} ${k(0.38)} ${k(-0.52)} ${k(0.37)} ${k(-0.06)}C${k(0.36)} ${k(0.38)} ${k(0.18)} ${k(0.66)} ${k(0.07)} ${k(0.92)}H${k(-0.07)}C${k(-0.18)} ${k(0.66)} ${k(-0.36)} ${k(0.38)} ${k(-0.37)} ${k(-0.06)}C${k(-0.38)} ${k(-0.52)} ${k(-0.22)} ${k(-1)} 0 ${k(-1)}Z`;
  const lw = f(Math.max(0.35, R * 0.055));
  let s = `<path d='${env}' fill='${b}'/>`;
  if (!opt.simple) s += `<path d='${wide}' fill='${a}'/><path d='${mid}' fill='${b}'/>`;
  else s += `<path d='${mid}' fill='${a}' opacity='.7'/>`;
  if (!opt.simple && opt.band) s += `<path d='M${k(-0.99)} ${k(0.06)}C${k(-0.4)} ${k(0.22)} ${k(0.4)} ${k(0.22)} ${k(0.99)} ${k(0.06)}' fill='none' stroke='${opt.band}' stroke-width='${k(0.12)}' stroke-opacity='.9'/>`;
  s += `<path d='${env}' fill='url(#bsd)'/><path d='${env}' fill='url(#bh)'/>`;
  s += `<path d='${env}' fill='none' stroke='${ink}' stroke-width='${lw}' stroke-opacity='.55'/>`;
  s += `<path d='M${k(-0.24)} ${k(0.92)}H${k(0.24)}L${k(0.18)} ${k(1.06)}H${k(-0.18)}Z' fill='${ink}'/>`;
  s += `<path d='M${k(-0.17)} ${k(1.06)}L${k(-0.13)} ${k(1.3)}M${k(0.17)} ${k(1.06)}L${k(0.13)} ${k(1.3)}' stroke='${ink}' stroke-width='${f(lw * 0.8)}'/>`;
  s += `<rect x='${k(-0.17)}' y='${k(1.28)}' width='${k(0.34)}' height='${k(0.24)}' rx='${k(0.05)}' fill='${opt.basket || "#8a5232"}' stroke='${ink}' stroke-width='${f(lw * 0.7)}'/>`;
  if (opt.flame) s += `<circle cy='${k(1.0)}' r='${k(0.5)}' fill='url(#fl)'>${breathe(1.6, 3, ".35")}</circle><path d='M0 ${k(0.86)}C${k(0.1)} ${k(0.98)} ${k(0.08)} ${k(1.1)} 0 ${k(1.14)}C${k(-0.08)} ${k(1.1)} ${k(-0.1)} ${k(0.98)} 0 ${k(0.86)}Z' fill='#fff1b8'/>`;
  return s;
}

/** Fairy chimney (peri bacası) standing on (x, y): flared tuff cone, narrow neck, basalt cap. */
function chimney(x, y, h, w, body, cap, lit, opt = {}) {
  const P = (dx, dy) => `${f(x + dx * w)} ${f(y - dy * h)}`;
  const tw = 0.3;
  let s = `<path d='M${P(-1, 0)}C${P(-0.52, 0.06)} ${P(-0.46, 0.5)} ${P(-0.36, 0.84)}C${P(-0.33, 0.92)} ${P(-tw, 0.95)} ${P(-tw, 1)}L${P(tw, 1)}C${P(tw, 0.95)} ${P(0.33, 0.92)} ${P(0.36, 0.84)}C${P(0.46, 0.5)} ${P(0.52, 0.06)} ${P(1, 0)}Z' fill='${body}'/>`;
  if (lit) s += `<path d='M${P(0.36, 0.84)}C${P(0.46, 0.5)} ${P(0.52, 0.06)} ${P(1, 0)}L${P(0.72, 0)}C${P(0.36, 0.08)} ${P(0.3, 0.5)} ${P(0.24, 0.84)}Z' fill='${lit}' opacity='.38'/>`;
  if (opt.strata) s += `<path d='M${P(-0.5, 0.3)}Q${P(0, 0.27)} ${P(0.5, 0.31)}M${P(-0.42, 0.58)}Q${P(0, 0.55)} ${P(0.42, 0.59)}' fill='none' stroke='${opt.strata}' stroke-width='${f(Math.max(0.4, w * 0.06))}' stroke-opacity='.22'/>`;
  const cw = w * 0.62, top = y - h - w * 0.62;
  s += `<path d='M${f(x - cw)} ${f(y - h + w * 0.08)}C${f(x - cw * 1.02)} ${f(top)} ${f(x + cw * 1.02)} ${f(top)} ${f(x + cw)} ${f(y - h + w * 0.08)}Q${f(x)} ${f(y - h - w * 0.06)} ${f(x - cw)} ${f(y - h + w * 0.08)}Z' fill='${cap}'/>`;
  if (lit) s += `<path d='M${f(x + cw * 0.15)} ${f(top + w * 0.16)}Q${f(x + cw * 0.8)} ${f(top + w * 0.2)} ${f(x + cw * 0.92)} ${f(y - h)}' fill='none' stroke='${lit}' stroke-width='${f(Math.max(0.4, w * 0.08))}' stroke-opacity='.5'/>`;
  if (opt.windows) s += opt.windows;
  return s;
}

module.exports = {
  key: K,
  palette: P,
  name: N("Kapadokya Şafağı", "Cappadocia Dawn", "Kappadokische Morgenröte", "Amanecer en Capadocia", "Aube de Cappadoce", "Amanhecer na Capadócia", "Рассвет в Каппадокии"),
  pitch: "Peri bacalarının üstünden şafakla birlikte yükselen balonlar: şeftali, gül ve lavanta tonlarında sakin, sıcak bir sabah.",
  pieces: [
    {
      category: "avatar_frame", rarity: "legendary", price: 940,
      name: N("Şafak Balonu", "Dawn Balloon", "Morgenballon", "Globo del alba", "Ballon de l'aube", "Balão da aurora", "Рассветный шар"),
      desc: N("Şafak renklerinde bir halka; tepede büyük bir sıcak hava balonu, kenarında süzülen küçük balonlar ve altta peri bacaları.", "A dawn-coloured ring with a big hot air balloon on top, small balloons drifting along it and fairy chimneys below.", "Ein Ring in Morgenfarben mit großem Heißluftballon oben, kleinen Ballons am Rand und Feenkaminen unten.", "Un aro color amanecer con un gran globo aerostático arriba, globos pequeños a su alrededor y chimeneas de hadas abajo.", "Un anneau aux couleurs de l'aube, un grand ballon en haut, de petits ballons qui dérivent autour et des cheminées de fée en bas.", "Um aro nas cores da aurora com um grande balão no topo, balões pequenos à deriva e chaminés de fada embaixo.", "Кольцо цвета зари с большим воздушным шаром наверху, маленькими шарами вокруг и каменными столбами внизу."),
      art: () => {
        const defs = lgU("m", [[0, "#b7a2e6"], [0.28, "#e0a6cf"], [0.52, "#f2909c"], [0.78, "#ffb38a"], [1, "#ffe0b4"]], 40, 6, 160, 194) +
          rgU("sun", [[0, "#fff3d6", 0.95], [0.3, "#ffc98e", 0.7], [1, "#ff9a7a", 0]], 100, 196, 34) +
          rgU("haze", [[0.7, "#f2909c", 0], [0.82, "#f2a0b4", 0.45], [0.9, "#ffc4a0", 0.28], [1, "#ffc4a0", 0]], 100, 100, 100) +
          glow("fl", "#ffcf6a", 0.85) + glow("bg", "#ffe4cc", 0.55) + balloonDefs() + blur("b", 2) +
          lgU("gr", [[0, "#7a4252"], [0.5, "#5a3044"], [1, "#3a2236"]], 100, 180, 100, 200);
        // soft dawn halo and the sun rising behind the valley at the bottom
        let s = `<circle cx='100' cy='100' r='99' fill='url(#haze)'/>` + `<circle cx='100' cy='196' r='34' fill='url(#sun)'>${breathe(4, 2, ".7")}</circle>`;
        s += `<g filter='url(#b)' opacity='.55'>${circ(81, "#f2909c", 6)}</g>` + band(81, 8, "url(#m)", { lip: "#fff1e2" });
        s += circ(81, "#fff1e2", 0.8, " stroke-dasharray='.6 4.4' stroke-opacity='.7'") + circ(88, "#ffd9c0", 0.7, " stroke-opacity='.45'");
        // valley at the bottom: sun peeking between fairy chimneys on a sandstone ridge
        s += `<circle cx='100' cy='190' r='7' fill='#fff1d0'/>`;
        let gd = "";
        for (let a = 128; a <= 232; a += 4) { const [x, y] = pol(92.5 - 1.6 * Math.sin((a - 128) / 7) - (Math.abs(a - 180) < 14 ? -1.4 : 0), a); gd += (a === 128 ? "M" : "L") + `${x} ${y}`; }
        { const [x, y] = pol(99.5, 232); gd += `L${x} ${y}A99.5 99.5 0 0 0 ${pol(99.5, 128).join(" ")}Z`; }
        s += `<path d='${gd}' fill='url(#gr)'/>`;
        const valley = [[141, 11, 5.4, "#8a4a58"], [151, 17, 6.6, "#9a5660"], [163, 13, 6, "#7a4252"], [171, 20, 6.4, "#a35e68"], [191, 18, 6.6, "#a35e68"], [201, 13, 5.8, "#7a4252"], [211, 16, 6.4, "#9a5660"], [220, 10, 5, "#8a4a58"]]
          .map(([a, h, w, c]) => { const [x, y] = pol(96, a); return chimney(x, y, h, w, c, "#3a2236", "#ffc49a", { strata: "#3a2236" }); }).join("");
        s += valley;
        // soft dawn cloud puffs resting on the ring
        s += `<g>${cloud(14, 80, 0.26, "#ffe4cc", 0.9)}${cloud(186, 72, 0.24, "#f6d6f0", 0.85)}<animateTransform attributeName='transform' type='translate' values='0 0;0 -1.2;0 0' dur='9s' repeatCount='2'/></g>`;
        // small balloons drifting slowly up along the ring (finite, rest on the last frame)
        const smalls = [[52, 6, "#ff9fae", "#ffe4cc", -1], [306, 6.4, "#b7a2e6", "#ffd9c0", 1], [106, 4.8, "#ffb38a", "#fff1e2", -1], [256, 4.6, "#e0a6cf", "#7d64aa", 1]];
        s += smalls.map(([a, R, c1, c2, dir], i) => {
          const [x, y] = pol(90.5, a);
          const pts = [0, 3, 6].map((d) => { const [px, py] = pol(90.5, a + dir * d); return `${f(px - x)} ${f(py - y)}`; }).join(";");
          return `<g transform='translate(${x} ${y})'><g>${balloon(R, c1, c2, { simple: R < 4.5, ink: "#4a2a46" })}<animateTransform attributeName='transform' type='translate' values='${pts}' dur='${14 + i * 2}s' repeatCount='1' fill='freeze'/></g></g>`;
        }).join("");
        // signature balloon at the top with a breathing burner flame
        s += `<circle cx='100' cy='14' r='22' fill='url(#bg)'/>`;
        s += `<g transform='translate(100 13.6)'><g>${balloon(11.8, "#ff8a6a", "#ffd27a", { band: "#c0607a", flame: true, basket: "#9a5a36" })}<animateTransform attributeName='transform' type='translate' values='0 1.6;0 -0.6;0 0.4' dur='12s' repeatCount='1' fill='freeze'/></g></g>`;
        s += [[30, 58], [168, 44], [150, 176], [46, 152]].map(([x, y], i) => `<path d='${sparkle(2.6)}' transform='translate(${x} ${y})' fill='#fff4e6'>${pulse("opacity", "1;.2;1", 2 + i * 0.4, 3, i * 0.5)}</path>`).join("");
        return frameDoc(defs, s);
      },
    },
    {
      category: "banner", rarity: "legendary", price: 780,
      name: N("Balon Vadisi", "Balloon Valley", "Ballontal", "Valle de los globos", "Vallée des ballons", "Vale dos balões", "Долина шаров"),
      desc: N("Gün doğarken peri bacalı vadinin üstünde farklı uzaklıklarda yükselen düzinelerce balon ve hafif bir pus.", "Dozens of balloons rising at different distances over a valley of fairy chimneys as the sun comes up, in a light haze.", "Dutzende Ballons steigen bei Sonnenaufgang in leichtem Dunst über einem Tal voller Feenkamine auf.", "Decenas de globos se elevan a distintas distancias sobre un valle de chimeneas de hadas al salir el sol, entre bruma ligera.", "Des dizaines de ballons s'élèvent à différentes distances au-dessus d'une vallée de cheminées de fée au lever du soleil, dans une brume légère.", "Dezenas de balões sobem a distâncias diferentes sobre um vale de chaminés de fada ao nascer do sol, em uma névoa leve.", "На рассвете над долиной каменных столбов в лёгкой дымке поднимаются десятки шаров на разной высоте."),
      art: () => {
        const s = sky("s", [[0, "#3a2a62"], [0.28, "#7d64aa"], [0.52, "#d488a6"], [0.72, "#ffab8a"], [0.86, "#ffd2a8"], [1, "#ffe8cc"]]);
        const sx = 440, sy = 150;
        let body = s.b + stars(3, 18, [0, 0, 600, 40], ["#fff"], 0.6);
        // sun, glow and faint rays
        body += `<circle cx='${sx}' cy='${sy}' r='170' fill='url(#sg)'/>`;
        body += `<g opacity='.55'>${[-64, -44, -26, -8, 10, 30, 52].map((a) => { const r1 = (a * Math.PI) / 180; return `<path d='M${sx} ${sy}L${f(sx + Math.sin(r1 - 0.06) * 300)} ${f(sy - Math.cos(r1 - 0.06) * 300)}L${f(sx + Math.sin(r1 + 0.06) * 300)} ${f(sy - Math.cos(r1 + 0.06) * 300)}Z' fill='url(#ray)'/>`; }).join("")}<animate attributeName='opacity' values='.55;.85;.55' dur='8s' repeatCount='2'/></g>`;
        body += `<circle cx='${sx}' cy='${sy}' r='26' fill='#fff1d0'/><circle cx='${sx}' cy='${sy}' r='34' fill='url(#sc)'/>`;
        // wispy dawn clouds
        body += `<g filter='url(#b)' fill='#ffc8c0'>${[[120, 54, 90, 5, 0.35], [330, 40, 120, 6, 0.4], [520, 70, 80, 4, 0.35], [250, 92, 140, 5, 0.3], [470, 108, 110, 4, 0.45]].map(([x, y, rx, ry, o]) => `<ellipse cx='${x}' cy='${y}' rx='${rx}' ry='${ry}' opacity='${o}'/>`).join("")}</g>`;
        // far balloons (hazy, tiny), drifting up once
        const far = scatter(21, 22, (r, i) => {
          const x = 160 + r() * 440, y = 30 + r() * 80, R = 1.8 + r() * 2.2;
          const c = ["#d488a6", "#b7a2e6", "#ffab8a", "#e898a8"][i % 4];
          return `<g transform='translate(${f(x)} ${f(y)})' opacity='${f(0.45 + r() * 0.25)}'><g>${balloon(R, "#ffe4cc", c, { simple: true, ink: "#6a4a7a", basket: "#6a4a7a" })}<animateTransform attributeName='transform' type='translate' values='0 0;0 ${f(-3 - r() * 3)}' dur='${f(16 + r() * 6)}s' repeatCount='1' fill='freeze'/></g></g>`;
        });
        body += far;
        // far ridge of the valley
        body += `<path d='${ridge(11, 150, 14, 0.5, 200, 64, [[520, 10, 60]])}' fill='#b0789a' opacity='.75'/>`;
        body += `<rect y='128' width='600' height='40' fill='url(#hz)'/>`;
        // mid valley: fairy chimney cluster in rose sandstone
        const rm = rnd(31);
        let midC = "";
        for (const cx of [205, 262, 318, 392, 455, 520, 585]) {
          const n = 2 + Math.floor(rm() * 3);
          for (let j = 0; j < n; j++) { const w = 9 + rm() * 6; midC += chimney(cx + (j - (n - 1) / 2) * (15 + rm() * 7), 174 + rm() * 3, 18 + rm() * 26, w, j % 2 ? "#ad6670" : "#9c5864", "#64364e", "#ffc8a0", { strata: "#6a3a52" }); }
        }
        body += `<path d='${hills(166, [[5, 220, 1], [3, 90, 2]])}' fill='#94505e'/>` + midC;
        // mid balloons
        const midB = [[230, 70, 7, "#ffb38a", "#c0607a"], [300, 96, 6, "#b7a2e6", "#ffe4cc"], [380, 60, 8, "#ffd27a", "#e07a6a"], [600 - 30, 92, 6.5, "#e0a6cf", "#7d64aa"], [470, 82, 7.5, "#ffe4cc", "#d488a6"]]
          .map(([x, y, R, a, b], i) => `<g transform='translate(${x} ${y})'><g>${balloon(R, a, b, { ink: "#4a2a46" })}<animateTransform attributeName='transform' type='translate' values='0 0;0 -5' dur='${14 + i * 2}s' repeatCount='1' fill='freeze'/></g></g>`).join("");
        body += `<g opacity='.92'>${midB}</g>`;
        body += `<rect y='150' width='600' height='34' fill='url(#hz2)'/>`;
        // near layer: tall chimneys with cave windows on the right, calm low ground on the left
        const rn = rnd(47);
        let near = "";
        for (const [x, h, w] of [[296, 36, 14], [330, 54, 17], [366, 40, 15], [424, 66, 20], [462, 46, 16], [508, 60, 19], [548, 42, 15], [588, 70, 20]]) {
          let win = "";
          const n = 1 + Math.floor(rn() * 3);
          for (let j = 0; j < n; j++) {
            const wx = x - w * 0.3 + rn() * w * 0.5, wy = 200 - h * (0.35 + rn() * 0.4);
            const lit = rn() > 0.5;
            win += `<path d='M${f(wx - 1.6)} ${f(wy + 2.4)}V${f(wy)}A1.6 1.6 0 0 1 ${f(wx + 1.6)} ${f(wy)}V${f(wy + 2.4)}Z' fill='${lit ? "#ffd27a" : "#2a1828"}'>${lit ? breathe(3 + rn() * 2, 2, ".5") : ""}</path>`;
          }
          near += chimney(x, 202, h, w, "#5a3044", "#2a1828", "#ff9a7a", { windows: win, strata: "#2a1828" });
        }
        body += `<path d='M0 200V184C80 178 170 182 260 176S420 170 600 174V200Z' fill='#4a2838'/>` + near;
        // signature near balloons with burners
        body += `<circle cx='520' cy='56' r='46' fill='url(#bgl)'/>`;
        body += `<g transform='translate(520 58)'><g>${balloon(24, "#ff8a6a", "#ffd27a", { band: "#c0607a", flame: true, basket: "#9a5a36" })}<animateTransform attributeName='transform' type='translate' values='0 6;0 -2' dur='18s' repeatCount='1' fill='freeze'/></g></g>`;
        body += `<g transform='translate(410 36)'><g>${balloon(15, "#c9b2ee", "#ff9fae", { band: "#ffe4cc", flame: true })}<animateTransform attributeName='transform' type='translate' values='0 4;0 -3' dur='16s' repeatCount='1' fill='freeze'/></g></g>`;
        // light haze and a few birds
        body += `<rect width='600' height='200' fill='url(#mist)'/>`;
        body += `<path d='M268 60q3 -3 6 0q3 -3 6 0M290 52q2 -2 4 0q2 -2 4 0' fill='none' stroke='#4a2a46' stroke-width='1' stroke-opacity='.5'/>`;
        return bannerDoc(s.d + balloonDefs() + glow("fl", "#ffcf6a", 0.85) +
          rgU("ray", [[0, "#fff3dc", 0.45], [0.35, "#fff3dc", 0.16], [1, "#fff3dc", 0]], 440, 150, 300) + rg("sg", [[0, "#fff1d0", 0.75], [0.25, "#ffc890", 0.45], [1, "#ff9a8a", 0]]) + glow("sc", "#fff6e0", 0.9) + glow("bgl", "#ffe4cc", 0.35) +
          lg("hz", [[0, "#ffe0c8", 0], [0.5, "#ffe0c8", 0.55], [1, "#ffe0c8", 0.15]]) + lg("hz2", [[0, "#ffd0b8", 0], [0.6, "#ffd0b8", 0.4], [1, "#ffd0b8", 0]]) +
          lg("mist", [[0, "#fff", 0], [0.6, "#ffe4cc", 0], [0.85, "#ffe4cc", 0.1], [1, "#ffe4cc", 0.05]]) + blur("b", 3), body, 0.35);
      },
    },
    {
      category: "profile_badge", rarity: "epic", price: 300,
      name: N("Sıcak Hava Balonu", "Hot Air Balloon", "Heißluftballon", "Globo aerostático", "Montgolfière", "Balão de ar quente", "Воздушный шар"),
      desc: N("Şafak pembesi yuvarlakta çizgili bir sıcak hava balonu.", "A striped hot air balloon on a dawn pink disc.", "Ein gestreifter Heißluftballon auf morgenrosa Scheibe.", "Un globo aerostático a rayas sobre un disco rosa amanecer.", "Une montgolfière rayée sur un disque rose aurore.", "Um balão de ar quente listrado em um disco rosa-aurora.", "Полосатый воздушный шар на круге цвета утренней зари."),
      art: () => badgeArt("circle", ["#ffc9a8", "#c0607a", "#2e2142"], null, "#fff", {
        ring: "#ffb38a",
        glyphSvg:
          `<path d='M12 3.6C15.4 3.6 17.4 6 17.4 8.8C17.4 11.4 15 13.2 13.4 15H10.6C9 13.2 6.6 11.4 6.6 8.8C6.6 6 8.6 3.6 12 3.6Z' fill='#ffe4cc' stroke='#2e2142' stroke-width='.9' stroke-linejoin='round'/>` +
          `<path d='M12 3.6C13.4 3.6 14.4 6 14.4 8.8C14.4 11.4 13.4 13.4 12.8 15H11.2C10.6 13.4 9.6 11.4 9.6 8.8C9.6 6 10.6 3.6 12 3.6Z' fill='#ff8a6a'/>` +
          `<path d='M6.8 9.6C9.8 10.6 14.2 10.6 17.2 9.6' fill='none' stroke='#c0607a' stroke-width='.9'/>` +
          `<path d='M12 3.6C15.4 3.6 17.4 6 17.4 8.8C17.4 11.4 15 13.2 13.4 15H10.6C9 13.2 6.6 11.4 6.6 8.8C6.6 6 8.6 3.6 12 3.6Z' fill='none' stroke='#2e2142' stroke-width='.9' stroke-linejoin='round'/>` +
          `<path d='M10.8 15L11.1 17.2M13.2 15L12.9 17.2' stroke='#ffe4cc' stroke-width='.7'/>` +
          `<rect x='10.6' y='17' width='2.8' height='2.4' rx='.5' fill='#ffb38a' stroke='#2e2142' stroke-width='.7'/>` +
          `<ellipse cx='9.4' cy='6.6' rx='1' ry='1.8' transform='rotate(25 9.4 6.6)' fill='#fff' opacity='.7'/>`,
      }),
    },
  ],
  extras: {
    chat_bubble: { name: "Şafak Balonu", desc: "Şeftaliden güle akan sıcak bir şafak baloncuğu.", gradient: ["#ffcfae", "#f2a0a8"], ink: "#2e2142", edge: "rgba(255,228,204,.55)" },
    profile_color: { name: "Kapadokya Sabahı", desc: "Lavanta gecenin gül rengi şafağa döndüğü kart rengi.", stops: ["#4a3270", "#8a3f5a"], angle: 160, accent: "#ffb38a" },
    profile_aura: { name: "Şafak Pusu", desc: "Profilin çevresinde şeftali ve lavanta tonlarında yavaşça kabaran bir sabah pusu." },
    avatar_effect: { name: "Yükselen Balonlar", desc: "Avatarın çevresinden süzülerek yukarı çıkan küçük sıcak hava balonları." },
    voice_tile: { name: "Brülör Işığı", desc: "Konuşurken balon brülörü gibi sıcak turuncu bir ışıkla parlayan ses kutusu." },
    join_sound: { name: "Şafak Esintisi", desc: "Kısa bir brülör nefesi ve ardından yumuşak, aydınlık bir sabah akoru." },
  },
};
