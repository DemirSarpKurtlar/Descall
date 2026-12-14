"use strict";
// Shared pieces for docs/design/desk-store-fill/draft-{a,b,c}.html ("burası çok boş").
// The window, server rail, home column, top bar and chips come from the approved store draft
// (docs/design/desk-store/build/lib.cjs, which copies docs/design/desktop-nav/draft-a.html).
// Item art is the real Market 2.0 catalog art (frames, banners, badges), rendered from
// frontend/backend/catalog/shop2 and embedded as data URIs, so the files stay self-contained.
const path = require("path");
const ROOT = path.join(__dirname, "..", "..", "..", "..");
const L = require(path.join(ROOT, "docs/design/desk-store/build/lib.cjs"));
const { SETS: CAT_SETS } = require(path.join(ROOT, "frontend/backend/catalog/shop2/c1-sets-v2"));
const { BADGES } = require(path.join(ROOT, "frontend/backend/catalog/shop2/c1-badges"));

const { ic, coin, fmt } = L;

// Extra Phosphor-style icons (24 grid, 1.8 stroke).
Object.assign(L.P, {
  moon: '<path d="M20.2 14.4A8.2 8.2 0 0 1 9.6 3.8a8.4 8.4 0 1 0 10.6 10.6z"/>',
  frame: '<circle cx="12" cy="12" r="8.6"/><circle cx="12" cy="12" r="5.2"/>',
  seal: '<path d="M12 3.4l2.2 1.6 2.7-.2.9 2.6 2.3 1.4-.8 2.6.8 2.6-2.3 1.4-.9 2.6-2.7-.2L12 20.6l-2.2-1.6-2.7.2-.9-2.6-2.3-1.4.8-2.6-.8-2.6 2.3-1.4.9-2.6 2.7.2z"/><path d="M9.2 12.2l2 2 3.6-3.8"/>',
  cards: '<rect x="3.6" y="6.4" width="10.4" height="14" rx="1.8" transform="rotate(-8 8.8 13.4)"/><rect x="10" y="4.2" width="10.4" height="14" rx="1.8" transform="rotate(8 15.2 11.2)"/>',
  bell: '<path d="M6.2 16.6V11a5.8 5.8 0 0 1 11.6 0v5.6l1.6 1.8H4.6z"/><path d="M10 20.4a2.2 2.2 0 0 0 4 0"/>',
  target: '<circle cx="12" cy="12" r="8.6"/><circle cx="12" cy="12" r="4.4"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
});

// ---------------------------------------------------------------- real catalog art
const b64 = (svg) => "data:image/svg+xml;base64," + Buffer.from(svg, "utf8").toString("base64");
const setOf = (k) => CAT_SETS.find((s) => s.key === k);
const pieceArt = (k, cat) => setOf(k).pieces.find((p) => p.category === cat).art();
const badgeArt = (slug) => BADGES.find((b) => b.slug === slug).art();
const ART = {
  dFrame: pieceArt("derin-isilti", "avatar_frame"),
  dBanner: pieceArt("derin-isilti", "banner"),
  dBadge: pieceArt("derin-isilti", "profile_badge"),
  kFrame: pieceArt("kar-feneri", "avatar_frame"),
  kBanner: pieceArt("kar-feneri", "banner"),
  kBadge: pieceArt("kar-feneri", "profile_badge"),
  bHeart: badgeArt("heartbeat"),
  bGuard: badgeArt("guardian"),
  bAtom: badgeArt("atom"),
};
const ART_CSS = Object.entries(ART).map(([k, svg]) => `.im-${k}{background-image:url("${b64(svg)}")}`).join("\n");
const im = (k, cls = "", style = "") => `<i class="im im-${k}${cls ? " " + cls : ""}"${style ? ` style="${style}"` : ""} aria-hidden="true"></i>`;

// ---------------------------------------------------------------- data (Market 2.0 offer right now)
const RAR = { common: ["Yaygın", "#9AA3B8"], rare: ["Nadir", "#5BA8FF"], epic: ["Destansı", "#B07CFF"], legendary: ["Efsanevi", "#F6B44A"], mythic: ["Mitik", "#FF6FA8"] };

const TODAY = [
  { id: "kalp", name: "Kalp Atışı", cat: "Rozet", price: 160, rarity: "common", art: "bHeart", glow: "255,96,140", desc: "Pembe bir yuvarlakta sıcacık bir kalp." },
  { id: "deniz", name: "Denizanası", cat: "Rozet", price: 220, old: 300, sale: 27, isNew: true, rarity: "epic", art: "dBadge", glow: "255,63,216", desc: "Derin deniz damlasında parlayan pembe bir denizanası.", set: "Derin Işıltı" },
  { id: "muhafiz", name: "Muhafız", cat: "Rozet", price: 480, rarity: "rare", art: "bGuard", glow: "150,176,214", desc: "Çelik kalkanda çapraz iki kılıç." },
  { id: "atom", name: "Atom", cat: "Rozet", price: 600, rarity: "epic", art: "bAtom", glow: "24,200,220", desc: "Camgöbeği altıgende dönen yörüngeler." },
];

