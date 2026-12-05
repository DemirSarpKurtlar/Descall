// node docs/design/wave-poke-stickers/build.mjs -> drafts.html (+ PNGs via shot.cjs)
import { writeFileSync } from "node:fs";
import { DESCALL_EMOJI, DESCALL_STICKERS, MARK_PATH } from "../../../frontend/src/lib/descallStickers.js";
const BLUE = "#587AF5", DEEP = "#3E5BD8", LIGHT = "#8FA7FF", PALE = "#DCE4FF", WHITE = "#FFFFFF";
const svg = (b) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">${b}</svg>`;
const mark = (cx, cy, size, fill) => `<path transform="translate(${cx} ${cy}) scale(${(size / 75.5).toFixed(4)}) translate(-50 -50)" d="${MARK_PATH}" fill="${fill}"/>`;
const sparkle = (cx, cy, r, fill) => `<path d="M${cx} ${cy - r}C${cx + r * 0.12} ${cy - r * 0.12} ${cx + r * 0.12} ${cy - r * 0.12} ${cx + r} ${cy}C${cx + r * 0.12} ${cy + r * 0.12} ${cx + r * 0.12} ${cy + r * 0.12} ${cx} ${cy + r}C${cx - r * 0.12} ${cy + r * 0.12} ${cx - r * 0.12} ${cy + r * 0.12} ${cx - r} ${cy}C${cx - r * 0.12} ${cy - r * 0.12} ${cx - r * 0.12} ${cy - r * 0.12} ${cx} ${cy - r}Z" fill="${fill}"/>`;
const grad = (id) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${LIGHT}"/><stop offset="1" stop-color="${DEEP}"/></linearGradient></defs>`;

// Open hand: palm + four fanned fingers + thumb (capsules). Die-cut white first, then a deep
// edge so the fingers read apart, then the fill.
const FINGERS = [[46, 60, 41, 27], [56.5, 57, 55, 18], [67, 58, 69.5, 22], [77, 63, 83.5, 36]];
const THUMB = [44, 80, 26, 64];
const PALM = "M40 64q0-10 10-10h22q11 0 11 11v13q0 19-21 19h-2q-20 0-20-19Z";
const cap = ([x1, y1, x2, y2]) => `M${x1} ${y1}L${x2} ${y2}`;
function hand(fill, { cut = 10, w = 10.5, tilt = -14, cx = 60, cy = 60, inner = "", edge = DEEP } = {}) {
  const f = FINGERS.map(cap).join("") + cap(THUMB);
  return `<g transform="rotate(${tilt} ${cx} ${cy})">`
    + (cut ? `<path d="${f}" stroke="${WHITE}" stroke-width="${w + cut * 2}" stroke-linecap="round"/><path d="${PALM}" fill="${WHITE}" stroke="${WHITE}" stroke-width="${cut * 2}" stroke-linejoin="round"/>` : "")
    + `<path d="${f}" stroke="${edge}" stroke-width="${w + 3}" stroke-linecap="round"/><path d="${PALM}" fill="${edge}" stroke="${edge}" stroke-width="3" stroke-linejoin="round"/>`
    + FINGERS.map((g) => `<path d="${cap(g)}" stroke="${fill}" stroke-width="${w}" stroke-linecap="round"/>`).join("")
    + `<path d="${PALM}" fill="${fill}"/><path d="${cap(THUMB)}" stroke="${fill}" stroke-width="${w}" stroke-linecap="round"/>`
    + `<path d="M43 64q0-7 8-7" fill="none" stroke="${WHITE}" stroke-opacity=".35" stroke-width="3" stroke-linecap="round"/>`
    + FINGERS.map(([, , x2, y2]) => `<circle cx="${x2}" cy="${y2 + 3}" r="1.6" fill="${WHITE}" fill-opacity=".45"/>`).join("")
    + inner + `</g>`;
}
const waveArcs = (x, y, s = 1) => {
  const d = `M${x} ${y}c${6 * s} ${4 * s} ${10 * s} ${10 * s} ${11 * s} ${17 * s}M${x - 6 * s} ${y + 10 * s}c${4 * s} ${3 * s} ${6 * s} ${6 * s} ${7 * s} ${10 * s}`;
  return `<path d="${d}" fill="none" stroke="${WHITE}" stroke-width="11" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${LIGHT}" stroke-width="5" stroke-linecap="round"/>`;
};
const waveArcsL = (x, y) => {
  const d = `M${x} ${y}c-6 4-10 10-11 17M${x + 6} ${y + 10}c-4 3-6 6-7 10`;
  return `<path d="${d}" fill="none" stroke="${WHITE}" stroke-width="11" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${LIGHT}" stroke-width="5" stroke-linecap="round"/>`;
};

