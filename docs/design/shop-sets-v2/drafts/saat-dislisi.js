"use strict";
// Draft set: Saat Dişlisi / Clockwork. Brass movement with verdigris patina, charcoal plates,
// warm brass light and tiny ruby jewel bearings.
const L = require("../../../../frontend/backend/catalog/shop2/c1-lib");
const { N } = require("../../../../frontend/backend/catalog/shop2/c1-frames");
const { badge: badgeArt } = require("../../../../frontend/backend/catalog/shop2/c1-badges");
const { f, rnd, lg, rg, lgU, blur, metalGrad, pol, annulus, circ, band, at, cabDefs, sparkle, pulse, scatter, frameDoc, bannerDoc } = L;

const glow = (id, color, a = 0.7) => rg(id, [[0, color, a], [1, color, 0]]);
const breathe = (dur = 3, n = 3, lo = ".45") => pulse("opacity", `1;${lo};1`, dur, n);

/**
 * Spur gear path around 0,0 (fill-rule evenodd). n teeth, pitch radius rp, module m, phase in
 * radians (SVG angle, tooth centred on it). opt: spokes (0 = solid web), hub, bore.
 */
function gearD(n, rp, m, phase = 0, opt = {}) {
  const rt = rp + m * 0.95, rr = rp - m * 1.15, p = (Math.PI * 2) / n;
  const P = (r, a) => `${f(r * Math.cos(a))} ${f(r * Math.sin(a))}`;
  let d = "";
  for (let k = 0; k < n; k++) {
    const a = phase + k * p;
    d += `${k ? "L" : "M"}${P(rr, a - 0.5 * p)}L${P(rr, a - 0.28 * p)}L${P(rt, a - 0.13 * p)}L${P(rt, a + 0.13 * p)}L${P(rr, a + 0.28 * p)}`;
  }
  d += "Z";
  const ring = (r) => `M${f(-r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
  if (opt.spokes) {
    const rim = rr - m * (opt.rimW || 1.4), hub = opt.hub || rp * 0.26, k = opt.spokes;
    for (let i = 0; i < k; i++) {
      const s0 = phase + (i / k) * Math.PI * 2, s1 = phase + ((i + 1) / k) * Math.PI * 2;
      const wo = (opt.spokeW || rp * 0.12) / rim, wi = (opt.spokeW || rp * 0.12) / hub;
      const a0 = s0 + wo, a1 = s1 - wo, b0 = s0 + wi, b1 = s1 - wi;
      if (a1 <= a0 || b1 <= b0) continue;
      d += `M${P(rim, a0)}A${f(rim)} ${f(rim)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${P(rim, a1)}L${P(hub, b1)}A${f(hub)} ${f(hub)} 0 ${b1 - b0 > Math.PI ? 1 : 0} 0 ${P(hub, b0)}Z`;
    }
  }
  if (opt.bore) d += ring(opt.bore);
  return d;
}

/** Archimedean spiral (mainspring / hairspring) around cx,cy from r0 to r1 over `turns`. */
function spiral(cx, cy, r0, r1, turns, start = 0) {
  let d = "";
  const steps = Math.round(turns * 36);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, a = start + t * turns * Math.PI * 2, r = r0 + (r1 - r0) * t;
    d += `${i ? "L" : "M"}${f(cx + r * Math.cos(a))} ${f(cy + r * Math.sin(a))}`;
  }
  return d;
}

/** Rotating gear group at x,y (finite rotation, ends on a whole tooth so a repeat never jumps). */
const gearAt = (x, y, d, fill, rot, dur, n = 2, extra = "", stroke = "#1a1208") =>
  `<g transform='translate(${f(x)} ${f(y)})'><g><path d='${d}' fill='${fill}' fill-rule='evenodd' stroke='${stroke}' stroke-width='.7' stroke-linejoin='round'/>${extra}${
    rot ? `<animateTransform attributeName='transform' type='rotate' from='0' to='${f(rot)}' dur='${dur}s' repeatCount='${n}'/>` : ""
  }</g></g>`;

/** Meshing pair: A (nA, rpA) at a, B placed `deg` along the direction `dirDeg` (SVG degrees). */
function meshPair(ax, ay, dirDeg, m, nA, nB, fillA, fillB, optA, optB, turnA, dur) {
  const rpA = (m * nA) / 2, rpB = (m * nB) / 2, dir = (dirDeg * Math.PI) / 180;
  const bx = ax + Math.cos(dir) * (rpA + rpB), by = ay + Math.sin(dir) * (rpA + rpB);
  const dA = gearD(nA, rpA, m, dir, optA), dB = gearD(nB, rpB, m, dir + Math.PI + Math.PI / nB, optB);
  return { a: gearAt(ax, ay, dA, fillA, turnA, dur), b: gearAt(bx, by, dB, fillB, (-turnA * nA) / nB, dur), bx, by, rpA, rpB };
}

const RUBY = ["#ffb8c2", "#d1203a", "#4a0510"];

module.exports = {
  key: "saat-dislisi",
  palette: ["#121617", "#1f6f66", "#d9a441", "#ffe6b0"],
  name: N("Saat Dişlisi", "Clockwork", "Uhrwerk", "Mecanismo de reloj", "Rouages", "Engrenagem de relógio", "Часовой механизм"),
  pitch: "Açık bir saat makinesinin içi: yeşil pas tutmuş pirinç dişliler, kömür grisi köprüler ve tik tak sesine eşlik eden yakut taşlar.",
  pieces: [
    {
      category: "avatar_frame", rarity: "legendary", price: 940,
      name: N("Balans Halkası", "Balance Ring", "Unruhring", "Aro del volante", "Anneau du balancier", "Aro do balanço", "Кольцо баланса"),
      desc: N(
        "Perçinli pirinç bir halka; tepede balans çarkı salınır, yanlarda dişliler birbirini döndürür.",
        "A riveted brass ring with a balance wheel swinging on top and gears turning each other at the sides.",
        "Ein genieteter Messingring: oben schwingt eine Unruh, an den Seiten treiben sich Zahnräder an.",
        "Un aro de latón remachado con un volante que oscila arriba y engranajes que giran a los lados.",
        "Un anneau de laiton riveté : un balancier oscille en haut, des engrenages tournent sur les côtés.",
        "Um aro de latão rebitado com um balanço oscilando no topo e engrenagens girando nas laterais.",
        "Латунное кольцо с заклёпками: наверху качается баланс, по бокам вращаются шестерёнки."),
      art: () => {
        const defs =
          metalGrad("m", ["#fff1c4", "#e6bf62", "#a8782a", "#4e3510", "#1c1308"]) +
          metalGrad("g", ["#fff4c8", "#e8c46a", "#a8862e", "#5e4612", "#2a1e06"], 30) +
          metalGrad("v", ["#d4f5ea", "#6cc2ae", "#2a8070", "#0f3d37", "#061a18"], 10) +
          lgU("ck", ["#3a4446", "#1c2224", "#0c0f10"], 90, 6, 110, 28) +
          lgU("bw", ["#fff6d0", "#e0b052", "#7a5416"], 90, 2, 110, 26) +
          rg("rv", [[0, "#fff6d0"], [0.45, "#c8952e"], [1, "#2a1a06"]], 0.35, 0.3, 0.8) +
          rg("pt", [[0, "#5fc0aa", 0.8], [0.6, "#2a8070", 0.4], [1, "#2a8070", 0]]) +
          glow("gl", "#ffc85a", 0.6) + glow("jg", "#ff3a5a", 0.7) +
          cabDefs("rb", RUBY[0], RUBY[1], RUBY[2], 2) + `<filter id='sh' x='-50%' y='-50%' width='200%' height='200%'><feColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0'/><feGaussianBlur stdDeviation='1'/></filter>` + cabDefs("rs", RUBY[0], RUBY[1], RUBY[2], 1.5) +
          `<clipPath id='cb'><path d='${annulus(76.9, 85.1)}'/></clipPath>`;

        // back gears (behind the band): two meshing pairs low left / low right, escape wheel and a pinion at the top
        // the small wheel sits further along the ring: direction of the chord to it
        const ringDir = (R0, a0, a1) => { const [x0, y0] = pol(R0, a0), [x1, y1] = pol(R0, a1); return (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI; };
        const chordDeg = (R0, c) => (2 * Math.asin(c / (2 * R0)) * 180) / Math.PI;
        const dC = chordDeg(87, 1.8 * 10);
        const [ax, ay] = pol(87, 226), [cx, cy] = pol(87, 134);
        const pA = meshPair(ax, ay, ringDir(87, 226, 226 + dC), 1.8, 12, 8, "url(#g)", "url(#v)", { spokes: 4, hub: 3.4, bore: 1.3, spokeW: 1.6 }, { spokes: 3, hub: 2.2, bore: 1, spokeW: 1.2 }, 90, 9);
        const pC = meshPair(cx, cy, ringDir(87, 134, 134 - dC), 1.8, 12, 8, "url(#v)", "url(#g)", { spokes: 4, hub: 3.4, bore: 1.3, spokeW: 1.6 }, { spokes: 3, hub: 2.2, bore: 1, spokeW: 1.2 }, -90, 10);
        const jew = (x, y, id = "rs") => `<circle cx='${f(x)}' cy='${f(y)}' r='4.4' fill='url(#jg)' opacity='.7'/><use href='#${id}' transform='translate(${f(x)} ${f(y)})'/>`;
        const [ex, ey] = pol(89, 333);
        const escD = (() => {
          // escape wheel: 15 hooked teeth
          let d = "";
          const n = 15, r0 = 5.4, r1 = 8.6;
          for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2;
            const p = (r, b) => `${f(r * Math.cos(b))} ${f(r * Math.sin(b))}`;
            d += `${k ? "L" : "M"}${p(r0, a)}L${p(r1, a + 0.16)}L${p(r1 - 1.2, a + 0.3)}L${p(r0, a + 0.42)}`;
          }
          return d + "ZM-2.6 0a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0Z";
        })();
        let steps = "";
        for (let i = 0; i <= 12; i++) steps += (i ? ";" : "") + f(i * 24);
        const esc = `<g transform='translate(${ex} ${ey})'><g><path d='${escD}' fill='url(#g)' fill-rule='evenodd' stroke='#1a1208' stroke-width='.6'/><animateTransform attributeName='transform' type='rotate' values='${steps}' calcMode='discrete' dur='12s' repeatCount='1' fill='freeze'/></g></g>`;

        // patina on the band, engraved ticks, rivets
        const patina = `<g clip-path='url(#cb)'>${scatter(31, 16, (r) => {
          const [x, y] = pol(77 + r() * 8, r() * 360);
          return `<circle cx='${x}' cy='${y}' r='${f(2.5 + r() * 4.5)}' fill='url(#pt)' opacity='${f(0.5 + r() * 0.5)}'/>`;
        })}</g>`;
        let tk = "", tl = "";
        for (let i = 0; i < 60; i++) {
          const big = i % 5 === 0, a = i * 6;
          const [x1, y1] = pol(77.6, a), [x2, y2] = pol(big ? 81.6 : 79.6, a);
          tk += `M${x1} ${y1}L${x2} ${y2}`;
          const [x3, y3] = pol(77.6, a + 0.7), [x4, y4] = pol(big ? 81.6 : 79.6, a + 0.7);
          tl += `M${x3} ${y3}L${x4} ${y4}`;
        }
        const ticks = `<path d='${tl}' stroke='#fff1c4' stroke-width='.5' stroke-opacity='.45'/><path d='${tk}' stroke='#2a1a06' stroke-width='.85' stroke-opacity='.85'/>`;
        const rivets = [40, 66, 82, 98, 160, 176, 196, 262, 278, 304].map((a) => {
          const [x, y] = pol(83.2, a);
          return `<circle cx='${x}' cy='${y}' r='1.55' fill='url(#rv)' stroke='#1a1208' stroke-width='.35'/>`;
        }).join("");
        const studs = [90, 270, 186].map((a) => {
          const [x, y] = pol(81, a);
          return `<circle cx='${x}' cy='${y}' r='3.6' fill='url(#g)' stroke='#1a1208' stroke-width='.6'/><use href='#rs' transform='translate(${x} ${y})'/>`;
        }).join("");

        // signature: balance wheel under its cock at the top
        const bx = 100, by = 12.4;
        let screws = "";
        for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; screws += `<circle cx='${f(bx + 12.2 * Math.cos(a))}' cy='${f(by + 12.2 * Math.sin(a))}' r='1' fill='#fff1c4' stroke='#4e3510' stroke-width='.35'/>`; }
        const balance = `<g><circle cx='${bx}' cy='${by}' r='11' fill='none' stroke='#1a1208' stroke-width='3.8'/><circle cx='${bx}' cy='${by}' r='11' fill='none' stroke='url(#bw)' stroke-width='2.6'/>${screws}<path d='M${bx - 10.6} ${by}H${bx + 10.6}M${bx} ${by - 10.6}V${by + 10.6}' stroke='#1a1208' stroke-width='2.4'/><path d='M${bx - 10.6} ${by}H${bx + 10.6}M${bx} ${by - 10.6}V${by + 10.6}' stroke='url(#bw)' stroke-width='1.3'/><animateTransform attributeName='transform' type='rotate' values='0 ${bx} ${by};150 ${bx} ${by};0 ${bx} ${by};-150 ${bx} ${by};0 ${bx} ${by}' keyTimes='0;.25;.5;.75;1' calcMode='spline' keySplines='.2 0 .4 1;.6 0 .8 1;.2 0 .4 1;.6 0 .8 1' dur='3.2s' repeatCount='3'/></g>`;
        const hair = `<path d='${spiral(bx, by, 1.4, 6.6, 3.2)}' fill='none' stroke='#9fd6c8' stroke-width='.55' stroke-opacity='.9'><animateTransform attributeName='transform' type='rotate' values='0 ${bx} ${by};24 ${bx} ${by};0 ${bx} ${by};-24 ${bx} ${by};0 ${bx} ${by}' dur='3.2s' repeatCount='3'/></path>`;
        const arm = `M${bx} ${by}Q110 14.4 118.6 22.4`;
        const cock = `<path d='${arm}' fill='none' stroke='#e0b052' stroke-width='6.6' stroke-linecap='round'/><path d='${arm}' fill='none' stroke='url(#ck)' stroke-width='5' stroke-linecap='round'/><path d='M104 11.6Q111 12.6 117.4 18.6' fill='none' stroke='#fff1c4' stroke-opacity='.4' stroke-width='.6'/><circle cx='${bx}' cy='${by}' r='4.3' fill='url(#ck)' stroke='#e0b052' stroke-width='.8'/><circle cx='117.6' cy='21.4' r='1.4' fill='url(#rv)' stroke='#1a1208' stroke-width='.3'/>` + jew(bx, by, "rb");
        const top = `<circle cx='${bx}' cy='${by + 2}' r='22' fill='url(#gl)'>${breathe(3.2, 3, ".55")}</circle>` + balance + hair + cock;

        const glints = [[316, 0], [44, 1.1], [236, 2.2]].map(([a, b]) => {
          const [x, y] = pol(84.4, a);
          return `<path d='${sparkle(3.2)}' transform='translate(${x} ${y})' fill='#fff6d0' opacity='.1'>${pulse("opacity", ".1;1;.1", 2.4, 3, b)}</path>`;
        }).join("");

        return frameDoc(defs,
          esc +
          band(81, 8.5, "url(#m)", { lip: "#fff1c4" }) + patina + ticks +
          circ(76.6, "#1a1208", 0.9, " stroke-opacity='.7'") + circ(87, "url(#g)", 1.6) + circ(87, "#1a1208", 0.4, " stroke-opacity='.6'") +
          rivets + studs + `<g opacity='.55' filter='url(#sh)' transform='translate(.8 1.4)'>${pA.a + pA.b + pC.a + pC.b}</g>` + pA.a + pA.b + pC.a + pC.b +
          jew(ax, ay) + jew(cx, cy) + jew(pA.bx, pA.by) + jew(pC.bx, pC.by) + jew(ex, ey) +
          top + glints);
      },
    },
    {
      category: "banner", rarity: "legendary", price: 760,
      name: N("Saat Makinesi", "The Movement", "Das Uhrwerk", "La maquinaria", "Le mouvement", "O maquinário", "Механизм"),
      desc: N(
        "Dev bir saatin açık arkası: katman katman dönen dişliler, kurulu zemberek, yakut taşlar ve ışıkta uçuşan toz.",
        "The open back of a giant clock: layers of turning gears, a wound mainspring, ruby jewels and dust drifting in the light.",
        "Die offene Rückseite einer riesigen Uhr: Lagen drehender Zahnräder, eine gespannte Zugfeder, Rubine und Staub im Licht.",
        "La parte trasera abierta de un reloj gigante: capas de engranajes, un muelle real tenso, rubíes y polvo en la luz.",
        "Le dos ouvert d'une horloge géante : des rouages en couches, un ressort armé, des rubis et de la poussière dans la lumière.",
        "A traseira aberta de um relógio gigante: camadas de engrenagens, uma mola real armada, rubis e poeira na luz.",
        "Открытая задняя крышка огромных часов: слои вращающихся шестерён, заведённая пружина, рубины и пыль в луче света."),
      art: () => {
        const defs =
          lg("s", [[0, "#0a0d0e"], [0.6, "#121819"], [1, "#182122"]]) +
          rg("wl", [[0, "#ffcf6a", 0.34], [0.5, "#d9a441", 0.12], [1, "#d9a441", 0]], 0.88, 0.05, 0.75) +
          lg("br", ["#fff3c8", "#e8c46a", "#a8782a", "#5e4012", "#2a1c08"], 0.15, 0, 0.85, 1) +
          lg("bd", ["#e8c46a", "#a8782a", "#4e3510"], 0, 0, 1, 1) +
          lg("pa", ["#bff0e0", "#5fb8a6", "#1f6f66", "#0d3330"], 0.1, 0, 0.9, 1) +
          lg("fa", ["#2f7f72", "#174a44", "#0b2421"], 0, 0, 1, 1) +
          lg("pl", ["#262e30", "#14191a", "#0b0e0f"], 0, 0, 1, 1) +
          lg("bm", [[0, "#ffe2a0", 0.32], [0.55, "#ffd27a", 0.1], [1, "#ffd27a", 0]], 1, 0, 0, 1) +
          rg("rv", [[0, "#fff6d0"], [0.45, "#c8952e"], [1, "#2a1a06"]], 0.35, 0.3, 0.8) +
          glow("jg", "#ff3a5a", 0.7) + glow("hg", "#ffd27a", 0.55) +
          cabDefs("rb", RUBY[0], RUBY[1], RUBY[2], 3.2) + cabDefs("rm", RUBY[0], RUBY[1], RUBY[2], 2.3) +
          blur("b3", 3) + blur("b1", 1.2) + blur("b8", 8) + blur("bs", 5) +
          `<pattern id='pr' width='16' height='14' patternUnits='userSpaceOnUse'><circle cx='8' cy='7' r='7.4' fill='none' stroke='#fff' stroke-opacity='.035'/><circle cx='0' cy='0' r='7.4' fill='none' stroke='#fff' stroke-opacity='.035'/><circle cx='16' cy='0' r='7.4' fill='none' stroke='#fff' stroke-opacity='.035'/><circle cx='0' cy='14' r='7.4' fill='none' stroke='#fff' stroke-opacity='.035'/><circle cx='16' cy='14' r='7.4' fill='none' stroke='#fff' stroke-opacity='.035'/></pattern>`;

        const jew = (x, y, id = "rm", s = 1) => `<circle cx='${f(x)}' cy='${f(y)}' r='${f(9 * s)}' fill='url(#jg)' opacity='.75'>${breathe(2.6, 3, ".5")}</circle><use href='#${id}' transform='translate(${f(x)} ${f(y)})'/>`;
        const screw = (x, y, r = 3.4, rot = 30) => `<g transform='translate(${f(x)} ${f(y)}) rotate(${rot})'><circle r='${r}' fill='url(#rv)' stroke='#120d06' stroke-width='.7'/><path d='M${-r * 0.75} 0H${r * 0.75}' stroke='#3a2606' stroke-width='1.1'/></g>`;

        // far layer: blurred verdigris wheels deep in the case
        const far = `<g filter='url(#b3)' opacity='.55'>` +
          gearAt(205, 60, gearD(30, 78, 5, 0.1, { spokes: 5, hub: 16, bore: 6, rimW: 2.2 }), "url(#fa)", 12, 24, 1, "", "#061614") +
          gearAt(40, 190, gearD(20, 56, 5, 0.3, { spokes: 4, hub: 12, bore: 5 }), "url(#fa)", -18, 24, 1, "", "#061614") +
          gearAt(355, 0, gearD(18, 40, 4.4, 0, { spokes: 4, hub: 9, bore: 4 }), "url(#fa)", -20, 24, 1, "", "#061614") +
          `</g>`;

        // mid layer: mainspring barrel (verdigris) with the spring showing through a window
        const bX = 290, bY = 150;
        const barrel = `<g opacity='.95'>${gearAt(bX, bY, gearD(36, 50, 2.8, 0, {}), "url(#pa)", 10, 24, 1, "", "#0a1e1c")}` +
          `<circle cx='${bX}' cy='${bY}' r='41' fill='#0c1213' stroke='#0a1e1c' stroke-width='1.2'/><circle cx='${bX}' cy='${bY}' r='41' fill='none' stroke='#9fe0cf' stroke-opacity='.25' stroke-width='.8'/>` +
          `<path d='${spiral(bX, bY, 7, 38, 6.5, 0.4)}' fill='none' stroke='#0a0d0e' stroke-width='3.6'/><path d='${spiral(bX, bY, 7, 38, 6.5, 0.4)}' fill='none' stroke='#8fb8c4' stroke-width='1.6' stroke-opacity='.9'/><path d='${spiral(bX, bY, 7, 38, 6.5, 0.4)}' fill='none' stroke='#e6fbff' stroke-width='.5' stroke-opacity='.55' transform='translate(-.6 -.6)'/>` +
          `<rect x='${bX - 7}' y='${bY - 7}' width='14' height='14' rx='2' fill='url(#br)' stroke='#120d06'/>` + jew(bX, bY, "rm", 0.9) + `</g>`;

        // main wheel + pinion pair (meshing, turning)
        const wX = 448, wY = 118, m = 3.2;
        const pair = meshPair(wX, wY, 205, m, 40, 10, "url(#br)", "url(#pa)", { spokes: 5, hub: 15, bore: 4, spokeW: 7, rimW: 2.4 }, { bore: 3 }, 36, 12);
        const wheelDetail = `<circle cx='${wX}' cy='${wY}' r='${f(pair.rpA - m * 1.15 - m * 2.4)}' fill='none' stroke='#fff3c8' stroke-opacity='.35' stroke-width='.9'/><circle cx='${wX}' cy='${wY}' r='15' fill='none' stroke='#2a1c08' stroke-width='1.2'/>`;
        // second wheel on the pinion arbor (behind, verdigris)
        const sec = gearAt(pair.bx, pair.by, gearD(24, 34, 2.8, 0.2, { spokes: 4, hub: 7, bore: 3 }), "url(#pa)", -144, 12, 2, "", "#0a1e1c");

        // bridge over the main wheel (charcoal plate, chamfered brass edge, Geneva stripes), holding its jewel
        const brD = `M${wX - 14} ${wY + 6}A15 15 0 0 1 ${wX + 14} ${wY - 6}L${wX + 86} ${wY + 112}L${wX + 40} ${wY + 112}Z`;
        const bridge = `<clipPath id='bc'><path d='${brD}'/></clipPath><path d='${brD}' fill='url(#pl)' stroke='#e0b052' stroke-width='1.6' stroke-linejoin='round'/>` +
          `<g clip-path='url(#bc)' stroke='#fff' stroke-opacity='.05' stroke-width='5'>${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<path d='M${wX - 40 + i * 14} ${wY + 120}L${wX + 40 + i * 14} ${wY - 20}'/>`).join("")}</g>` +
          `<path d='M${wX - 12} ${wY + 9}L${wX + 36} ${wY + 108}' stroke='#fff3c8' stroke-opacity='.3' stroke-width='1.2'/>` +
          screw(wX + 52, wY + 78) + `<circle cx='${wX}' cy='${wY}' r='10.5' fill='url(#br)' stroke='#120d06'/>` + jew(wX, wY, "rb");

        // escape wheel (ticking), pallet lever and the balance under its cock, top right
        const eX = 548, eY = 150;
        let escD = "";
        for (let k = 0; k < 15; k++) {
          const a = (k / 15) * Math.PI * 2, p = (r, b) => `${f(r * Math.cos(b))} ${f(r * Math.sin(b))}`;
          escD += `${k ? "L" : "M"}${p(12, a)}L${p(16.4, a + 0.12)}L${p(17.6, a + 0.2)}L${p(16, a + 0.3)}L${p(12, a + 0.36)}`;
        }
        escD += "ZM-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z";
        for (let k = 0; k < 4; k++) { const a0 = (k / 4) * Math.PI * 2 + 0.25, a1 = a0 + Math.PI / 2 - 0.5, p = (r, b) => `${f(r * Math.cos(b))} ${f(r * Math.sin(b))}`; escD += `M${p(10, a0)}A10 10 0 0 1 ${p(10, a1)}L${p(6, a1)}A6 6 0 0 0 ${p(6, a0)}Z`; }
        let steps = "";
        for (let i = 0; i <= 12; i++) steps += (i ? ";" : "") + f(i * 24);
        const escape = `<g transform='translate(${eX} ${eY})'><g><path d='${escD}' fill='url(#br)' fill-rule='evenodd' stroke='#1a1208' stroke-width='.8'/><animateTransform attributeName='transform' type='rotate' values='${steps}' calcMode='discrete' dur='12s' repeatCount='1' fill='freeze'/></g></g>` + jew(eX, eY);
        const lX = 546, lY = 56, R = 33;
        let bScrews = "";
        for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; bScrews += `<circle cx='${f(lX + (R + 2.8) * Math.cos(a))}' cy='${f(lY + (R + 2.8) * Math.sin(a))}' r='2' fill='url(#rv)' stroke='#2a1c08' stroke-width='.5'/>`; }
        const balance = `<g><circle cx='${lX}' cy='${lY}' r='${R}' fill='none' stroke='#120d06' stroke-width='6.6'/><circle cx='${lX}' cy='${lY}' r='${R}' fill='none' stroke='url(#bd)' stroke-width='4.8'/><circle cx='${lX}' cy='${lY}' r='${R - 1.5}' fill='none' stroke='#fff3c8' stroke-opacity='.5' stroke-width='.7'/>${bScrews}` +
          `<path d='M${lX - R} ${lY}H${lX + R}' stroke='#120d06' stroke-width='5'/><path d='M${lX - R} ${lY}H${lX + R}' stroke='url(#bd)' stroke-width='3'/>` +
          `<animateTransform attributeName='transform' type='rotate' values='0 ${lX} ${lY};160 ${lX} ${lY};0 ${lX} ${lY};-160 ${lX} ${lY};0 ${lX} ${lY}' keyTimes='0;.25;.5;.75;1' calcMode='spline' keySplines='.2 0 .4 1;.6 0 .8 1;.2 0 .4 1;.6 0 .8 1' dur='4s' repeatCount='3'/></g>`;
        const hair = `<path d='${spiral(lX, lY, 5, 22, 5)}' fill='none' stroke='#9fe0cf' stroke-width='1' stroke-opacity='.85'><animateTransform attributeName='transform' type='rotate' values='0 ${lX} ${lY};30 ${lX} ${lY};0 ${lX} ${lY};-30 ${lX} ${lY};0 ${lX} ${lY}' dur='4s' repeatCount='3'/></path>`;
        const arm = `M${lX} ${lY}Q590 46 622 20`;
        const cock = `<path d='${arm}' fill='none' stroke='#e0b052' stroke-width='17' stroke-linecap='round'/><path d='${arm}' fill='none' stroke='url(#pl)' stroke-width='14' stroke-linecap='round'/><path d='M${lX + 8} ${lY - 6}Q588 40 616 18' fill='none' stroke='#fff3c8' stroke-opacity='.3' stroke-width='1.1'/><circle cx='${lX}' cy='${lY}' r='11' fill='url(#pl)' stroke='#e0b052' stroke-width='1.4'/>` + screw(588, 40, 3.2, 60) + jew(lX, lY, "rb");
        const fork = `<path d='M${eX - 10} ${eY - 30}L${lX - 2} ${lY + 20}' stroke='#120d06' stroke-width='4' stroke-linecap='round'/><path d='M${eX - 10} ${eY - 30}L${lX - 2} ${lY + 20}' stroke='url(#bd)' stroke-width='2.2' stroke-linecap='round'/><path d='M${eX - 24} ${eY - 26}Q${eX - 10} ${eY - 34} ${eX + 4} ${eY - 26}' fill='none' stroke='#120d06' stroke-width='4.2' stroke-linecap='round'/><path d='M${eX - 24} ${eY - 26}Q${eX - 10} ${eY - 34} ${eX + 4} ${eY - 26}' fill='none' stroke='url(#bd)' stroke-width='2.4' stroke-linecap='round'/><circle cx='${eX - 24}' cy='${eY - 25}' r='2' fill='#d1203a' stroke='#4a0510' stroke-width='.5'/><circle cx='${eX + 4}' cy='${eY - 25}' r='2' fill='#d1203a' stroke='#4a0510' stroke-width='.5'/><circle cx='${eX - 10}' cy='${eY - 30}' r='3' fill='url(#rv)' stroke='#120d06' stroke-width='.6'/>`;

        // near layer: dark wheel silhouette in the bottom right corner
        const near = `<g filter='url(#b1)'>${gearAt(616, 222, gearD(26, 62, 4.8, 0, { spokes: 5, hub: 12, rimW: 2 }), "#07090a", -14, 24, 1, "", "#0a0c0d")}</g><path d='M560 200A62 62 0 0 1 600 162' fill='none' stroke='#d9a441' stroke-opacity='.35' stroke-width='1.2'/>`;

        // light: warm shaft from the top right, dust and a breath of steam
        const beam = `<g filter='url(#b8)'><path d='M440 -10L620 -10L620 40L230 214L110 214Z' fill='url(#bm)'><animate attributeName='opacity' values='1;.75;1' dur='6s' repeatCount='3'/></path></g>`;
        const rays = `<g filter='url(#b3)' opacity='.5'>${[[520, 600, 260, 300], [470, 520, 200, 230], [570, 610, 330, 360]].map(([x0, x1, y0, y1], i) => `<path d='M${x0} -10L${x1} -10L${y1 - 200} 214L${y0 - 200} 214Z' fill='url(#bm)' opacity='${[0.7, 0.45, 0.35][i]}'/>`).join("")}</g>`;
        const dust = scatter(23, 28, (r) => {
          const t = r(), x = 470 - t * 300 + (r() - 0.5) * 80, y = 10 + t * 180 + (r() - 0.5) * 30;
          return `<circle cx='${f(x)}' cy='${f(y)}' r='${f(0.5 + r() * 1.1)}' fill='#ffe6b0' opacity='${f(0.3 + r() * 0.6)}'><animateTransform attributeName='transform' type='translate' values='0 0;${f(-6 + r() * 12)} ${f(-8 - r() * 8)};0 0' dur='${f(7 + r() * 5)}s' repeatCount='2'/>${pulse("opacity", `${f(0.3 + r() * 0.5)};.1;${f(0.3 + r() * 0.5)}`, f(3 + r() * 3), 3)}</circle>`;
        });
        const steam = `<g filter='url(#bs)' fill='#e6f2f0'>` + [[322, 96, 22, 9, 0], [298, 80, 16, 7, 1.6], [340, 70, 14, 6, 3], [312, 58, 12, 5, 4.2]].map(([x, y, rx, ry, b]) =>
          `<ellipse cx='${x}' cy='${y}' rx='${rx}' ry='${ry}' opacity='.2'><animate attributeName='cy' values='${y};${y - 30};${y}' dur='6s' begin='${b}s' repeatCount='3'/><animate attributeName='opacity' values='.2;.34;0;.2' dur='6s' begin='${b}s' repeatCount='3'/></ellipse>`).join("") + `</g>`;

        // warm highlights catching the brass
        const hot = `<circle cx='520' cy='60' r='60' fill='url(#hg)' opacity='.5'/><path d='${sparkle(6)}' transform='translate(500 56)' fill='#fff6d0' opacity='.2'>${pulse("opacity", ".2;1;.2", 2.6, 3, 0.4)}</path><path d='${sparkle(4)}' transform='translate(404 84)' fill='#fff6d0' opacity='.2'>${pulse("opacity", ".2;.9;.2", 2.2, 3, 1.6)}</path>`;

        const body = `<rect width='600' height='200' fill='url(#s)'/><rect width='600' height='200' fill='url(#pr)'/><rect width='600' height='200' fill='url(#wl)'/>` +
          far + barrel + steam + sec + pair.a + pair.b + wheelDetail + jew(pair.bx, pair.by) + bridge + escape + fork + balance + hair + cock + hot + beam + rays + dust + near;
        return bannerDoc(defs, body, 0.45);
      },
    },
    {
      category: "profile_badge", rarity: "epic", price: 290,
      name: N("Dişli", "Cog", "Zahnrad", "Engranaje", "Engrenage", "Engrenagem", "Шестерёнка"),
      desc: N(
        "Yeşil pas tutmuş altıgende ortasında yakut taşı olan pirinç bir dişli.",
        "A brass cog with a ruby at its heart on a verdigris hexagon.",
        "Ein Messingzahnrad mit Rubin in der Mitte auf grünspanfarbenem Sechseck.",
        "Un engranaje de latón con un rubí en el centro sobre un hexágono verdín.",
        "Un engrenage de laiton serti d'un rubis sur un hexagone vert-de-gris.",
        "Uma engrenagem de latão com um rubi no centro em um hexágono azinhavre.",
        "Латунная шестерёнка с рубином в центре на шестиугольнике цвета патины."),
      art: () => {
        const gd = gearD(8, 6.2, 1.5, -Math.PI / 2, { spokes: 0 });
        const glyph = `<g transform='translate(12 12.9)'><path d='${gd}' fill='#0b1514' opacity='.6'/></g>` +
          `<g transform='translate(12 12)'><path d='${gd}' fill='#f2cf6e' stroke='#2a1c08' stroke-width='.9' stroke-linejoin='round'/><circle r='3.9' fill='none' stroke='#a8782a' stroke-width='1.1'/><circle r='2.3' fill='#d1203a' stroke='#4a0510' stroke-width='.7'/><circle cx='-.7' cy='-.8' r='.75' fill='#ffd0d6'/></g>`;
        return badgeArt("hex", ["#9fe0cf", "#1f6f66", "#0b1514"], null, "#fff", { ring: "#d9a441", glyphSvg: glyph });
      },
    },
  ],
  extras: {
    chat_bubble: { name: "Pirinç Kadran", desc: "Kömür grisinden yeşil pasa akan balon, kenarında ince bir pirinç çizgi.", gradient: ["#1f6f66", "#152224"], ink: "#fff3d6", edge: "rgba(217,164,65,.55)" },
    profile_color: { name: "Yeşil Pas", desc: "Kömür grisi zeminde yeşil pas tonu, pirinç vurgularla.", stops: ["#121617", "#1f6f66"], angle: 150, accent: "#d9a441" },
    profile_aura: { name: "Çark Işığı", desc: "Profilin çevresinde yavaşça dönen soluk pirinç dişli halkaları ve sıcak bir parıltı." },
    avatar_effect: { name: "Balans Salınımı", desc: "Avatarın üstünde bir balans çarkı birkaç kez salınır, yakut taşı göz kırpar." },
    voice_tile: { name: "Tik Tak", desc: "Konuşurken kutunun kenarındaki dişliler bir diş ilerler, pirinç kenar ışır." },
    join_sound: { name: "Kurma Sesi", desc: "Kurulan bir zembereğin kısa tıkırtısı ve ardından tek, yumuşak bir çan." },
  },
};