// The 9 pieces every set has, in the Market 2.0 order.
const PIECE_ORDER = ["avatar_frame", "banner", "profile_badge", "chat_bubble", "profile_color", "profile_aura", "avatar_effect", "voice_tile", "join_sound"];
const PIECE_LABEL = { avatar_frame: "Çerçeve", banner: "Afiş", profile_badge: "Rozet", chat_bubble: "Balon", profile_color: "Ad rengi", profile_aura: "Aura", avatar_effect: "Efekt", voice_tile: "Ses kutusu", join_sound: "Katılma sesi" };

const SETS = {
  derin: {
    key: "derin", name: "Derin Işıltı", left: "13 gün 6 sa", total: 5670, price: 4252, save: 25,
    pitch: "Güneşin hiç ulaşmadığı derinlikte kendi ışığıyla yanan denizanaları ve plankton kıvılcımları.",
    pal: { deep: "#02100f", mid: "#0e4f5a", hi: "#2ff5e6", acc: "#ff3fd8", ink: "#E6FFFC", cardA: "#0B3A40", cardB: "#04161A" },
    art: { frame: "dFrame", banner: "dBanner", badge: "dBadge" },
    pieces: [
      ["avatar_frame", "Denizanası Halkası", 960, "mythic"],
      ["banner", "Işıltılı Uçurum", 780, "legendary"],
      ["profile_badge", "Denizanası", 300, "epic"],
      ["chat_bubble", "Biyolüminesans", 470, "epic"],
      ["profile_color", "Derin Camgöbeği", 400, "rare"],
      ["profile_aura", "Plankton Bulutu", 830, "legendary"],
      ["avatar_effect", "Denizanası Nabzı", 910, "mythic"],
      ["voice_tile", "Derin Dalga", 690, "epic"],
      ["join_sound", "Derin Yankı", 330, "rare"],
    ],
  },
  kar: {
    key: "kar", name: "Kar Feneri", left: "13 gün 6 sa", total: 5230, price: 3922, save: 25,
    pitch: "Karlı bir yamaç köyünde, çam kokusu ve sıcak fener ışığıyla geçen sakin bir kış gecesi.",
    pal: { deep: "#0f2a22", mid: "#b3263a", hi: "#ffb54a", acc: "#fff6ea", ink: "#FFF6EA", cardA: "#2A1A14", cardB: "#0F1E18" },
    art: { frame: "kFrame", banner: "kBanner", badge: "kBadge" },
    pieces: [
      ["avatar_frame", "Fenerli Çelenk", 920, "legendary"],
      ["banner", "Yamaç Köyü", 760, "legendary"],
      ["profile_badge", "Sıcak Fener", 290, "epic"],
      ["chat_bubble", "Kış Akşamı", 440, "epic"],
      ["profile_color", "Fener Sarısı", 380, "rare"],
      ["profile_aura", "Fener Hâlesi", 670, "epic"],
      ["avatar_effect", "Kar Serpintisi", 820, "legendary"],
      ["voice_tile", "Kış Penceresi", 650, "epic"],
      ["join_sound", "Karda Adım", 300, "rare"],
    ],
  },
};
for (const s of Object.values(SETS)) {
  const sum = s.pieces.reduce((a, p) => a + p[2], 0);
  if (sum !== s.total) throw new Error(`${s.name}: pieces add up to ${sum}, not ${s.total}`);
}

// ---------------------------------------------------------------- small components
const price = (n, old, cls = "") => `<span class="st-price${cls ? " " + cls : ""}">${old ? `<s>${fmt(old)}</s>` : ""}${coin()}<b>${fmt(n)}</b></span>`;
const rar = (r, text = true) => `<span class="st-rar" style="--rc:${RAR[r][1]}"><i></i>${text ? RAR[r][0] : ""}</span>`;
const bdgs = (it) => {
  const b = [];
  if (it.sale) b.push(`<span class="st-bdg b-sale">-%${it.sale}</span>`);
  if (it.isNew) b.push(`<span class="st-bdg b-new">YENİ</span>`);
  return b.length ? `<span class="st-bdgs">${b.join("")}</span>` : "";
};

