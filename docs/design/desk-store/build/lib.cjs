"use strict";
// Shared pieces for the desk store drafts (docs/design/desk-store/draft-*.html).
// The window bar, server rail, home column and user panel are copied verbatim from the
// approved desktop nav draft (docs/design/desktop-nav/draft-a.html) so the left side is
// exactly the same; only the Mağaza row becomes the active one.
const fs = require("fs");
const path = require("path");

const NAV = fs.readFileSync(path.join(__dirname, "..", "..", "desktop-nav", "draft-a.html"), "utf8");

// ---------------------------------------------------------------- shell from the nav draft
function navCss() {
  const a = NAV.slice(NAV.indexOf("<style>") + 7, NAV.indexOf("/* ---------- main area: Başla"));
  const b = NAV.slice(NAV.indexOf("/* ---------- shared: draft switcher"), NAV.indexOf("</style>"));
  return a + b;
}

function navShell() {
  let s = NAV.slice(NAV.indexOf('<div class="win">'), NAV.indexOf('<section class="panel main">'));
  s = s.replace(/<div class="rail-sv">[\s\S]*?<\/nav><\/div>/, "");
  s = s.replace(/<aside class="panel list sv"[\s\S]*?<\/aside>/, "");
  s = s.replace('<div class="nv act">', '<div class="nv">');
  const at = s.indexOf('<span class="lb">Mağaza</span>');
  const start = s.lastIndexOf('<div class="nv">', at);
  s = s.slice(0, start) + '<div class="nv act" aria-current="page">' + s.slice(start + '<div class="nv">'.length);
  s = s.replace('<span class="lb">Mağaza</span><span class="new">YENİ</span>', '<span class="lb">Mağaza</span>');
  return s;
}

// ---------------------------------------------------------------- helpers
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
let UID = 0;
const uid = (p = "g") => `${p}${++UID}`;

// Phosphor-style regular icons (24 grid, 1.8 stroke), same drawing as the nav draft.
const P = {
  search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="M19.6 19.6l-4.3-4.3"/>',
  store: '<path d="M4.3 10v9a1 1 0 0 0 1 1h13.4a1 1 0 0 0 1-1v-9"/><path d="M3.2 9.6L4.8 4.7a1 1 0 0 1 .9-.7h12.6a1 1 0 0 1 .9.7l1.6 4.9z"/><path d="M3.2 9.6a2.9 2.9 0 0 0 5.9 0 2.9 2.9 0 0 0 5.8 0 2.9 2.9 0 0 0 5.9 0"/><path d="M9.6 20v-4.8h4.8V20"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  chevR: '<path d="M9.5 5.5l6.5 6.5-6.5 6.5"/>',
  chevL: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  chevD: '<path d="M6 9.5l6 6 6-6"/>',
  gift: '<rect x="3.5" y="8" width="17" height="4.2" rx="1"/><path d="M5 12.2V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6.8M12 8v12"/><path d="M12 8C10.5 4.5 6.8 4.2 6.8 6.4 6.8 8 9.6 8 12 8zM12 8c1.5-3.5 5.2-3.8 5.2-1.6C17.2 8 14.4 8 12 8z"/>',
  heart: '<path d="M12 19.6s-7.6-4.4-7.6-10A4.1 4.1 0 0 1 12 7.2a4.1 4.1 0 0 1 7.6 2.4c0 5.6-7.6 10-7.6 10z"/>',
  eye: '<path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12z"/><circle cx="12" cy="12" r="3"/>',
  clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3 1.9"/>',
  tag: '<path d="M3.8 12.6V4.8a1 1 0 0 1 1-1h7.8l7.6 7.6a1 1 0 0 1 0 1.4l-7.8 7.8a1 1 0 0 1-1.4 0z"/><circle cx="8.4" cy="8.4" r="1.4"/>',
  sparkle: '<path d="M12 3.6l1.9 5.3 5.3 1.9-5.3 1.9L12 18l-1.9-5.3-5.3-1.9 5.3-1.9z"/>',
  stack: '<path d="M12 3.8l8.4 4.4L12 12.6 3.6 8.2z"/><path d="M3.6 12.2l8.4 4.4 8.4-4.4"/><path d="M3.6 16l8.4 4.4 8.4-4.4"/>',
  package: '<path d="M12 3.4l8 4.3v8.6l-8 4.3-8-4.3V7.7z"/><path d="M4 7.7l8 4.3 8-4.3M12 12v8.6M8 5.5l8 4.3"/>',
  hanger: '<path d="M9.8 6.2a2.2 2.2 0 1 1 3 2l-.8.4v1.2"/><path d="M12 9.8l-8.2 5.6a.9.9 0 0 0 .5 1.6h15.4a.9.9 0 0 0 .5-1.6z"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  sort: '<path d="M7 4.5v15M3.8 7.7L7 4.5l3.2 3.2M17 19.5v-15M13.8 16.3L17 19.5l3.2-3.2"/>',
  image: '<rect x="3.4" y="5" width="17.2" height="14" rx="2"/><path d="M3.8 16.4l4.6-4.6 3.6 3.6 2.6-2.6 5.6 5.4"/><circle cx="15.4" cy="9.4" r="1.5"/>',
  userSpark: '<circle cx="11" cy="9" r="3.6"/><path d="M4.4 19.4c1-3.4 3.6-5.2 6.6-5.2 1.4 0 2.6.4 3.6 1"/><path d="M18.4 12.8l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  palette: '<path d="M12 3.6a8.4 8.4 0 0 0 0 16.8c1.4 0 1.9-1 1.4-2.1-.6-1.2.2-2.5 1.6-2.5h2.2a3.6 3.6 0 0 0 3.6-3.6c0-4.8-3.8-8.6-8.8-8.6z"/><circle cx="7.8" cy="11" r="1.1"/><circle cx="10.6" cy="7.4" r="1.1"/><circle cx="15" cy="7.8" r="1.1"/>',
  brush: '<path d="M14.6 4.4l5 5-7.4 7.4-5-5z"/><path d="M7.2 11.8c-2.6.2-3.4 2.6-3.4 4.6 0 1.4-.6 2.4-1.2 3 2.8.4 6.4-.2 7.6-2.6"/>',
  flag: '<path d="M5.2 21V4.2"/><path d="M5.2 4.6c4.6-2.6 8.2 2.6 13.6 0v9.2c-5.4 2.6-9-2.6-13.6 0"/>',
  textAa: '<path d="M3.4 18.4l4.4-12 4.4 12M5 14h5.6"/><path d="M19.8 18.4v-6.6M19.8 14.6c0-1.8-1-3-2.6-3s-2.8 1.3-2.8 3.4 1.1 3.4 2.8 3.4 2.6-1.3 2.6-3.2"/>',
  chat: '<path d="M4.2 18.6l1.2-3.6a7.8 7.8 0 1 1 3.4 3z"/>',
  presence: '<circle cx="12" cy="12" r="3.4"/><circle cx="12" cy="12" r="7.8" stroke-dasharray="2.4 3"/>',
  aura: '<circle cx="12" cy="12" r="4.6"/><path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4"/>',
  typing: '<path d="M4.4 6.6h15.2a1 1 0 0 1 1 1v8.8a1 1 0 0 1-1 1H9.2l-4.8 3.2V7.6a1 1 0 0 1 1-1z"/><path d="M8.6 12h.01M12 12h.01M15.4 12h.01" stroke-width="2.4"/>',
  smile: '<circle cx="12" cy="12" r="8.6"/><path d="M8.6 14.2c.8 1.4 2 2.1 3.4 2.1s2.6-.7 3.4-2.1"/><path d="M9.2 10h.01M14.8 10h.01" stroke-width="2.2"/>',
  video: '<rect x="3.2" y="6.4" width="12.4" height="11.2" rx="2"/><path d="M15.6 10.4l5.2-3v9.2l-5.2-3z"/>',
  voiceTile: '<rect x="3.4" y="4.6" width="17.2" height="12.4" rx="2.2"/><path d="M8 20.2h8"/><circle cx="12" cy="9.8" r="2.3"/><path d="M8.6 15c.6-1.3 1.9-2 3.4-2s2.8.7 3.4 2"/>',
  wave: '<path d="M4 10v4M7.6 7v10M11.2 4.6v14.8M14.8 8.4v7.2M18.4 6.4v11.2"/>',
  info: '<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.2M12 7.8v.2"/>',
  arrowR: '<path d="M4.8 12h14.4M13.6 6.4l5.6 5.6-5.6 5.6"/>',
  grid: '<rect x="4" y="4" width="6.6" height="6.6" rx="1.4"/><rect x="13.4" y="4" width="6.6" height="6.6" rx="1.4"/><rect x="4" y="13.4" width="6.6" height="6.6" rx="1.4"/><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.4"/>',
  play: '<path d="M8 5.4v13.2l10.4-6.6z" fill="currentColor"/>',
  refresh: '<path d="M19.6 8.6A8 8 0 0 0 5 7.4M4.4 15.4A8 8 0 0 0 19 16.6"/><path d="M19.8 4.2v4.6h-4.6M4.2 19.8v-4.6h4.6"/>',
  lock: '<rect x="5" y="10.4" width="14" height="10" rx="2"/><path d="M8.2 10.4V8a3.8 3.8 0 0 1 7.6 0v2.4"/>',
  fire: '<path d="M12 21c3.6 0 6-2.4 6-5.8 0-3.8-3-5.4-3.8-9-1 2-1.8 3-3 3.6.2-2.8-.8-4.8-2.8-6.6.4 4.2-4.4 6.2-4.4 12 0 3.4 2.4 5.8 6 5.8z"/>',
  mic: '<rect x="9" y="3.2" width="6" height="11" rx="3"/><path d="M5.6 11a6.4 6.4 0 0 0 12.8 0M12 17.4v3.4"/>',
  undo: '<path d="M8.4 5.6L4.4 9.6l4 4"/><path d="M4.6 9.6h9.8a5.2 5.2 0 0 1 0 10.4H9.6"/>',
  shield: '<path d="M12 3.2l7.4 2.9v5.6c0 4.5-3.1 7.8-7.4 9.2-4.3-1.4-7.4-4.7-7.4-9.2V6.1z"/><path d="M9.2 12.1l2 2 3.8-3.8"/>',
  bookmark: '<path d="M6.4 3.8h11.2a.8.8 0 0 1 .8.8v15.6l-6.4-4-6.4 4V4.6a.8.8 0 0 1 .8-.8z"/>',
};
const ic = (n, s = 18, cls = "") =>
  `<svg class="ic${cls ? " " + cls : ""}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;

// ---------------------------------------------------------------- catalog (real names / prices from the shop2 catalog)
const RARITY = {
  common: { tr: "Yaygın", c: "#9AA3B8" },
  rare: { tr: "Nadir", c: "#5BA8FF" },
  epic: { tr: "Destansı", c: "#B07CFF" },
  legendary: { tr: "Efsanevi", c: "#F6B44A" },
  mythic: { tr: "Mitik", c: "#FF6FA8" },
};

// Every live shop category (lib/shopCategories.js SHOP_CATEGORY_TABS + the Market 2.0 voice
// pieces). Removed for good and never shown: avatar frames, profile badges, profile
// backgrounds, profile titles, sound packs.
const CATS = [
  { id: "banner", tr: "Bannerlar", one: "Banner", n: 87, ic: "image" },
  { id: "avatar_effect", tr: "Avatar Efektleri", one: "Avatar efekti", n: 48, ic: "userSpark" },
  { id: "profile_color", tr: "Kart Renkleri", one: "Kart rengi", n: 39, ic: "palette" },
  { id: "theme", tr: "Temalar", one: "Tema", n: 38, ic: "brush" },
  { id: "countries", tr: "Ülkeler", one: "Ülke bayrağı", n: 245, ic: "flag" },
  { id: "name_effect", tr: "İsim Efektleri", one: "İsim efekti", n: 54, ic: "textAa" },
  { id: "chat_bubble", tr: "Balonlar", one: "Sohbet balonu", n: 88, ic: "chat" },
  { id: "presence_flare", tr: "Durum Işıkları", one: "Durum ışığı", n: 30, ic: "presence" },
  { id: "profile_aura", tr: "Auralar", one: "Aura", n: 54, ic: "aura" },
  { id: "typing_flare", tr: "Yazma Efektleri", one: "Yazma efekti", n: 16, ic: "typing" },
  { id: "reaction_burst", tr: "Tepkiler", one: "Tepki patlaması", n: 16, ic: "smile" },
  { id: "call_overlay", tr: "Arama Kaplamaları", one: "Arama kaplaması", n: 16, ic: "video" },
  { id: "voice_tile", tr: "Ses Kutuları", one: "Ses kutusu", n: 48, ic: "voiceTile" },
  { id: "join_sound", tr: "Katılma Sesleri", one: "Katılma sesi", n: 40, ic: "wave" },
];
const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));
const TOTAL = CATS.reduce((s, c) => s + c.n, 0);

// ---------------------------------------------------------------- scenes (banners, voice tiles, set art)
const SCENES = {
  village: { sky: ["#121A45", "#38407F"], stars: 1, moon: [236, 48, 9, "#F3EFFF"] },
  harbor: { sky: ["#0B1834", "#2A4D80"], stars: 1, moon: [70, 28, 9, "#E8F6FF"] },
  aurora: { sky: ["#061127", "#173058"], stars: 1 },
  neon: { sky: ["#170A2C", "#45195C"], stars: 0, moon: [252, 26, 8, "#FFE7F8"] },
  dunes: { sky: ["#F5A964", "#7B3B71"], stars: 0, sun: [150, 92, 30, "#FFE1A0"] },
  forest: { sky: ["#0C261F", "#1F5848"], stars: 0, moon: [60, 26, 8, "#EAFFE0"] },
  lava: { sky: ["#170707", "#4D160F"], stars: 0 },
  fields: { sky: ["#FFD88E", "#EE8759"], stars: 0, sun: [228, 74, 22, "#FFF2C4"] },
  mist: { sky: ["#1C1240", "#5A3C8C"], stars: 1, moon: [214, 30, 11, "#EDE3FF"] },
  ocean: { sky: ["#04182B", "#0E4C6E"], stars: 1 },
  cherry: { sky: ["#2A1B48", "#9C5B8F"], stars: 1, moon: [70, 30, 9, "#FFE9F6"] },
};

function starsSVG(seed, n = 26, w = 300, h = 80) {
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  let out = "";
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, r = rnd() * 0.9 + 0.35, o = rnd() * 0.6 + 0.3;
    out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#fff" opacity="${o.toFixed(2)}"/>`;
  }
  return out;
}