const WAVE = {
  A: svg(grad("wa") + hand("url(#wa)", { inner: mark(62, 76, 22, WHITE) }) + waveArcs(94, 20) + waveArcsL(22, 30) + sparkle(20, 92, 8, WHITE) + sparkle(20, 92, 5.5, LIGHT)),
  B: svg(
    `<path transform="translate(46 72) scale(${(70 / 75.5).toFixed(4)}) translate(-50 -50)" d="${MARK_PATH}" fill="${WHITE}" stroke="${WHITE}" stroke-width="${(18 * 75.5 / 70).toFixed(2)}" stroke-linejoin="round"/>` + mark(46, 72, 70, BLUE)
    + `<g transform="translate(48 -2) scale(.6)">${hand(LIGHT, { cut: 12, tilt: 16, edge: BLUE })}</g>`
    + waveArcs(104, 6, 0.9) + sparkle(16, 22, 8, WHITE) + sparkle(16, 22, 5.5, LIGHT)),
  C: svg(`<circle cx="60" cy="60" r="50" fill="${WHITE}"/><circle cx="60" cy="60" r="44" fill="${BLUE}"/>`
    + `<path d="M60 22A38 38 0 0 1 98 60" fill="none" stroke="${LIGHT}" stroke-width="5" stroke-linecap="round"/>`
    + `<g transform="translate(13 12) scale(.8)">${hand(WHITE, { cut: 0, edge: DEEP })}</g>`
    + `<path d="M84 26c4 3 7 7 8 12M80 34c3 2 4 4 5 7" fill="none" stroke="${PALE}" stroke-width="4.5" stroke-linecap="round"/>`),
};