// The "D" avatar of the signed-in user (Deniz), optional frame art on top.
const avatar = (size, { frame = "", ring = "" } = {}) => `<span class="fx-av" style="--s:${size}px">${ring ? `<span class="fx-avring" style="--rc:${ring}"></span>` : ""}<span class="fx-avc">D</span><span class="fx-avdot"></span>${frame ? im(frame, "fx-avframe") : ""}</span>`;

/** Visual for one set piece (thumb content). size: "sm" (tile) | "md". */
function pieceVisual(set, cat) {
  const p = set.pal;
  switch (cat) {
    case "avatar_frame": return `<span class="pcv pcv-frame">${avatar(46, { frame: set.art.frame })}</span>`;
    case "banner": return `<span class="pcv pcv-banner">${im(set.art.banner, "cover")}</span>`;
    case "profile_badge": return `<span class="pcv pcv-badge" style="--g:${p.acc}">${im(set.art.badge)}</span>`;
    case "chat_bubble": return `<span class="pcv pcv-bub"><span class="pcv-bubi" style="background:linear-gradient(135deg,${p.mid},${p.deep});box-shadow:inset 0 0 0 1.2px ${p.hi}aa,0 0 14px -4px ${p.hi};color:${p.ink}">Selam</span></span>`;
    case "profile_color": return `<span class="pcv pcv-col" style="background:linear-gradient(160deg,${p.cardA},${p.cardB})"><b style="background-image:linear-gradient(90deg,${p.hi},${p.acc})">Deniz</b></span>`;
    case "profile_aura": return `<span class="pcv pcv-aura" style="--a:${p.hi};--b:${p.acc}">${avatar(34)}</span>`;
    case "avatar_effect": return `<span class="pcv pcv-fx" style="--a:${p.hi};--b:${p.acc}">${avatar(34)}<i class="d1"></i><i class="d2"></i><i class="d3"></i><i class="d4"></i></span>`;
    case "voice_tile": return `<span class="pcv pcv-vt" style="background:linear-gradient(150deg,${p.mid},${p.deep})">${avatar(26, { ring: p.hi })}<i class="vt-mic">${ic("mic", 9)}</i></span>`;
    case "join_sound": return `<span class="pcv pcv-js" style="--a:${p.hi}"><i class="js-play">${ic("play", 9)}</i>${[5, 9, 14, 8, 12, 6, 10, 4].map((h) => `<b style="height:${h * 1.4}px"></b>`).join("")}</span>`;
    default: return "";
  }
}

/** One set piece tile: art square + name + label + price. o.compact = art + label only. */
function pieceTile(set, piece, o = {}) {
  const [cat, name, pr, r] = piece;
  if (o.row) return `<div class="pt is-row${o.sel ? " is-sel" : ""}" tabindex="0" role="button" aria-label="${name}"><div class="pt-art">${pieceVisual(set, cat)}</div><div class="pt-rtx"><div class="pt-nm">${name}</div><div class="pt-meta"><span class="st-rar" style="--rc:${RAR[r][1]}"><i></i>${PIECE_LABEL[cat]}</span>${price(pr)}</div></div></div>`;
  if (o.compact) return `<div class="pt is-compact" title="${name} · ${PIECE_LABEL[cat]}"><div class="pt-art">${pieceVisual(set, cat)}</div><span class="pt-cat">${PIECE_LABEL[cat]}</span></div>`;
  return `<div class="pt${o.sel ? " is-sel" : ""}" tabindex="0" role="button" aria-label="${name}"><div class="pt-art">${pieceVisual(set, cat)}</div><div class="pt-nm">${name}</div><div class="pt-meta"><span class="st-rar" style="--rc:${RAR[r][1]}"><i></i>${PIECE_LABEL[cat]}</span>${price(pr)}</div></div>`;
}

/** Today card (Günün ürünleri). o.thumb = extra class on the thumb, o.stage = custom thumb inner. */
function todayCard(it, o = {}) {
  const cls = ["st-card", "td", o.cls, o.hover ? "is-hover" : "", o.sel ? "is-sel" : ""].filter(Boolean).join(" ");
  const stage = o.stage ? o.stage(it) : `<span class="td-glow" style="--g:${it.glow}"></span>${im(it.art, "td-badge")}`;
  const hov = `<span class="st-hov"><span class="btn glass">${ic("eye", 14)}Önizle</span><span class="btn pri">Al</span></span>`;
  return `<div class="${cls}" tabindex="0" role="button" aria-label="${it.name}"><div class="st-thumb td-thumb">${stage}${bdgs(it)}${hov}</div>${o.why ? `<div class="td-why">${o.why}</div>` : ""}<div class="st-nm">${it.name}</div><div class="st-meta"><span class="st-catl">${it.cat}</span>${price(it.price, it.old)}</div>${o.extra || ""}</div>`;
}