function sceneBody(name, id) {
  switch (name) {
    case "village":
      return `<path d="M0 106 Q70 78 150 98 T300 88 V150 H0Z" fill="#AFC0EE"/><path d="M0 122 Q90 100 180 118 T300 112 V150H0Z" fill="#DCE6FF"/>
<g fill="#1E2A58"><path d="M30 104 l9 -22 9 22z"/><path d="M262 96 l8 -20 8 20z"/><path d="M280 100 l7 -17 7 17z"/></g>
<g fill="#fff" opacity=".85"><path d="M36 88 l3 -6 3 6z"/><path d="M267 81 l3 -5 3 5z"/></g>
<g><rect x="96" y="92" width="26" height="18" fill="#2B2F5E"/><path d="M92 94 L109 80 L126 94Z" fill="#EAF0FF"/><rect x="103" y="98" width="6" height="6" fill="#FFC864"/><rect x="113" y="98" width="5" height="6" fill="#FFC864" opacity=".8"/>
<rect x="150" y="100" width="22" height="15" fill="#2B2F5E"/><path d="M146 102 L161 90 L176 102Z" fill="#EAF0FF"/><rect x="156" y="105" width="6" height="5" fill="#FFC864"/>
<rect x="196" y="94" width="18" height="14" fill="#2B2F5E"/><path d="M193 96 L205 85 L217 96Z" fill="#EAF0FF"/><rect x="201" y="99" width="5" height="5" fill="#FFC864"/></g>
<circle cx="140" cy="112" r="16" fill="url(#${id}gl)"/><rect x="139" y="104" width="2" height="16" fill="#3A3F6E"/><rect x="136.5" y="100" width="7" height="6" rx="1.5" fill="#FFD27A"/>`;
    case "harbor":
      return `<rect x="0" y="100" width="300" height="50" fill="#0A2142"/><g stroke="#5A8AC8" stroke-width="1" opacity=".55"><path d="M10 110h40M80 116h60M170 108h50M230 122h55M30 128h70M150 134h40"/></g>
<path d="M232 62 L120 36 L120 82Z" fill="#BFF6FF" opacity=".16"/><rect x="228" y="58" width="11" height="44" fill="#E8F6FF"/><rect x="228" y="72" width="11" height="6" fill="#C84A4A"/><rect x="228" y="88" width="11" height="6" fill="#C84A4A"/><rect x="226" y="52" width="15" height="7" rx="2" fill="#2B3A6A"/><circle cx="233.5" cy="55.5" r="3" fill="#FFF3B0"/>
<path d="M0 100 h90 v6 h-90z" fill="#14294F"/><g fill="#14294F"><rect x="18" y="86" width="5" height="14"/><rect x="62" y="88" width="5" height="12"/></g>`;
    case "aurora":
      return `<path d="M-10 58 C50 18 110 76 170 36 S260 54 310 24" fill="none" stroke="url(#${id}au)" stroke-width="22" stroke-linecap="round" opacity=".5"/><path d="M-10 74 C60 44 120 88 190 56 S270 70 310 46" fill="none" stroke="url(#${id}au)" stroke-width="10" stroke-linecap="round" opacity=".35"/>
<path d="M0 118 L46 82 L84 108 L132 66 L182 104 L232 74 L300 110 V150 H0Z" fill="#0F2240"/><path d="M132 66 L144 76 L136 77 L126 72Z M232 74 L242 82 L234 82Z M46 82 L54 88 L44 88Z" fill="#DDE9FF" opacity=".8"/><path d="M0 130 Q100 112 200 128 T300 124 V150H0Z" fill="#081528"/>`;
    case "neon":
      return `<g fill="#26123E"><rect x="0" y="62" width="44" height="88"/><rect x="48" y="44" width="40" height="106"/><rect x="92" y="70" width="36" height="80"/><rect x="132" y="38" width="46" height="112"/><rect x="182" y="58" width="38" height="92"/><rect x="224" y="48" width="42" height="102"/><rect x="270" y="72" width="30" height="78"/></g>
<g fill="#FFB8F0" opacity=".55"><rect x="8" y="72" width="5" height="5"/><rect x="20" y="86" width="5" height="5"/><rect x="58" y="56" width="5" height="5"/><rect x="70" y="74" width="5" height="5"/><rect x="142" y="52" width="5" height="5"/><rect x="160" y="70" width="5" height="5"/><rect x="234" y="62" width="5" height="5"/><rect x="250" y="84" width="5" height="5"/></g>
<rect x="52" y="96" width="32" height="10" rx="3" fill="none" stroke="#FF4FD8" stroke-width="2"/><rect x="138" y="82" width="34" height="10" rx="3" fill="none" stroke="#35E0F0" stroke-width="2"/><rect x="228" y="100" width="34" height="10" rx="3" fill="none" stroke="#FFD25A" stroke-width="2"/>
<rect x="0" y="126" width="300" height="24" fill="#1A0B2C"/><g opacity=".5"><rect x="52" y="132" width="32" height="3" fill="#FF4FD8"/><rect x="138" y="136" width="34" height="3" fill="#35E0F0"/><rect x="228" y="133" width="34" height="3" fill="#FFD25A"/></g>`;
    case "dunes":
      return `<path d="M0 104 Q70 76 150 100 T300 90 V150 H0Z" fill="#C8743E"/><path d="M0 124 Q100 100 200 122 T300 116 V150H0Z" fill="#9A4E33"/><path d="M0 138 Q120 126 300 140 V150H0Z" fill="#6E3328"/>`;
    case "forest":
      return `<g fill="#123A2E">${[0, 26, 52, 78, 104, 130, 156, 182, 208, 234, 260, 286].map((x, i) => `<path d="M${x} 150 L${x + 14} ${86 + (i % 3) * 10} L${x + 28} 150Z"/>`).join("")}</g>
<g fill="#0A231B">${[12, 44, 90, 140, 196, 244, 280].map((x, i) => `<path d="M${x} 150 L${x + 16} ${104 + (i % 2) * 8} L${x + 32} 150Z"/>`).join("")}</g>
<g fill="#E8FF8A">${[[40, 70], [96, 58], [150, 76], [206, 64], [252, 84], [120, 96], [70, 92]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8"/><circle cx="${x}" cy="${y}" r="5" opacity=".18"/>`).join("")}</g>`;
    case "lava":
      return `<path d="M40 150 L132 58 L168 58 L262 150Z" fill="#241010"/><path d="M132 58 Q150 48 168 58" fill="#FF7A2A" opacity=".8"/><path d="M150 58 C146 84 168 96 152 118 S140 140 160 150" fill="none" stroke="#FF6A2A" stroke-width="5" stroke-linecap="round"/><path d="M150 58 C146 84 168 96 152 118 S140 140 160 150" fill="none" stroke="#FFD25A" stroke-width="1.6" stroke-linecap="round"/>
