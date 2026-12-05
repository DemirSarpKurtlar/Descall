"use strict";
// Candidate set: Derin Işıltı / Abyss Glow. Deep-sea bioluminescence: near-black abyss teal,
// glowing cyan and electric magenta jellyfish, tiny plankton sparks.
const L = require("../../../../frontend/backend/catalog/shop2/c1-lib");
const { N } = require("../../../../frontend/backend/catalog/shop2/c1-frames");
const { badge: badgeArt } = require("../../../../frontend/backend/catalog/shop2/c1-badges");
const { f, rnd, lg, rg, lgU, rgU, blur, metalGrad, pol, circ, band, at, sparkle, pulse, ridge, scatter, frameDoc, bannerDoc } = L;

const sky = (id, stops) => ({ d: lg(id, stops, 0, 0, 0, 1), b: `<rect width='600' height='200' fill='url(#${id})'/>` });
const glow = (id, color, a = 0.7) => rg(id, [[0, color, a], [1, color, 0]]);
const breathe = (dur = 3, n = 3, lo = ".45") => pulse("opacity", `1;${lo};1`, dur, n);

/**
 * Jellyfish bell drawn around 0,0 (rim at y = 0, dome up). W = half width, H = dome height.
 * fill / glow are gradient ids, c = rim colour. Returns the bell only (tentacles drawn apart).
 */
const bell = (W, H, fill, c, ink = "#02100f") => {
  const sc = [];
  const n = 5;
  for (let i = 0; i < n; i++) {
    const x0 = W - (2 * W * i) / n, x1 = W - (2 * W * (i + 1)) / n;
    sc.push(`Q${f((x0 + x1) / 2)} ${f(H * 0.16)} ${f(x1)} 0`);
  }
  const dome = `M${-W} 0C${-W} ${f(-H * 1.32)} ${W} ${f(-H * 1.32)} ${W} 0`;
  return `<path d='${dome}${sc.join("")}Z' fill='url(#${fill})' stroke='${ink}' stroke-width='${f(Math.max(0.5, W * 0.05))}' stroke-opacity='.55'/>` +
    `<path d='${dome}' fill='none' stroke='${c}' stroke-width='${f(Math.max(0.6, W * 0.07))}' stroke-opacity='.9'/>` +
    // inner organ loops (four-leaf gonads)
    [-0.42, -0.14, 0.14, 0.42].map((k) => `<ellipse cx='${f(W * k)}' cy='${f(-H * 0.34)}' rx='${f(W * 0.13)}' ry='${f(H * 0.22)}' fill='none' stroke='${c}' stroke-width='${f(Math.max(0.4, W * 0.045))}' stroke-opacity='.75'/>`).join("") +
    `<path d='M${f(-W * 0.62)} ${f(-H * 0.62)}Q${f(-W * 0.3)} ${f(-H * 0.98)} ${f(W * 0.1)} ${f(-H * 0.96)}' fill='none' stroke='#fff' stroke-width='${f(Math.max(0.6, W * 0.09))}' stroke-linecap='round' stroke-opacity='.7'/>` +
    `<path d='M${-W} 0H${W}' stroke='${c}' stroke-width='${f(Math.max(0.5, W * 0.05))}' stroke-opacity='.9' stroke-dasharray='${f(W * 0.12)} ${f(W * 0.08)}'/>`;
};

