/* In-app stories drafts: shared kit (people, avatars, rings, story contents, desktop + iPhone shells).
   Pure string builders; drafts.js composes the screens. Icons = Phosphor markup from icons.js. */
(function () {
"use strict";
const K = (window.K = {});
let UID = 0;
const uid = (p = "k") => `${p}${(UID++).toString(36)}`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
K.uid = uid; K.esc = esc;

// ------------------------------------------------------------------ icons
K.ic = (name, size = 20, w = "regular", cls = "") => {
  const m = (window.ICONS[name] || {})[w];
  if (m == null) throw new Error("icon missing: " + name + " " + w);
  return `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${m}</svg>`;
};
const ic = K.ic;

// ------------------------------------------------------------------ Descall mark (frontend/public/brand/descall-mark.svg)
const MARK = "M67.58 62.5A27.25 27.25 0 1 1 37.5 32.42A5.75 5.75 0 0 1 38.76 43.85A15.75 15.75 0 1 0 56.15 61.24A5.75 5.75 0 0 1 67.58 62.5ZM32.42 37.5A27.25 27.25 0 1 1 62.5 67.58A5.75 5.75 0 0 1 61.24 56.15A15.75 15.75 0 1 0 43.85 38.76A5.75 5.75 0 0 1 32.42 37.5ZM44.25 50a5.75 5.75 0 1 0 11.5 0a5.75 5.75 0 1 0 -11.5 0Z";
K.markTile = (size) => `<svg width="${size}" height="${size}" viewBox="0 0 1024 1024"><rect width="1024" height="1024" rx="230" fill="#393C4D"/><path transform="translate(87.07 87.07) scale(8.5)" fill="#587AF5" d="${MARK}"/></svg>`;
K.markGlyph = (size, fill = "currentColor") => `<svg width="${size}" height="${size}" viewBox="0 0 100 100"><path fill="${fill}" d="${MARK}"/></svg>`;

// ------------------------------------------------------------------ people (drawn placeholders, no photos of real people)
const P = (K.P = {
  me:     { name: "Deniz", full: "Deniz Arslan", handle: "deniz", bg: ["#ffd9c2", "#ff8f6b"], skin: "#e8b896", hair: "#4a2f25", hs: "mid", shirt: "#4B68D1" },
  ayse:   { name: "Ayşe", full: "Ayşe Yılmaz", handle: "ayse", bg: ["#a7d6e4", "#f2c6a4"], skin: "#f0c4a2", hair: "#3a241c", hs: "long", shirt: "#3e4c95" },
  mert:   { name: "Mert", full: "Mert Kaya", handle: "mert", bg: ["#c3ceff", "#6d7fe0"], skin: "#d9a27f", hair: "#1d1a1a", hs: "short", shirt: "#2f6f5e" },
  zeynep: { name: "Zeynep", full: "Zeynep Demir", handle: "zeynep", bg: ["#ffd6e0", "#ff9aa8"], skin: "#f3cdb0", hair: "#7a3b1e", hs: "bun", shirt: "#6b3fa0" },
  can:    { name: "Can", full: "Can Öztürk", handle: "can", bg: ["#c8f0d6", "#5fbf8f"], skin: "#c98d6a", hair: "#2a1f18", hs: "curly", shirt: "#d9573e" },
  elif:   { name: "Elif", full: "Elif Şahin", handle: "elif", bg: ["#ffe7a8", "#f2b04a"], skin: "#f4d0b4", hair: "#b8743a", hs: "long", shirt: "#2b6cb0" },
  burak:  { name: "Burak", full: "Burak Çelik", handle: "burak", bg: ["#dfe3ee", "#8a93ad"], skin: "#e0b08e", hair: "#3b2a20", hs: "short", shirt: "#3b3f4f", beard: 1 },
  selin:  { name: "Selin", full: "Selin Aydın", handle: "selin", bg: ["#e6d9ff", "#a387f5"], skin: "#f2c9a8", hair: "#151318", hs: "long", shirt: "#c0396b" },
  emre:   { name: "Emre", full: "Emre Koç", handle: "emre", bg: ["#c4eaf4", "#4aa8c9"], skin: "#cf9b78", hair: "#2b2b2b", hs: "short", shirt: "#e0a030" },
  defne:  { name: "Defne", full: "Defne Uçar", handle: "defne", bg: ["#ffe0cc", "#e8806a"], skin: "#f6d3b8", hair: "#5a3a26", hs: "bun", shirt: "#2f8f7a" },
  kaan:   { name: "Kaan", full: "Kaan Er", handle: "kaan", bg: ["#d0f0ff", "#6fb3ff"], skin: "#d6a07c", hair: "#2c211b", hs: "curly", shirt: "#7a4bd1" },
});

/** Head-and-shoulders placeholder in a 100 box, clipped to a circle. */
K.face = (p, cut = "circle") => {
  const i = uid("f");
  const hair = p.hair;
  let back = "", top = "";
  if (p.hs === "long") back = `<path d="M27 52C24 30 36 18 50 18S76 30 73 52L76 86H24Z" fill="${hair}"/>`;
  if (p.hs === "bun") back = `<circle cx="50" cy="15" r="10" fill="${hair}"/>`;
  if (p.hs === "short") top = `<path d="M32 44C30 26 42 20 51 20S71 26 68 44C64 34 56 31 50 31S37 34 32 44Z" fill="${hair}"/>`;
  if (p.hs === "mid") top = `<path d="M31 50C27 27 41 19 51 19S74 27 69 50C67 38 60 31 50 31S34 37 31 50Z" fill="${hair}"/>`;
  if (p.hs === "curly") top = `<g fill="${hair}"><circle cx="38" cy="30" r="8"/><circle cx="48" cy="25" r="9"/><circle cx="59" cy="27" r="8"/><circle cx="66" cy="35" r="6"/><circle cx="33" cy="38" r="6"/></g>`;
  if (p.hs === "long" || p.hs === "bun") top = `<path d="M32 46C31 28 41 21 51 21S70 28 68 46C63 35 56 30 50 30S37 35 32 46Z" fill="${hair}"/>`;
  const beard = p.beard ? `<path d="M37 50C39 64 45 68 50 68S61 64 63 50C60 58 55 60 50 60S40 58 37 50Z" fill="${hair}" opacity=".85"/>` : "";
  const clip = cut === "circle" ? `<circle cx="50" cy="50" r="50"/>` : `<rect width="100" height="100" rx="${cut}"/>`;
  return `<defs><clipPath id="${i}c">${clip}</clipPath><linearGradient id="${i}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.bg[0]}"/><stop offset="1" stop-color="${p.bg[1]}"/></linearGradient></defs>
<g clip-path="url(#${i}c)"><rect width="100" height="100" fill="url(#${i}b)"/><circle cx="22" cy="20" r="14" fill="#fff" opacity=".18"/>${back}
<path d="M14 104C15 80 31 71 50 71S85 80 86 104Z" fill="${p.shirt}"/><rect x="43" y="56" width="14" height="18" rx="5" fill="${p.skin}" opacity=".92"/>
<ellipse cx="50" cy="45" rx="16.5" ry="19" fill="${p.skin}"/>${beard}${top}</g>`;
};

// ------------------------------------------------------------------ rings
/* Ring styles per draft. state: "new" (unseen), "seen", "none", "add" (own, no story), "own" (own, has story).
   segs: [ {seen:bool} ] for the segmented ring (draft C). */
K.RING = {
  a: { w: 2.25, gap: 2.25, stops: ["#7C9BFF", "#587AF5", "#8B5CFF"], seenW: 1.5 },
  b: { w: 3, gap: 2.5, stops: ["#2FC1FF", "#587AF5", "#9B5CFF", "#FF4FA3"], seenW: 2, glow: 1 },
  c: { w: 2.25, gap: 2.5, stops: ["#6E8BFF", "#587AF5", "#7C5CFF"], seenW: 1.5, seg: 1 },
};
K.avatar = (p, size, o = {}) => {
  const d = o.draft || "a";
  const R = K.RING[d];
  const state = o.state || "none";
  const i = uid("r");
  const S = size;
  const rw = R.w * (S >= 80 ? 1.5 : S >= 52 ? 1.15 : 1);
  const gap = R.gap * (S >= 80 ? 1.4 : S >= 52 ? 1.1 : 1);
  const inner = S - 2 * (rw + gap);
  const c = S / 2;
  let ring = "";
  const grad = `<linearGradient id="${i}g" x1="0" y1="0" x2="1" y2="1">${R.stops.map((s, k) => `<stop offset="${k / (R.stops.length - 1)}" stop-color="${s}"/>`).join("")}</linearGradient>`;
  const rr = c - rw / 2;
  if (state === "new" || state === "own" || state === "seen" || state === "mixed") {
    const segs = o.segs || (state === "seen" ? [{ seen: 1 }] : [{ seen: 0 }]);
    if (R.seg && segs.length > 1) {
      const n = segs.length, circ = 2 * Math.PI * rr, gapLen = Math.min(circ * 0.035, 5);
      const segLen = circ / n - gapLen;
      ring = segs.map((sg, k) => {
        const off = -((circ / n) * k + gapLen / 2); // segment k starts k/n of the way round, from the top
        return `<circle cx="${c}" cy="${c}" r="${rr}" fill="none" stroke="${sg.seen ? "var(--ring-seen)" : `url(#${i}g)`}" stroke-width="${sg.seen ? R.seenW * 1.15 : rw}" stroke-linecap="butt" stroke-dasharray="${segLen} ${circ - segLen}" stroke-dashoffset="${off}" transform="rotate(-90 ${c} ${c})"/>`;
      }).join("");
    } else if (state === "seen") {
      ring = `<circle cx="${c}" cy="${c}" r="${c - R.seenW / 2 - (rw - R.seenW) / 2}" fill="none" stroke="var(--ring-seen)" stroke-width="${R.seenW}"/>`;
    } else {
      ring = (R.glow && S >= 40 ? `<circle cx="${c}" cy="${c}" r="${rr}" fill="none" stroke="url(#${i}g)" stroke-width="${rw * 2.2}" opacity=".22" filter="url(#${i}bl)"/>` : "") +
        `<circle class="ring-arc" cx="${c}" cy="${c}" r="${rr}" fill="none" stroke="url(#${i}g)" stroke-width="${rw}"/>`;
    }
  }
  const off = rw + gap;
  let badge = "";
  if (state === "add" || o.plus) {
    const br = Math.max(7, S * 0.17);
    const bx = c + (c - br * 0.55) * 0.72, by = c + (c - br * 0.55) * 0.72;
    badge = `<circle cx="${bx}" cy="${by}" r="${br + 2}" fill="var(--knock)"/><circle cx="${bx}" cy="${by}" r="${br}" fill="#4B68D1"/><g transform="translate(${bx - br * 0.62} ${by - br * 0.62}) scale(${(br * 1.24) / 256})" fill="#fff">${window.ICONS.Plus.bold}</g>`;
  }
  let dot = "";
  if (o.status && !badge) {
    const col = { on: "#30D158", idle: "#FF9F0A", dnd: "#FF453A", off: "#8E8E93" }[o.status];
    const dr = Math.max(4.2, inner * 0.14);
    const ang = Math.PI / 4;
    const dx = c + (inner / 2) * Math.cos(ang) * 1.0, dy = c + (inner / 2) * Math.sin(ang) * 1.0;
    dot = `<circle cx="${dx}" cy="${dy}" r="${dr + 2.4}" fill="var(--knock)"/><circle cx="${dx}" cy="${dy}" r="${dr}" fill="${col}"/>`;
  }
  const faceSvg = p.initial
    ? `<circle cx="50" cy="50" r="50" fill="${p.bg}"/><text x="50" y="62" text-anchor="middle" font-size="40" font-weight="700" fill="#fff" font-family="Inter">${esc(p.initial)}</text>`
    : K.face(p);
  return `<svg class="av ${o.cls || ""}" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" data-ring="${state}"><defs>${grad}<filter id="${i}bl" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${rw * 1.2}"/></filter></defs>${ring}<svg x="${off}" y="${off}" width="${inner}" height="${inner}" viewBox="0 0 100 100">${faceSvg}</svg>${dot}${badge}</svg>`;
};

// ------------------------------------------------------------------ flame (StreakIcons.jsx tiers) and badge ilk100 (specialBadgeArt.jsx, efsanevi)
const TIERS = [
  { name: "Kor", c: ["#ffbf7a", "#ff7a3d"], core: "#ffe6bf" },
  { name: "Kıvılcım", c: ["#ffc46a", "#ff8a2a"], core: "#fff0c4" },
  { name: "Alev", c: ["#ffad4d", "#ff5e2a"], core: "#ffe08a", lick: 1 },
  { name: "Ateş", c: ["#ff9440", "#ee3d2c"], core: "#ffd36b", tongues: 1 },
  { name: "Kızıl", c: ["#ff6f45", "#cf1f48"], core: "#ffbe73", tongues: 1 },
];
const OUTER = "M32 5C36.5 15.5 48.5 21.5 48.5 37.5C48.5 49.8 40.8 58.5 32 58.5C23.2 58.5 15.5 49.8 15.5 37.5C15.5 29.5 19.5 24.5 23.8 19.6C24.8 25.4 27 28.6 30 29.8C28.8 21.6 29.6 12.8 32 5Z";
const CORE = "M32 27.5C35.2 33.6 41.2 37.6 41.2 45C41.2 51 37.2 54.6 32 54.6C26.8 54.6 22.8 51 22.8 45C22.8 40 26.6 37 28.9 33.2C30 36.2 31 37.2 32.2 37.4C31.4 34.2 31.4 30.8 32 27.5Z";
const TL = "M19.5 41.5C13 38 11.2 31.6 13.4 25.2C15.4 30.6 18.4 32.8 21 33.8Z";
const TR = "M44.5 41.5C51 38 52.8 31.6 50.6 25.2C48.6 30.6 45.6 32.8 43 33.8Z";
K.flame = (tier = 4, size = 64) => {
  const T = TIERS[tier], i = uid("fl");
  const paths = T.tongues ? [TL, TR, OUTER] : T.lick ? [TR, OUTER] : [OUTER];
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64"><defs><linearGradient id="${i}" x1=".2" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="${T.c[1]}"/><stop offset="1" stop-color="${T.c[0]}"/></linearGradient></defs>${paths.map((d, k) => `<path d="${d}" fill="url(#${i})" ${k < paths.length - 1 ? 'opacity=".9"' : ""}/>`).join("")}<path d="${CORE}" fill="${T.core}" opacity=".92"/></svg>`;
};
const EFS = "M32 3.2c.8 0 1.5.1 2.3.4l19.4 6.6c2 .7 3.3 2.5 3.3 4.6V30c0 13.6-8.6 24.4-23 30.4-1.3.6-2.7.6-4 0C15.6 54.4 7 43.6 7 30V14.8c0-2.1 1.3-3.9 3.3-4.6l19.4-6.6c.8-.3 1.5-.4 2.3-.4z";
K.badge = (size = 64) => {
  const i = uid("bd");
  const s = 1.38, gx = 32 - 12 * s, gy = 30.5 - 12 * s;
  const glyph = (paint) => `<text x="12" y="${13 + 8.6 * 0.36}" text-anchor="middle" font-size="8.6" font-weight="800" letter-spacing="-.4" font-family="Inter" fill="${paint}">100</text><path d="M6.5 17.6h11" fill="none" stroke="${paint}" stroke-width="1.75" stroke-linecap="round"/>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64"><defs><radialGradient id="${i}c" cx="50%" cy="28%" r="78%"><stop offset="0" stop-color="#4a3410"/><stop offset="1" stop-color="#1a1206"/></radialGradient><linearGradient id="${i}r" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#ffe7a6"/><stop offset="1" stop-color="#c98a1b"/></linearGradient><linearGradient id="${i}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".26"/><stop offset=".46" stop-color="#fff" stop-opacity=".05"/><stop offset=".47" stop-color="#fff" stop-opacity="0"/></linearGradient><linearGradient id="${i}gl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6da"/><stop offset="1" stop-color="#ffd36b"/></linearGradient><clipPath id="${i}k"><path d="${EFS}"/></clipPath></defs>
<path d="${EFS}" fill="url(#${i}c)"/><g clip-path="url(#${i}k)"><ellipse cx="32" cy="64" rx="30" ry="14" fill="rgba(255,196,64,.45)" opacity=".55"/><rect width="64" height="64" fill="url(#${i}s)"/></g>
<path d="${EFS}" fill="none" stroke="url(#${i}r)" stroke-width="2.4" stroke-linejoin="round"/><path d="${EFS}" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="1" transform="translate(32 32) scale(.9) translate(-32 -32)"/>
<g transform="translate(${gx} ${gy}) scale(${s})"><g transform="translate(0 .55)" opacity=".45">${glyph("#000")}</g>${glyph(`url(#${i}gl)`)}</g></svg>`;
};

// ------------------------------------------------------------------ abstract sample "photos" (no real photos)
K.photoSunset = () => {
  const i = uid("ph");
  return `<svg class="fill" viewBox="0 0 360 640" preserveAspectRatio="xMidYMid slice"><defs>
<linearGradient id="${i}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2f6b"/><stop offset=".38" stop-color="#9a4f8f"/><stop offset=".62" stop-color="#ff9a6b"/><stop offset=".72" stop-color="#ffcf8a"/></linearGradient>
<radialGradient id="${i}sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff3d6"/><stop offset=".55" stop-color="#ffd08a"/><stop offset="1" stop-color="#ffb070" stop-opacity="0"/></radialGradient>
<linearGradient id="${i}w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e98a7a"/><stop offset="1" stop-color="#1c2350"/></linearGradient>
<filter id="${i}b"><feGaussianBlur stdDeviation="2"/></filter></defs>
<rect width="360" height="640" fill="url(#${i}s)"/><circle cx="210" cy="372" r="96" fill="url(#${i}sun)"/>
<g fill="#fff" opacity=".22" filter="url(#${i}b)"><ellipse cx="80" cy="150" rx="70" ry="10"/><ellipse cx="270" cy="210" rx="60" ry="8"/><ellipse cx="150" cy="260" rx="90" ry="7"/></g>
<path d="M0 410 C60 380 110 392 160 404 C210 416 250 386 300 392 C330 396 350 404 360 408 V640 H0Z" fill="url(#${i}w)"/>
<g stroke="#ffe4b8" stroke-width="3" stroke-linecap="round" opacity=".55"><path d="M170 440h80M182 462h56M190 484h40M198 506h24"/></g>
<path d="M0 520 C40 500 70 506 100 498 L130 470 L150 488 C190 470 220 480 250 466 L262 452 L276 470 C310 470 340 480 360 476 V640 H0Z" fill="#141a3a"/>
<path d="M18 560 l10 -40 l3 0 l10 40Z M300 560 l9 -32 l3 0 l9 32Z" fill="#0d1230"/></svg>`;
};
K.photoCity = () => {
  const i = uid("pc");
  const dots = [[60, 220, 34, "#ff7a59"], [140, 180, 26, "#ffd166"], [250, 240, 40, "#6aa8ff"], [310, 170, 22, "#ff5c9a"], [90, 330, 28, "#7c5cff"], [200, 320, 36, "#ffb347"], [300, 360, 30, "#4dd6c2"], [40, 420, 24, "#ffd166"], [160, 430, 20, "#ff7a59"]];
  return `<svg class="fill" viewBox="0 0 360 640" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="${i}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1030"/><stop offset=".6" stop-color="#1b1640"/><stop offset="1" stop-color="#2a1430"/></linearGradient><filter id="${i}b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9"/></filter></defs>
<rect width="360" height="640" fill="url(#${i}g)"/><g filter="url(#${i}b)">${dots.map(([x, y, r, c]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity=".75"/>`).join("")}</g>
<path d="M0 520 h40 v-70 h30 v40 h24 v-110 h40 v90 h30 v-50 h34 v80 h28 v-130 h44 v110 h26 v-60 h34 v90 h30 V640 H0Z" fill="#070a1f"/>
<g fill="#ffd98a" opacity=".85">${[[50, 470], [60, 486], [104, 420], [112, 444], [104, 468], [150, 450], [214, 430], [222, 456], [258, 410], [266, 436], [276, 462], [318, 470], [326, 494]].map(([x, y]) => `<rect x="${x}" y="${y}" width="5" height="7" rx="1"/>`).join("")}</g></svg>`;
};
K.photoLake = () => {
  const i = uid("pl");
  return `<svg class="fill" viewBox="0 0 360 640" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="${i}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fc8e8"/><stop offset=".5" stop-color="#cfe8d8"/><stop offset="1" stop-color="#3f7a6a"/></linearGradient></defs>
<rect width="360" height="640" fill="url(#${i}g)"/><path d="M0 300 L70 200 L120 260 L190 150 L260 250 L310 210 L360 260 V360 H0Z" fill="#5d8f9e" opacity=".8"/><path d="M0 340 L90 280 L160 330 L240 270 L360 330 V400 H0Z" fill="#3f6f63"/><rect y="400" width="360" height="240" fill="#4f8fa8" opacity=".9"/><g stroke="#e8f6ff" stroke-width="2" opacity=".5"><path d="M40 450h60M150 480h90M60 520h40M220 540h70"/></g></svg>`;
};
K.thumb = (kind) => ({ photo: K.photoSunset, video: K.photoCity, lake: K.photoLake })[kind]();

// ------------------------------------------------------------------ story contents (fill a 9:16 .st box, sized with cqw)
/* All story contents are draft-neutral (the same post looks the same in A / B / C); the chrome differs. */
K.story = (kind, o = {}) => {
  switch (kind) {
    case "photo": return `<div class="sc sc-photo">${K.photoSunset()}${o.caption === false ? "" : `<div class="sc-cap" style="top:${o.capTop || 58}%">Moda'da gün batımı</div>`}</div>`;
    case "lake": return `<div class="sc sc-photo">${K.photoLake()}</div>`;
    case "video": return `<div class="sc sc-photo">${K.photoCity()}<div class="sc-cap sc-cap-sm" style="top:30%">Konser çıkışı</div><div class="sc-vid">${ic("FilmStrip", 12, "fill")}<span>0:07 / 0:15</span></div></div>`;
    case "text": return `<div class="sc sc-text" style="--tb:${o.bg || "linear-gradient(160deg,#5B3FD9 0%,#587AF5 55%,#2FB8D9 100%)"}"><div class="sc-tq">${esc(o.text || "Bu akşam 21:00'de sesli sohbette buluşalım mı? Yeni oyun gecesi.")}</div><div class="sc-tsig">${ic("TextAa", 12)} Yazı</div></div>`;
    case "streak": return `<div class="sc sc-streak"><div class="sc-glow"></div>
<div class="sc-k">GÜNLÜK SERİ</div>
<div class="sc-ring"><div class="sc-av l">${K.avatar(P.ayse, 64, { state: "none" })}</div><div class="sc-fl">${K.flame(4, 92)}</div><div class="sc-av r">${K.avatar(P.mert, 64, { state: "none" })}</div></div>
<div class="sc-n">30</div><div class="sc-names">Ayşe ve Mert</div><div class="sc-sub">15 Kasım'dan beri her gün yazıştılar</div>
<div class="sc-chips">${[3, 7, 14, 30, 50, 100].map((m) => `<span class="${m <= 30 ? "on" : ""}">${m}</span>`).join("")}</div>
<div class="sc-tier">${ic("Fire", 11, "fill")} Kızıl alev · 4. basamak</div></div>`;
    case "badge": return `<div class="sc sc-badge"><div class="sc-rays"></div><div class="sc-k gold">YENİ ROZET</div><div class="sc-bd">${K.badge(150)}</div>
<div class="sc-bn">İlk 100</div><div class="sc-rib">EFSANEVİ</div><div class="sc-ser">#0042 · 100 kişiden biri</div><div class="sc-sub">Descall'ın ilk 100 üyesinden biri · 12 Aralık 2026</div></div>`;
    case "music": return `<div class="sc sc-now"><div class="sc-now-bg"></div><div class="sc-k">ŞU AN DİNLİYOR</div>
<div class="sc-cover"><div class="sc-cover-art">${ic("MusicNotes", 54, "fill")}</div></div>
<div class="sc-song">Kuzey Işıkları</div><div class="sc-art">Lale Kaya · Gece Yolu</div>
<div class="sc-prog"><i style="width:38%"></i></div><div class="sc-time"><span>1:24</span><span>3:40</span></div>
<div class="sc-eq">${[6, 14, 9, 18, 12, 7, 15, 10, 5, 13].map((h) => `<i style="height:${h * 0.32}cqw"></i>`).join("")}</div>
<div class="sc-act">${ic("ChatCircle", 13)} Ne dinliyorsun diye sor</div></div>`;
    case "game": return `<div class="sc sc-now game"><div class="sc-now-bg"></div><div class="sc-k">ŞU AN OYNUYOR</div>
<div class="sc-cover"><div class="sc-cover-art">${ic("GameController", 58, "fill")}</div></div>
<div class="sc-song">Minecraft</div><div class="sc-art">1 sa 12 dk · Hayatta kalma</div>
<div class="sc-act">${ic("UsersThree", 13)} Birlikte oynayalım mı?</div></div>`;
    default: return "";
  }
};
K.KIND_LABEL = { photo: "Fotoğraf", video: "Video", text: "Yazı", streak: "Seri kartı", badge: "Rozet kartı", music: "Şu an · şarkı", game: "Şu an · oyun", lake: "Fotoğraf" };

// ------------------------------------------------------------------ desktop shell (desk nav draft A geometry: 72 px rail + 296 px column)
K.rail = (o = {}) => {
  const srv = [["DT", "#587AF5", "#7C5CFF", 1], ["OG", "#ff7a59", "#ffb347"], ["MZ", "#30b38a", "#5fd0b0"], ["YZ", "#c0396b", "#ff7aa8"], ["AN", "#3d8bff", "#2fc1ff"]];
  return `<div class="rail"><div class="rail-tile is-act">${K.markTile(44)}<i class="rail-pill"></i></div><div class="rail-sep"></div>
${srv.map(([t, a, b, u]) => `<div class="rail-tile"><div class="rail-srv" style="background:linear-gradient(135deg,${a},${b})">${t}</div>${u ? `<i class="rail-dot"></i>` : ""}</div>`).join("")}
<div class="rail-tile"><div class="rail-ghost">${ic("Plus", 20, "bold")}</div></div><div class="rail-tile"><div class="rail-ghost">${ic("Compass", 20)}</div></div></div>`;
};
K.titlebar = () => `<div class="tb"><div class="tb-l">${K.markTile(16)}<span>Descall</span></div><div class="tb-r">${ic("Minus", 14)}${ic("Square", 12)}${ic("X", 14)}</div></div>`;
K.uvp = (d, own = "add") => `<div class="uvp"><div class="uvp-av">${K.avatar(P.me, 40, { draft: d, state: own, status: own === "add" ? null : "on" })}</div><div class="uvp-id"><b>Deniz</b><span>${own === "add" ? "Hikâye ekle" : "Çevrimiçi"}</span></div><div class="uvp-ic">${ic("Microphone", 18)}${ic("Headphones", 18)}${ic("Gear", 18)}</div></div>`;
K.dmRow = (d, p, o = {}) => `<div class="dmr ${o.act ? "is-act" : ""} ${o.menu ? "is-menu" : ""}">${K.avatar(p, 40, { draft: d, state: o.ring || "none", status: o.status, segs: o.segs })}<div class="dmr-t"><div class="dmr-n"><b>${esc(o.name || p.name)}</b><span>${esc(o.time || "")}</span></div><div class="dmr-p">${o.typing ? `<em>yazıyor...</em>` : esc(o.prev || "")}</div></div>${o.unread ? `<i class="dmr-badge">${o.unread}</i>` : ""}</div>`;
K.deskWindow = (theme, { column, main, overlay = "", w = 1200, h = 760, cls = "" }) =>
  `<div class="win th-${theme} ${cls}" style="width:${w}px;height:${h}px"><div class="aurora"></div>${K.titlebar()}<div class="win-body">${K.rail()}<div class="col glass">${column}</div><div class="main glass">${main}</div></div>${overlay}</div>`;
K.homeColumn = (d, rows, o = {}) => `<div class="col-search">${ic("MagnifyingGlass", 15)}<span>Sohbet bul veya başlat</span></div>
<div class="col-nav"><div class="col-row ${o.friendsAct ? "is-act" : ""}">${ic("Users", 19)}<span>Arkadaşlar</span>${o.friendsBadge ? `<i class="dmr-badge">${o.friendsBadge}</i>` : ""}</div><div class="col-row">${ic("Storefront", 19)}<span>Mağaza</span></div>${o.extraNav || ""}</div>
${o.tray || ""}
<div class="col-sec"><span>DİREKT MESAJLAR</span>${ic("Plus", 14, "bold")}</div>
<div class="col-list">${rows}</div>${K.uvp(d, o.own || "add")}`;

/** DM chat main area (floating header pills + messages + floating composer). */
K.dmChat = (d, peer, o = {}) => {
  const msgs = o.msgs || [
    { p: peer, t: "Bugün 18:42", lines: ["Akşam sesli sohbete geliyor musun?", "Yeni oyun gecesi var, Zeynep ve Can da gelecek."] },
    { p: P.me, t: "Bugün 18:44", lines: ["Gelirim. 21:00 gibi girerim."] },
    { p: peer, t: "Bugün 18:45", lines: ["Süper. Bu arada Moda'daki fotoğrafı hikâyeme koydum, bakarsın."] },
  ];
  return `<div class="chat">
<div class="ch-head"><div class="ch-pill ch-peer">${K.avatar(peer, 34, { draft: d, state: o.ring || "new", status: "on", segs: o.segs })}<div><b>${esc(peer.full)}</b><span>${o.peerSub || "Çevrimiçi · yeni hikâye"}</span></div></div><div class="ch-pill ch-acts">${ic("Phone", 18)}${ic("VideoCamera", 18)}${ic("PushPin", 18)}${ic("MagnifyingGlass", 18)}</div></div>
<div class="ch-msgs">${o.top || ""}${msgs.map((m) => `<div class="msg">${K.avatar(m.p, 38, {})}<div class="msg-b"><div class="msg-h"><b>${esc(m.p.name)}</b><span>${m.t}</span></div>${m.lines.map((l) => `<p>${esc(l)}</p>`).join("")}${m.extra || ""}</div></div>`).join("")}</div>
<div class="ch-comp"><div class="cmp-plus">${ic("Plus", 20, "bold")}</div><div class="cmp-field"><span>${esc(peer.name)}'ya mesaj gönder</span><div>${ic("Smiley", 20)}${ic("Microphone", 20)}</div></div></div></div>`;
};

// ------------------------------------------------------------------ iPhone shell
K.phone = (inner, o = {}) => `<div class="phone th-${o.theme || "dark"} ${o.cls || ""}" style="${o.zoom ? `zoom:${o.zoom};` : ""}"><div class="ph-scr">${o.bare ? "" : `<div class="aurora"></div>`}${inner}${o.noStatus ? "" : K.statusBar(o.statusInk)}<div class="ph-island"></div><div class="ph-home ${o.homeDark ? "dark" : ""}"></div></div></div>`;
K.statusBar = (ink = "") => `<div class="ph-status ${ink}"><b>9:41</b><span class="ph-sig"><i></i><i></i><i></i><i></i></span><svg width="17" height="12" viewBox="0 0 17 12"><path d="M8.5 2.5c2.3 0 4.4.9 6 2.4l1.2-1.3C13.8 1.8 11.3.8 8.5.8S3.2 1.8 1.3 3.6l1.2 1.3c1.6-1.5 3.7-2.4 6-2.4Zm0 3.5c1.4 0 2.6.5 3.6 1.4l1.2-1.3a7 7 0 0 0-9.6 0l1.2 1.3c1-.9 2.2-1.4 3.6-1.4Zm0 3.4c.5 0 1 .2 1.3.5L8.5 11.3 7.2 9.9c.3-.3.8-.5 1.3-.5Z" fill="currentColor"/></svg><span class="ph-bat"><i></i></span></div>`;
K.tabBar = (act = 0) => {
  const tabs = [["ChatsCircle", "Sohbetler"], ["HardDrives", "Sunucular"], ["Users", "Arkadaşlar"], ["Compass", "Keşfet"], ["Storefront", "Mağaza"], ["UserCircle", "Sen"]];
  return `<div class="tabbar glass-h"><div class="tab-lens" style="--i:${act}"></div>${tabs.map(([n, l], k) => `<div class="tab ${k === act ? "on" : ""}">${ic(n, 23, k === act ? "fill" : "regular")}<span>${l}</span>${k === 0 ? `<i class="tab-badge">3</i>` : ""}</div>`).join("")}</div>`;
};
K.phRow = (d, p, o = {}) => `<div class="phr">${K.avatar(p, 58, { draft: d, state: o.ring || "none", status: o.status, segs: o.segs })}<div class="phr-t"><div class="phr-n"><b>${esc(o.name || p.full)}</b><span>${esc(o.time || "")}</span></div><div class="phr-p">${o.typing ? "<em>yazıyor...</em>" : esc(o.prev || "")}${o.unread ? `<i class="dmr-badge">${o.unread}</i>` : ""}</div></div></div>`;
K.phHeader = (d, title, o = {}) => `<div class="phh"><div class="phh-bar"><div class="phh-me">${K.avatar(P.me, 38, { draft: d, state: o.own || "add" })}</div><div class="phh-grp glass-c">${ic("SlidersHorizontal", 18)}${ic("Plus", 18, "bold")}</div></div><h1>${title}</h1><div class="phh-search">${ic("MagnifyingGlass", 16)}<span>Ara</span></div></div>`;

// ------------------------------------------------------------------ viewer helpers
K.progress = (n, cur, p = 0.45) => `<div class="vw-prog">${Array.from({ length: n }, (_, k) => `<i><b style="width:${k < cur ? 100 : k === cur ? p * 100 : 0}%"></b></i>`).join("")}</div>`;
K.REACTS = [["Heart", "#FF4D6A"], ["Fire", "#FF8A2A"], ["HandsClapping", "#FFC94D"], ["SmileyWink", "#FFD15C"], ["Sparkle", "#A3B6FF"]];
K.reactBtns = (size = 22) => K.REACTS.map(([n, c]) => `<span class="vw-re" style="--rc:${c}">${ic(n, size, "fill")}</span>`).join("");
K.viewersStack = (ps, size = 22) => `<span class="vstack">${ps.map((p) => K.avatar(p, size, {})).join("")}</span>`;
})();