<path d="M0 132 Q80 120 150 136 T300 128 V150H0Z" fill="#160808"/><circle cx="150" cy="54" r="26" fill="#FF6A2A" opacity=".14"/>`;
    case "fields":
      return `<path d="M0 100 Q75 88 150 98 T300 94 V150H0Z" fill="#E0AE45"/><path d="M0 116 Q90 104 180 116 T300 110 V150H0Z" fill="#C38E2C"/><path d="M0 134 Q100 124 200 136 T300 132 V150H0Z" fill="#9C6C1F"/><g stroke="#FFE7A6" stroke-width="1" opacity=".5"><path d="M20 120l6-8M60 124l6-8M110 122l6-8M170 126l6-8M230 120l6-8M270 124l6-8"/></g>`;
    case "mist":
      return `<path d="M0 98 Q60 80 130 96 T300 86 V150 H0Z" fill="#3B2A6E" opacity=".9"/><path d="M0 116 Q100 98 200 114 T300 108 V150H0Z" fill="#2A1D52"/><path d="M-10 104 C60 92 140 116 310 98" stroke="#C8B6FF" stroke-width="10" opacity=".18" fill="none"/><path d="M-10 126 C80 116 180 136 310 120" stroke="#C8B6FF" stroke-width="8" opacity=".14" fill="none"/>`;
    case "ocean":
      return `<rect x="0" y="86" width="300" height="64" fill="#06314A"/><g fill="#7FF7E6" opacity=".55"><circle cx="60" cy="110" r="2"/><circle cx="128" cy="98" r="1.6"/><circle cx="210" cy="120" r="2.2"/><circle cx="250" cy="102" r="1.4"/></g><path d="M200 60 q8 -12 16 0 v8 q-3 -3 -4 4 q-2 -6 -4 0 q-2 -6 -4 0 q-1 -7 -4 -4z" fill="#FF9AD8" opacity=".85"/><path d="M0 138 Q60 120 110 134 T220 128 T300 136 V150H0Z" fill="#0B2235"/><g stroke="#FF7AA8" stroke-width="2.4" stroke-linecap="round" fill="none"><path d="M40 150 v-18 m0 6 l-6 -6 m6 2 l6 -7"/><path d="M262 150 v-14 m0 4 l-5 -5 m5 1 l5 -6"/></g>`;
    case "cherry":
      return `<path d="M0 112 Q80 96 160 110 T300 104 V150H0Z" fill="#3C2552"/><rect x="0" y="122" width="300" height="28" fill="#4A2F66" opacity=".8"/><path d="M226 150 C228 120 238 100 262 88" stroke="#2A1838" stroke-width="5" fill="none"/><g fill="#FFB3D9">${[[252, 82], [266, 76], [276, 90], [244, 92], [284, 78], [260, 96]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" opacity=".8"/>`).join("")}</g>`;
    default:
      return "";
  }
}

function sceneSVG(name, { cls = "", ratio = "slice", vb = "0 0 300 150", align = "xMidYMid" } = {}) {
  const s = SCENES[name] || SCENES.village;
  const id = uid("s");
  const cel = s.moon
    ? `<circle cx="${s.moon[0]}" cy="${s.moon[1]}" r="${s.moon[2] * 2.2}" fill="${s.moon[3]}" opacity=".12"/><circle cx="${s.moon[0]}" cy="${s.moon[1]}" r="${s.moon[2]}" fill="${s.moon[3]}"/>`
    : s.sun
      ? `<circle cx="${s.sun[0]}" cy="${s.sun[1]}" r="${s.sun[2] * 1.8}" fill="${s.sun[3]}" opacity=".25"/><circle cx="${s.sun[0]}" cy="${s.sun[1]}" r="${s.sun[2]}" fill="${s.sun[3]}"/>`
      : "";
  return `<svg class="scene ${cls}" viewBox="${vb}" preserveAspectRatio="${align} ${ratio}" aria-hidden="true"><defs><linearGradient id="${id}sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.sky[0]}"/><stop offset="1" stop-color="${s.sky[1]}"/></linearGradient><linearGradient id="${id}au" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3BF0A8"/><stop offset=".55" stop-color="#5AD8FF"/><stop offset="1" stop-color="#A77BFF"/></linearGradient><radialGradient id="${id}gl"><stop offset="0" stop-color="#FFD27A" stop-opacity=".7"/><stop offset="1" stop-color="#FFD27A" stop-opacity="0"/></radialGradient></defs><rect width="300" height="150" fill="url(#${id}sk)"/>${s.stars ? starsSVG(name.length + 3) : ""}${cel}${sceneBody(name, id)}</svg>`;
}

// ---------------------------------------------------------------- avatar + effects (geometry: lib/avatarEffectGeometry.js)
function avatarFx(fx, cx, cy, r, { initials = "DY", ring = ["#7BA2FF", "#C5B5FF"] } = {}) {
  const id = uid("a");
  const gap = Math.max(1, r * 2 * 0.05), w = Math.max(2, r * 2 * 0.07);
  const rr = r + gap + w / 2;
  const pts = (n, rad, off = 0) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + off;
    return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad];
  });
  let extra = "";
  if (fx === "sparks") extra = pts(8, rr, 0.3).map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(i % 2 ? w * 0.45 : w * 0.7).toFixed(2)}" fill="${ring[1]}"/>`).join("");
  if (fx === "snow") extra = pts(10, rr, 0.15).map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(w * (i % 3 ? 0.35 : 0.6)).toFixed(2)}" fill="#fff"/>`).join("");
  if (fx === "fireflies") extra = pts(6, rr, 0.6).map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(w * 1.4).toFixed(2)}" fill="#E8FF8A" opacity=".22"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(w * 0.5).toFixed(2)}" fill="#F4FFB8"/>`).join("");
  if (fx === "bolt") {
    const z = Array.from({ length: 25 }, (_, i) => { const a = (i / 24) * Math.PI * 2; const rad = rr + (i % 2 ? w * 0.45 : -w * 0.45); return `${(cx + Math.cos(a) * rad).toFixed(1)},${(cy + Math.sin(a) * rad).toFixed(1)}`; }).join(" ");
    extra = `<polyline points="${z}" fill="none" stroke="#E9F4FF" stroke-width="${(w * 0.32).toFixed(2)}" stroke-linejoin="round"/>`;
  }
  if (fx === "sweep") extra = `<path d="M${cx} ${cy - rr} A${rr} ${rr} 0 0 1 ${(cx + rr * 0.87).toFixed(1)} ${(cy - rr * 0.5).toFixed(1)}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" opacity=".9"/><circle cx="${cx}" cy="${cy - rr}" r="${(w * 0.75).toFixed(2)}" fill="#FFF3B0"/>`;
  if (fx === "leaves") extra = pts(7, rr, 0.2).map(([x, y], i) => `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(w * 0.9).toFixed(2)}" ry="${(w * 0.45).toFixed(2)}" fill="${i % 2 ? "#FFB45C" : "#FF6A3D"}" transform="rotate(${i * 51} ${x.toFixed(1)} ${y.toFixed(1)})"/>`).join("");
  const ringStroke = fx === "none" ? "" : `<circle cx="${cx}" cy="${cy}" r="${rr.toFixed(2)}" fill="none" stroke="url(#${id}r)" stroke-width="${w.toFixed(2)}"/>`;
  return `<defs><linearGradient id="${id}av" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6E8CFF"/><stop offset="1" stop-color="#4A3FC4"/></linearGradient><linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${ring[0]}"/><stop offset="1" stop-color="${ring[1]}"/></linearGradient></defs>${ringStroke}<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}av)"/><text x="${cx}" y="${(cy + r * 0.22).toFixed(1)}" text-anchor="middle" font-family="Inter,sans-serif" font-size="${(r * 0.62).toFixed(1)}" font-weight="700" fill="#fff">${initials}</text>${extra}`;
}