// Poke sticker: the index finger points straight up (TikTok-style poke), the other fingers are
// curled knuckles beside it, the thumb folds across the fist, tap lines above the fingertip.
function pokeHand(fill, edge = DEEP) {
  const fist = "M33 74q0-12 12-12h31q11 0 11 12v14q0 18-18 18h-18q-16 0-16-18Z";
  const index = "M46 66L46 30";
  const knuckles = ["M59 68L59 57", "M70.5 69L70.5 59.5", "M81 72L81 64"];
  const thumb = "M38 87Q51 90 61 78";
  const all = [index, ...knuckles].join("");
  return `<g transform="translate(60 66) scale(.94) translate(-60 -66)">`
    + `<path d="${all}${thumb}" stroke="${WHITE}" stroke-width="33" stroke-linecap="round" fill="none"/><path d="${fist}" fill="${WHITE}" stroke="${WHITE}" stroke-width="20" stroke-linejoin="round"/>`
    + `<path d="${all}" stroke="${edge}" stroke-width="16" stroke-linecap="round"/><path d="${fist}" fill="${edge}" stroke="${edge}" stroke-width="3" stroke-linejoin="round"/>`
    + `<path d="${index}" stroke="${fill}" stroke-width="13.5" stroke-linecap="round"/>` + knuckles.map((k) => `<path d="${k}" stroke="${fill}" stroke-width="11.5" stroke-linecap="round"/>`).join("")
    + `<path d="${fist}" fill="${fill}"/>`
    + `<path d="${thumb}" fill="none" stroke="${edge}" stroke-width="14" stroke-linecap="round"/><path d="${thumb}" fill="none" stroke="${LIGHT}" stroke-width="10.5" stroke-linecap="round"/><path d="M42 86.5Q50 88 56 82" fill="none" stroke="${WHITE}" stroke-opacity=".45" stroke-width="2.4" stroke-linecap="round"/>`
    + `<path d="M42.5 60V36" stroke="${WHITE}" stroke-opacity=".4" stroke-width="2.6" stroke-linecap="round"/><path d="M37 74q0-7 7-8" fill="none" stroke="${WHITE}" stroke-opacity=".35" stroke-width="3" stroke-linecap="round"/>`
    + `<circle cx="46" cy="31" r="1.7" fill="${WHITE}" fill-opacity=".5"/></g>`;
}
const burst = (x, y) => [[-145, 11], [-90, 12], [-35, 11]].map(([a, l]) => {
  const r = (a * Math.PI) / 180, x2 = x + l * Math.cos(r), y2 = y + l * Math.sin(r), x1 = x + 4 * Math.cos(r), y1 = y + 4 * Math.sin(r);
  const d = `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
  return `<path d="${d}" stroke="${WHITE}" stroke-width="9.5" stroke-linecap="round"/><path d="${d}" stroke="${LIGHT}" stroke-width="4.2" stroke-linecap="round"/>`;
}).join("");
const POKE = svg(grad("pk") + pokeHand("url(#pk)") + burst(47, 20) + sparkle(96, 30, 7, WHITE) + sparkle(96, 30, 4.6, LIGHT));

const uri = (s) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
const existing = DESCALL_STICKERS.filter((s) => s.id !== "hello").slice(0, 6);

const handIcon = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8.2 3.4a4.6 4.6 0 0 1 6 .2"/><path d="M6.4 1.6a7.2 7.2 0 0 1 9.6.4" opacity=".55"/><path d="M10 13.6V6.4a1.6 1.6 0 0 1 3.2 0v5"/><path d="M13.2 11.2V10a1.6 1.6 0 0 1 3.2 0v1.6"/><path d="M16.4 11.6v-.4a1.6 1.6 0 0 1 3.2 0v4c0 3.6-2.5 6.3-6.1 6.3h-1.2c-2 0-3.4-.8-4.6-2.3l-3-3.8a1.6 1.6 0 0 1 2.4-2.1l2.9 2.6"/></svg>`;
const emojiRow = DESCALL_EMOJI.map((e) => `<i class="em"><img src="${e.src}"></i>`).join("") + "<i class='em t'>&#x1F600;</i>".repeat(0);
function picker(variant, wave) {
  const stickers = [`<b class="st"><img src="${uri(wave)}"><em>Selam</em></b>`, ...existing.map((s) => `<b class="st"><img src="${s.src}"></b>`)];
  const pokeTile = `<b class="st poke"><img src="${uri(POKE)}"><em>Dürt</em></b>`;
  let top = "", grid = stickers, title = `<span class="cat">Çıkartmalar</span>`;
  if (variant === "A") grid = [pokeTile, ...stickers];
  if (variant === "B") top = `<div class="quick"><button class="qb poke">${handIcon}<span>Dürt</span><small>seriye sayılır</small></button><button class="qb"><img src="${uri(wave)}"><span>Selam ver</span></button></div>`;
  if (variant === "C") title = `<div class="cathead"><span class="cat">Çıkartmalar</span><button class="chip">${handIcon}Dürt</button></div>`;
  return `<div class="picker"><div class="ph"><span>Emojiler</span><span class="x">&#x2715;</span></div>${top}<span class="cat">Descall</span><div class="emgrid">${emojiRow}</div>${title}<div class="stgrid">${grid.slice(0, 8).join("")}</div><span class="cat">Yüzler</span><div class="faces"></div></div>`;
}
function chat(wave) {
  return `<div class="chat"><div class="peer"><span class="av">B</span><div><b>Burcu</b><br><small>Çevrimdışı</small></div></div><div class="row"><span class="av me">A</span><div><b>Admin</b> <small>21:49</small><img class="sent" src="${uri(wave)}"></div></div><div class="acts"><button class="pri">${handIcon}Selam ver</button><button>Sesli arama</button><button>Profili gör</button></div></div>`;
}
const css = `body{margin:0;background:radial-gradient(1200px 700px at 10% -10%,#262c52,#0f1019 60%);color:#e9ebf7;font:14px/1.45 Inter,system-ui,sans-serif;padding:28px;width:1240px}
h1{margin:0 0 4px;font-size:24px}h2{margin:28px 0 10px;font-size:18px}.lead{color:#a9aecb;margin:0 0 10px;max-width:980px}
.row3{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}.card{background:linear-gradient(180deg,rgba(255,255,255,.06),rgba(255,255,255,.02)),rgba(20,21,32,.86);border-radius:20px;padding:16px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
.tag{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:9px;background:#587af5;font-weight:800;margin-right:8px}.ttl{font-weight:800;font-size:16px;display:flex;align-items:center}.note{color:#a9aecb;font-size:12.5px;margin:6px 0 10px}
.big{display:flex;gap:16px;align-items:end}.big img{width:132px;height:132px}.big .light{background:#f3f4fa;border-radius:16px;padding:6px}.sm img{width:56px}
.chat{background:rgba(40,42,56,.9);border-radius:16px;padding:12px;margin-top:10px}.peer{display:flex;gap:8px;align-items:center;font-size:12px}.av{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#7a5a3a;font-weight:800}.av.me{background:#2a1d4d}
.chat .row{display:flex;gap:8px;margin-top:10px}.chat small{color:#9aa0c3}.sent{display:block;width:92px;margin-top:4px}.acts{display:flex;gap:6px;margin-top:8px}.acts button{display:flex;gap:6px;align-items:center;border:0;border-radius:999px;padding:7px 11px;background:rgba(255,255,255,.08);color:#fff;font:600 12px Inter}.acts .pri{background:#4a64d8}
.picker{width:100%;background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.02)),rgba(24,25,38,.96);border-radius:18px;padding:12px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.09),0 20px 50px rgba(0,0,0,.4)}
.ph{display:flex;justify-content:space-between;font-weight:700;margin-bottom:8px}.x{opacity:.6}.cat{display:block;font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#8f95b8;margin:10px 0 6px}
.emgrid{display:flex;gap:6px}.em img{width:28px}.stgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.st{position:relative;display:grid;place-items:center;aspect-ratio:1;border-radius:12px;background:rgba(255,255,255,.04)}.st img{width:78%}.st em{position:absolute;bottom:2px;font-size:10px;font-style:normal;color:#c9cff0}
.st.poke{background:rgba(255,170,70,.12);box-shadow:inset 0 0 0 1.5px rgba(255,170,70,.55)}.faces{height:40px;border-radius:10px;background:rgba(255,255,255,.03)}
.quick{display:grid;grid-template-columns:1fr 1fr;gap:6px}.qb{display:flex;align-items:center;gap:6px;border:0;border-radius:12px;padding:8px 10px;background:rgba(255,255,255,.07);color:#fff;font:700 12.5px Inter;text-align:left}.qb img{width:22px}.qb small{font-weight:500;color:#ffd9a8;font-size:10.5px;margin-left:auto}.qb.poke{background:linear-gradient(135deg,rgba(255,200,110,.28),rgba(255,140,60,.16));color:#ffe2b8}
.cathead{display:flex;align-items:center;justify-content:space-between}.chip{display:flex;gap:5px;align-items:center;border:0;border-radius:999px;padding:4px 10px;background:rgba(255,170,70,.18);color:#ffd9a8;font:700 12px Inter}`;
const sec = (k, t, n, body) => `<div class="card"><div class="ttl"><span class="tag">${k}</span>${t}</div><p class="note">${n}</p>${body}</div>`;
const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>Selam ve Dürt çıkartmaları · taslaklar</title><style>${css}</style></head><body>
<h1>Selam ve Dürt çıkartmaları · taslaklar</h1><p class="lead">"Selam ver" artık el sallayan bir çıkartma gönderecek ve bu çıkartma Çıkartmalar listesine de eklenecek. Dürtmek için de emoji panelinde bir yer açılacak (yalnızca arkadaşınla DM'de; dürtme seriye sayılır). Hepsi mevcut Descall çıkartma ailesinde: logo mavileri, beyaz kesim kenarı.</p>
<h2>1. El sallama çıkartması</h2><div class="row3">
${sec("A", "Mavi el", "Gradyan mavi el, avucunda küçük Descall logosu, iki yanda sallanma çizgileri.", `<div class="big"><img src="${uri(WAVE.A)}"><img class="light" src="${uri(WAVE.A)}"></div>${chat(WAVE.A)}`)}
${sec("B", "Logo selam veriyor", "Descall logosu karakter gibi, üstünden açık mavi bir el sallıyor.", `<div class="big"><img src="${uri(WAVE.B)}"><img class="light" src="${uri(WAVE.B)}"></div>${chat(WAVE.B)}`)}
${sec("C", "Rozet", "Mavi yuvarlak rozet içinde beyaz el; listedeki \"Tamam\" çıkartmasının kardeşi.", `<div class="big"><img src="${uri(WAVE.C)}"><img class="light" src="${uri(WAVE.C)}"></div>${chat(WAVE.C)}`)}
</div>
<h2>2. Dürt çıkartması</h2><div class="card"><div class="big"><img src="${uri(POKE)}"><img class="light" src="${uri(POKE)}"><p class="note" style="max-width:520px">İşaret parmağı yukarıyı gösteren mavi el, parmak ucunda dokunma çizgileri. Panelden seçilince sohbete normal dürtme kartı düşer (dürt düğmesiyle aynı: arkadaşa bildirim, seriye sayılır, 5 dakikada bir).</p></div></div>
<h2>3. Dürt'ün emoji panelindeki yeri</h2><div class="row3">
${sec("A", "Çıkartmaların başında", "Çıkartmalar ızgarasının ilk kutusu, turuncu çerçeveli \"Dürt\".", picker("A", WAVE.A))}
${sec("B", "Üstte hızlı düğmeler", "Panelin en üstünde iki büyük düğme: Dürt (seriye sayılır) ve Selam ver.", picker("B", WAVE.A))}
${sec("C", "Başlıkta küçük düğme", "\"Çıkartmalar\" başlığının sağında küçük bir Dürt düğmesi.", picker("C", WAVE.A))}
</div></body></html>`;
writeFileSync(new URL("./drafts.html", import.meta.url), html);
writeFileSync(new URL("./art.json", import.meta.url), JSON.stringify({ WAVE, POKE }, null, 0));
console.log("drafts.html");