/** Live profile card wearing a look: banner art, frame, name colour, badge. */
function liveCard(o = {}) {
  const set = o.set || SETS.derin;
  const p = set.pal;
  const badge = o.badge || set.art.badge;
  const nameCol = o.nameCol === false ? "#fff,#fff" : `${p.hi},${p.acc}`;
  return `<div class="lc${o.cls ? " " + o.cls : ""}" style="--ca:${p.cardA};--cb:${p.cardB};--ga:${p.hi}">
  <div class="lc-ban">${im(o.banner || set.art.banner, "cover")}</div>
  <div class="lc-av">${avatar(o.av || 64, { frame: o.frame === false ? "" : set.art.frame })}</div>
  <div class="lc-body"><div class="lc-nm"><b style="background-image:linear-gradient(90deg,${nameCol})">Deniz</b>${im(badge, "lc-badge")}</div><small>@deniz · Çevrimiçi</small>${o.about ? `<div class="lc-sec">Hakkında</div><p>Akşamları seste, hafta sonu kamp ve müzik.</p>` : ""}</div>
</div>`;
}

/** Chat line wearing a bubble (and optionally a badge next to the name). */
function liveChat(o = {}) {
  const set = o.set || SETS.derin;
  const p = set.pal;
  return `<div class="lch${o.cls ? " " + o.cls : ""}">${avatar(o.av || 34, { frame: o.frame ? set.art.frame : "" })}<div class="lch-tx"><div class="lch-who"><b${o.nameCol ? ` class="gr" style="background-image:linear-gradient(90deg,${p.hi},${p.acc})"` : ""}>Deniz</b>${o.badge ? im(o.badge, "lch-badge") : ""}<small>21:41</small></div><div class="lch-bub" style="${o.plain ? "" : `background:linear-gradient(135deg,${p.mid},${p.deep});box-shadow:inset 0 0 0 1.2px ${p.hi}aa,0 0 18px -6px ${p.hi};color:${p.ink}`}">${o.text || "Yeni görünümüm nasıl olmuş?"}</div></div></div>`;
}

// ---------------------------------------------------------------- top bar + chips (unchanged from the live page)
const top = () => `<header class="st-top">
  <span class="st-pill fx-title">${ic("store", 18)}Mağaza</span>
  <span class="st-grow"></span>
  <div class="st-search" role="search">${ic("search", 16)}<span class="ph">Ürün, set veya renk ara</span><span class="kbd">Ctrl K</span></div>
  <div class="st-wallet" title="DesCoin bakiyen">${coin("lg")}<b>4.280</b><small>bugün +60</small><span class="st-earn">${ic("plus", 13)}<span>Kazan</span></span></div>
  <button class="btn gho" style="height:36px">${ic("package", 16)}<span>Envanter</span></button>
</header>`;

const chips = () => `<div class="fx-cats" role="tablist" aria-label="Mağaza"><span class="st-chip on" role="tab" aria-selected="true">Tümü</span><span class="st-chip" role="tab">${ic("stack", 14)}Setler <span class="n">2</span></span><span class="st-grow"></span><span class="fx-refresh" title="Bugünün vitrini her gün 00:00'da yenilenir">${ic("clock", 14)}6 sa 27 dk sonra yenilenir</span></div>`;

/** The hero carousel of the period's sets (same as the live page). o.compact drops the live look. */
function hero(o = {}) {
  const s = o.set || SETS.derin;
  const look = o.look === false ? "" : `<div class="hr-look">${liveCard({ set: s, cls: "is-hero" })}</div><div class="hr-chat">${liveChat({ set: s })}</div>`;
  return `<section class="hr${o.cls ? " " + o.cls : ""}" aria-roledescription="carousel" aria-label="Bu dönemin setleri">
  <div class="hr-art">${im(s.art.banner, "cover")}</div><div class="hr-shade"></div>
  <div class="hr-tx">
    <div class="hr-eyebrow"><span class="st-bdg b-new">SET</span>Bu dönemin seti · 9 parça<span class="hr-timer">${ic("clock", 12)}${s.left}</span></div>
    <h1>${s.name}</h1>
    <p>${s.pitch}</p>
    ${o.strip ? `<div class="hr-strip">${s.pieces.map((pc) => pieceTile(s, pc, { compact: true })).join("")}</div>` : ""}
    <div class="hr-buy">${price(s.price, s.total, "big")}<span class="hr-save">%${s.save} set indirimi</span></div>
    <div class="hr-acts"><button class="btn pri">${ic("stack", 16)}Seti incele</button><button class="btn glass">${ic("hanger", 16)}Üzerimde dene</button></div>
  </div>
  ${look}
  <div class="hr-nav"><span class="hr-dots" aria-label="Set 1 / 2"><i class="on"></i><i></i></span><button class="hr-round" aria-label="Önceki">${ic("chevL", 15)}</button><button class="hr-round" aria-label="Sonraki">${ic("chevR", 15)}</button></div>
</section>`;
}