// ---------------------------------------------------------------- flags (simple shapes, never emoji)
function starPts(cx, cy, R, rot = -90) {
  const r = R * 0.382;
  return Array.from({ length: 10 }, (_, i) => {
    const a = ((rot + i * 36) * Math.PI) / 180, rad = i % 2 ? r : R;
    return `${(cx + Math.cos(a) * rad).toFixed(2)},${(cy + Math.sin(a) * rad).toFixed(2)}`;
  }).join(" ");
}
function flagShapes(code) {
  switch (code) {
    case "TR": return `<rect width="30" height="20" fill="#E30A17"/><circle cx="10.6" cy="10" r="5" fill="#fff"/><circle cx="11.85" cy="10" r="4" fill="#E30A17"/><polygon points="${starPts(15.6, 10, 2.1, 180)}" fill="#fff"/>`;
    case "DE": return `<rect width="30" height="6.67" fill="#1A1A1A"/><rect y="6.67" width="30" height="6.67" fill="#DD0000"/><rect y="13.33" width="30" height="6.67" fill="#FFCE00"/>`;
    case "JP": return `<rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="6" fill="#BC002D"/>`;
    case "FR": return `<rect width="10" height="20" fill="#0055A4"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20" fill="#EF4135"/>`;
    case "IT": return `<rect width="10" height="20" fill="#009246"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20" fill="#CE2B37"/>`;
    case "AZ": return `<rect width="30" height="6.67" fill="#00B5E2"/><rect y="6.67" width="30" height="6.67" fill="#EF3340"/><rect y="13.33" width="30" height="6.67" fill="#509E2F"/><circle cx="14.2" cy="10" r="2.5" fill="#fff"/><circle cx="14.85" cy="10" r="2" fill="#EF3340"/><polygon points="${starPts(17.3, 10, 1.1)}" fill="#fff"/>`;
    case "NL": return `<rect width="30" height="6.67" fill="#AE1C28"/><rect y="6.67" width="30" height="6.67" fill="#fff"/><rect y="13.33" width="30" height="6.67" fill="#21468B"/>`;
    case "BR": return `<rect width="30" height="20" fill="#009C3B"/><polygon points="15,2.4 27.4,10 15,17.6 2.6,10" fill="#FFDF00"/><circle cx="15" cy="10" r="4.6" fill="#002776"/>`;
    case "UA": return `<rect width="30" height="10" fill="#0057B7"/><rect y="10" width="30" height="10" fill="#FFD700"/>`;
    case "KR": return `<rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="5" fill="#CD2E3A"/><path d="M10 10a5 5 0 0 0 10 0a2.5 2.5 0 0 0-5 0a2.5 2.5 0 0 1-5 0z" fill="#0047A0"/>`;
    default: return `<rect width="30" height="20" fill="#888"/>`;
  }
}
const flagSVG = (code, w = 30, h = 20) => `<svg class="flag" width="${w}" height="${h}" viewBox="0 0 30 20" aria-hidden="true"><clipPath id="fc${code}${w}"><rect width="30" height="20" rx="2.6"/></clipPath><g clip-path="url(#fc${code}${w})">${flagShapes(code)}</g></svg>`;

// ---------------------------------------------------------------- item art (viewBox 160x100)
const OBJ = (inner, bg) => `<div class="art" style="background:${bg}"><svg viewBox="0 0 160 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${inner}</svg></div>`;
const DARKBG = (c = "88,122,246") => `radial-gradient(70% 90% at 50% 40%,rgba(${c},.34),transparent 70%),linear-gradient(160deg,#1B1E33,#12131F)`;

function art(it) {
  const p = it.p || {};
  switch (it.cat) {
    case "banner":
      return `<div class="art">${sceneSVG(p.scene)}</div>`;
    case "avatar_effect":
      return OBJ(`<svg x="30" y="0" width="100" height="100" viewBox="0 0 100 100" overflow="visible">${avatarFx(p.fx, 50, 50, 30, { ring: p.ring })}</svg>`, DARKBG(p.glow || "88,122,246"));
    case "profile_color": {
      const id = uid("pc");
      return OBJ(`<defs><linearGradient id="${id}" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="${p.a}"/><stop offset="1" stop-color="${p.b}"/></linearGradient></defs><rect x="38" y="10" width="84" height="80" rx="11" fill="url(#${id})"/><rect x="38" y="10" width="84" height="24" rx="11" fill="#fff" opacity=".10"/><circle cx="57" cy="36" r="11" fill="#5F7CF2" stroke="${p.a}" stroke-width="3"/><text x="57" y="40" text-anchor="middle" font-family="Inter,sans-serif" font-size="8.5" font-weight="700" fill="#fff">DY</text><rect x="46" y="54" width="48" height="6" rx="3" fill="#fff" opacity=".92"/><rect x="46" y="65" width="32" height="4.5" rx="2.2" fill="#fff" opacity=".5"/><rect x="46" y="75" width="22" height="8" rx="4" fill="${p.acc}"/>`, `linear-gradient(160deg,#1C1F31,#12131D)`);
    }
    case "theme": {
      const id = uid("th");
      return OBJ(`<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.a}"/><stop offset="1" stop-color="${p.b}"/></linearGradient><radialGradient id="${id}r" cx=".15" cy=".1" r=".8"><stop offset="0" stop-color="${p.acc}" stop-opacity=".55"/><stop offset="1" stop-color="${p.acc}" stop-opacity="0"/></radialGradient></defs><rect x="14" y="12" width="132" height="76" rx="9" fill="url(#${id})"/><rect x="14" y="12" width="132" height="76" rx="9" fill="url(#${id}r)"/><rect x="19" y="18" width="13" height="64" rx="5" fill="#fff" opacity=".10"/><rect x="21.5" y="21" width="8" height="8" rx="3" fill="${p.acc}"/><rect x="21.5" y="32" width="8" height="8" rx="3" fill="#fff" opacity=".28"/><rect x="21.5" y="43" width="8" height="8" rx="3" fill="#fff" opacity=".2"/><rect x="35" y="18" width="36" height="64" rx="5" fill="#fff" opacity=".08"/><rect x="39" y="24" width="26" height="4" rx="2" fill="#fff" opacity=".55"/><rect x="39" y="33" width="20" height="3" rx="1.5" fill="#fff" opacity=".3"/><rect x="39" y="41" width="24" height="3" rx="1.5" fill="#fff" opacity=".3"/><rect x="39" y="49" width="18" height="3" rx="1.5" fill="#fff" opacity=".3"/><rect x="76" y="18" width="64" height="64" rx="5" fill="#000" opacity=".12"/><rect x="82" y="30" width="34" height="9" rx="4.5" fill="#fff" opacity=".22"/><rect x="98" y="44" width="36" height="9" rx="4.5" fill="${p.acc}"/><rect x="82" y="58" width="28" height="9" rx="4.5" fill="#fff" opacity=".22"/><rect x="82" y="72" width="52" height="5" rx="2.5" fill="#fff" opacity=".14"/>`, `linear-gradient(160deg,#1C1F31,#12131D)`);
    }
    case "countries":
      return `<div class="art art-flag" style="background:radial-gradient(70% 80% at 50% 40%,rgba(255,255,255,.08),transparent 70%),linear-gradient(160deg,#1E2133,#14151F)">${flagSVG(p.code, 60, 40)}</div>`;
    case "name_effect": {
      const id = uid("ne");
      return OBJ(`<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0">${p.stops.map((c, i) => `<stop offset="${(i / (p.stops.length - 1)).toFixed(2)}" stop-color="${c}"/>`).join("")}</linearGradient><filter id="${id}f" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="4"/></filter></defs><text x="80" y="58" text-anchor="middle" font-family="Inter,sans-serif" font-size="30" font-weight="800" letter-spacing="-1" fill="url(#${id})" filter="url(#${id}f)" opacity=".55">Deniz</text><text x="80" y="58" text-anchor="middle" font-family="Inter,sans-serif" font-size="30" font-weight="800" letter-spacing="-1" fill="url(#${id})">Deniz</text><text x="80" y="76" text-anchor="middle" font-family="Inter,sans-serif" font-size="9" font-weight="500" fill="#fff" opacity=".45">@deniz</text>`, DARKBG(p.glow || "120,120,200"));
    }
    case "chat_bubble": {
      const id = uid("cb");
      return OBJ(`<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.a}"/><stop offset="1" stop-color="${p.b}"/></linearGradient></defs><rect x="16" y="18" width="78" height="22" rx="11" fill="#2A2D40"/><text x="26" y="32.5" font-family="Inter,sans-serif" font-size="8.5" font-weight="500" fill="#DDE2F5">Akşam seste miyiz?</text><rect x="58" y="50" width="86" height="28" rx="14" fill="url(#${id})" stroke="${p.edge}" stroke-width="1.4"/><text x="101" y="68" text-anchor="middle" font-family="Inter,sans-serif" font-size="10" font-weight="600" fill="${p.ink || "#fff"}">Görüşürüz</text>${p.deco ? `<circle cx="140" cy="50" r="3.2" fill="${p.edge}"/><circle cx="146" cy="56" r="1.6" fill="${p.edge}" opacity=".7"/>` : ""}`, DARKBG(p.glow || "88,122,246"));
    }
    case "presence_flare": {
      const sx = 92, sy = 66;
      const halo = p.kind === "orbit"
        ? `<circle cx="${sx}" cy="${sy}" r="12" fill="none" stroke="${p.c}" stroke-width="1.2" stroke-dasharray="2 3"/><circle cx="${sx + 12}" cy="${sy}" r="2.2" fill="${p.c}"/><circle cx="${sx - 8.5}" cy="${sy - 8.5}" r="1.6" fill="${p.c2 || p.c}"/>`
        : p.kind === "eclipse"
          ? `<circle cx="${sx}" cy="${sy}" r="13" fill="${p.c}" opacity=".22"/><circle cx="${sx}" cy="${sy}" r="10" fill="${p.c}" opacity=".5"/>`
          : `<circle cx="${sx}" cy="${sy}" r="15" fill="none" stroke="${p.c}" stroke-width="1" opacity=".3"/><circle cx="${sx}" cy="${sy}" r="11" fill="none" stroke="${p.c}" stroke-width="1.4" opacity=".55"/>`;
      return OBJ(`<svg x="30" y="0" width="100" height="100" viewBox="0 0 100 100">${avatarFx("none", 50, 46, 26)}</svg>${halo}<circle cx="${sx}" cy="${sy}" r="7.4" fill="#1D1F2C"/><circle cx="${sx}" cy="${sy}" r="5.4" fill="${p.kind === "eclipse" ? "#111" : p.c}"/>`, DARKBG(p.glow || "59,214,113"));
    }
    case "profile_aura": {
      const id = uid("au");
      return OBJ(`<defs><filter id="${id}" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="5"/></filter><linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.a}"/><stop offset="1" stop-color="${p.b}"/></linearGradient></defs><rect x="40" y="14" width="80" height="72" rx="12" fill="none" stroke="url(#${id}g)" stroke-width="7" filter="url(#${id})"/><rect x="40" y="14" width="80" height="72" rx="12" fill="#1C1E2E"/><rect x="40" y="14" width="80" height="72" rx="12" fill="none" stroke="url(#${id}g)" stroke-width="1.3"/><circle cx="58" cy="36" r="10" fill="#5F7CF2"/><text x="58" y="39.5" text-anchor="middle" font-family="Inter,sans-serif" font-size="8" font-weight="700" fill="#fff">DY</text><rect x="48" y="53" width="44" height="5.5" rx="2.7" fill="#fff" opacity=".9"/><rect x="48" y="63" width="30" height="4" rx="2" fill="#fff" opacity=".45"/><rect x="48" y="72" width="52" height="4" rx="2" fill="#fff" opacity=".25"/>`, `linear-gradient(160deg,#181A2A,#101119)`);
    }
    case "typing_flare": {
      const dots = [0, 1, 2].map((i) => `<circle cx="${70 + i * 10}" cy="52" r="3.4" fill="${p.c}" opacity="${1 - i * 0.22}"/>`).join("");
      const deco = p.deco === "snow"
        ? [[104, 36], [112, 46], [100, 30]].map(([x, y]) => `<polygon points="${starPts(x, y, 2.6)}" fill="#fff" opacity=".85"/>`).join("")
        : p.deco === "spark"
          ? [[104, 38], [110, 46], [114, 34]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${1.6 - i * 0.3}" fill="${p.c2 || p.c}"/>`).join("")
          : `<path d="M104 34 l10 -6" stroke="${p.c2 || p.c}" stroke-width="2" stroke-linecap="round"/><circle cx="114" cy="28" r="2.4" fill="${p.c2 || p.c}"/>`;
      return OBJ(`<circle cx="44" cy="52" r="10" fill="#5F7CF2"/><text x="44" y="55.5" text-anchor="middle" font-family="Inter,sans-serif" font-size="8" font-weight="700" fill="#fff">DY</text><rect x="58" y="40" width="44" height="24" rx="12" fill="#2A2D40"/>${dots}${deco}<text x="58" y="80" font-family="Inter,sans-serif" font-size="8.5" font-weight="500" fill="#fff" opacity=".6">Deniz yazıyor</text>`, DARKBG(p.glow || "88,122,246"));
    }
    case "reaction_burst": {
      const rays = Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2, r1 = 20, r2 = i % 2 ? 28 : 33;
        return `<path d="M${(80 + Math.cos(a) * r1).toFixed(1)} ${(50 + Math.sin(a) * r1 * 0.8).toFixed(1)} L${(80 + Math.cos(a) * r2).toFixed(1)} ${(50 + Math.sin(a) * r2 * 0.8).toFixed(1)}" stroke="${i % 2 ? p.c2 || p.c : p.c}" stroke-width="2.2" stroke-linecap="round"/>`;
      }).join("");
      return OBJ(`${rays}<rect x="62" y="40" width="36" height="20" rx="10" fill="rgba(88,122,246,.28)" stroke="#7E98FF" stroke-width="1.2"/><svg x="67" y="43" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFB45C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${P.fire}</svg><text x="88" y="54" font-family="Inter,sans-serif" font-size="9.5" font-weight="700" fill="#fff">3</text>`, DARKBG(p.glow || "88,122,246"));
    }
    case "call_overlay":
      return `<div class="art">${sceneSVG(p.scene)}<svg class="ov" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><rect x="20" y="16" width="58" height="50" rx="8" fill="#0B0D18" opacity=".55" stroke="#3BD671" stroke-width="2"/><rect x="82" y="16" width="58" height="50" rx="8" fill="#0B0D18" opacity=".55"/><circle cx="49" cy="41" r="11" fill="#5F7CF2"/><text x="49" y="44.5" text-anchor="middle" font-family="Inter,sans-serif" font-size="8" font-weight="700" fill="#fff">DY</text><circle cx="111" cy="41" r="11" fill="#D2603F"/><text x="111" y="44.5" text-anchor="middle" font-family="Inter,sans-serif" font-size="8" font-weight="700" fill="#fff">MA</text><rect x="54" y="74" width="52" height="16" rx="8" fill="#0B0D18" opacity=".6"/><circle cx="66" cy="82" r="3.2" fill="#fff" opacity=".8"/><circle cx="80" cy="82" r="3.2" fill="#fff" opacity=".8"/><circle cx="94" cy="82" r="3.4" fill="#F2545B"/></svg></div>`;
    case "voice_tile":
      return `<div class="art">${sceneSVG(p.scene)}<svg class="ov" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><svg x="55" y="20" width="50" height="50" viewBox="0 0 100 100">${avatarFx("none", 50, 50, 34)}</svg><rect x="10" y="78" width="34" height="14" rx="7" fill="#0B0D18" opacity=".62"/><svg x="13" y="80.5" width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round">${P.mic}</svg><text x="25" y="88.5" font-family="Inter,sans-serif" font-size="7.5" font-weight="700" fill="#fff">Sen</text></svg></div>`;
    case "join_sound": {
      const hs = [6, 12, 20, 30, 18, 36, 24, 14, 28, 40, 22, 12, 26, 16, 8, 18, 10, 6];
      const bars = hs.map((h, i) => `<rect x="${46 + i * 5.4}" y="${50 - h / 2}" width="2.8" height="${h}" rx="1.4" fill="${p.c}" opacity="${(0.55 + (h / 40) * 0.45).toFixed(2)}"/>`).join("");
      return OBJ(`<circle cx="28" cy="50" r="12" fill="${p.c}"/><path d="M25 44.5v11l9-5.5z" fill="#14151F"/>${bars}<text x="46" y="84" font-family="Inter,sans-serif" font-size="8" font-weight="600" fill="#fff" opacity=".55">${p.len || "1,4"} sn</text>`, `radial-gradient(80% 90% at 60% 40%,${p.bg || "rgba(88,122,246,.28)"},transparent 70%),linear-gradient(160deg,#1A1D30,#11121C)`);
    }
    case "set":
      return `<div class="art">${sceneSVG(p.scene)}</div>`;
    default:
      return `<div class="art"></div>`;
  }
}

