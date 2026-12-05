"use strict";
// Market 2.0 candidate set: Kar Feneri / Snow Lantern. A warm winter night: a snowy hillside
// village, lit lanterns, pine garlands with berries. Palette [deep pine, berry red, amber, snow].
const L = require("../../../../frontend/backend/catalog/shop2/c1-lib");
const { N } = require("../../../../frontend/backend/catalog/shop2/c1-frames");
const { badge: badgeArt } = require("../../../../frontend/backend/catalog/shop2/c1-badges");
const { f, rnd, lg, rg, lgU, rgU, blur, metalGrad, pol, arc, annulus, circ, band, at, cabDefs, sparkle, leaf, pulse,
  ridge, hills, stars, twinkles, pine, pineRow, scatter, frameDoc, bannerDoc } = L;

const sky = (id, stops) => ({ d: lg(id, stops, 0, 0, 0, 1), b: `<rect width='600' height='200' fill='url(#${id})'/>` });
const glow = (id, color, a = 0.7) => rg(id, [[0, color, a], [1, color, 0]]);
const breathe = (dur = 3, n = 3, lo = ".45") => pulse("opacity", `1;${lo};1`, dur, n);

/** Six-arm snowflake (stroked), centred on 0,0. */
const flake = (r, c = "#fff6ea", w = 0.8) => {
  let d = "";
  for (let i = 0; i < 6; i++) {
    const a = (i * 60 * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
    const p = (x, y) => `${f(x * cs - y * sn)} ${f(x * sn + y * cs)}`;
    d += `M0 0L${p(0, -r)}M${p(0, -r * 0.55)}L${p(-r * 0.28, -r * 0.8)}M${p(0, -r * 0.55)}L${p(r * 0.28, -r * 0.8)}`;
  }
  return `<path d='${d}' fill='none' stroke='${c}' stroke-width='${w}' stroke-linecap='round'/>`;
};

/** Pine with snow resting on each tier (same tiers as L.pine). */
const snowyPine = (x, y, h, dark, snow, w = h * 0.38) => {
  let t = "", c = "";
  for (let i = 0; i < 4; i++) {
    const ty = y - h + (h * 0.78 * i) / 4, by = ty + h * 0.34, hw = (w * (i + 1.4)) / 4.4;
    t += `M${f(x)} ${f(ty)}L${f(x + hw)} ${f(by)}H${f(x - hw)}Z`;
    c += `M${f(x)} ${f(ty)}L${f(x + hw * 0.6)} ${f(ty + (by - ty) * 0.6)}Q${f(x + hw * 0.25)} ${f(ty + (by - ty) * 0.36)} ${f(x)} ${f(ty + (by - ty) * 0.46)}Q${f(x - hw * 0.3)} ${f(ty + (by - ty) * 0.36)} ${f(x - hw * 0.55)} ${f(ty + (by - ty) * 0.55)}Z`;
  }
  t += `M${f(x - w * 0.06)} ${f(y - h * 0.12)}h${f(w * 0.12)}V${f(y)}h${f(-w * 0.12)}Z`;
  return `<path d='${t}' fill='${dark}'/><path d='${c}' fill='${snow}'/>`;
};

const P = ["#0f2a22", "#b3263a", "#ffb54a", "#fff6ea"];

module.exports = {
  key: "kar-feneri",
  palette: P,
  name: N("Kar Feneri", "Snow Lantern", "Schneelaterne", "Farol de nieve", "Lanterne des neiges", "Lanterna da neve", "Снежный фонарь"),
  pitch: "Karlı bir yamaç köyünde, çam kokusu ve sıcak fener ışığıyla geçen sakin bir kış gecesi.",
  pieces: [
    {
      category: "avatar_frame", rarity: "legendary", price: 920,
      name: N("Fenerli Çelenk", "Lantern Garland", "Laternengirlande", "Guirnalda del farol", "Guirlande à lanterne", "Guirlanda da lanterna", "Гирлянда с фонарём"),
      desc: N("Karlı çam dallarından bir çelenk, kırmızı kızılcıklar ve tepede sıcak ışıkla yanan bir fener.", "A snowy pine garland with red berries and a lantern glowing warm at the top.", "Eine verschneite Kiefergirlande mit roten Beeren und einer warm leuchtenden Laterne oben.", "Una guirnalda de pino nevado con bayas rojas y un farol de luz cálida en lo alto.", "Une guirlande de pin enneigée, des baies rouges et une lanterne à la lueur chaude au sommet.", "Uma guirlanda de pinheiro nevado com frutinhas vermelhas e uma lanterna de luz quente no topo.", "Заснеженная сосновая гирлянда с красными ягодами и тёплым фонарём наверху."),
      art: () => {
        const defs = metalGrad("m", ["#cfe8d6", "#2f6b4e", "#0f2a22", "#08180f", "#030a06"]) +
                    lgU("sn", [[0, "#ffffff"], [0.5, "#fff6ea"], [1, "#c3cfe4"]], 100, 0, 100, 40) +
          rgU("wl", [[0, "#ffb54a", 0.5], [0.5, "#ffb54a", 0.12], [1, "#ffb54a", 0]], 100, 22, 74) +
          rg("lg", [[0, "#ffd98a", 0.85], [0.45, "#ffb54a", 0.35], [1, "#ffb54a", 0]]) +
          rg("ln", [[0, "#fffbe8"], [0.35, "#ffe08a"], [0.75, "#ffb54a"], [1, "#c8701c"]], 0.5, 0.55, 0.7) +
          cabDefs("br", "#ff9a9a", "#d02c42", "#4a0a14", 2.3) +
          blur("b", 2.2);
        // pine sprigs lying along the ring (two layers), so the garland reads full and soft
        const sprig = (Lh, c, w) => {
          let d = `M0 0V${-Lh}`;
          for (let j = 1; j <= 6; j++) { const y = f((-Lh * j) / 7); const k = f(3.2 + (6 - j) * 0.25); d += `M0 ${y}l${-k} -2.6M0 ${y}l${k} -2.6`; }
          return `<path d='${d}' fill='none' stroke='${c}' stroke-width='${w}' stroke-linecap='round'/>`;
        };
        const rs = rnd(29);
        let back = "", front = "";
        for (let i = 0; i < 44; i++) {
          const a = i * (360 / 44);
          back += at(82 + rs() * 3, a, `<g transform='rotate(${f(-96 + rs() * 16)})'>${sprig(f(15 + rs() * 4), "#123a2c", 1.5)}</g>`);
          front += at(85 + rs() * 3, a + 4, `<g transform='rotate(${f(64 + rs() * 22)})'>${sprig(f(12 + rs() * 4), i % 3 ? "#2f7552" : "#4f9a6e", 1.15)}</g>`);
        }
        const needles = `<g>${back}</g><g>${front}</g>`;
        // a lumpy snow blanket on the upper half of the garland
        let outer = "", inner = "";
        for (let a = -82; a <= 82; a += 3) {
          const k = Math.cos((a * Math.PI) / 180) ** 1.3;
          const bump = 1.4 * Math.sin(a / 4.2) + 0.8 * Math.sin(a / 1.9);
          const [x, y] = pol(86.6 + k * 5.2 + bump * k, a);
          outer += (a === -82 ? "M" : "L") + `${x} ${y}`;
        }
        for (let a = 82; a >= -82; a -= 6) {
          const k = Math.cos((a * Math.PI) / 180) ** 1.5;
          const [x, y] = pol(85.6 - k * 2.4 + 0.6 * Math.sin(a / 3), a);
          inner += `L${x} ${y}`;
        }
        const snowCap = `<path d='${outer}${inner}Z' fill='url(#sn)' stroke='#9fb0cc' stroke-width='.5' stroke-opacity='.6'/><path d='${arc(89.6, -60, 60)}' fill='none' stroke='#fff' stroke-width='1.1' stroke-opacity='.85' stroke-linecap='round'/>`;
        // berry clusters
        const cluster = `<use href='#br' x='-2.4' y='0.6'/><use href='#br' x='2.4' y='0.8'/><use href='#br' x='0' y='-2.6'/>`;
        const berries = [42, 96, 140, 182, 224, 268, 316].map((a, i) => at(i % 2 ? 83 : 87, a, cluster, i % 3 ? 0.9 : 1.05, true)).join("");
        // the lantern at the top
        const lantern = `<g transform='translate(100 14.4) scale(1.2)'>` +
          `<circle r='15' fill='url(#lg)'>${breathe(2.6, 3, ".55")}</circle>` +
          `<path d='M-2 -11A2 2 0 0 1 2 -11' fill='none' stroke='#2a1a10' stroke-width='1.2'/>` +
          `<path d='M-7.6 -6.6L0 -10.8L7.6 -6.6Z' fill='#3a2416' stroke='#1a0e08' stroke-width='.6'/>` +
          `<path d='M-8.4 -6.3Q-4.4 -10.4 0 -11.4Q4.4 -10.4 8.4 -6.3Q6 -7.4 4.2 -7Q2.4 -8 0 -7.6Q-2.6 -8.2 -4.4 -7.1Q-6.2 -7.6 -8.4 -6.3Z' fill='#fff'/>` +
          `<rect x='-8' y='-6.6' width='16' height='2.4' rx='.7' fill='#5a3820' stroke='#1a0e08' stroke-width='.5'/>` +
          `<path d='M-7 -4.2H7L6.2 7.6H-6.2Z' fill='url(#ln)' stroke='#1a0e08' stroke-width='.8'/>` +
          `<path d='M-2.4 -4.2V7.6M2.4 -4.2V7.6' stroke='#5a3820' stroke-width='.8'/>` +
          `<path d='M0 -1.8C2 0.6 2.1 3 0 4.8C-2.1 3 -2 0.6 0 -1.8Z' fill='#fffbe8'>${pulse("opacity", "1;.7;1", 1.3, 3)}</path>` +
          `<path d='M-8 7.6H8L6.4 10.4H-6.4Z' fill='#5a3820' stroke='#1a0e08' stroke-width='.5'/>` +
          `<path d='M-5.6 -3.4L-5.1 6.4' stroke='#fff' stroke-opacity='.55' stroke-width='.9'/><path d='M-8 -6.6H8' stroke='#ffb54a' stroke-opacity='.5' stroke-width='.4'/></g>`;
        const flakes = [[22, 34, 4.6], [180, 30, 3.8], [190, 120, 3.4], [12, 132, 3.6], [160, 186, 3.2], [44, 182, 3]].map(([x, y, s], i) =>
          `<g transform='translate(${x} ${y})' opacity='.85'>${flake(s, "#fff6ea", 0.8)}${pulse("opacity", ".85;.25;.85", f(2.2 + i * 0.35), 3, f(i * 0.4))}</g>`).join("");
        const drift = `<g fill='#fff6ea'>${scatter(19, 10, (rr) => { const [x, y] = pol(93 + rr() * 5, rr() * 360); return `<circle cx='${x}' cy='${y}' r='${f(0.6 + rr() * 0.8)}' opacity='${f(0.5 + rr() * 0.5)}'/>`; })}<animateTransform attributeName='transform' type='translate' values='0 -3;0 3' dur='5s' repeatCount='3'/></g>`;
        return frameDoc(defs,
          `<g filter='url(#b)' opacity='.55'>${circ(85, "#0f2a22", 10)}</g>` +
          band(81.5, 7, "url(#m)", { lip: "#cfe8d6", specOpacity: 0.3 }) + needles + snowCap +
          `<path d='${annulus(74.5, 99)}' fill='url(#wl)'/>` + berries + flakes + drift + lantern);
      },
    },
    {
      category: "banner", rarity: "legendary", price: 760,
      name: N("Karlı Köy", "Snowy Village", "Verschneites Dorf", "Aldea nevada", "Village enneigé", "Vila nevada", "Заснеженная деревня"),
      desc: N("Yamaçta pencereleri sıcak yanan bir köy, fenerli patika, çam ormanı ve usulca yağan kar.", "A hillside village with warm windows, a lantern-lit path, pine woods and gently falling snow.", "Ein Dorf am Hang mit warm leuchtenden Fenstern, ein Laternenpfad, Kiefernwald und leise fallender Schnee.", "Una aldea en la ladera con ventanas cálidas, un sendero de faroles, pinares y nieve que cae suave.", "Un village à flanc de colline aux fenêtres chaudes, un sentier de lanternes, des pins et une neige douce.", "Uma vila na encosta com janelas acesas, uma trilha de lanternas, pinheiros e neve caindo de leve.", "Деревня на склоне с тёплыми окнами, тропа с фонарями, сосновый лес и тихий снег."),
      art: () => {
        const s = sky("s", [[0, "#070f1f"], [0.5, "#12264a"], [0.82, "#2b3c60"], [1, "#5a4560"]]);
        const moon = `<circle cx='180' cy='42' r='70' fill='url(#mg)'/><circle cx='180' cy='42' r='15' fill='#fff4dc'/><circle cx='176' cy='38' r='3' fill='#e8dcc0' opacity='.6'/><circle cx='185' cy='47' r='2.2' fill='#e8dcc0' opacity='.5'/>`;
        const mts = `<path d='${ridge(21, 104, 26, 0.55, 200, 64, [[430, 34, 140], [120, 16, 110]])}' fill='url(#mt)'/>` +
          `<path d='${ridge(23, 118, 16, 0.5, 200, 64)}' fill='#33486a' opacity='.8'/>`;
        const farPines = `<path d='${pineRow(31, 132, 12, 24, 0, 600, 11)}' fill='#1a3442'/>`;
        const hill = `<path d='M0 200V156C110 150 210 140 310 130S480 102 600 104V200Z' fill='url(#sn)'/>`;
        const rp = rnd(41);
        let midPines = "";
        for (let x = -4; x < 250; x += 13 + rp() * 9) midPines += snowyPine(f(x), f(150 + rp() * 6 - x * 0.02), f(24 + rp() * 18), "#0f2a22", "#8e9cc0");
        midPines += `<path d='${pineRow(43, 108, 16, 30, 560, 610, 12)}' fill='#122f27'/>`;
        // houses: [x, ground, width, wall height]
        const H = [[318, 132, 28, 16], [356, 126, 34, 20], [400, 120, 26, 16], [436, 115, 38, 22], [486, 110, 28, 18], [524, 107, 34, 20], [566, 106, 26, 16]];
        const rr = rnd(57);
        const houses = H.map(([x, g, w, h], i) => {
          const top = g - h, peak = top - w * 0.5;
          const walls = `<rect x='${x}' y='${top}' width='${w}' height='${h + 4}' fill='${i % 2 ? "#3a2a2e" : "#33242a"}'/><path d='M${x + w * 0.5} ${top}V${g + 4}' stroke='#2a1c20' stroke-width='${w * 0.5}' opacity='.35'/>`;
          const chimney = `<rect x='${x + w * 0.68}' y='${peak + 4}' width='4' height='9' fill='#2a1c20'/><rect x='${x + w * 0.68 - 0.6}' y='${peak + 2.6}' width='5.2' height='2' rx='1' fill='#fff6ea'/>`;
          const roof = `<path d='M${x - 4} ${top + 1}L${x + w * 0.5} ${peak}L${x + w + 4} ${top + 1}Z' fill='#1b1420'/><path d='M${x - 5} ${top + 1.5}L${x + w * 0.5} ${peak - 1.6}L${x + w + 5} ${top + 1.5}L${x + w + 2} ${top + 3}Q${x + w * 0.75} ${top - 1} ${x + w * 0.5} ${peak + 3.4}Q${x + w * 0.25} ${top - 1} ${x - 2} ${top + 3}Z' fill='#f4f1f6'/>`;
          const nw = w > 30 ? 2 : 1;
          let win = "";
          for (let k = 0; k < nw; k++) {
            const wx = x + (nw === 1 ? w * 0.5 - 3.5 : w * (0.3 + k * 0.4) - 3.5), wy = top + h * 0.3;
            win += `<circle cx='${f(wx + 3.5)}' cy='${f(wy + 3.5)}' r='13' fill='url(#wg)'>${rr() > 0.5 ? breathe(f(2.4 + rr() * 2), 3, ".6") : ""}</circle><rect x='${f(wx)}' y='${f(wy)}' width='7' height='7' rx='.6' fill='#ffcf6a'/><path d='M${f(wx + 3.5)} ${f(wy)}v7M${f(wx)} ${f(wy + 3.5)}h7' stroke='#7a3a14' stroke-width='.8'/>`;
          }
          const smoke = i % 2 ? "" : `<path d='M${x + w * 0.68 + 2} ${peak}c-4 -6 4 -10 0 -16s4 -10 0 -16' fill='none' stroke='#cdd8ea' stroke-width='2.4' stroke-linecap='round' opacity='.25'><animate attributeName='opacity' values='.25;.08;.25' dur='${f(5 + i)}s' repeatCount='2'/><animateTransform attributeName='transform' type='translate' values='0 0;3 -4;0 0' dur='${f(6 + i)}s' repeatCount='2'/></path>`;
          return smoke + chimney + walls + roof + win;
        }).join("");
        const frontSnow = `<path d='M150 200C220 184 250 152 290 142C350 136 410 128 460 122S560 112 600 113V200Z' fill='url(#sn2)'/><path d='M250 152C266 146 278 144 290 142C350 136 410 128 460 122S560 112 600 113' fill='none' stroke='#fff' stroke-opacity='.5' stroke-width='1.2'/>`;
        // the lantern path
        const path = `<path d='M150 210C220 190 238 176 274 166S328 150 330 140' fill='none' stroke='#5c6482' stroke-opacity='.55' stroke-width='16' stroke-linecap='round'/><path d='M150 210C220 190 238 176 274 166S328 150 330 140' fill='none' stroke='#f0dcc0' stroke-opacity='.55' stroke-width='5' stroke-linecap='round'/>`;
        const lamp = (x, y, s, i) => `<g transform='translate(${x} ${y}) scale(${s})'><ellipse cx='0' cy='1' rx='24' ry='6' fill='url(#pool)'/><path d='M0 0V-26' stroke='#1b1420' stroke-width='2'/><path d='M0 -26H5V-23' fill='none' stroke='#1b1420' stroke-width='1.4'/><circle cx='5' cy='-18' r='16' fill='url(#lg)'>${breathe(f(2.2 + i * 0.4), 3, ".5")}</circle><path d='M2.4 -23H7.6L8.2 -14H1.8Z' fill='#ffd27a' stroke='#1b1420' stroke-width='.8'/><path d='M1.6 -23.6Q5 -26.8 8.4 -23.6Z' fill='#fff'/><path d='M1.8 -14H8.2' stroke='#1b1420' stroke-width='1.2'/></g>`;
        const lamps = [[214, 194, 1.15], [260, 172, 0.95], [298, 158, 0.8], [326, 145, 0.66]].map(([x, y, s], i) => lamp(x, y, s, i)).join("");
        const frontPines = snowyPine(588, 208, 124, "#081a14", "url(#ps)") + snowyPine(552, 210, 88, "#0a1f18", "url(#ps)") + snowyPine(470, 212, 56, "#0a1f18", "url(#ps)");
        const drifts = scatter(77, 9, (r) => { const x = r() * 560, y = 160 + r() * 30; return `<path d='M${f(x)} ${f(y)}q${f(30 + r() * 30)} -6 ${f(70 + r() * 50)} 0' fill='none' stroke='#dfe6f5' stroke-opacity='${f(0.12 + r() * 0.15)}' stroke-width='1.2'/>`; });
        const bank = `<path d='${hills(186, [[5, 240, 0.4], [2.4, 90, 1.2]])}' fill='url(#bk)'/>`;
        const haze = `<ellipse cx='450' cy='112' rx='180' ry='42' fill='#ffb54a' opacity='.22' filter='url(#b)'/>`;
        const spill = H.map(([x, g, w]) => `<ellipse cx='${x + w * 0.5}' cy='${g + 6}' rx='${w}' ry='5' fill='url(#wp)'/>`).join("");
        const snowA = `<g fill='#fff6ea'>${scatter(61, 70, (r) => `<circle cx='${f(r() * 620 - 10)}' cy='${f(r() * 220 - 20)}' r='${f(0.6 + r() * 1.1)}' opacity='${f(0.45 + r() * 0.5)}'/>`)}<animateTransform attributeName='transform' type='translate' values='0 -12;-10 12' dur='8s' repeatCount='3'/></g>`;
        const snowB = `<g fill='#ffffff'>${scatter(67, 22, (r) => `<circle cx='${f(r() * 620)}' cy='${f(r() * 220 - 20)}' r='${f(1.6 + r() * 1.2)}' opacity='${f(0.55 + r() * 0.4)}'/>`)}<animateTransform attributeName='transform' type='translate' values='0 -18;-14 18' dur='6s' repeatCount='3'/></g>`;
        const body = s.b + stars(11, 70, [0, 0, 600, 100], ["#fff6ea", "#ffe2b0"], 1, 3, "#fff6ea") + twinkles(12, 5, [240, 6, 340, 70], "#fff6ea", 3, 3) + moon + mts + farPines + haze +
          hill + midPines + houses + frontSnow + spill + path + lamps + drifts + bank + frontPines + snowA + snowB;
        return bannerDoc(s.d + glow("mg", "#fff0cc", 0.42) + lg("mt", [[0, "#a9b6d4"], [0.4, "#55658c"], [1, "#1e2c4c"]]) +
          lg("sn", [[0, "#8592b6"], [1, "#2a3553"]]) + lg("sn2", [[0, "#b3bbd4"], [0.4, "#6a7698"], [1, "#2a3452"]]) + lg("bk", [[0, "#7a87a8"], [1, "#1d2540"]]) + lg("ps", ["#e4eaf6", "#7f8db0"]) +
          glow("wg", "#ffb54a", 0.55) + glow("lg", "#ffc46a", 0.75) + rg("pool", [[0, "#ffd27a", 0.75], [1, "#ffb54a", 0]]) + rg("wp", [[0, "#ffb54a", 0.45], [1, "#ffb54a", 0]]) + blur("b", 16), body, 0.4);
      },
    },
    {
      category: "profile_badge", rarity: "epic", price: 290,
      name: N("Sıcak Fener", "Warm Lantern", "Warme Laterne", "Farol cálido", "Lanterne chaude", "Lanterna quente", "Тёплый фонарь"),
      desc: N("Çam yeşili kalkanda, tepesi karlı ve sıcak ışıkla yanan bir fener.", "A snow-capped lantern glowing warm on a pine green shield.", "Eine verschneite, warm leuchtende Laterne auf kieferngrünem Schild.", "Un farol nevado de luz cálida sobre un escudo verde pino.", "Une lanterne enneigée à la lueur chaude sur un écu vert sapin.", "Uma lanterna nevada de luz quente em um escudo verde-pinheiro.", "Заснеженный тёплый фонарь на сосново-зелёном щите."),
      art: () => badgeArt("shield", ["#6fb08a", "#1d4c38", "#0f2a22"], null, "#fff", {
        ring: "#ffb54a",
        defs: rg("gl", [[0, "#ffe08a", 0.9], [1, "#ffb54a", 0]]),
        glyphSvg: `<circle cx='12' cy='13.4' r='6.4' fill='url(#gl)'/><path d='M10.4 5.2A1.6 1.6 0 0 1 13.6 5.2' fill='none' stroke='#fff6ea' stroke-width='1.1'/><path d='M8.2 8.2L12 5.6L15.8 8.2Z' fill='#3a2416'/><path d='M7.6 8.4Q9.8 5.4 12 4.9Q14.2 5.4 16.4 8.4Q14 7.4 12 7.4Q10 7.4 7.6 8.4Z' fill='#fff'/><path d='M8.6 8.6H15.4L14.8 16.4H9.2Z' fill='#ffcf6a' stroke='#3a1a08' stroke-width='.8'/><path d='M12 10.2C13.3 11.8 13.3 13.6 12 15C10.7 13.6 10.7 11.8 12 10.2Z' fill='#fffbe8'/><path d='M8.4 16.4H15.6L14.6 18.6H9.4Z' fill='#b3263a' stroke='#3a1a08' stroke-width='.6'/>`,
      }),
    },
  ],
  extras: {
    chat_bubble: { name: "Kar Feneri Balonu", desc: "Koyu çam yeşili camda kehribar kenarlı, sıcak beyaz yazılı bir balon.", gradient: ["#1f4a3a", "#0f2a22"], ink: "#fff6ea", edge: "rgba(255,181,74,.38)" },
    profile_color: { name: "Çam ve Kızılcık", desc: "Çam yeşilinden kızılcık kırmızısına inen sıcak bir kış rengi.", stops: ["#173d31", "#7a1c2c"], angle: 160, accent: "#ffb54a" },
    profile_aura: { name: "Fener Hâlesi", desc: "Profilin çevresinde nefes alır gibi yanıp sönen sıcak kehribar bir ışık ve süzülen kar taneleri." },
    avatar_effect: { name: "Kar Serpintisi", desc: "Avatarın çevresinde usulca dönen kar taneleri ve arada parlayan küçük fener kıvılcımları." },
    voice_tile: { name: "Kış Penceresi", desc: "Konuşurken kenarları buğulu bir pencere gibi kehribar ışıkla ısınan, dışında kar yağan bir kutu." },
    join_sound: { name: "Karda Adım", desc: "Taze karda iki yumuşak adım ve sobada çıtırdayan odunun sıcak sesi." },
  },
};
