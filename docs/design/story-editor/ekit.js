/* Story editor drafts: shared pieces (canvas + layers, stickers, palettes, sliders, keyboard, frames, entry-point column).
   Pure string builders on top of kit.js (K) and base-drafts.js (window.DRAFTS). */
(function () {
"use strict";
const { P, ic, esc, avatar } = K;
const D = window.DRAFTS;
const E = (window.E = {});

// ------------------------------------------------------------------ data
E.PAL = ["#FFFFFF", "#141826", "#587AF5", "#2FC1FF", "#9B5CFF", "#FF4FA3", "#FF5A4E", "#FFB443", "#30D158"];
E.FONTS = [["bold", "Kalın"], ["clean", "Sade"], ["type", "Daktilo"], ["serif", "Klasik"], ["neon", "Neon"], ["round", "Yumuşak"]];
E.FILTERS = {
  normal: "none",
  gunbatimi: "sepia(.35) saturate(1.45) hue-rotate(-12deg)",
  soguk: "saturate(.9) hue-rotate(24deg) brightness(1.05)",
  sicak: "sepia(.45) saturate(1.3) brightness(1.04)",
  sb: "grayscale(1) contrast(1.12)",
  soluk: "saturate(.55) brightness(1.12) contrast(.86)",
  canli: "saturate(1.7) contrast(1.08)",
};
E.FILTER_LIST = [["normal", "Normal"], ["gunbatimi", "Gün batımı"], ["soguk", "Soğuk"], ["sicak", "Sıcak"], ["sb", "Siyah beyaz"], ["soluk", "Soluk"], ["canli", "Canlı"]];

// icon sized in cqw (inside a story canvas)
E.icq = (name, cqw, w = "regular") => ic(name, 10, w).replace('width="10" height="10"', `style="width:${cqw}cqw;height:${cqw}cqw"`);

// ------------------------------------------------------------------ layers
E.sel = (o) => `<div class="sel ${o.selCls || ""}"><i class="h tl"></i><i class="h tr"></i><i class="h bl"></i><i class="h br"></i>${o.rot === false ? "" : '<i class="rot"></i>'}</div>`;
E.lay = (o, inner) => `<div class="ly" style="left:${o.x}%;top:${o.y}%;transform:translate(-50%,-50%) rotate(${o.r || 0}deg) scale(${o.k || 1});${o.op != null ? `opacity:${o.op};` : ""}${o.z ? `z-index:${o.z};` : ""}">${inner}${o.sel ? E.sel(o) : ""}</div>`;
E.tx = (o) => `<div class="tx f-${o.font || "bold"} bg-${o.bg || "none"}" style="font-size:${o.s}cqw;--c:${o.c || "#fff"};--b:${o.b || "#fff"};text-align:${o.align || "center"}">${o.text}${o.caret ? '<i class="caret"></i>' : ""}</div>`;
E.txt = (o) => E.lay(o, E.tx(o));

E.stk = (k, o = {}) => {
  switch (k) {
    case "men": return `<div class="sk sk-men">${ic("At", 20, "bold")}<b>${esc(o.name || "Ayşe")}</b>${o.caret ? '<i class="caret" style="background:#587AF5"></i>' : ""}</div>`;
    case "time": return `<div class="sk sk-time">18:42</div>`;
    case "poll": return `<div class="sk sk-card"><div class="q">${o.q || "Bu akşam oyun gecesi?"}${o.caret ? '<i class="caret" style="background:#587AF5"></i>' : ""}</div><div class="op">Geliyorum</div><div class="op">Bu sefer yok</div></div>`;
    case "q": return `<div class="sk sk-card" style="margin-top:6cqw"><div class="av"><svg viewBox="0 0 100 100" style="width:100%;height:100%;display:block">${K.face(P.me)}</svg></div><div class="q">Bana bir şey sor</div><div class="in">Buraya yaz...</div></div>`;
    case "count": return `<div class="sk sk-card"><div class="hd">Oyun gecesi</div><div class="digits"><span>02</span><span>18</span><span>40</span></div><div class="dl"><span>SAAT</span><span>DK</span><span>SN</span></div></div>`;
    case "slide": return `<div class="sk sk-card"><div class="q">Bu akşama ne kadar hazırsın?</div><div class="rng"><span>${ic("Fire", 20, "fill")}</span></div></div>`;
    case "voice": return `<div class="sk sk-voice"><span>${ic("Microphone", 20, "fill")}</span><div><b>Sesli sohbete katıl</b><small>Oyun gecesi · 21:00</small></div></div>`;
    case "now": return `<div class="sk sk-now"><span>${ic("MusicNotes", 20, "fill")}</span><div><b>Kuzey Işıkları</b><small>Lale Kaya · şu an</small></div></div>`;
    case "streak": return `<div class="sk sk-streak">${K.flame(4, 30)}30</div>`;
    case "shape": return `<div class="sk sk-shape" style="--sc:${o.c}">${E.icq(o.i, o.size || 16, "fill")}</div>`;
    case "word": return `<div class="sk sk-word" style="background:${o.bg || "#FFD75A"}">${o.t}</div>`;
    default: return "";
  }
};

// The same four sample layers in every draft (only the tools around them differ).
E.L = {
  time: (o = {}) => E.lay({ x: 64, y: 13, r: 6, ...o }, E.stk("time")),
  cap: (o = {}) => E.txt({ x: 50, y: 33, r: -4, s: 6.4, text: "Moda'da gün batımı", font: "bold", c: "#141826", b: "#fff", bg: "solid", ...o }),
  sub: (o = {}) => E.txt({ x: 56, y: 47, r: 3, s: 5.4, text: "21:00 sesli sohbet?", font: "clean", c: "#fff", bg: "soft", ...o }),
  men: (o = {}) => E.lay({ x: 30, y: 79, r: -6, ...o }, E.stk("men")),
};
E.base = (o = {}) => [o.time === false ? "" : E.L.time(o.time), o.cap === false ? "" : E.L.cap(o.cap), o.sub === false ? "" : E.L.sub(o.sub), o.men === false ? "" : E.L.men(o.men)];

// Hand drawing (viewBox 360 x 640). parts: pen underline, marker swash, neon heart, arrow.
E.drawing = (o = {}) => {
  const id = K.uid("dr");
  const parts = o.parts || ["pen", "marker", "neon", "arrow"];
  const p = {
    marker: `<path d="M66 410 C120 392 200 424 296 398" stroke="#FF4FA3" stroke-width="22" stroke-linecap="butt" fill="none" opacity=".5"/>`,
    pen: `<path d="M86 236 C140 252 222 250 276 230" stroke="#FFD75A" stroke-width="5" stroke-linecap="round" fill="none"/>`,
    neon: `<g filter="url(#${id}g)"><path d="M70 176 C46 156 40 138 54 126 C64 118 70 124 70 132 C70 124 76 118 86 126 C100 138 94 156 70 176Z" stroke="#2FC1FF" stroke-width="7" fill="none" stroke-linejoin="round"/></g><path d="M70 176 C46 156 40 138 54 126 C64 118 70 124 70 132 C70 124 76 118 86 126 C100 138 94 156 70 176Z" stroke="#fff" stroke-width="2.6" fill="none" stroke-linejoin="round"/>`,
    arrow: `<path d="M196 330 C176 380 150 420 128 470" stroke="#fff" stroke-width="4.5" stroke-linecap="round" fill="none"/><path d="M118 448 L127 472 L150 462" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
  };
  return `<svg class="drawsvg" viewBox="0 0 360 640" preserveAspectRatio="none"><defs><filter id="${id}g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter></defs>${parts.map((k) => p[k]).join("")}</svg>`;
};

// Story canvas (9:16). o: x,y,w,h, bg (photo|lake|empty|grad), filter, layers[], draw, dim, over, rad, cls, bgTf, shrink, bgColor
E.cv = (o) => {
  let bg = "";
  const f = E.FILTERS[o.filter || "normal"];
  if (!o.bg || o.bg === "photo") bg = `<div class="bgm ${o.shrink ? "shrink" : ""}" style="filter:${f};${o.bgTf ? `transform:${o.bgTf};` : ""}">${K.photoSunset()}</div>`;
  if (o.bg === "lake") bg = `<div class="bgm" style="filter:${f}">${K.photoLake()}</div>`;
  if (o.bg === "empty") bg = `<div class="empty"></div>`;
  if (o.bg === "grad") bg = `<div class="bgm" style="background:${o.grad || D.COLORS[0]}"></div>`;
  const rad = o.rad == null ? "16px" : typeof o.rad === "number" ? `${o.rad}px` : o.rad;
  const draw = o.draw ? E.drawing(o.draw === true ? {} : o.draw) : "";
  return `<div class="st ecv ${o.cls || ""}" style="left:${o.x || 0}px;top:${o.y || 0}px;width:${o.w}px;height:${o.h}px;border-radius:${rad};${o.bgColor ? `background:${o.bgColor};` : ""}">${bg}${o.dim ? '<div class="dim"></div>' : ""}${draw}${(o.layers || []).join("")}${o.over || ""}</div>`;
};
E.guideV = (x = 50, cls = "") => `<div class="gd v ${cls}" style="left:${x}%"></div>`;
E.guideH = (y = 50, cls = "") => `<div class="gd h ${cls}" style="top:${y}%"></div>`;
E.gchip = (x, y, t, cls = "") => `<div class="gchip ${cls}" style="left:${x}%;top:${y}%">${t}</div>`;
E.trash = (hot) => `<div class="trash ${hot ? "hot" : ""}"><span>${ic("Trash", 20, hot ? "fill" : "regular")}</span><b>${hot ? "Bırak, silinsin" : "Silmek için buraya sürükle"}</b></div>`;
E.touch = (x, y) => `<div class="touch" style="left:${x}%;top:${y}%"></div>`;
E.brushRing = (x, y, d) => `<div style="position:absolute;left:${x}%;top:${y}%;width:${d}cqw;height:${d}cqw;margin:-${d / 2}cqw;border-radius:50%;border:.4cqw solid #fff;box-shadow:0 0 0 .3cqw rgba(0,0,0,.35);z-index:6"></div>`;
E.viewerChrome = (o = {}) => `<div class="pvw-chrome">${K.progress(o.n || 3, o.cur == null ? 2 : o.cur, o.p == null ? 0.15 : o.p)}<div class="who">${avatar(P.me, 30, {})}Hikâyen<span>şimdi</span></div></div>`;

// ------------------------------------------------------------------ controls
E.pal = (sel, o = {}) => `<div class="pal ${o.ov ? "ov" : ""} ${o.big ? "big" : ""}">${o.noEye ? "" : `<span class="eye ${o.eye ? "on" : ""}">${ic("Eyedropper", 16, o.eye ? "fill" : "regular")}</span>`}${(o.colors || E.PAL).map((c, k) => `<i class="${k === sel ? "on" : ""}" style="background:${c}"></i>`).join("")}</div>`;
E.fonts = (sel, o = {}) => `<div class="fonts ${o.ov ? "ov" : ""}" style="${o.nowrap ? "flex-wrap:nowrap" : ""}">${E.FONTS.map(([k, n], i) => `<span class="ff-${k} ${i === sel ? "on" : ""}">${n}</span>`).join("")}</div>`;
E.fontCards = (sel) => `<div class="ffc">${E.FONTS.map(([k, n], i) => `<span class="${i === sel ? "on" : ""}"><b class="ff-${k}">Aa</b><small>${n}</small></span>`).join("")}</div>`;
E.sld = (label, pct, val, o = {}) => `<div class="sld ${o.mid ? "mid" : ""}">${label ? `<b>${label}</b>` : ""}<div class="tr"><i style="${o.mid ? (pct >= 50 ? `left:50%;width:${pct - 50}%` : `left:${pct}%;width:${50 - pct}%`) : `width:${pct}%`}"></i><u style="left:${pct}%"></u></div><em>${val}</em></div>`;
E.vsl = (o) => `<div class="vsl ${o.out ? "out" : ""}" style="left:${o.x}px;top:${o.y}px;height:${o.h}px">${ic("TextAa", 16)}<div class="tk"><u style="top:${o.pos}%"></u>${o.bub ? `<span class="bub" style="top:calc(${o.pos}% - 11px)">${o.bub}</span>` : ""}</div></div>`;
E.alignSeg = (sel = 1) => `<div class="seg">${["TextAlignLeft", "TextAlignCenter", "TextAlignRight"].map((n, k) => `<span class="${k === sel ? "on" : ""}">${ic(n, 16)}</span>`).join("")}</div>`;
E.bgSeg = (sel = 1) => `<div class="seg full">${["Yok", "Dolu", "Yarı saydam"].map((n, k) => `<span class="${k === sel ? "on" : ""}">${n}</span>`).join("")}</div>`;
E.bgCards = (sel = 1) => `<div class="bgs">${[["none", "Yok"], ["solid", "Dolu"], ["soft", "Yarı saydam"]].map(([k, n], i) => `<span class="${k} ${i === sel ? "on" : ""}"><b>${n}</b></span>`).join("")}</div>`;
E.brushes = (sel = 0) => {
  const prev = [
    `<path d="M4 14 C14 4 24 20 42 8" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round"/>`,
    `<path d="M4 12 C14 6 26 16 42 10" stroke="currentColor" stroke-width="9" fill="none" opacity=".5"/>`,
    `<path d="M4 14 C14 4 24 20 42 8" stroke="#2FC1FF" stroke-width="6" fill="none" stroke-linecap="round" opacity=".55"/><path d="M4 14 C14 4 24 20 42 8" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>`,
    `<rect x="12" y="4" width="22" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 13h22" stroke="currentColor" stroke-width="2.2"/>`,
  ];
  return `<div class="brs">${["Kalem", "Fosforlu", "Neon", "Silgi"].map((n, k) => `<div class="brc ${k === sel ? "on" : ""}"><svg viewBox="0 0 46 22">${prev[k]}</svg>${n}</div>`).join("")}</div>`;
};
E.BRUSH_ICONS = [["Pen", "Kalem"], ["Highlighter", "Fosforlu"], ["Sparkle", "Neon"], ["Eraser", "Silgi"]];
E.filterThumbs = (sel, o = {}) => `<div class="fts ${o.ov ? "ov" : ""}" style="${o.wrap ? "flex-wrap:wrap;" : ""}">${E.FILTER_LIST.slice(0, o.n || 7).map(([k, n]) => `<div class="ft ${k === sel ? "on" : ""}"><div style="filter:${E.FILTERS[k]}">${K.photoSunset()}</div>${n}</div>`).join("")}</div>`;
E.dial = (deg) => `<div class="dial">${Array.from({ length: 21 }, (_, k) => `<i class="${k % 5 === 0 ? "l" : ""}"></i>`).join("")}<b></b></div><div style="text-align:center;font:800 13px Inter;margin-top:4px">${deg}</div>`;

E.kbd = (go = "Bitti", sug) => {
  const r1 = "QWERTYUIOPĞÜ".split(""), r2 = "ASDFGHJKLŞİ".split(""), r3 = "ZXCVBNMÖÇ".split("");
  const k = (a) => a.map((c) => `<span>${c.toLocaleLowerCase("tr")}</span>`).join("");
  return `<div class="kbd">${sug ? `<div class="sug">${sug.map((s, i) => `${i ? "<i></i>" : ""}<span>${s}</span>`).join("")}</div>` : ""}<div class="kr">${k(r1)}</div><div class="kr">${k(r2)}</div><div class="kr"><span class="w">${ic("ArrowUp", 18, "bold")}</span>${k(r3)}<span class="w">${ic("Backspace", 18)}</span></div><div class="kr"><span class="w">123</span><span class="w">${ic("Globe", 18)}</span><span class="sp">boşluk</span><span class="go">${go}</span></div></div>`;
};

// ------------------------------------------------------------------ sticker tiles (pickers): small px art, not scaled stickers
const MA = {
  men: () => `<span class="ma ma-men">${ic("At", 13, "bold")}Ayşe</span>`,
  q: () => `<span class="ma ma-card"><i class="mq">Bana sor</i><i class="mi2"></i></span>`,
  poll: () => `<span class="ma ma-card"><i class="mq">Anket</i><i class="mo"></i><i class="mo"></i></span>`,
  slide: () => `<span class="ma ma-card"><i class="mq">Ne kadar?</i><i class="mr"><b>${ic("Fire", 11, "fill")}</b></i></span>`,
  count: () => `<span class="ma ma-count"><i>02</i><i>18</i></span>`,
  voice: () => `<span class="ma ma-voice"><b>${ic("Microphone", 13, "fill")}</b>Katıl</span>`,
  now: () => `<span class="ma ma-now">${ic("MusicNotes", 18, "fill")}</span>`,
  streak: () => `<span class="ma ma-streak">${K.flame(4, 22)}30</span>`,
  badge: () => `<span class="ma">${K.badge(40)}</span>`,
  time: () => `<span class="ma ma-time">18:42</span>`,
  date: () => `<span class="ma ma-date"><i>ARA</i>15</span>`,
  word: () => `<span class="ma ma-word">SELAM</span>`,
  gg: () => `<span class="ma ma-word" style="background:#7CE0FF">GG</span>`,
  hadi: () => `<span class="ma ma-word" style="background:#FF9AC8">HADİ!</span>`,
};
E.TILES = {
  inter: [["men", "Bahset"], ["q", "Soru"], ["poll", "Anket"], ["slide", "Tepki ölçer"], ["count", "Geri sayım"], ["voice", "Sesli sohbet"]],
  descall: [["now", "Şu an"], ["streak", "Seri"], ["badge", "Rozet"], ["time", "Saat"], ["date", "Tarih"], ["word", "Sözcük"]],
  words: [["word", "Selam"], ["gg", "GG"], ["hadi", "Hadi"]],
};
E.SHAPES = [["Heart", "#FF4D6A"], ["Star", "#FFC94D"], ["Sparkle", "#A3B6FF"], ["Fire", "#FF8A2A"], ["Lightning", "#FFD75A"], ["GameController", "#30D158"], ["MusicNotes", "#FF9CCC"], ["Moon", "#B9A3FF"], ["HandsClapping", "#FFC94D"], ["Crown", "#FFD36B"], ["ThumbsUp", "#6FA0FF"], ["Smiley", "#FFD15C"]];
E.tiles = (list, o = {}) => `<div class="sgrid" style="grid-template-columns:repeat(${o.cols || 3},1fr)">${list.map(([k, n]) => `<div class="stile ${o.dk ? "dk" : ""} ${o.on === k ? "on" : ""}" style="${o.h ? `height:${o.h}px` : ""}"><div class="art">${MA[k]()}</div>${n}</div>`).join("")}</div>`;
E.shapes = (n = 6, o = {}) => `<div class="sgrid" style="grid-template-columns:repeat(${o.cols || 6},1fr)">${E.SHAPES.slice(0, n).map(([i, c]) => `<div class="stile ${o.dk ? "dk" : ""}" style="height:${o.h || 48}px"><span class="ma-shape" style="color:${c}">${ic(i, o.sz || 24, "fill")}</span></div>`).join("")}</div>`;
E.cats = (list, sel) => `<div class="cat">${list.map((n, k) => `<span class="${k === sel ? "on" : ""}">${n}</span>`).join("")}</div>`;

// ------------------------------------------------------------------ frames
E.win = (theme, inner) => `<div class="win th-${theme} edw" style="width:1200px;height:760px">${K.titlebar()}<div class="ed">${inner}</div></div>`;
E.phone = (inner, z = 0.8) => K.phone(inner, { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: z, cls: "eph" });
E.appPhone = (inner, z = 0.8) => K.phone(inner, { theme: "dark", zoom: z });
E.title = (x = 20, y = 14, t = "Yeni hikâye") => `<div class="ed-x" style="left:${x}px;top:${y}px"><span class="rb">${ic("X", 20, "bold")}</span>${t}</div>`;
E.undo = (x, y, o = {}) => `<div class="ed-x" style="left:${x}px;top:${y}px;gap:8px"><span class="rb sm" title="Geri al">${ic("ArrowUUpLeft", 18, "bold")}</span><span class="rb sm ${o.redoOff ? "off" : ""}" title="Yinele">${ic("ArrowUUpRight", 18, "bold")}</span></div>`;
E.share = (o = {}) => `<div class="ed-foot" style="${o.style || ""}">${D.audience()}<span class="btn pri big" style="${o.off ? "opacity:.45" : ""}">Paylaş ${ic("CaretRight", 16, "bold")}</span></div>`;

// ------------------------------------------------------------------ entry points (home column, strip, user panel)
E.plainRows = (n = 5) => [
  K.dmRow("b", P.ayse, { status: "on", prev: "Akşam sesli sohbete geliyor musun?", time: "18:45", act: true }),
  K.dmRow("b", P.mert, { status: "on", prev: "Seriyi bozmayalım", time: "18:20", unread: 2 }),
  K.dmRow("b", P.zeynep, { status: "idle", prev: "Yarın görüşürüz", time: "17:02" }),
  K.dmRow("b", P.can, { status: "on", typing: 1, time: "16:40" }),
  K.dmRow("b", P.elif, { status: "dnd", prev: "Oyuna giriyorum, sonra yazarım", time: "Dün" }),
  K.dmRow("b", P.burak, { status: "off", prev: "Tamamdır, haber ver", time: "Dün" }),
].slice(0, n).join("");
E.tray = (v, o = {}) => {
  const ph = o.phone, sz = ph ? 66 : 54;
  const friends = o.empty ? [] : [["ayse", "new"], ["mert", "new"], ["can", "new"], ["zeynep", "seen"], ["elif", "seen"]];
  const fr = friends.map(([k, s]) => `<div class="it ${s === "seen" ? "seen" : ""}">${avatar(D.SETS[k].p, sz, { draft: "b", state: s })}<span>${D.SETS[k].p.name}</span></div>`).join("");
  const ownState = o.uploading ? "own" : o.ownHas ? "own" : "add";
  let first = "";
  if (v === "a") first = `<div class="it ${o.hovOwn ? "hov" : ""}">${avatar(P.me, sz, { draft: "b", state: ownState, plus: 1, cls: o.uploading ? "ring-loading" : "" })}<span>${o.uploading ? "Paylaşılıyor" : "Hikâyen"}</span></div>`;
  if (v === "b") first = `<div class="it"><div class="newc">${ic(ph ? "Camera" : "Plus", ph ? 26 : 22, "bold")}</div><span>Yeni</span></div>` + (o.ownHas ? `<div class="it">${avatar(P.me, sz, { draft: "b", state: "own" })}<span>Hikâyen</span></div>` : "");
  if (v === "c") first = `<div class="it ${o.hovOwn ? "hov" : ""}">${avatar(P.me, sz, { draft: "b", state: ownState })}<span>Hikâyen</span></div>`;
  const emptyTxt = { a: "Arkadaşların paylaşınca burada görünür. İlkini sen paylaş.", b: "Arkadaşların paylaşınca burada görünür.", c: "Arkadaşların paylaşınca burada görünür." }[v];
  const empty = o.empty ? `<div class="empty" style="flex:1"><b>Henüz hikâye yok</b><span>${emptyTxt}</span>${v === "a" ? `<span class="btn pri sm">${ic("Plus", 14, "bold")} Hikâye ekle</span>` : ""}</div>` : "";
  const right = v === "c" ? `<span style="display:flex;gap:8px;align-items:center">${o.empty ? "" : "<span>3 yeni</span>"}<span class="addp">${ic("Plus", 12, "bold")}Ekle</span></span>` : o.empty ? "" : "<span>3 yeni</span>";
  const head = ph ? "" : `<div class="tray-h"><b>Hikâyeler</b>${right}</div>`;
  return `<div class="tray2 ${ph ? "ph" : ""}">${head}<div class="row">${first}${fr}${empty}</div></div>`;
};
E.uvp = (v, o = {}) => {
  const own = o.ownHas ? "own" : "add";
  if (v === "a") return `<div class="uvp2">${avatar(P.me, 40, { draft: "b", state: own, plus: 1 })}<div class="id"><b>Deniz</b><span>${o.ownHas ? "Hikâyen · 2" : "Çevrimiçi"}</span></div><div class="ics"><span class="addb" title="Hikâye ekle">${ic("Plus", 16, "bold")}</span>${ic("Microphone", 18)}${ic("Headphones", 18)}${ic("Gear", 18)}</div></div>`;
  return `<div class="uvp2">${avatar(P.me, 40, { draft: "b", state: own, status: o.ownHas ? null : "on" })}<div class="id"><b>Deniz</b><span>${o.ownHas ? "Hikâyen · 2" : "Çevrimiçi"}</span></div><div class="ics">${ic("Microphone", 18)}${ic("Headphones", 18)}${ic("Gear", 18)}</div></div>`;
};
E.column = (o) => `<div class="col-search">${ic("MagnifyingGlass", 15)}<span>Sohbet bul veya başlat</span></div>
<div class="col-nav"><div class="col-row">${ic("Users", 19)}<span>Arkadaşlar</span></div><div class="col-row">${ic("Storefront", 19)}<span>Mağaza</span></div></div>
${o.tray}<div class="col-sec"><span>MESAJLAR</span>${ic("Plus", 14, "bold")}</div><div class="col-list">${o.rows}</div>${o.uvp}`;
const EMPTY_MSGS = [
  { p: P.ayse, t: "Bugün 18:42", lines: ["Akşam sesli sohbete geliyor musun?", "Yeni oyun gecesi var, Zeynep ve Can da gelecek."] },
  { p: P.me, t: "Bugün 18:44", lines: ["Gelirim. 21:00 gibi girerim."] },
];
E.deskApp = (theme, o) => K.deskWindow(theme, {
  column: E.column(o),
  main: o.main || K.dmChat("b", P.ayse, o.empty ? { ring: "none", peerSub: "Çevrimiçi", msgs: EMPTY_MSGS } : { segs: D.segsNew(2) }),
  overlay: o.overlay || "",
});
E.phHead = (v, o = {}) => {
  const me = avatar(P.me, 38, { draft: "b", state: o.ownHas ? "own" : "add", plus: v === "a" ? 1 : 0 });
  const grp = v === "b" ? `<div style="display:flex;gap:8px"><span class="hcam">${ic("Camera", 19)}</span><div class="phh-grp glass-c">${ic("SlidersHorizontal", 18)}${ic("Plus", 18, "bold")}</div></div>` : `<div class="phh-grp glass-c">${ic("SlidersHorizontal", 18)}${ic("Plus", 18, "bold")}</div>`;
  return `<div class="phh"><div class="phh-bar"><div class="phh-me">${me}</div>${grp}</div><h1>Sohbetler</h1><div class="phh-search">${ic("MagnifyingGlass", 16)}<span>Ara</span></div></div>`;
};
E.sohbetler = (v, o = {}) => `${E.phHead(v, o)}${E.tray(v, { ...o, phone: 1 })}<div class="ph-list">${o.empty ? E.phPlainRows() : D.phoneRows("b", { n: 5 })}</div>${o.extra || ""}${K.tabBar(0)}`;
E.phPlainRows = () => [
  K.phRow("b", P.ayse, { status: "on", prev: "Akşam sesli sohbete geliyor...", time: "18:45", unread: 1 }),
  K.phRow("b", P.mert, { status: "on", prev: "Seriyi bozmayalım", time: "18:20", unread: 2 }),
  K.phRow("b", P.zeynep, { status: "idle", prev: "Yarın görüşürüz", time: "17:02" }),
  K.phRow("b", P.can, { status: "on", typing: 1, time: "16:40" }),
  K.phRow("b", P.elif, { status: "dnd", prev: "Oyuna giriyorum", time: "Dün" }),
].join("");
E.ownViewer = (extra = "") => D.phoneViewerInner("b", { kind: "lake", who: P.me, n: 2, cur: 0, p: 0.6, own: 1, time: "3 sa" }) + extra;
})();