// ---------------------------------------------------------------- items
const I = (cat, name, price, rarity, p, more = {}) => ({ cat, name, price, rarity, p, ...more });
const ITEMS = {
  // banners
  yamacKoyu: I("banner", "Yamaç Köyü", 760, "legendary", { scene: "village" }, { set: "Kar Feneri", tag: "new" }),
  sisliRihtim: I("banner", "Sisli Rıhtım", 720, "legendary", { scene: "harbor" }, { set: "Gece Limanı", equipped: true }),
  kuzeyGecesi: I("banner", "Kuzey Gecesi", 800, "legendary", { scene: "aurora" }, { set: "Kuzey Işığı" }),
  neonCarsi: I("banner", "Neon Çarşı", 780, "legendary", { scene: "neon" }, { set: "Neon Çarşı", tag: "new" }),
  kumTepeleri: I("banner", "Kum Tepeleri", 680, "epic", { scene: "dunes" }, { set: "Bakır Kervan" }),
  zumrutKoru: I("banner", "Zümrüt Koru", 680, "epic", { scene: "forest" }, { set: "Zümrüt Orman", owned: true }),
  lavNehri: I("banner", "Lav Nehri", 780, "legendary", { scene: "lava" }, { set: "Lav Akışı" }),
  altinTarla: I("banner", "Altın Tarla", 660, "epic", { scene: "fields" }, { set: "Altın Hasat", old: 880, sale: 25 }),
  morSis: I("banner", "Mor Sis", 640, "epic", { scene: "mist" }, { set: "Mor Sis" }),
  // avatar effects
  karSerpintisi: I("avatar_effect", "Kar Serpintisi", 820, "legendary", { fx: "snow", ring: ["#BFD4FF", "#FFE6A8"], glow: "120,150,255" }, { set: "Kar Feneri", tag: "new" }),
  fenerTaramasi: I("avatar_effect", "Fener Taraması", 800, "legendary", { fx: "sweep", ring: ["#5AD0FF", "#2B4FA8"], glow: "60,140,220" }, { set: "Gece Limanı", equipped: true }),
  kutupDalgasi: I("avatar_effect", "Kutup Dalgası", 920, "mythic", { fx: "sparks", ring: ["#3BF0A8", "#A77BFF"], glow: "80,200,180" }, { set: "Kuzey Işığı" }),
  simsekHalkasi: I("avatar_effect", "Şimşek Halkası", 930, "mythic", { fx: "bolt", ring: ["#7FB8FF", "#E9F4FF"], glow: "90,140,255" }, {}),
  atesBocekleri: I("avatar_effect", "Ateş Böcekleri", 820, "legendary", { fx: "fireflies", ring: ["#2F8F5E", "#B8E86A"], glow: "80,180,100" }, { old: 1090, sale: 25 }),
  korYapraklari: I("avatar_effect", "Kor Yaprakları", 820, "legendary", { fx: "leaves", ring: ["#FF8A3D", "#FFD25A"], glow: "240,120,60" }, {}),
  // card colors
  dalgaMavisi: I("profile_color", "Dalga Mavisi", 380, "rare", { a: "#2C5E9E", b: "#13264A", acc: "#5AD0FF" }, { equipped: true }),
  fenerSarisi: I("profile_color", "Fener Sarısı", 380, "rare", { a: "#B8862A", b: "#4A2F1A", acc: "#FFD27A" }, { tag: "new" }),
  orkide: I("profile_color", "Orkide", 400, "rare", { a: "#9C4FB8", b: "#3A1A52", acc: "#F3B6FF" }),
  neonPembe: I("profile_color", "Neon Pembe", 420, "rare", { a: "#D2368F", b: "#3E0F3C", acc: "#7FF3FF" }),
  zumrut: I("profile_color", "Zümrüt", 360, "rare", { a: "#1E8C68", b: "#0C3326", acc: "#B8F5D8" }, { owned: true }),
  magmaKizili: I("profile_color", "Magma Kızılı", 400, "rare", { a: "#C4361F", b: "#3A0E0A", acc: "#FFB45C" }),
  // themes
  kutupGecesi: I("theme", "Kutup Gecesi", 798, "legendary", { a: "#0B1A3A", b: "#1B3C5E", acc: "#5AF0C8" }, { old: 1140, sale: 30, ends: "2 gün kaldı" }),
  ayIsigi: I("theme", "Ay Işığı Körfezi", 710, "epic", { a: "#121C3E", b: "#2B3A72", acc: "#C9D6FF" }),
  colSafagi: I("theme", "Çöl Şafağı", 430, "rare", { a: "#5C2A3A", b: "#C9784A", acc: "#FFD9A0" }),
  lavanta: I("theme", "Lavanta Tarlası", 450, "rare", { a: "#3A2A66", b: "#7A5AB8", acc: "#E0CCFF" }, { owned: true }),
  neonGece: I("theme", "Neon Gece", 1160, "legendary", { a: "#1A0B2E", b: "#3A1650", acc: "#FF4FD8" }),
  maviSaat: I("theme", "Mavi Saat", 240, "common", { a: "#16223F", b: "#2D4A7A", acc: "#7FA6FF" }),
  // countries
  turkiye: I("countries", "Türkiye", 250, "common", { code: "TR" }, { equipped: true }),
  almanya: I("countries", "Almanya", 250, "common", { code: "DE" }),
  japonya: I("countries", "Japonya", 250, "common", { code: "JP" }),
  azerbaycan: I("countries", "Azerbaycan", 250, "common", { code: "AZ" }),
  hollanda: I("countries", "Hollanda", 250, "common", { code: "NL" }),
  brezilya: I("countries", "Brezilya", 250, "common", { code: "BR" }),
  // name effects
  seftali: I("name_effect", "Şeftali Gazozu", 160, "common", { stops: ["#FFB38A", "#FF7AA8", "#FFD27A"], glow: "255,140,140" }),
  gokKurdelesi: I("name_effect", "Gök Kurdelesi", 170, "common", { stops: ["#7FD3FF", "#8A9BFF", "#C5B5FF"], glow: "120,160,255" }, { owned: true }),
  firciliAltin: I("name_effect", "Fırçalı Altın", 420, "rare", { stops: ["#B8862A", "#FFE29A", "#C9922E", "#FFF1C4"], glow: "246,196,82" }),
  platin: I("name_effect", "Platin", 440, "rare", { stops: ["#9AA6BE", "#FFFFFF", "#B8C3D8"], glow: "200,210,230" }, { tag: "new" }),
  naneYapragi: I("name_effect", "Nane Yaprağı", 160, "common", { stops: ["#7EF0C0", "#38C98F"], glow: "60,210,150" }),
  // bubbles
  kisAksami: I("chat_bubble", "Kış Akşamı", 440, "epic", { a: "#2B3F86", b: "#1A2452", edge: "#FFD27A", deco: 1, glow: "120,150,255" }, { set: "Kar Feneri", tag: "new" }),
  samandira: I("chat_bubble", "Şamandıra", 440, "epic", { a: "#1E5A8E", b: "#0E2A4A", edge: "#5AD0FF", glow: "60,140,220" }, { set: "Gece Limanı", equipped: true }),
  isakTabela: I("chat_bubble", "Islak Tabela", 480, "epic", { a: "#4A1460", b: "#1E0A2E", edge: "#FF4FD8", deco: 1, glow: "220,70,200" }, { set: "Neon Çarşı" }),
  buzKristali: I("chat_bubble", "Buz Kristali", 450, "epic", { a: "#BFE4FF", b: "#7FB0E8", edge: "#FFFFFF", ink: "#0E2240", glow: "140,200,255" }, { old: 600, sale: 25 }),
  perdeIsigi: I("chat_bubble", "Perde Işığı", 460, "epic", { a: "#1F6E6A", b: "#3A2A7A", edge: "#3BF0A8", glow: "60,220,170" }, { set: "Kuzey Işığı" }),
  magmaYatagi: I("chat_bubble", "Magma Yatağı", 470, "epic", { a: "#5A1A0E", b: "#1E0A06", edge: "#FF6A2A", deco: 1, glow: "240,100,50" }),
  // presence
  nabiz: I("presence_flare", "Nabız", 160, "common", { c: "#3BD671" }),
  ikizUydu: I("presence_flare", "İkiz Uydu", 340, "rare", { c: "#7FB8FF", c2: "#FFD27A", kind: "orbit", glow: "100,150,255" }),
  auroraHalkasi: I("presence_flare", "Aurora Halkası", 570, "epic", { c: "#3BF0A8", glow: "60,220,170" }),
  tutulma: I("presence_flare", "Tutulma", 920, "legendary", { c: "#FFD27A", kind: "eclipse", glow: "246,196,82" }, { tag: "new" }),
  // auras
  ayIsigiPervazi: I("profile_aura", "Ay Işığı Pervazı", 360, "rare", { a: "#C9D6FF", b: "#7B8CFF" }),
  kutupIsiltisi: I("profile_aura", "Kutup Işıltısı", 670, "epic", { a: "#3BF0A8", b: "#A77BFF" }),
  fenerHalesi: I("profile_aura", "Fener Hâlesi", 670, "epic", { a: "#FFD27A", b: "#FF9A4A" }, { set: "Kar Feneri", tag: "new" }),
  altinVarak: I("profile_aura", "Altın Varak", 1050, "legendary", { a: "#FFE29A", b: "#C9922E" }, { old: 1400, sale: 25 }),
  neonCerceve: I("profile_aura", "Neon Çerçeve", 730, "epic", { a: "#FF4FD8", b: "#35E0F0" }),
  // typing
  kagitFener: I("typing_flare", "Kâğıt Fener", 380, "rare", { c: "#FFC864", c2: "#FF8A3D", deco: "spark" }),
  korKivilcimi: I("typing_flare", "Kor Kıvılcımı", 600, "epic", { c: "#FF7A3D", c2: "#FFD25A", deco: "spark", glow: "240,110,60" }),
  kuyrukluYildiz: I("typing_flare", "Kuyruklu Yıldız", 580, "epic", { c: "#9FC0FF", c2: "#FFFFFF", deco: "comet" }),
  karTanesi: I("typing_flare", "Kar Tanesi", 380, "rare", { c: "#CFE3FF", deco: "snow", glow: "140,180,255" }, { owned: true }),
  // reactions
  konfeti: I("reaction_burst", "Konfeti Yağmuru", 350, "rare", { c: "#FF6FA8", c2: "#5AD0FF" }),
  yildizPatlamasi: I("reaction_burst", "Yıldız Patlaması", 360, "rare", { c: "#FFD27A", c2: "#FFF3B0", glow: "246,196,82" }),
  buzKirigi: I("reaction_burst", "Buz Kırığı", 700, "epic", { c: "#BFE4FF", c2: "#7FB0E8", glow: "140,200,255" }),
  altinYagmur: I("reaction_burst", "Altın Yağmur", 350, "rare", { c: "#F6C452", c2: "#FFE29A", glow: "246,196,82" }, { owned: true }),
  // call overlays
  fenerKulesi: I("call_overlay", "Fener Kulesi", 670, "epic", { scene: "harbor" }),
  kutupGokyuzu: I("call_overlay", "Kutup Gökyüzü", 1180, "legendary", { scene: "aurora" }),
  neonSokak: I("call_overlay", "Neon Sokak", 750, "epic", { scene: "neon" }, { old: 1000, sale: 25 }),
  gozlemevi: I("call_overlay", "Gözlemevi", 1280, "legendary", { scene: "mist" }),
  // voice tiles
  kisPenceresi: I("voice_tile", "Kış Penceresi", 650, "epic", { scene: "village" }, { set: "Kar Feneri", tag: "new" }),
  geceVardiyasi: I("voice_tile", "Gece Vardiyası", 640, "epic", { scene: "harbor" }, { set: "Gece Limanı", owned: true }),
  auroraSahnesi: I("voice_tile", "Aurora Sahnesi", 690, "epic", { scene: "aurora" }, { set: "Kuzey Işığı" }),
  yagmurluPasaj: I("voice_tile", "Yağmurlu Pasaj", 700, "epic", { scene: "neon" }, { set: "Neon Çarşı" }),
  // join sounds
  kardaAdim: I("join_sound", "Karda Adım", 300, "rare", { c: "#CFE3FF", len: "1,2", bg: "rgba(140,170,255,.3)" }, { set: "Kar Feneri", tag: "new" }),
  limanCani: I("join_sound", "Liman Çanı", 300, "rare", { c: "#5AD0FF", len: "1,6", bg: "rgba(60,150,220,.3)" }, { set: "Gece Limanı" }),
  auroraAkoru: I("join_sound", "Aurora Akoru", 330, "rare", { c: "#3BF0A8", len: "1,8", bg: "rgba(60,220,170,.26)" }),
  kervanZili: I("join_sound", "Kervan Zili", 280, "rare", { c: "#FFC864", len: "1,1", bg: "rgba(246,180,80,.26)" }),
};