/** Wavy hanging tentacles under a bell (banner scale): k strands, length len, colour c. */
const strands = (seed, W, len, c, k = 5, w = 1) => {
  const r = rnd(seed);
  let s = "";
  for (let i = 0; i < k; i++) {
    const x0 = -W * 0.8 + (1.6 * W * i) / (k - 1);
    const L_ = len * (0.7 + r() * 0.4), amp = 2 + r() * 3, ph = r() * 6;
    let d = `M${f(x0)} 1`;
    for (let t = 1; t <= 12; t++) { const y = (L_ * t) / 12; d += `L${f(x0 + amp * Math.sin(t * 0.9 + ph) * (t / 12 + 0.3))} ${f(y)}`; }
    s += `<path d='${d}' fill='none' stroke='${c}' stroke-width='${f(w * (0.6 + r() * 0.6))}' stroke-linecap='round' stroke-opacity='${f(0.45 + r() * 0.35)}'/>`;
  }
  // two ribbon oral arms in the middle
  for (const sgn of [-1, 1]) {
    let d = `M${f(sgn * W * 0.12)} 1`;
    for (let t = 1; t <= 10; t++) { const y = (len * 0.62 * t) / 10; d += `L${f(sgn * W * 0.12 + sgn * 3 * Math.sin(t * 1.1))} ${f(y)}`; }
    s += `<path d='${d}' fill='none' stroke='#fff' stroke-width='${f(w * 2.2)}' stroke-linecap='round' stroke-opacity='.18'/><path d='${d}' fill='none' stroke='${c}' stroke-width='${f(w * 1.2)}' stroke-linecap='round' stroke-opacity='.8'/>`;
  }
  return s;
};

const K = "derin-isilti";

