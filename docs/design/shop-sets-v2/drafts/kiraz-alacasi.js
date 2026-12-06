"use strict";
// Market 2.0 candidate set: Kiraz Alacası / Cherry Dusk.
// Cherry blossoms at dusk: deep plum, blossom pink, cream petals, twilight blue, falling petals.
const L = require("../../../../frontend/backend/catalog/shop2/c1-lib");
const { N } = require("../../../../frontend/backend/catalog/shop2/c1-frames");
const { badge: badgeArt } = require("../../../../frontend/backend/catalog/shop2/c1-badges");
const { f, rnd, lg, rg, lgU, blur, metalGrad, pol, circ, band, sparkle, pulse, ridge, waveLine, stars, twinkles, scatter, frameDoc, bannerDoc } = L;

const P = ["#1e0d24", "#7a2e62", "#f49ac1", "#fff0e0"];
const TWI = "#6f7fd0"; // twilight blue accent
const BARK = "#2a1020";

const glow = (id, color, a = 0.7) => rg(id, [[0, color, a], [1, color, 0]]);
const breathe = (dur = 3, n = 3, lo = ".45") => pulse("opacity", `1;${lo};1`, dur, n);

/** Cherry petal: rounded, with the little notch at the tip. Points up from 0,0. */
const cpetal = (Lp, W) =>
  `M0 0C${f(W)} ${f(-Lp * 0.3)} ${f(W * 1.05)} ${f(-Lp * 0.86)} ${f(W * 0.42)} ${f(-Lp)}L0 ${f(-Lp * 0.86)}L${f(-W * 0.42)} ${f(-Lp)}C${f(-W * 1.05)} ${f(-Lp * 0.86)} ${f(-W)} ${f(-Lp * 0.3)} 0 0Z`;

/** Five-petal blossom around 0,0: petal gradient id, stamens, dark heart. */
function blossom(s, rot = 0, pid = "pt", edge = "#8a2e5e") {
  const pet = [0, 72, 144, 216, 288].map((a) => `<path d='${cpetal(7, 4.4)}' transform='rotate(${a})' fill='url(#${pid})' stroke='${edge}' stroke-width='.45'/>`).join("");
  const P2 = (l, a) => `${f(l * Math.sin((a * Math.PI) / 180))} ${f(-l * Math.cos((a * Math.PI) / 180))}`;
  const vein = `<path d='${[0, 72, 144, 216, 288].map((a) => `M${P2(1.4, a)}L${P2(4.6, a)}`).join("")}' stroke='#e0679b' stroke-width='.5' stroke-opacity='.7'/>`;
  let st = "", tips = "";
  for (let i = 0; i < 10; i++) {
    const a = i * 36 + 18, l = i % 2 ? 2.9 : 3.6;
    st += `M0 0L${P2(l, a)}`;
    tips += `<circle cx='${P2(l, a).split(" ")[0]}' cy='${P2(l, a).split(" ")[1]}' r='.5'/>`;
  }
  return `<g transform='rotate(${rot}) scale(${s})'>${pet}${vein}<circle r='1.7' fill='#c2386f'/><path d='${st}' stroke='#c2386f' stroke-width='.35'/><g fill='#ffe08a'>${tips}</g><circle r='.8' fill='#ffd6a0'/></g>`;
}

/** Closed bud. */
const bud = (s, rot) => `<g transform='rotate(${rot}) scale(${s})'><path d='M0 1L-1.2 -1H1.2Z' fill='#4a1a34'/><ellipse cy='-3' rx='2' ry='3' fill='url(#bd)' stroke='#8a2e5e' stroke-width='.4'/></g>`;

/** Loose petal (falling): a <use> of the shared #fp petal. */
const fpetal = (s, rot) => `<use href='#fp' transform='rotate(${rot}) scale(${f(s * 100) / 100})'/>`;
/** Shared symbols: blossom #bl, bud #bu, petal #fp (drawn once, placed with <use>). */
const symbols = () =>
  `<g id='bl'>${blossom(1)}</g><g id='bu'>${bud(1, 0)}</g><path id='fp' d='${cpetal(5, 3.2)}' fill='url(#pt)' stroke='#8a2e5e' stroke-width='.35'/>`;