// ---------------------------------------------------------------- small components
const coin = (cls = "") => `<span class="coin ${cls}"></span>`;
const price = (it, { big = false } = {}) => `<span class="st-price${big ? " big" : ""}">${it.old ? `<s>${fmt(it.old)}</s>` : ""}${coin()}<b>${fmt(it.price)}</b></span>`;
const rar = (it) => `<span class="st-rar" style="--rc:${RARITY[it.rarity].c}"><i></i>${RARITY[it.rarity].tr}</span>`;
function badges(it) {
  const b = [];
  if (it.sale) b.push(`<span class="st-bdg b-sale">-%${it.sale}</span>`);
  if (it.tag === "new") b.push(`<span class="st-bdg b-new">YENİ</span>`);
  return b.length ? `<span class="st-bdgs">${b.join("")}</span>` : "";
}
function ownMark(it) {
  if (it.equipped) return `<span class="st-own eq">${ic("check", 12)}Kuşanılı</span>`;
  if (it.owned) return `<span class="st-own">Sende</span>`;
  return "";
}
// Price / state line under a card.
function buyLine(it) {
  if (it.equipped) return `<span class="st-state eq">${ic("check", 13)}Kuşanılı</span>`;
  if (it.owned) return `<span class="st-state">Sende · Kuşan</span>`;
  return price(it);
}