module.exports = {
  key: K,
  palette: ["#02100f", "#0e4f5a", "#2ff5e6", "#ff3fd8"],
  name: N("Derin Işıltı", "Abyss Glow", "Tiefseeleuchten", "Brillo abisal", "Lueur abyssale", "Brilho abissal", "Свечение бездны"),
  pitch: "Güneşin hiç ulaşmadığı derinlikte kendi ışığıyla yanan denizanaları ve plankton kıvılcımları.",
  pieces: [
    {
      category: "avatar_frame", rarity: "mythic", price: 960,
      name: N("Denizanası Halkası", "Jellyfish Ring", "Quallenring", "Anillo de medusa", "Anneau de méduse", "Anel de água-viva", "Кольцо медузы"),
      desc: N("Karanlık sudan bir halka; tepede parlayan bir denizanası, dokunaçları halka boyunca süzülür, çevrede plankton kıvılcımları.", "A ring of dark water with a glowing jellyfish on top whose tentacles trail along it, plankton sparks all around.", "Ein Ring aus dunklem Wasser mit einer leuchtenden Qualle oben, deren Tentakel ihn entlanggleiten, ringsum Planktonfunken.", "Un aro de agua oscura con una medusa luminosa arriba cuyos tentáculos lo recorren, rodeado de chispas de plancton.", "Un anneau d'eau sombre coiffé d'une méduse lumineuse dont les tentacules le longent, entouré d'étincelles de plancton.", "Um aro de água escura com uma água-viva brilhante no topo cujos tentáculos o percorrem, cercado de faíscas de plâncton.", "Кольцо тёмной воды со светящейся медузой наверху, её щупальца тянутся вдоль кольца, вокруг искры планктона."),
      art: () => {
        const defs = metalGrad("m", ["#c8fff9", "#3fc8c0", "#0e4f5a", "#06262c", "#02100f"]) +
          rgU("wat", [[0.73, "#02100f", 0], [0.76, "#02100f", 0.95], [0.82, "#0a4049", 0.97], [0.9, "#062c33", 0.95], [0.96, "#02100f", 0.8], [1, "#02100f", 0]], 100, 100, 100) +
          rgU("bf", [[0, "#ffffff"], [0.22, "#ffc4f4"], [0.6, "#ff3fd8", 0.95], [1, "#8a0f9a", 0.9]], 0, -4, 22, -3, -12) +
          rgU("hal", [[0, "#ff3fd8", 0.8], [0.45, "#ff3fd8", 0.28], [1, "#ff3fd8", 0]], 100, 12, 34) +
          rg("pk", [[0, "#2ff5e6", 0.9], [1, "#2ff5e6", 0]]) +
          rg("pm", [[0, "#ff3fd8", 0.9], [1, "#ff3fd8", 0]]) +
          blur("b", 2) + blur("b2", 1);
        // caustic light wobbling inside the water ring
        const caus = (r0, amp, k, ph, c, o) => { let d = ""; for (let a = 0; a <= 360; a += 4) { const [x, y] = pol(r0 + amp * Math.sin(((a * k) * Math.PI) / 180 + ph), a); d += (a ? "L" : "M") + `${x} ${y}`; } return `<path d='${d}Z' fill='none' stroke='${c}' stroke-width='.7' stroke-opacity='${o}'/>`; };
        // tentacles trailing along the ring from the bell, fading as they go
        const tent = (a0, a1, r0, r1, amp, wl, ph, c, w) => {
          const n = 12; let s = "";
          for (let i = 0; i < n; i++) {
            let d = "";
            for (let j = 0; j <= 3; j++) {
              const t = (i + j / 3) / n, a = a0 + (a1 - a0) * t;
              const [x, y] = pol(r0 + (r1 - r0) * t + amp * Math.sin(t * wl + ph) * (0.4 + t), a);
              d += (j ? "L" : "M") + `${x} ${y}`;
            }
            s += `<path d='${d}' fill='none' stroke='${c}' stroke-width='${f(w * (1 - (i / n) * 0.65))}' stroke-linecap='round' stroke-opacity='${f(1 - (i / n) * 0.85)}'/>`;
          }
          return s;
        };
        const tL = tent(-11, -128, 84, 89, 2.2, 26, 0, "#ff3fd8", 2.4) + tent(-8, -96, 86, 92, 1.8, 22, 2, "#2ff5e6", 1.5) + tent(-5, -66, 85, 90, 1.4, 18, 4, "#ffd0f6", 1);
        const tR = tent(11, 132, 84, 89.5, 2.2, 26, 1, "#ff3fd8", 2.4) + tent(8, 100, 86, 92.5, 1.8, 22, 3, "#2ff5e6", 1.5) + tent(5, 70, 85, 90, 1.4, 18, 5, "#ffd0f6", 1);
        const sway = (dir) => `<animateTransform attributeName='transform' type='rotate' values='0 100 100;${dir * 4} 100 100;0 100 100' dur='4.2s' repeatCount='3'/>`;
        // the signature jellyfish sitting on top of the ring
        const frill = [-12, -6, 0, 6, 12].map((x, i) => `<path d='M${100 + x} 22.5q${x < 0 ? -3 : x > 0 ? 3 : 2} 1.6 ${x < 0 ? -1.6 : x > 0 ? 1.6 : 0} 4.4' fill='none' stroke='${i % 2 ? "#2ff5e6" : "#ff8ae8"}' stroke-width='1.1' stroke-linecap='round' stroke-opacity='.85'/>`).join("");
        const jelly = `<circle cx='100' cy='14' r='34' fill='url(#hal)'>${breathe(2.4, 3, ".4")}</circle>` +
          `<g filter='url(#b2)' opacity='.8'>${frill}</g>${frill}` +
          `<g transform='translate(100 22)'><g>${bell(18, 18, "bf", "#ffd0f6", "#3a0640")}<animateTransform attributeName='transform' type='scale' values='1 1;1.1 .84;1 1' dur='2.4s' repeatCount='3'/></g></g>` +
          `<circle cx='100' cy='12' r='2.4' fill='#fff' opacity='.9'>${breathe(2.4, 3, ".5")}</circle>`;
        // plankton sparks in the water ring
        const r = rnd(73);
        let dots = "";
        for (let i = 0; i < 46; i++) { const [x, y] = pol(77 + r() * 20, r() * 360); const m = r() > 0.72; dots += `<circle cx='${x}' cy='${y}' r='${f(0.3 + r() * 0.8)}' fill='${m ? "#ff8ae8" : r() > 0.4 ? "#7ffaf0" : "#ffffff"}' opacity='${f(0.45 + r() * 0.55)}'/>`; }
        const glows = scatter(9, 7, (rr, i) => { const a = 150 + rr() * 60 + (i % 2 ? 0 : 0) + (i > 3 ? rr() * 120 - 60 : 0); const [x, y] = pol(88 + rr() * 8, i < 4 ? a : (a + 140) % 360); const id = i % 3 ? "pk" : "pm"; return `<circle cx='${x}' cy='${y}' r='3.6' fill='url(#${id})'>${pulse("opacity", "1;.15;1", f(1.6 + rr() * 1.4), 3, f(rr() * 2))}</circle><circle cx='${x}' cy='${y}' r='.8' fill='#fff'/>`; });
        const rise = scatter(4, 6, (rr) => { const [x, y] = pol(86 + rr() * 9, 130 + rr() * 100); return `<circle cx='${x}' cy='${y}' r='${f(0.6 + rr() * 0.6)}' fill='#c8fff9' opacity='.8'><animate attributeName='cy' values='${y};${f(y - 12)}' dur='${f(3 + rr() * 2)}s' repeatCount='3'/><animate attributeName='opacity' values='.8;0' dur='${f(3 + rr() * 2)}s' repeatCount='3'/></circle>`; });
        const tw = [[28, 64], [174, 70], [158, 176], [40, 160]].map(([x, y], i) => `<path d='${sparkle(2.8)}' transform='translate(${x} ${y})' fill='${i % 2 ? "#ffd0f6" : "#c8fff9"}'>${pulse("opacity", "1;.15;1", 2 + i * 0.3, 3, i * 0.5)}</path>`).join("");
        return frameDoc(defs,
          `<circle cx='100' cy='100' r='99' fill='url(#wat)'/>` +
          `<g>${caus(89, 1.6, 7, 0, "#2ff5e6", 0.35)}${caus(93, 1.2, 9, 2, "#2ff5e6", 0.22)}<animateTransform attributeName='transform' type='rotate' values='0 100 100;18 100 100' dur='20s' repeatCount='1' fill='freeze'/></g>` +
          band(79.5, 5, "url(#m)", { lip: "#c8fff9", specOpacity: 0.45 }) +
          circ(79.5, "#2ff5e6", 0.8, " stroke-dasharray='1 4' stroke-opacity='.7'") +
          circ(75.6, "#2ff5e6", 0.9, " stroke-opacity='.5'") +
          `<g>${dots}<animateTransform attributeName='transform' type='rotate' values='0 100 100;-24 100 100' dur='22s' repeatCount='1' fill='freeze'/></g>` +
          `<g filter='url(#b)' opacity='.8'><g>${tL}${tR}</g></g>` +
          `<g>${tL}${sway(-1)}</g><g>${tR}${sway(1)}</g>` +
          glows + rise + jelly + tw);
      },
    },
    {
      category: "banner", rarity: "legendary", price: 780,
      name: N("Işıltılı Uçurum", "Glowing Abyss", "Leuchtender Abgrund", "Abismo luminoso", "Abysse lumineux", "Abismo luminoso", "Светящаяся бездна"),
      desc: N("Çok yukarıdan sönerek inen ışık huzmeleri, farklı derinliklerde süzülen denizanaları ve kaya siluetleri.", "Light rays fading from far above, jellyfish drifting at different depths and the silhouettes of rocks.", "Lichtstrahlen, die von weit oben verblassen, Quallen in verschiedenen Tiefen und die Umrisse von Felsen.", "Rayos de luz que se apagan desde muy arriba, medusas a distintas profundidades y siluetas de rocas.", "Des rayons de lumière qui s'éteignent depuis très haut, des méduses à différentes profondeurs et des silhouettes de rochers.", "Raios de luz que se apagam lá do alto, águas-vivas em várias profundidades e silhuetas de rochas.", "Лучи света, гаснущие далеко вверху, медузы на разной глубине и силуэты скал."),
      art: () => {
        const s = sky("s", [[0, "#0f5a66"], [0.32, "#063038"], [0.7, "#03161b"], [1, "#010809"]]);
        const rays = `<g filter='url(#bR)'><g>${[[250, 40, 120], [330, 26, 90], [410, 50, 160], [500, 30, 110], [560, 22, 80]].map(([x, w, sk]) => `<path d='M${x - w / 2} -10H${x + w / 2}L${x + w / 2 + sk * 0.35} 200H${x - w / 2 + sk * 0.2}Z' fill='url(#ray)'/>`).join("")}<animate attributeName='opacity' values='1;.55;1' dur='6s' repeatCount='3'/><animateTransform attributeName='transform' type='translate' values='0 0;10 0;0 0' dur='9s' repeatCount='2'/></g></g>`;
        // one jellyfish at banner scale (x, y = rim centre)
        const jf = (x, y, sc, fill, halo, c, seed, dur, rise, depth = 1) => `<g transform='translate(${x} ${y}) scale(${sc})' opacity='${depth}'><g><circle cx='0' cy='-6' r='34' fill='url(#${halo})'>${breathe(dur * 0.5, 3, ".45")}</circle>${strands(seed, 16, 46, c, 6, 1.1)}<g>${bell(16, 15, fill, c)}<animateTransform attributeName='transform' type='scale' values='1 1;1.09 .86;1 1' dur='${f(dur * 0.5)}s' repeatCount='3'/></g><circle cx='0' cy='-8' r='2' fill='#fff' opacity='.85'/><animateTransform attributeName='transform' type='translate' values='0 0;0 ${-rise};0 0' dur='${dur}s' repeatCount='3'/></g></g>`;
        const far = `<g filter='url(#b3)' opacity='.55'>${jf(160, 54, 0.45, "jc", "hc", "#7ffaf0", 11, 7, 4)}${jf(268, 118, 0.35, "jm", "hm", "#ffb3f0", 12, 8, 3)}${jf(560, 40, 0.4, "jc", "hc", "#7ffaf0", 13, 7.5, 3)}</g>`;
        const mid = `<g filter='url(#b1)'>${jf(330, 66, 0.72, "jc", "hc", "#7ffaf0", 21, 6, 6, 0.9)}${jf(545, 112, 0.66, "jm", "hm", "#ffb3f0", 22, 6.5, 6, 0.9)}</g>`;
        const near = jf(448, 70, 1.4, "jm", "hm", "#ffa6ee", 31, 5.2, 8);
        const rockFar = `<g filter='url(#b3)' opacity='.8'><path d='${ridge(5, 150, 30, 0.6, 200, 64, [[200, 26, 90], [470, 40, 80]])}' fill='#073840'/></g>`;
        const rockBack = `<path d='${ridge(8, 170, 20, 0.55, 200, 64, [[380, 22, 70], [520, 30, 60]])}' fill='#042a30'/>`;
        // a tall rock pillar with an overhang on the right, rim-lit from above
        const pillar = "M600 200V70C592 72 586 80 580 82C572 84 566 96 568 108C562 116 556 120 556 132C548 140 546 154 536 166C526 174 516 188 506 200Z";
        const ledge = "M470 200C476 186 488 176 500 178C508 168 524 166 530 176C538 174 546 184 548 200Z";
        const mound = "M250 200C262 178 276 168 288 172C296 160 312 162 318 174C330 170 342 184 348 200Z";
        const rockFront = `<path d='${pillar}' fill='url(#rk)'/><path d='M600 70C592 72 586 80 580 82C572 84 566 96 568 108C562 116 556 120 556 132' fill='none' stroke='#7ffaf0' stroke-opacity='.4' stroke-width='1.4'/>` +
          `<path d='M584 104l8 -3M572 140l10 2M560 168l12 -2' stroke='#06262c' stroke-width='1.4'/>` +
          `<path d='${ridge(14, 188, 8, 0.5, 200, 64, [[300, 14, 60], [420, 8, 50]])}' fill='#020b0d'/>` +
          `<path d='${ledge}' fill='url(#rk)'/><path d='M470 200C476 186 488 176 500 178C508 168 524 166 530 176' fill='none' stroke='#7ffaf0' stroke-opacity='.25' stroke-width='1.1'/>` +
          `<path d='${mound}' fill='url(#rk)'/><path d='M250 200C262 178 276 168 288 172C296 160 312 162 318 174' fill='none' stroke='#7ffaf0' stroke-opacity='.25' stroke-width='1.1'/>`;
        // glowing anemones / sea pens on the rocks
        const pens = [[292, 168, "#2ff5e6"], [306, 164, "#ff3fd8"], [568, 104, "#2ff5e6"], [560, 128, "#ff3fd8"], [500, 178, "#ff3fd8"], [516, 172, "#2ff5e6"], [546, 156, "#2ff5e6"]].map(([x, y, c], i) => `<path d='M${x} ${y}q${i % 2 ? 3 : -3} -8 0 -14' fill='none' stroke='${c}' stroke-width='1.4' stroke-linecap='round' stroke-opacity='.85'/><circle cx='${x}' cy='${y - 14}' r='5' fill='url(#${c === "#2ff5e6" ? "pc" : "pp"})'>${pulse("opacity", "1;.3;1", f(2 + i * 0.3), 3, f(i * 0.4))}</circle><circle cx='${x}' cy='${y - 14}' r='1.1' fill='#fff'/>`).join("");
        const plank = scatter(19, 110, (r) => `<circle cx='${f(r() * 600)}' cy='${f(r() * 200)}' r='${f(0.3 + r() * 0.9)}' fill='${r() > 0.75 ? "#ff8ae8" : r() > 0.3 ? "#7ffaf0" : "#fff"}' opacity='${f(0.2 + r() * 0.6)}'/>`);
        const drift = scatter(23, 22, (r) => { const x = 220 + r() * 380, y = 60 + r() * 140, d = f(4 + r() * 3); return `<circle cx='${f(x)}' cy='${f(y)}' r='${f(0.7 + r() * 0.9)}' fill='${r() > 0.6 ? "#ff8ae8" : "#c8fff9"}'><animate attributeName='cy' values='${f(y)};${f(y - 30)}' dur='${d}s' repeatCount='3'/><animate attributeName='opacity' values='0;1;0' dur='${d}s' repeatCount='3'/></circle>`; });
        const sparks = [[396, 30], [508, 76], [372, 140], [590, 62]].map(([x, y], i) => `<path d='${sparkle(3)}' transform='translate(${x} ${y})' fill='${i % 2 ? "#ffd0f6" : "#c8fff9"}'>${pulse("opacity", "1;.15;1", 2.2 + i * 0.3, 3, i * 0.5)}</path>`).join("");
        const surf = `<g opacity='.5'>${[6, 14].map((y, i) => `<path d='${L.waveLine(y, 2.4, 70 + i * 30, i * 2, 0, 600)}' fill='none' stroke='#c8fff9' stroke-opacity='${0.28 - i * 0.1}' stroke-width='1.2'/>`).join("")}<animateTransform attributeName='transform' type='translate' values='0 0;-14 0;0 0' dur='8s' repeatCount='3'/></g>`;
        const body = s.b + `<ellipse cx='400' cy='0' rx='260' ry='70' fill='url(#top)'/>` + surf + rays + plank + rockFar + far + rockBack + mid + `<circle cx='448' cy='70' r='120' fill='url(#bg)'/>` + near + rockFront + pens + drift + sparks + `<rect y='150' width='600' height='50' fill='url(#floor)'/>`;
        return bannerDoc(s.d +
          lg("ray", [[0, "#c8fff9", 0.38], [0.45, "#7ffaf0", 0.12], [1, "#7ffaf0", 0]]) +
          rg("top", [[0, "#7ffaf0", 0.45], [1, "#7ffaf0", 0]]) +
          rg("bg", [[0, "#ff3fd8", 0.18], [1, "#ff3fd8", 0]]) +
          rg("jm", [[0, "#ffe6fb"], [0.4, "#ff8ae8", 0.95], [0.8, "#ff3fd8", 0.7], [1, "#6a0f78", 0.6]], 0.5, 0.75, 0.8) +
          rg("jc", [[0, "#e6fffc"], [0.4, "#7ffaf0", 0.95], [0.8, "#2ff5e6", 0.65], [1, "#0e4f5a", 0.6]], 0.5, 0.75, 0.8) +
          glow("hm", "#ff3fd8", 0.5) + glow("hc", "#2ff5e6", 0.45) + glow("pc", "#2ff5e6", 0.9) + glow("pp", "#ff3fd8", 0.9) +
          lg("floor", [[0, "#010809", 0], [1, "#010809", 0.7]]) + lg("rk", ["#05262c", "#010607"], 0, 0, 0.4, 1) +
          blur("bR", 6) + blur("b3", 2.2) + blur("b1", 0.6), body, 0.45);
      },
    },
    {
      category: "profile_badge", rarity: "epic", price: 300,
      name: N("Denizanası", "Jellyfish", "Qualle", "Medusa", "Méduse", "Água-viva", "Медуза"),
      desc: N("Derin deniz damlasında parlayan pembe bir denizanası.", "A glowing pink jellyfish on a deep-sea drop.", "Eine leuchtende rosa Qualle auf einem Tiefseetropfen.", "Una medusa rosa luminosa sobre una gota de mar profundo.", "Une méduse rose lumineuse sur une goutte des abysses.", "Uma água-viva rosa brilhante em uma gota do mar profundo.", "Светящаяся розовая медуза на капле глубокого моря."),
      art: () => badgeArt("drop", ["#7ffaf0", "#0e4f5a", "#02100f"], null, "#fff", {
        ring: "#ff3fd8",
        defs: rg("jb", [[0, "#ffe6fb"], [0.5, "#ff8ae8"], [1, "#c21aa8"]], 0.5, 0.7, 0.8),
        glyphSvg: `<path d='M9.4 13.6Q8.6 16 9.6 19M12 13.6V20M14.6 13.6Q15.4 16 14.4 19' stroke='#02100f' stroke-width='2.4' stroke-linecap='round' fill='none'/><path d='M9.4 13.6Q8.6 16 9.6 19M12 13.6V20M14.6 13.6Q15.4 16 14.4 19' stroke='#7ffaf0' stroke-width='1.2' stroke-linecap='round' fill='none'/><path d='M6.6 13.6C6.6 6.8 17.4 6.8 17.4 13.6Q16.5 14.6 15.6 13.6Q14.7 14.6 13.8 13.6Q12.9 14.6 12 13.6Q11.1 14.6 10.2 13.6Q9.3 14.6 8.4 13.6Q7.5 14.6 6.6 13.6Z' fill='url(#jb)' stroke='#02100f' stroke-width='.9' stroke-linejoin='round'/><path d='M8.6 10.6Q10 8.4 12.4 8.4' stroke='#fff' stroke-width='1' stroke-linecap='round' fill='none' opacity='.85'/>`,
      }),
    },
  ],
  extras: {
    chat_bubble: { name: "Derin Işıltı Balonu", desc: "Uçurum mavisi bir camda kenarı camgöbeği ışıldayan sohbet balonu.", gradient: ["#0e4f5a", "#04222a"], ink: "#e6fffc", edge: "rgba(47,245,230,.38)" },
    profile_color: { name: "Derin Işıltı", desc: "Karanlık deniz yeşilinden mor derinliğe inen, camgöbeği vurgulu kart rengi.", stops: ["#06323a", "#3a0c4a"], angle: 160, accent: "#2ff5e6" },
    profile_aura: { name: "Plankton Bulutu", desc: "Profilin çevresinde yavaşça yükselen camgöbeği ve pembe plankton kıvılcımları." },
    avatar_effect: { name: "Denizanası Nabzı", desc: "Avatarın çevresinde üç kez nefes alıp veren pembe bir ışık halkası." },
    voice_tile: { name: "Derin Dalga", desc: "Konuşurken kutunun kenarında yayılan camgöbeği ışık dalgaları." },
    join_sound: { name: "Derin Yankı", desc: "Su altından gelen yumuşak bir çan ve kabarcık sesi." },
  },
};