/** Place a shared symbol at x,y. */
const put = (id, x, y, rot, sc) => `<use href='#${id}' transform='translate(${f(x)} ${f(y)}) rotate(${f(rot)}) scale(${f(sc * 100) / 100})'/>`;

module.exports = {
  key: "kiraz-alacasi",
  palette: P,
  name: N("Kiraz Alacası", "Cherry Dusk", "Kirschdämmerung", "Ocaso de cerezos", "Crépuscule des cerisiers", "Crepúsculo das cerejeiras", "Вишнёвые сумерки"),
  pitch: "Alacakaranlıkta açan kiraz çiçekleri: mürdüm gölgeler, pembe yapraklar ve suya usulca düşen taç yapraklar.",
  pieces: [
    {
      category: "avatar_frame",
      rarity: "legendary",
      price: 940,
      name: N("Kiraz Dalı", "Cherry Bough", "Kirschzweig", "Rama de cerezo", "Branche de cerisier", "Ramo de cerejeira", "Вишнёвая ветвь"),
      desc: N(
        "Mürdüm halkayı saran çiçekli bir kiraz dalı; tepede kocaman açmış bir çiçek, aşağı süzülen yapraklar.",
        "A blossoming cherry branch wrapped around a plum ring, one big open bloom on top and petals drifting down.",
        "Ein blühender Kirschzweig um einen pflaumenfarbenen Ring, oben eine große offene Blüte, Blätter schweben herab.",
        "Una rama de cerezo en flor rodea un aro ciruela, con una gran flor abierta arriba y pétalos que caen.",
        "Une branche de cerisier en fleur autour d'un anneau prune, une grande fleur ouverte au sommet et des pétales qui tombent.",
        "Um ramo de cerejeira florido envolve um aro ameixa, com uma grande flor aberta no topo e pétalas caindo.",
        "Цветущая вишнёвая ветвь обвивает сливовое кольцо, наверху большой раскрытый цветок, вниз плывут лепестки."
      ),
      art: () => {
        const defs =
          metalGrad("m", ["#ffe6f0", "#d77aa6", "#7a2e62", "#2e1230", "#140818"]) +
          rg("pt", [[0, "#fffaf2"], [0.45, "#ffe3ec"], [1, "#f08cb8"]], 0.5, 0.95, 0.95) +
          rg("bd", [[0, "#ffd0e2"], [1, "#d6487f"]], 0.4, 0.3, 0.8) +
          lgU("br", [[0, "#8a4a5c"], [0.45, "#5a2a3c"], [1, "#2a1020"]], 30, 20, 170, 150) +
          glow("bg", "#ffb6d4", 0.8) + glow("tg", TWI, 0.55) + blur("b", 2.4) + symbols();
        // the branch: follows the ring outside the band, from the lower left over the top to the upper right
        const pts = [];
        for (let a = 212; a <= 402; a += 9) pts.push([a, 89.5 + 2.2 * Math.sin(a / 11) - (a > 370 ? (a - 370) * 0.05 : 0)]);
        let branch = "", hl = "", shade = "";
        for (let i = 0; i < pts.length - 1; i++) {
          const [a0, r0] = pts[i], [a1, r1] = pts[i + 1];
          const [x0, y0] = pol(r0, a0), [x1, y1] = pol(r1, a1);
          const w = f(6.4 - (i / (pts.length - 1)) * 4.6);
          shade += (i ? "L" : "M") + `${x0} ${y0}` + (i === pts.length - 2 ? `L${x1} ${y1}` : "");
          branch += `<path d='M${x0} ${y0}L${x1} ${y1}' stroke='url(#br)' stroke-width='${w}' stroke-linecap='round'/>`;
          const [hx0, hy0] = pol(r0 + w * 0.28, a0), [hx1, hy1] = pol(r1 + w * 0.28, a1);
          if (i % 3 !== 2) hl += `M${hx0} ${hy0}L${hx1} ${hy1}`;
          if (i % 5 === 3) hl += `M${pol(r0 - w * 0.3, a0).join(" ")}l${f(w * 0.25)} ${f(w * 0.2)}`;
        }
        // twigs: short side shoots ending in clusters
        const twig = (a, r, len, dir) => {
          const [x0, y0] = pol(r, a), [x1, y1] = pol(r + len * 0.7, a + dir * len * 0.35);
          return `<path d='M${x0} ${y0}Q${pol(r + len * 0.5, a)[0]} ${pol(r + len * 0.5, a)[1]} ${x1} ${y1}' stroke='#5a2a3c' stroke-width='1.6' stroke-linecap='round' fill='none'/>`;
        };
        const twigs = twig(236, 90, 9, 1) + twig(300, 91, 9, -1) + twig(344, 90, 7, 1) + twig(24, 89, 8, -1);
        // clusters: 2-4 blossoms of mixed size around a few points of the branch, buds in between
        const flowers = [
          [222, 88, 0.62, 10], [232, 96.5, 0.74, 40], [244, 89, 0.5, 70],
          [292, 89, 0.84, 20], [303, 97.5, 0.62, 55], [312, 90, 0.5, 5],
          [338, 89.5, 0.64, 30], [350, 96, 0.5, 60],
          [18, 89, 0.66, 60], [28, 97, 0.76, 15], [40, 90, 0.52, 45],
        ].map(([a, r, s, rot]) => { const [x, y] = pol(r, a); return put("bl", x, y, rot, s); }).join("");
        const buds = [[214, 95, 0.9, -40], [254, 95, 0.8, -70], [283, 96, 0.8, -20], [322, 94, 0.75, 10], [358, 90, 0.7, 30], [10, 96, 0.8, 40], [50, 95, 0.75, 70], [56, 89, 0.6, 90]]
          .map(([a, r, s, rot]) => { const [x, y] = pol(r, a); return put("bu", x, y, rot + a, s); }).join("");
        // signature: one big open blossom on top, glowing
        const [tx, ty] = pol(88, 0);
        const top = `<g transform='translate(${tx} ${ty})'><circle r='19' fill='url(#bg)'>${breathe(2.6, 3, ".5")}</circle>${put("bl", 0, 0, 8, 1.95)}<path d='${sparkle(2.6)}' transform='translate(-7 -8)' fill='#fff'>${pulse("opacity", "1;.1;1", 2.2, 3, 0.4)}</path></g>`;
        // falling petals on the right side
        const falling = scatter(23, 6, (r, i) => {
          const [x, y] = pol(91 + r() * 6, 70 + i * 17 + r() * 8);
          const d = f(4 + r() * 2.5);
          return `<g transform='translate(${x} ${y})'><g>${fpetal(0.9 + r() * 0.4, f(r() * 360))}<animateTransform attributeName='transform' type='translate' values='0 -7;3 0;-1 6;0 -7' dur='${d}s' repeatCount='3' begin='${f(r() * 2)}s'/></g></g>`;
        });
        // twilight dusk dust on the open side
        const dusk = [[176, 118], [168, 150], [150, 172], [186, 82]].map(([x, y], i) => `<path d='${sparkle(2.2 + (i % 2))}' transform='translate(${x} ${y})' fill='#d8deff'>${pulse("opacity", "1;.15;1", f(2 + i * 0.4), 3, f(i * 0.5))}</path>`).join("");
        return frameDoc(defs,
          `<circle cx='100' cy='100' r='92' fill='none' stroke='url(#tg)' stroke-width='10' opacity='.35'/>` +
          `<g filter='url(#b)' opacity='.6'>${circ(81, "#f49ac1", 6)}</g>` +
          band(81, 7.5, "url(#m)", { lip: "#ffd6e6" }) +
          circ(81, "#fff0e0", 0.8, " stroke-dasharray='1 6' stroke-opacity='.7'") +
          circ(87.5, TWI, 0.8, " stroke-opacity='.45'") +
          `<path d='${shade}' stroke='#12060c' stroke-width='4.6' stroke-linecap='round' stroke-linejoin='round' fill='none'/>` + branch + `<path d='${hl}' stroke='#c08898' stroke-width='.9' stroke-opacity='.7' stroke-linecap='round'/>` +
          twigs + buds + flowers + top + falling + dusk);
      },
    },
    {
      category: "banner",
      rarity: "legendary",
      price: 760,
      name: N("Alacakaranlık Göleti", "Dusk Pond", "Abendteich", "Estanque del ocaso", "Étang du crépuscule", "Lago do crepúsculo", "Пруд в сумерках"),
      desc: N(
        "Alacakaranlıkta göl kıyısında koca bir kiraz ağacı: sallanan fenerler, suda yansımalar ve süzülen yapraklar.",
        "A great cherry tree by a pond at dusk: swaying lanterns, reflections in the water and drifting petals.",
        "Ein großer Kirschbaum am Teich in der Dämmerung: schaukelnde Laternen, Spiegelungen im Wasser und schwebende Blätter.",
        "Un gran cerezo junto a un estanque al anochecer: farolillos que se mecen, reflejos en el agua y pétalos al viento.",
        "Un grand cerisier au bord d'un étang au crépuscule : lanternes qui se balancent, reflets dans l'eau et pétales qui volent.",
        "Uma grande cerejeira à beira de um lago ao entardecer: lanternas balançando, reflexos na água e pétalas no ar.",
        "Большая вишня у пруда в сумерках: покачиваются фонарики, в воде отражения, плывут лепестки."
      ),
      art: () => {
        const s = { d: lg("s", [[0, "#121638"], [0.32, "#2e2f6e"], [0.55, "#6a4a8e"], [0.75, "#d07a9e"], [0.9, "#ffbfa8"], [1, "#ffe0c4"]], 0, 0, 0, 0.75), b: `<rect width='600' height='200' fill='url(#s)'/>` };
        const H = 148; // waterline
        // distant hills and small far trees
        const far = `<path d='${ridge(31, 128, 18, 0.5, H, 32, [[120, 14, 90], [300, 8, 70]])}' fill='#5a4f92' opacity='.75'/>` +
          `<path d='${ridge(37, 138, 10, 0.55, H, 32)}' fill='#3e2f6a'/>`;
        const farTrees = `<g opacity='.68'>` + scatter(52, 7, (r, i) => {
          const x = [158, 196, 214, 262, 300, 318, 346][i] + r() * 6, rr = [5.5, 3.2, 6.5, 4, 3, 5, 3.6][i], y = 141 - rr * 0.4 + r() * 2;
          return `<path d='M${f(x)} ${f(y + 9)}V${f(y)}' stroke='#2a1c48' stroke-width='1.2'/><g fill='#b9709e'><circle cx='${f(x - rr * 0.7)}' cy='${f(y + 1)}' r='${f(rr * 0.8)}'/><circle cx='${f(x + rr * 0.7)}' cy='${f(y + 1)}' r='${f(rr * 0.75)}'/><circle cx='${f(x)}' cy='${f(y - rr * 0.5)}' r='${f(rr)}'/></g><circle cx='${f(x - rr * 0.3)}' cy='${f(y - rr * 0.8)}' r='${f(rr * 0.5)}' fill='#e8a6c4'/>`;
        }) + `</g>`;
        // the great cherry tree (right of centre)
        const trunk = `<path d='M512 162C516 140 510 120 498 104C488 90 470 80 446 70L444 76C464 84 480 94 488 106C478 100 456 96 420 98L418 104C452 104 474 110 486 120C496 132 500 146 498 162Z' fill='url(#tr)'/>` +
          `<path d='M500 112C510 92 530 76 560 62L562 68C536 82 518 98 508 118Z' fill='url(#tr)'/>` +
          `<path d='M494 104C496 84 506 64 520 48L525 52C512 68 504 86 502 104Z' fill='url(#tr)'/>` +
          `<path d='M446 72C428 66 406 64 382 70L382 74C404 70 426 72 444 78Z' fill='url(#tr)'/>` +
          `<path d='M560 64C574 58 588 56 604 58V62C590 61 576 63 562 69Z' fill='url(#tr)'/>` +
          `<path d='M506 150C510 132 504 116 494 104' stroke='#7a4a62' stroke-width='1.6' fill='none' stroke-opacity='.6'/>`;
        // canopy: clusters of small overlapping puffs, dark below, light on top, then blossom specks
        const CL = [[386, 70, 24], [420, 54, 30], [458, 34, 34], [500, 22, 32], [542, 32, 34], [584, 46, 32],
          [430, 92, 20], [472, 70, 26], [520, 64, 24], [560, 76, 20]];
        // one <g fill> per colour keeps the canopy compact
        const layer = (seed, n, k, colors, dy, op = 1) => {
          const r = rnd(seed), buckets = colors.map(() => "");
          for (let i = 0; i < CL.length * n; i++) {
            const [cx, cy, R] = CL[Math.floor(i / n)];
            const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R * k;
            buckets[Math.floor(r() * colors.length)] += `<circle cx='${Math.round(cx + Math.cos(a) * d - dy * 0.4)}' cy='${Math.round(cy + Math.sin(a) * d * 0.8 + dy)}' r='${f(5 + r() * 8 * k)}'/>`;
          }
          return colors.map((c, j) => `<g fill='${c}'${op !== 1 ? ` opacity='${op}'` : ""}>${buckets[j]}</g>`).join("");
        };
        const dots = (() => { const r = rnd(91); let a1 = "", a2 = ""; for (let i = 0; i < 56; i++) { const [cx, cy, R] = CL[Math.floor(r() * CL.length)]; const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R; const c = `<circle cx='${Math.round(cx + Math.cos(a) * d)}' cy='${Math.round(cy + Math.sin(a) * d * 0.8 - 3)}' r='${f(0.7 + r() * 1.1)}'/>`; if (r() > 0.45) a1 += c; else a2 += c; } return `<g fill='#fff6ee' opacity='.9'>${a1}</g><g fill='#ffd0e2' opacity='.8'>${a2}</g>`; })();
        const hang = scatter(93, 6, (r, i) => { const [cx, cy, R] = CL[[0, 6, 7, 8, 9, 5][i]]; const x = cx + (r() - 0.5) * R, y = cy + R * 0.6, l = 6 + r() * 10; return `<path d='M${f(x)} ${f(y)}q${f(r() * 2 - 1)} ${f(l / 2)} 0 ${f(l)}' stroke='#6a2a4a' stroke-width='.8' fill='none'/><circle cx='${f(x)}' cy='${f(y + l)}' r='2.6' fill='#f49ac1'/><circle cx='${f(x - 0.6)}' cy='${f(y + l - 0.8)}' r='1.2' fill='#ffe6ee'/>`; });
        const tree = `<g filter='url(#b)' opacity='.55'>${CL.map(([x, y, R]) => `<circle cx='${x}' cy='${y}' r='${f(R * 1.1)}' fill='#f49ac1'/>`).join("")}</g>` +
          trunk + layer(71, 7, 1, ["#7a2e62", "#9a3c74", "#b04a82"], 6) + layer(72, 6, 0.9, ["#d4689c", "#e27aa8", "#cc5e94"], 0) +
          layer(73, 5, 0.75, ["#f49ac1", "#f7aecd", "#ffbcd6"], -6) + layer(74, 3, 0.5, ["#ffd6e6", "#ffe6ee"], -10, 0.9) + dots + hang;
        // lanterns hanging from the left arm
        const lantern = (x, y, len, dur) => `<g><path d='M${x} ${y - len}V${y - 5}' stroke='#2a1020' stroke-width='.8'/><circle cx='${x}' cy='${y}' r='16' fill='url(#lg)'>${breathe(dur, 3, ".55")}</circle><rect x='${x - 2.5}' y='${y - 7}' width='5' height='2' fill='#3a1426'/><ellipse cx='${x}' cy='${y}' rx='5.2' ry='6' fill='url(#ln)' stroke='#7a2e2a' stroke-width='.6'/><path d='M${x - 4.6} ${y - 2}H${x + 4.6}M${x - 4.6} ${y + 2}H${x + 4.6}' stroke='#b5562f' stroke-width='.5' stroke-opacity='.7'/><rect x='${x - 2.5}' y='${y + 5.4}' width='5' height='2' fill='#3a1426'/><path d='M${x} ${y + 7.4}v4' stroke='#c2386f' stroke-width='.8'/><animateTransform attributeName='transform' type='rotate' values='-3 ${x} ${y - len};3 ${x} ${y - len};-3 ${x} ${y - len}' dur='${dur * 1.6}s' repeatCount='3'/></g>`;
        const lanterns = lantern(404, 96, 26, 2.4) + lantern(436, 108, 30, 2.8) + lantern(574, 92, 24, 2.6);
        // pond with reflection
        const pond = `<rect y='${H}' width='600' height='${200 - H}' fill='url(#pd)'/>`;
        const reflect = `<g clip-path='url(#wc)'><g transform='translate(0 ${2 * H}) scale(1 -1)' opacity='.32'><use href='#far'/><use href='#tree' filter='url(#b)'/></g>` +
          [[404, 96], [436, 108], [574, 92]].map(([x, y]) => `<ellipse cx='${x}' cy='${2 * H - y + 4}' rx='4' ry='9' fill='#ffcf8a' opacity='.35' filter='url(#b2)'/>`).join("") + `</g>`;
        const ripples = [154, 162, 172, 184, 194].map((y, i) => `<path d='${waveLine(y, 1.2 + i * 0.4, 46 + i * 12, i, 140, 600, 10)}' fill='none' stroke='#ffd6e6' stroke-opacity='${f(0.32 - i * 0.04)}' stroke-width='1'/>`).join("");
        const shimmer = `<g opacity='.6'><path d='M420 160h60M440 168h40M500 176h70M380 186h50' stroke='#ffe0c4' stroke-width='1.2' stroke-linecap='round'/>${pulse("opacity", ".6;.2;.6", 3.4, 3)}</g>`;
        const bank = `<path d='M372 154C420 146 470 148 520 150C556 151 584 147 600 145V200H372C384 182 380 166 372 154Z' fill='#1e0d24'/><path d='M372 154C420 146 470 148 520 150C556 151 584 147 600 145' stroke='#7a2e62' stroke-width='1.4' fill='none' stroke-opacity='.8'/>` +
          scatter(61, 16, (r) => `<g transform='translate(${f(384 + r() * 216)} ${f(153 + r() * 30)}) scale(1 .55)' opacity='${f(0.45 + r() * 0.45)}'>${fpetal(0.6 + r() * 0.4, f(r() * 360))}</g>`) +
          `<ellipse cx='452' cy='160' rx='9' ry='3.4' fill='#3a1830'/><ellipse cx='430' cy='170' rx='7' ry='2.8' fill='#2e1228'/><ellipse cx='452' cy='159' rx='6' ry='1.4' fill='#6a3a5a' opacity='.6'/>`;
        // petals on the water and in the air
        const onWater = scatter(63, 8, (r) => `<g transform='translate(${f(200 + r() * 180)} ${f(156 + r() * 38)}) scale(1 .5)'>${fpetal(0.8 + r() * 0.4, f(r() * 360))}</g>`);
        const airborne = scatter(65, 13, (r) => {
          const x = 220 + r() * 380, y = 10 + r() * 150, d = f(6 + r() * 4);
          return `<g transform='translate(${f(x)} ${f(y)})'><g>${fpetal(0.9 + r() * 0.6, f(r() * 360))}<animateTransform attributeName='transform' type='translate' values='0 0;-14 12;-26 26;0 0' dur='${d}s' repeatCount='2' begin='${f(r() * 3)}s'/></g></g>`;
        });
        const moon = `<circle cx='250' cy='38' r='34' fill='url(#mg)'/><circle cx='250' cy='38' r='9' fill='#fff2e4'/><circle cx='254' cy='35' r='8' fill='#2e2f6e' opacity='.55'/>`;
        const mist = `<g opacity='.6'><rect y='${H - 14}' width='600' height='24' fill='url(#mi)'/><animateTransform attributeName='transform' type='translate' values='0 0;-18 0;0 0' dur='10s' repeatCount='2'/></g>`;
        const body = s.b + stars(11, 34, [0, 0, 600, 70], ["#e6e8ff", "#ffe6f0"], 0.9) + twinkles(13, 5, [60, 6, 320, 50], "#e6e8ff", 2.6, 3) + moon + `<use href='#far'/>` + pond + reflect + ripples + shimmer + onWater + mist + bank + `<use href='#tree'/>` + lanterns + airborne;
        return bannerDoc(
          s.d + lg("pd", [[0, "#b06a96"], [0.35, "#5a3d7e"], [1, "#151236"]]) +
            lg("tr", [[0, "#5a2a3e"], [0.6, BARK], [1, "#120610"]], 0, 0, 1, 0) +
            rg("cp", [[0, "#fff4ee"], [0.5, "#ffc8de", 0.9], [1, "#f49ac1", 0]]) +
            rg("pt", [[0, "#fffaf2"], [0.45, "#ffe3ec"], [1, "#f08cb8"]], 0.5, 0.95, 0.95) +
            rg("ln", [[0, "#fff3c8"], [0.5, "#ffb15e"], [1, "#d9562f"]], 0.45, 0.4, 0.7) +
            glow("lg", "#ffbf6a", 0.6) + glow("mg", "#ffe2ec", 0.4) +
            lg("mi", [[0, "#ffd6e6", 0], [0.5, "#ffd6e6", 0.35], [1, "#ffd6e6", 0]]) +
            `<g id='far'>${far}${farTrees}</g><g id='tree'>${tree}</g>` + symbols() + `<clipPath id='wc'><rect y='${H}' width='600' height='${200 - H}'/></clipPath>` + blur("b", 5) + blur("b2", 2.5),
          body, 0.4);
      },
    },
    {
      category: "profile_badge",
      rarity: "epic",
      price: 300,
      name: N("Kiraz Çiçeği", "Cherry Blossom", "Kirschblüte", "Flor de cerezo", "Fleur de cerisier", "Flor de cerejeira", "Цветок вишни"),
      desc: N(
        "Mürdüm yuvarlakta beş yapraklı pembe bir kiraz çiçeği.",
        "A pink five-petal cherry blossom on a plum disc.",
        "Eine rosa fünfblättrige Kirschblüte auf pflaumenfarbener Scheibe.",
        "Una flor de cerezo rosa de cinco pétalos sobre un disco ciruela.",
        "Une fleur de cerisier rose à cinq pétales sur un disque prune.",
        "Uma flor de cerejeira rosa de cinco pétalas em um disco ameixa.",
        "Розовый пятилепестковый цветок вишни на сливовом круге."
      ),
      art: () => {
        const pet = (a, fill) => `<path d='${cpetal(6.1, 3.7)}' transform='translate(12 12.6) rotate(${a})' fill='${fill}'/>`;
        const angles = [0, 72, 144, 216, 288];
        const glyph =
          angles.map((a) => `<path d='${cpetal(6.1, 3.7)}' transform='translate(12 13.4) rotate(${a})' fill='${P[0]}' opacity='.55'/>`).join("") +
          angles.map((a) => pet(a, "url(#gp)")).join("") +
          angles.map((a) => `<path d='${cpetal(6.1, 3.7)}' transform='translate(12 12.6) rotate(${a})' fill='none' stroke='#4a1238' stroke-width='.5' stroke-linejoin='round'/>`).join("") +
          `<circle cx='12' cy='12.6' r='1.9' fill='#c2386f'/>` +
          [18, 90, 162, 234, 306].map((a) => { const x = f(12 + 3 * Math.sin((a * Math.PI) / 180)), y = f(12.6 - 3 * Math.cos((a * Math.PI) / 180)); return `<path d='M12 12.6L${x} ${y}' stroke='#c2386f' stroke-width='.45'/><circle cx='${x}' cy='${y}' r='.6' fill='#ffe08a'/>`; }).join("") +
          `<circle cx='12' cy='12.6' r='.9' fill='#ffd6a0'/>`;
        return badgeArt("circle", ["#a8467e", "#55204a", "#1e0d24"], null, "#fff", {
          ring: "#f49ac1",
          defs: rg("gp", [[0, "#fff6ee"], [0.35, "#ffcade"], [1, "#e9619f"]], 0.5, 0.6, 0.62),
          glyphSvg: glyph,
        });
      },
    },
  ],
  extras: {
    chat_bubble: { name: "Kiraz Alacası", desc: "Mürdümden pembeye akan, kenarında çiçek ışığı olan bir balon.", gradient: ["#6b2a5e", "#c2508a"], ink: "#fff6f0", edge: "rgba(255, 208, 226, 0.45)" },
    profile_color: { name: "Kiraz Alacası", desc: "Alacakaranlık mavisinden mürdüme, pembe bir kenar ışığıyla.", stops: ["#2a2a6a", "#7a2e62"], angle: 160, accent: "#f49ac1" },
    profile_aura: { name: "Kiraz Yağmuru", desc: "Profil kartının etrafında usulca dönüp düşen pembe taç yapraklar." },
    avatar_effect: { name: "Çiçek Açışı", desc: "Avatarın çevresinde kiraz çiçekleri tek tek açar, bir yaprak süzülür." },
    voice_tile: { name: "Kiraz Gölgesi", desc: "Konuşurken kutunun kenarında pembe bir ışık, köşeden yapraklar uçuşur." },
    join_sound: { name: "Rüzgâr Çanı", desc: "Hafif bir rüzgâr ve tek bir yumuşak çan sesiyle katılırsın." },
  },
};