/**
 * Generic item card. o: { cls, hover, focus, cat (show category instead of rarity), actions, tag:'button' }
 */
function card(it, o = {}) {
  const cls = ["st-card", o.cls, o.hover ? "is-hover" : "", o.focus ? "is-focus" : "", o.selected ? "is-sel" : ""].filter(Boolean).join(" ");
  const acts = o.actions !== false
    ? `<span class="st-hov">${it.owned || it.equipped
      ? `<span class="btn glass">${ic("eye", 14)}Önizle</span><span class="btn pri">${it.equipped ? "Çıkar" : "Kuşan"}</span>`
      : `<span class="btn glass">${ic(o.tryOn ? "hanger" : "eye", 14)}${o.tryOn ? "Dene" : "Önizle"}</span><span class="btn pri">Al</span>`}</span>`
    : "";
  const sub = o.cat ? `<span class="st-catl">${CAT[it.cat].one}</span>` : rar(it);
  const head = `<div class="${cls}" tabindex="0" role="button" aria-label="${it.name}"><div class="st-thumb">${art(it)}${badges(it)}${ownMark(it)}${acts}</div><div class="st-nm">${it.name}</div>`;
  if (o.stack) return `${head}<div class="st-sub"><span class="st-rar" style="--rc:${RARITY[it.rarity].c}"><i></i></span>${CAT[it.cat].one}</div><div class="st-meta st-left">${buyLine(it)}</div></div>`;
  return `${head}<div class="st-meta">${sub}${buyLine(it)}</div></div>`;
}

// Profile card wearing items (used by the previews, the dialogs and the try-on drawer).
function profileCard(o = {}) {
  const ban = o.banner || "harbor";
  const col = o.color || ["#2C5E9E", "#13264A"];
  const fx = o.fx || "sweep", ring = o.ring || ["#5AD0FF", "#2B4FA8"];
  const ne = o.name || ["#FFFFFF", "#FFFFFF"];
  const aura = o.aura ? `box-shadow:0 0 0 1px ${o.aura[0]},0 0 28px -2px ${o.aura[0]}88,0 0 46px -8px ${o.aura[1]}99,var(--pc-shadow);` : "";
  return `<div class="pc${o.cls ? " " + o.cls : ""}" style="--pc-a:${col[0]};--pc-b:${col[1]};${aura}"><div class="pc-ban">${sceneSVG(ban)}</div><div class="pc-av"><svg viewBox="0 0 100 100" width="100%" height="100%" overflow="visible">${avatarFx(fx, 50, 50, 34, { ring })}<circle cx="80" cy="80" r="9.5" fill="${col[1]}"/><circle cx="80" cy="80" r="6.5" fill="#3BD671"/></svg></div><div class="pc-body"><b class="pc-nm" style="background-image:linear-gradient(90deg,${ne.join(",")})">Deniz Yılmaz</b><small>@deniz ${flagSVG("TR", 15, 10)}</small>${o.short ? "" : `<div class="pc-sec">Hakkında</div><p>Akşamları seste, hafta sonu kamp ve müzik.</p>`}</div></div>`;
}

// A chat line wearing a bubble.
function chatLine(b = ITEMS.samandira.p, text = "Bu akşam 21:00'de seste miyiz?") {
  return `<div class="cl"><span class="av" style="width:30px;height:30px;font-size:11px;--h:226"><b>DY</b></span><div class="cl-tx"><div class="cl-who"><b>Deniz</b><small>21:04</small></div><div class="cl-bub" style="background:linear-gradient(135deg,${b.a},${b.b});box-shadow:inset 0 0 0 1.2px ${b.edge};color:${b.ink || "#fff"}">${text}</div></div></div>`;
}