const todayHead = (extra = "") => `<div class="fx-head">${ic("sparkle", 18, "h")}<h2 class="st-h2">Günün ürünleri</h2><span class="cnt">4 farklı kategoriden, sana özel</span><span class="st-grow"></span>${extra}<span class="cnt">${ic("clock", 13)} 6 sa 27 dk sonra yenilenir</span></div>`;

/** Night market, closed tonight until 22:00 (the empty night-market state). o.variant: strip | card | pill */
function nightClosed(o = {}) {
  const v = o.variant || "strip";
  const deck = `<span class="ngt-deck" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map((i) => `<i style="--i:${i}"></i>`).join("")}</span>`;
  if (v === "pill") return `<div class="ngt ngt-pill"><span class="ngt-ic">${ic("moon", 17)}</span><div class="ngt-tx"><b>Gece pazarı 22:00'de açılır</b><small>6 kapalı kart · 3 açma hakkı · %60'a varan gizli indirim</small></div><span class="ngt-count"><small>Açılmasına</small><b>4 sa 27 dk</b></span></div>`;
  if (v === "card") return `<section class="ngt ngt-card" aria-label="Gece pazarı"><div class="ngt-top"><span class="ngt-ic">${ic("moon", 18)}</span><div class="ngt-tx"><b>Gece pazarı</b><small>Bu gece kapalı · sana özel gizli indirimlerle açılır</small></div></div>${deck}<div class="ngt-big"><small>Açılmasına</small><b>4 sa 27 dk</b><span>Bu gece 22:00 - 02:00</span></div><div class="ngt-facts"><span>${ic("cards", 14)}6 kapalı kart</span><span>${ic("refresh", 14)}3 açma hakkı</span><span>${ic("tag", 14)}%60'a varan indirim</span></div></section>`;
  return `<section class="ngt ngt-strip" aria-label="Gece pazarı"><span class="ngt-ic">${ic("moon", 20)}</span><div class="ngt-tx"><b>Gece pazarı 22:00'de açılır</b><small>Bu gece 22:00 - 02:00 · 6 kapalı kart, 3 açma hakkı, %60'a varan gizli indirim. Kartlar sadece sana özel.</small></div>${deck}<span class="ngt-count"><small>Açılmasına</small><b>4 sa 27 dk</b></span></section>`;
}