// ---------------------------------------------------------------- shared CSS
const CSS = `
.app{grid-template-columns:72px 296px minmax(0,1fr)}
@media (max-width:1024px){.app{grid-template-columns:72px 272px minmax(0,1fr)}}
@media (max-height:800px){.rail{gap:6px}.rail .ri:has(.rbtn[title="Yönetici Paneli"]){display:none}}
.coin{background:radial-gradient(circle at 35% 30%,#FFE69A,#F6C452 45%,#D99A1E)}
.coin.lg{width:16px;height:16px}.coin.xl{width:20px;height:20px}
.main.st-main{display:flex;flex-direction:column}
.st-top{height:60px;flex:none;display:flex;align-items:center;gap:10px;padding:0 16px 0 18px;position:relative;z-index:3}
.st-pill{height:36px;padding:0 14px;border-radius:12px;display:inline-flex;align-items:center;gap:8px;font-weight:650;background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair);white-space:nowrap}
.st-grow{flex:1;min-width:0}
.st-search{width:264px;height:36px;border-radius:11px;background:var(--field);box-shadow:inset 0 0 0 .5px var(--hair);display:flex;align-items:center;gap:8px;padding:0 7px 0 11px;color:var(--t3);font-size:13px;flex:none}
.st-search .ph{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.st-search.has-q{color:var(--t1);box-shadow:inset 0 0 0 1px rgba(var(--brand-rgb),.55)}
.st-search .x{width:22px;height:22px;border-radius:7px;display:grid;place-items:center;color:var(--t3);background:var(--chip)}
.st-searchbtn{display:none}
.st-wallet{height:36px;border-radius:12px;display:inline-flex;align-items:center;gap:8px;padding:0 4px 0 11px;background:rgba(246,196,82,.10);box-shadow:inset 0 0 0 .5px rgba(246,196,82,.34);flex:none;white-space:nowrap}
body.light .st-wallet{background:rgba(246,196,82,.20);box-shadow:inset 0 0 0 .5px rgba(176,122,10,.35)}
.st-wallet b{font-size:14px;font-weight:750;color:var(--coin-t);font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.st-wallet small{font-size:11.5px;color:var(--t3);font-weight:600}
.st-earn{height:28px;padding:0 10px 0 8px;border-radius:9px;background:linear-gradient(180deg,#FFD66B,#F2B532);color:#3A2600;font-weight:700;font-size:12.5px;display:inline-flex;align-items:center;gap:4px}
.st-earn .ic{stroke-width:2.4}
.btn.pri .ic,.btn.gho .ic{flex:none}
.btn:focus-visible,.ibtn:focus-visible,.st-chip:focus-visible{outline:none;box-shadow:0 0 0 2px var(--brand-hi),0 0 0 5px rgba(var(--brand-rgb),.25)}
.ibtn.box{background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair);width:36px;height:36px;border-radius:11px}
.st-scroll{flex:1;min-height:0;overflow:hidden;position:relative}
.st-sec{font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--t3)}
.st-h2{font-size:16px;font-weight:700;letter-spacing:-.015em;margin:0}
.st-link{color:var(--brand-hi);font-size:12.5px;font-weight:600;display:inline-flex;align-items:center;gap:2px;white-space:nowrap}
.st-chip{height:32px;padding:0 12px;border-radius:16px;background:var(--chip);display:inline-flex;align-items:center;gap:7px;font-weight:600;font-size:12.5px;color:var(--t2);box-shadow:inset 0 0 0 .5px var(--hair2);white-space:nowrap;flex:none}
.st-chip .n{color:var(--t4);font-weight:600;font-variant-numeric:tabular-nums}
.st-chip.on{background:rgba(var(--brand-rgb),.2);box-shadow:inset 0 0 0 1px rgba(var(--brand-rgb),.5);color:var(--t1)}
.st-chip.on .n{color:var(--brand-hi)}
.st-chip:hover{background:var(--row-hover);color:var(--t1)}
body.light .st-chip.on{color:var(--brand-hi)}
/* cards */
.st-card{position:relative;display:flex;flex-direction:column;gap:8px;padding:7px 7px 10px;border-radius:16px;background:var(--card);box-shadow:inset 0 0 0 .5px var(--hair2),inset 0 1px 0 rgba(255,255,255,.04);transition:transform .16s cubic-bezier(.2,.8,.2,1),background .16s,box-shadow .16s;cursor:pointer;outline:none;min-width:0}
body.light .st-card{background:rgba(255,255,255,.64);box-shadow:inset 0 0 0 .5px rgba(0,0,0,.07),0 6px 18px -10px rgba(20,30,60,.18)}
.st-card:hover,.st-card.is-hover{background:var(--card-hi);transform:translateY(-2px);box-shadow:inset 0 0 0 .5px var(--hair),0 16px 32px -16px rgba(0,0,0,.6)}
body.light .st-card:hover,body.light .st-card.is-hover{background:#fff;box-shadow:inset 0 0 0 .5px rgba(0,0,0,.08),0 16px 30px -14px rgba(20,30,60,.3)}
.st-card:focus-visible,.st-card.is-focus{box-shadow:inset 0 0 0 .5px var(--hair),0 0 0 2px var(--brand-hi),0 0 0 5px rgba(var(--brand-rgb),.22)}
.st-card.is-sel{background:rgba(var(--brand-rgb),.14);box-shadow:inset 0 0 0 1.5px rgba(var(--brand-rgb),.75)}
.st-thumb{position:relative;border-radius:11px;overflow:hidden;background:#141626;flex:none}
.st-thumb .art{position:absolute;inset:0}
.art svg{position:absolute;inset:0;width:100%;height:100%;display:block}
.art .ov{z-index:1}
.art-flag{display:grid;place-items:center}
.art-flag svg{position:static;width:42%;height:auto;filter:drop-shadow(0 6px 10px rgba(0,0,0,.45))}
.st-nm{font-size:13.5px;font-weight:620;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 4px;letter-spacing:-.005em}
.st-meta{display:flex;align-items:center;gap:6px;padding:0 4px;font-size:12px;color:var(--t3);min-height:18px;white-space:nowrap}
.st-sub{display:flex;align-items:center;gap:6px;padding:0 4px;margin-top:-5px;font-size:12px;color:var(--t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.st-left .st-price,.st-left .st-state{margin-left:0}
.st-rar{display:inline-flex;align-items:center;gap:5px;min-width:0;overflow:hidden;text-overflow:ellipsis}
.st-rar i{width:6px;height:6px;border-radius:50%;background:var(--rc);flex:none}
.st-catl{min-width:0;overflow:hidden;text-overflow:ellipsis}
.st-price{margin-left:auto;display:inline-flex;align-items:center;gap:5px;font-weight:700;color:var(--coin-t);font-variant-numeric:tabular-nums;font-size:13px;flex:none}
.st-price s{color:var(--t4);font-weight:600;font-size:11.5px;margin-right:1px;text-decoration-thickness:1.2px}
.st-price.big{font-size:20px;gap:7px}.st-price.big .coin{width:18px;height:18px}.st-price.big s{font-size:14px}
.st-state{margin-left:auto;font-size:12px;font-weight:650;color:var(--t2);display:inline-flex;align-items:center;gap:4px;flex:none}
.st-state.eq{color:var(--ok-t)}
.st-bdgs{position:absolute;left:7px;top:7px;display:flex;gap:4px;z-index:2}
.st-bdg{height:20px;padding:0 7px;border-radius:7px;font-size:10.5px;font-weight:750;letter-spacing:.03em;display:inline-flex;align-items:center;gap:3px;box-shadow:0 2px 8px rgba(0,0,0,.25)}
.st-bdg.b-new{background:#587AF6;color:#fff}
.st-bdg.b-sale{background:#F2545B;color:#fff}
.st-bdg.soft{background:rgba(10,12,22,.62);color:#fff;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.st-own{position:absolute;right:7px;top:7px;z-index:2;height:22px;padding:0 8px;border-radius:11px;background:rgba(10,12,22,.62);color:#fff;font-size:11px;font-weight:650;display:inline-flex;align-items:center;gap:4px;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.st-own.eq{background:#3BD671;color:#06240F;padding-left:6px}
.st-own .ic{stroke-width:2.6}
.st-hov{position:absolute;left:0;right:0;bottom:0;z-index:3;padding:28px 7px 7px;display:flex;gap:6px;opacity:0;transform:translateY(6px);transition:opacity .16s,transform .16s;background:linear-gradient(180deg,transparent,rgba(8,9,16,.78))}
.st-card:hover .st-hov,.st-card.is-hover .st-hov,.st-card:focus-visible .st-hov,.st-card.is-focus .st-hov{opacity:1;transform:none}
.st-hov .btn{height:28px;padding:0 9px;font-size:12px;border-radius:9px;flex:1;justify-content:center;gap:5px}
.st-hov .btn.glass{background:rgba(255,255,255,.16);color:#fff;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.28)}
.st-hov .btn.pri{flex:0 0 auto;min-width:44px}
/* profile card preview */
.pc{--pc-shadow:0 14px 30px -14px rgba(0,0,0,.55);position:relative;border-radius:16px;overflow:hidden;background:linear-gradient(170deg,var(--pc-a),var(--pc-b));box-shadow:var(--pc-shadow),inset 0 0 0 .5px rgba(255,255,255,.14);color:#fff}
.pc-ban{height:78px;position:relative}
.pc-ban .scene{position:absolute;inset:0;width:100%;height:100%}
.pc-av{position:absolute;left:12px;top:44px;width:68px;height:68px}
.pc-body{padding:40px 14px 14px}
.pc-nm{display:block;font-size:17px;font-weight:780;letter-spacing:-.02em;-webkit-background-clip:text;background-clip:text;color:transparent;white-space:nowrap}
.pc-body small{display:flex;align-items:center;gap:6px;color:rgba(255,255,255,.74);font-size:12px;margin-top:2px}
.pc-body small .flag{border-radius:2px}
.pc-sec{margin-top:10px;font-size:10.5px;font-weight:750;letter-spacing:.07em;text-transform:uppercase;color:rgba(255,255,255,.6)}
.pc-body p{margin:3px 0 0;font-size:12.5px;color:rgba(255,255,255,.88);line-height:1.4}
.cl{display:flex;gap:10px;align-items:flex-start}
.cl-tx{min-width:0}
.cl-who{display:flex;align-items:baseline;gap:7px}.cl-who b{font-size:13px;font-weight:650}.cl-who small{font-size:11px;color:var(--t3)}
.cl-bub{margin-top:4px;display:inline-block;padding:7px 12px;border-radius:14px 14px 14px 5px;font-size:13px;line-height:1.35;font-weight:500}
/* scrim (overlay.css token: light dim + blur, card is the heavy frost) */
.st-scrim{position:fixed;left:0;right:0;top:40px;bottom:0;z-index:40;background:rgba(10,11,16,.45);-webkit-backdrop-filter:blur(12px) saturate(140%);backdrop-filter:blur(12px) saturate(140%);display:grid;place-items:center}
body.light .st-scrim{background:rgba(57,60,77,.25)}
body.modal .tb::after{content:"";position:absolute;inset:0;background:rgba(10,11,16,.45)}
body.light.modal .tb::after{background:rgba(57,60,77,.25)}
.frost{background:linear-gradient(180deg,rgba(255,255,255,.08),rgba(255,255,255,.03)),rgba(24,26,38,.94);-webkit-backdrop-filter:blur(40px) saturate(170%);backdrop-filter:blur(40px) saturate(170%);box-shadow:0 30px 80px rgba(0,0,0,.55),inset 0 0 0 .5px rgba(255,255,255,.14),inset 0 1px 0 rgba(255,255,255,.08)}
body.light .frost{background:linear-gradient(180deg,rgba(255,255,255,.98),rgba(250,251,255,.95));box-shadow:0 30px 70px rgba(20,30,60,.28),inset 0 0 0 .5px rgba(0,0,0,.08)}
/* skeleton */
.sk{background:linear-gradient(100deg,rgba(255,255,255,.05) 20%,rgba(255,255,255,.11) 40%,rgba(255,255,255,.05) 60%) 0 0/200% 100%,var(--card);border-radius:12px}
body.light .sk{background:linear-gradient(100deg,rgba(20,30,70,.05) 20%,rgba(20,30,70,.09) 40%,rgba(20,30,70,.05) 60%) 0 0/200% 100%}
@media (prefers-reduced-motion:no-preference){.sk{animation:sk 1.4s ease-in-out 3}}
@keyframes sk{to{background-position:-200% 0,0 0}}
.st-empty{display:flex;flex-direction:column;align-items:center;text-align:center;gap:8px;padding:28px}
.st-empty .em-ic{width:64px;height:64px;border-radius:20px;display:grid;place-items:center;background:rgba(var(--brand-rgb),.14);color:var(--brand-hi);box-shadow:inset 0 0 0 .5px rgba(var(--brand-rgb),.4);margin-bottom:6px}
.st-empty h3{margin:0;font-size:17px;font-weight:700;letter-spacing:-.015em}
.st-empty p{margin:0;color:var(--t3);font-size:13px;max-width:360px;line-height:1.45}
.st-empty .acts{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;justify-content:center}
/* toggle + checkbox */
.tg{width:34px;height:20px;border-radius:10px;background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair);position:relative;flex:none}
.tg::after{content:"";position:absolute;left:2px;top:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3)}
.tg.on{background:var(--brand)}.tg.on::after{left:16px}
.cbx{width:18px;height:18px;border-radius:6px;display:grid;place-items:center;flex:none;box-shadow:inset 0 0 0 1.5px var(--t4)}
.cbx.on{background:var(--brand);box-shadow:none;color:#fff}
.cbx.on .ic{stroke-width:2.8}
.kv{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px;color:var(--t2);padding:5px 0}
.kv b{color:var(--t1);font-weight:650;font-variant-numeric:tabular-nums;display:inline-flex;align-items:center;gap:5px}
.kv.minus b{color:#FF8A8F}
body.light .kv.minus b{color:#C2352A}
.kv.tot{font-size:15px;color:var(--t1);font-weight:650;padding-top:9px;margin-top:4px;box-shadow:0 -.5px 0 var(--hair)}
.kv.tot b{font-size:17px;color:var(--coin-t)}
.note{display:flex;gap:8px;align-items:flex-start;font-size:12px;color:var(--t3);line-height:1.4}
.note .ic{margin-top:1px;flex:none}
`;

// ---------------------------------------------------------------- page assembly
function page({ title, draftCss, main, overlay = "", states, defaultState = "home", bodyClass = "" }) {
  const sw = `<nav class="sw" aria-label="Görünüm">${states.map(([k, l]) => `<a data-k="state" data-v="${k}">${l}</a>`).join("")}<a data-k="theme" data-v="dark">Koyu</a><a data-k="theme" data-v="light">Açık</a><a href="../desktop-nav/draft-a.html">Yan menü taslağı</a></nav>`;
  const script = `<script>
(function(){var q=new URLSearchParams(location.search);var st=q.get("state")||"${defaultState}",theme=q.get("theme")||"dark";
document.body.classList.toggle("light",theme==="light");document.body.dataset.state=st;if(q.get("shot"))document.body.classList.add("shot");
document.body.classList.toggle("modal",!!document.querySelector('[data-show~="'+st+'"].is-modal'));
document.querySelectorAll("[data-show]").forEach(function(el){el.hidden=el.dataset.show.split(" ").indexOf(st)<0;});
document.querySelectorAll(".sw a[data-k]").forEach(function(a){var k=a.dataset.k,v=a.dataset.v;if((k==="state"&&v===st)||(k==="theme"&&v===theme))a.classList.add("on");a.href="?state="+(k==="state"?v:st)+"&theme="+(k==="theme"?v:theme);});})();
</script>`;
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>${navCss()}${CSS}${draftCss}
[hidden]{display:none!important}
</style></head>
<body class="${bodyClass}">
${navShell()}<section class="panel main st-main" aria-label="Mağaza">${main}</section></main></div>
${overlay}
${sw}
${script}
</body></html>
`;
}

module.exports = { P, ic, fmt, uid, CATS, CAT, TOTAL, RARITY, ITEMS, art, card, price, rar, badges, ownMark, buyLine, coin, sceneSVG, avatarFx, flagSVG, profileCard, chatLine, page };