// ---------------------------------------------------------------- shared CSS
const CSS = `
${ART_CSS}
.im{display:block;background-position:center;background-repeat:no-repeat;background-size:contain}
.im.cover{background-size:cover;position:absolute;inset:0}
.fx-title{background:transparent;box-shadow:none;padding:0 4px;font-size:16px;font-weight:720;letter-spacing:-.015em}
.fx-title .ic{color:var(--brand-hi)}
.st-search .kbd{height:22px;padding:0 6px;border-radius:6px;background:var(--chip);font-size:11px;font-weight:650;color:var(--t2);display:inline-flex;align-items:center}
.fx-cats{flex:none;display:flex;align-items:center;gap:7px;padding:0 18px 12px 21px;position:relative;z-index:2}
.fx-refresh{display:inline-flex;align-items:center;gap:6px;color:var(--t3);font-size:12.5px;font-weight:600;padding:0 4px;white-space:nowrap}
.fx-scroll{-webkit-mask-image:linear-gradient(180deg,#000 calc(100% - 28px),transparent);mask-image:linear-gradient(180deg,#000 calc(100% - 28px),transparent)}
.fx-inner{padding:0 21px 28px;display:flex;flex-direction:column;gap:21px}
.fx-head{display:flex;align-items:center;gap:10px;margin-bottom:12px;min-height:30px;white-space:nowrap}
.fx-head .ic.h{color:var(--brand-hi)}
.fx-head .cnt{color:var(--t3);font-size:12.5px;font-weight:600;display:inline-flex;align-items:center;gap:5px}
/* avatar */
.fx-av{position:relative;flex:none;width:var(--s);height:var(--s);display:inline-block}
.fx-avc{position:absolute;inset:0;border-radius:50%;display:grid;place-items:center;background:linear-gradient(140deg,#2F9E8F,#1C5E66);color:#fff;font-weight:700;font-size:calc(var(--s) * .42);box-shadow:0 0 0 calc(var(--s) * .05) rgba(255,255,255,.9)}
.fx-avdot{position:absolute;right:2%;bottom:2%;width:26%;height:26%;border-radius:50%;background:#3BD671;box-shadow:0 0 0 calc(var(--s) * .05) #10131c}
.fx-avframe{position:absolute;left:-19%;top:-19%;width:138%;height:138%;pointer-events:none}
.fx-avring{position:absolute;inset:-12%;border-radius:50%;box-shadow:0 0 0 2px var(--rc),0 0 12px var(--rc)}
/* piece visuals */
.pcv{position:absolute;inset:0;display:grid;place-items:center}
.pcv-frame .fx-avframe{left:-22%;top:-22%;width:144%;height:144%}
.pcv-badge .im{width:58%;height:58%;filter:drop-shadow(0 6px 10px rgba(0,0,0,.45))}
.pcv-badge::before,.td-glow{content:"";position:absolute;inset:0;background:radial-gradient(50% 50% at 50% 50%,color-mix(in srgb,var(--g) 40%,transparent),transparent 70%)}
.pcv-bubi{padding:5px 10px;border-radius:12px 12px 12px 4px;font-size:11.5px;font-weight:600;white-space:nowrap}
.pcv-col b{font-size:17px;font-weight:800;letter-spacing:-.02em;-webkit-background-clip:text;background-clip:text;color:transparent}
.pcv-aura .fx-av{box-shadow:0 0 0 2px var(--a),0 0 18px 4px color-mix(in srgb,var(--a) 70%,transparent),0 0 34px 10px color-mix(in srgb,var(--b) 40%,transparent);border-radius:50%}
.pcv-fx .fx-av{border-radius:50%;box-shadow:0 0 0 3px color-mix(in srgb,var(--a) 85%,transparent)}
.pcv-fx i{position:absolute;width:7px;height:7px;border-radius:50%;background:var(--b);box-shadow:0 0 8px var(--b)}
.pcv-fx .d1{transform:translate(-26px,-12px)}.pcv-fx .d2{transform:translate(24px,-16px);background:var(--a);box-shadow:0 0 8px var(--a)}.pcv-fx .d3{transform:translate(22px,18px);width:5px;height:5px}.pcv-fx .d4{transform:translate(-22px,16px);width:5px;height:5px;background:var(--a)}
.pcv-vt{inset:16% 12%;border-radius:9px;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.2)}
.vt-mic{position:absolute;right:6px;bottom:5px;width:15px;height:15px;border-radius:50%;display:grid;place-items:center;background:rgba(0,0,0,.45);color:#fff}
.pcv-js{display:flex;align-items:center;justify-content:center;gap:3px}
.pcv-js b{width:3px;border-radius:2px;background:var(--a);box-shadow:0 0 6px color-mix(in srgb,var(--a) 70%,transparent)}
.js-play{width:20px;height:20px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.16);color:#fff;margin-right:5px;font-style:normal}
/* piece tile */
.pt{display:flex;flex-direction:column;gap:6px;min-width:0;padding:5px 5px 8px;border-radius:14px;background:var(--card);box-shadow:inset 0 0 0 .5px var(--hair2);cursor:pointer}
.pt:hover{background:var(--card-hi)}
.pt.is-sel{background:rgba(var(--brand-rgb),.14);box-shadow:inset 0 0 0 1.5px rgba(var(--brand-rgb),.75)}
.pt-art{position:relative;aspect-ratio:1/.78;border-radius:10px;overflow:hidden;background:radial-gradient(80% 80% at 50% 30%,rgba(255,255,255,.07),transparent 70%),#121424}
.pt-nm{font-size:12.5px;font-weight:620;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 3px}
.pt-meta{display:flex;align-items:center;gap:6px;padding:0 3px;font-size:11.5px;color:var(--t3);white-space:nowrap;min-width:0}
.pt-meta .st-rar{min-width:0;overflow:hidden;text-overflow:ellipsis}
.pt-meta .st-price{font-size:12px}
.pt.is-row{flex-direction:row;align-items:center;gap:11px;padding:6px 10px 6px 6px}
.pt.is-row .pt-art{width:64px;height:50px;aspect-ratio:auto;flex:none}
.pt-rtx{min-width:0;flex:1;display:flex;flex-direction:column;gap:3px}
.pt.is-row .pt-nm{font-size:13px;padding:0}
.pt.is-row .pt-meta{padding:0}
.pt.is-row .pt-meta .st-price{margin-left:auto}
.pt.is-compact{padding:0;background:none;box-shadow:none;gap:4px;align-items:center}
.pt.is-compact .pt-art{width:100%;border-radius:9px;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.18);background:rgba(8,10,24,.55)}
.pt-cat{font-size:10.5px;font-weight:600;color:rgba(255,255,255,.72);white-space:nowrap}
/* today cards */
.td .td-thumb{height:140px;background:radial-gradient(90% 90% at 50% 40%,rgba(255,255,255,.06),transparent 70%),#141626;display:grid;place-items:center}
.td-glow{--g:255,255,255;background:radial-gradient(42% 52% at 50% 50%,rgba(var(--g),.42),transparent 72%)}
.td-badge{position:relative;width:auto;height:54%;aspect-ratio:1;filter:drop-shadow(0 8px 14px rgba(0,0,0,.45))}
.td-why{display:flex;align-items:center;gap:6px;padding:0 4px;font-size:11.5px;font-weight:650;color:#FF8A8F}
.td-why .ic{flex:none}
.td .st-nm{font-size:14px}
/* live card + chat */
.lc{position:relative;border-radius:16px;overflow:hidden;background:linear-gradient(170deg,var(--ca),var(--cb));box-shadow:0 14px 30px -14px rgba(0,0,0,.6),inset 0 0 0 .5px rgba(255,255,255,.16),0 0 0 1px color-mix(in srgb,var(--ga) 30%,transparent);color:#fff}
.lc-ban{height:80px;position:relative}
.lc-av{position:absolute;left:14px;top:46px}
.lc-body{padding:40px 14px 14px}
.lc-nm{display:flex;align-items:center;gap:6px}
.lc-nm b{font-size:18px;font-weight:800;letter-spacing:-.02em;-webkit-background-clip:text;background-clip:text;color:transparent;white-space:nowrap}
.lc-badge{width:20px;height:20px;flex:none}
.lc-body small{display:block;color:rgba(255,255,255,.72);font-size:12px;margin-top:2px}
.lc-sec{margin-top:10px;font-size:10.5px;font-weight:750;letter-spacing:.07em;text-transform:uppercase;color:rgba(255,255,255,.6)}
.lc-body p{margin:3px 0 0;font-size:12.5px;color:rgba(255,255,255,.88);line-height:1.4}
.lch{display:flex;gap:10px;align-items:flex-start}
.lch-tx{min-width:0}
.lch-who{display:flex;align-items:center;gap:6px}.lch-who b{font-size:13px;font-weight:700}.lch-who small{font-size:11px;color:var(--t3)}
.lch-who b.gr{-webkit-background-clip:text;background-clip:text;color:transparent}
.lch-badge{width:16px;height:16px}
.lch-bub{margin-top:4px;display:inline-block;padding:7px 12px;border-radius:14px 14px 14px 5px;font-size:13px;line-height:1.35;font-weight:500;background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair)}
/* hero */
.hr{position:relative;height:276px;border-radius:20px;overflow:hidden;flex:none;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.16),0 18px 40px -18px rgba(0,0,0,.6);color:#fff;background:#06181a}
.hr-art{position:absolute;inset:0}
.hr-shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(6,10,26,.9) 0%,rgba(6,10,26,.66) 38%,rgba(6,10,26,.06) 70%)}
.hr-tx{position:absolute;left:28px;top:24px;bottom:22px;width:440px;display:flex;flex-direction:column}
.hr-eyebrow{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:650;color:rgba(255,255,255,.82);white-space:nowrap}
.hr-eyebrow .st-bdg{box-shadow:none}
.hr-timer{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 9px;border-radius:11px;background:rgba(255,255,255,.14);font-size:11.5px;font-weight:650;color:#fff}
.hr h1{margin:12px 0 6px;font-size:34px;font-weight:780;letter-spacing:-.03em;line-height:1.05}
.hr p{margin:0;font-size:13.5px;color:rgba(255,255,255,.84);line-height:1.45;max-width:400px}
.hr-buy{display:flex;align-items:center;gap:10px;margin-top:auto;margin-bottom:12px}
.hr-buy .st-price{margin-left:0;color:#FFD27A}
.hr-buy .st-price s{color:rgba(255,255,255,.5)}
.hr-save{height:22px;padding:0 8px;border-radius:7px;background:rgba(242,84,91,.92);font-size:11.5px;font-weight:750;display:inline-flex;align-items:center}
.hr-acts{display:flex;gap:8px}
.btn.glass{background:rgba(255,255,255,.15);color:#fff;-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.3)}
.hr-look{position:absolute;right:32px;top:22px;width:236px}
.lc.is-hero .lc-body{padding-bottom:12px}
.hr-chat{position:absolute;right:284px;bottom:22px;padding:10px 12px;border-radius:14px;background:rgba(10,14,28,.66);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);box-shadow:0 14px 30px -12px rgba(0,0,0,.6),inset 0 0 0 .5px rgba(255,255,255,.18)}
.hr-chat .lch-who small{color:rgba(255,255,255,.6)}
.hr-nav{position:absolute;right:32px;bottom:20px;display:flex;align-items:center;gap:10px}
.hr-look ~ .hr-nav{right:282px;bottom:auto;top:22px}
.hr-dots{display:flex;gap:6px;align-items:center;margin-right:4px}
.hr-dots i{width:6px;height:6px;border-radius:3px;background:rgba(255,255,255,.4)}
.hr-dots i.on{width:20px;background:#fff}
.hr-round{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.16);color:#fff;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.3)}
/* night market (closed) */
.ngt{position:relative;border-radius:18px;overflow:hidden;background:radial-gradient(60% 120% at 0% 0%,rgba(124,92,255,.24),transparent 70%),radial-gradient(50% 120% at 100% 100%,rgba(var(--brand-rgb),.16),transparent 70%),var(--card);box-shadow:inset 0 0 0 .5px var(--hair)}
.ngt-ic{width:40px;height:40px;border-radius:13px;display:grid;place-items:center;flex:none;background:rgba(124,92,255,.22);color:#CBBEFF;box-shadow:inset 0 0 0 .5px rgba(160,140,255,.45)}
.ngt-tx{min-width:0}
.ngt-tx b{display:block;font-size:14.5px;font-weight:700;letter-spacing:-.01em}
.ngt-tx small{display:block;margin-top:2px;color:var(--t3);font-size:12.5px;line-height:1.4}
.ngt-count{display:flex;flex-direction:column;align-items:flex-end;flex:none;white-space:nowrap}
.ngt-count small{font-size:11px;font-weight:650;color:var(--t3);text-transform:uppercase;letter-spacing:.06em}
.ngt-count b{font-size:20px;font-weight:780;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.ngt-deck{position:relative;display:flex;flex:none}
.ngt-deck i{width:30px;height:42px;border-radius:7px;margin-left:-12px;background:repeating-linear-gradient(45deg,rgba(255,255,255,.06) 0 4px,transparent 4px 8px),linear-gradient(160deg,#3A2E7A,#1B1640);box-shadow:inset 0 0 0 1px rgba(203,190,255,.35),0 6px 12px -6px rgba(0,0,0,.6);transform:rotate(calc((var(--i) - 2.5) * 5deg)) translateY(calc(var(--i) * var(--i) * .25px))}
.ngt-deck i:first-child{margin-left:0}
.ngt-strip{display:flex;align-items:center;gap:14px;padding:14px 18px}
.ngt-strip .ngt-tx{flex:1}
.ngt-strip .ngt-deck{margin:0 16px}
.ngt-pill{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:16px}
.ngt-pill .ngt-tx{flex:1}
.ngt-pill .ngt-tx b{font-size:13.5px}.ngt-pill .ngt-tx small{font-size:11.5px}
.ngt-pill .ngt-count b{font-size:16px}
.ngt-card{display:flex;flex-direction:column;gap:14px;padding:16px}
.ngt-top{display:flex;align-items:center;gap:12px}
.ngt-card .ngt-deck{align-self:center;margin:6px 0 2px}
.ngt-card .ngt-deck i{width:42px;height:58px;margin-left:-16px}
.ngt-big{display:flex;flex-direction:column;align-items:center;text-align:center;gap:2px}
.ngt-big small{font-size:11px;font-weight:650;color:var(--t3);text-transform:uppercase;letter-spacing:.06em}
.ngt-big b{font-size:30px;font-weight:800;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.ngt-big span{font-size:12.5px;color:var(--t2)}
.ngt-facts{display:flex;flex-wrap:wrap;gap:6px;justify-content:center}
.ngt-facts span{height:26px;padding:0 9px;border-radius:13px;display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;color:var(--t2);background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair2)}
`;

/** Wraps a draft into the app shell (window bar, rail, home column, store panel). */
const page = ({ title, draftCss, body }) => L.page({
  title,
  draftCss: CSS + draftCss,
  states: [["home", "Mağaza (gece pazarı kapalı)"]],
  main: `${top()}${chips()}<div class="st-scroll fx-scroll">${body}</div>`,
});

module.exports = { L, ic, coin, fmt, im, price, rar, bdgs, avatar, TODAY, SETS, PIECE_ORDER, PIECE_LABEL, RAR, pieceVisual, pieceTile, todayCard, liveCard, liveChat, hero, todayHead, nightClosed, page };
