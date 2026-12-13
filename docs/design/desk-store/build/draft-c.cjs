"use strict";
// Draft C: "Haftalık vitrin" — an editorial showcase (date line, big mosaic of featured
// tiles), category chips with icons, real filters (price range, owned, new, on sale) over a
// dense grid, and a try-on drawer ("Deneme kabini") that collects items and shows them on
// your profile card, a chat line and a voice tile. Purchase = the drawer's confirm step.
const L = require("./lib.cjs");
const { ic, ITEMS: X, CATS, TOTAL, card, coin, fmt, sceneSVG, profileCard, chatLine, art, flagSVG } = L;

const css = `
.c-top{gap:10px}
.c-title{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:720;letter-spacing:-.015em;padding-left:4px;white-space:nowrap}
.c-title .ic{color:var(--brand-hi)}
.c-kabin{height:36px;position:relative;white-space:nowrap}
.c-kabin .cnt{min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--brand);color:#fff;font-size:11px;font-weight:750;display:inline-grid;place-items:center;margin-left:2px}
.c-kabin.on{background:rgba(var(--brand-rgb),.2);box-shadow:inset 0 0 0 1px rgba(var(--brand-rgb),.55);color:var(--t1)}
.c-inv{height:36px;white-space:nowrap}
.c-body{flex:1;min-height:0;position:relative;display:flex;flex-direction:column}
.c-scroll{-webkit-mask-image:linear-gradient(180deg,#000 calc(100% - 26px),transparent);mask-image:linear-gradient(180deg,#000 calc(100% - 26px),transparent)}
.c-inner{padding:2px 21px 28px;display:flex;flex-direction:column;gap:14px}
/* editorial header */
.c-ed{display:flex;align-items:flex-end;gap:14px;flex:none}
.c-ed-tx{min-width:0}
.c-date{font-size:11px;font-weight:750;letter-spacing:.09em;color:var(--brand-hi);text-transform:uppercase}
.c-ed h1{margin:3px 0 0;font-size:26px;font-weight:780;letter-spacing:-.03em;line-height:1.1}
.c-ed p{margin:3px 0 0;font-size:13px;color:var(--t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.c-renew{height:30px;padding:0 11px;border-radius:15px;display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--t2);background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair2);white-space:nowrap;flex:none}
.c-renew .ic{color:var(--t3)}
/* mosaic */
.c-mos{display:grid;grid-template-columns:1.6fr 1fr 1fr;grid-template-rows:132px 118px;gap:10px;flex:none}
.c-t{position:relative;border-radius:18px;overflow:hidden;color:#fff;outline:none;cursor:pointer;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.14),0 14px 30px -18px rgba(0,0,0,.7);transition:transform .16s cubic-bezier(.2,.8,.2,1),box-shadow .16s}
.c-t:hover,.c-t.is-hover{transform:translateY(-2px);box-shadow:inset 0 0 0 1px rgba(255,255,255,.3),0 18px 34px -16px rgba(0,0,0,.75)}
.c-t:focus-visible,.c-t.is-focus{box-shadow:0 0 0 2px var(--brand-hi),0 0 0 5px rgba(var(--brand-rgb),.22)}
.c-t>.art,.c-t>.scene{position:absolute;inset:0;width:100%;height:100%}
.c-t .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(8,10,24,0) 28%,rgba(8,10,24,.86))}
.c-t .st-bdgs{left:12px;top:12px}
.c-t .tx{position:absolute;left:14px;right:14px;bottom:12px;display:flex;align-items:flex-end;gap:10px}
.c-t .tx>div{flex:1;min-width:0}
.c-t .tx b{display:block;font-size:15px;font-weight:700;letter-spacing:-.015em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.c-t .tx small{display:block;font-size:12px;color:rgba(255,255,255,.76);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.c-t .st-price{color:#FFD27A;margin-left:0}.c-t .st-price s{color:rgba(255,255,255,.55)}
.c-big{grid-row:1/3}
.c-big .shade{background:linear-gradient(90deg,rgba(9,11,30,.9) 0%,rgba(9,11,30,.6) 46%,rgba(9,11,30,.06) 80%)}
.c-big .tx{left:22px;right:22px;top:18px;bottom:18px;flex-direction:column;align-items:flex-start;gap:0}
.c-big .tx>div{flex:none}
.c-eye{display:flex;align-items:center;gap:7px;font-size:11px;font-weight:750;letter-spacing:.08em;color:rgba(255,255,255,.78)}
.c-eye .st-bdg{box-shadow:none;letter-spacing:.03em}
.c-big h2{margin:10px 0 4px;font-size:30px;font-weight:780;letter-spacing:-.03em;line-height:1.05}
.c-big p{margin:0;font-size:13px;line-height:1.45;color:rgba(255,255,255,.84);max-width:300px}
.c-big-buy{margin-top:auto;display:flex;align-items:center;gap:10px;width:100%}
.c-big-buy .st-price{font-size:18px}
.c-save{height:22px;padding:0 8px;border-radius:7px;background:rgba(242,84,91,.92);font-size:11.5px;font-weight:750;display:inline-flex;align-items:center;white-space:nowrap}
.c-big-acts{display:flex;gap:8px;margin-top:10px}
.c-t .btn.glass{background:rgba(255,255,255,.15);color:#fff;-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.3)}
.c-t .btn{height:34px}
.c-flags{grid-column:2/4;background:radial-gradient(60% 120% at 85% 20%,rgba(88,122,246,.32),transparent 70%),linear-gradient(150deg,#1F2340,#141629)}
.c-flags .fl{position:absolute;right:16px;top:16px;display:grid;grid-template-columns:repeat(5,auto);gap:7px}
.c-flags .fl .flag{display:block;filter:drop-shadow(0 4px 8px rgba(0,0,0,.4))}
.c-flags .tx{right:auto;max-width:52%}
.c-flags .st-link{color:#AFC2FF;margin-top:5px;display:inline-flex}
/* filters */
.c-cats{display:flex;gap:7px;overflow:hidden;flex:none;-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 56px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 56px),transparent)}
.c-cats-in{display:flex;gap:7px;flex:none}
.c-cats.is-shifted{-webkit-mask-image:linear-gradient(90deg,transparent,#000 48px,#000 calc(100% - 56px),transparent);mask-image:linear-gradient(90deg,transparent,#000 48px,#000 calc(100% - 56px),transparent)}
.c-cats .st-chip .ic{opacity:.85}
.st-chip.is-focus{box-shadow:0 0 0 2px var(--brand-hi),0 0 0 5px rgba(var(--brand-rgb),.25);color:var(--t1)}
.c-fil{display:flex;align-items:center;gap:7px;flex:none;padding:8px 8px 8px 10px;border-radius:14px;background:var(--field);box-shadow:inset 0 0 0 .5px var(--hair2)}
.c-fil .lbl{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:650;color:var(--t3);margin-right:2px;white-space:nowrap}
.c-f{height:30px;padding:0 11px;border-radius:10px;display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--t2);background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair2);white-space:nowrap;flex:none}
.c-f:hover{background:var(--row-hover);color:var(--t1)}
.c-f.on{background:rgba(var(--brand-rgb),.18);box-shadow:inset 0 0 0 1px rgba(var(--brand-rgb),.5);color:var(--t1)}
body.light .c-f.on{color:var(--brand-hi)}
.c-f .x{width:18px;height:18px;border-radius:6px;display:grid;place-items:center;margin-right:-5px;color:var(--t3)}
.c-f .v{color:var(--t1);font-variant-numeric:tabular-nums}
.c-f .tg{width:28px;height:16px;border-radius:8px}.c-f .tg::after{width:12px;height:12px}.c-f .tg.on::after{left:14px}
.c-res{font-size:12px;color:var(--t3);white-space:nowrap;font-variant-numeric:tabular-nums}
.c-sort{height:30px;padding:0 8px 0 10px;border-radius:10px;display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;color:var(--t2);white-space:nowrap}
.c-sort:hover{background:var(--row-hover)}
/* grid */
.c-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}
.c-grid .st-thumb{height:96px}
.c-kb{position:absolute;left:7px;bottom:7px;z-index:2;height:22px;padding:0 8px 0 6px;border-radius:11px;background:rgba(var(--brand-rgb),.92);color:#fff;font-size:11px;font-weight:700;display:inline-flex;align-items:center;gap:4px;box-shadow:0 2px 8px rgba(0,0,0,.3)}
.st-card.c-in{box-shadow:inset 0 0 0 1.5px rgba(var(--brand-rgb),.6)}
/* try-on drawer */
.c-dr.frost{background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.02)),rgba(24,26,38,.975);box-shadow:-24px 0 60px -20px rgba(0,0,0,.6),0 30px 80px rgba(0,0,0,.5),inset 0 0 0 .5px rgba(255,255,255,.14)}
body.light .c-dr.frost{background:rgba(252,253,255,.985);box-shadow:-24px 0 60px -24px rgba(20,30,60,.3),inset 0 0 0 .5px rgba(0,0,0,.08)}
.c-dr{position:absolute;right:10px;top:0;bottom:10px;width:372px;z-index:8;border-radius:20px;display:flex;flex-direction:column;overflow:hidden}
.c-dr-h{display:flex;align-items:center;gap:9px;padding:14px 12px 10px 16px;flex:none}
.c-dr-h .hi{width:30px;height:30px;border-radius:10px;display:grid;place-items:center;background:rgba(var(--brand-rgb),.18);color:var(--brand-hi);flex:none}
.c-dr-h b{font-size:15px;font-weight:720;letter-spacing:-.015em;white-space:nowrap}
.c-dr-h small{font-size:12px;color:var(--t3);white-space:nowrap}
.c-dr-b{flex:1;min-height:0;overflow:hidden;padding:0 16px;display:flex;flex-direction:column;gap:10px}
.c-stage{border-radius:16px;padding:10px;background:var(--field);box-shadow:inset 0 0 0 .5px var(--hair2);display:flex;flex-direction:column;gap:10px}
.c-stage .pc-ban{height:70px}.c-stage .pc-av{top:36px;width:62px;height:62px}.c-stage .pc-body{padding-top:34px;padding-bottom:12px}
.c-stage-row{display:grid;grid-template-columns:1fr 112px;gap:10px;align-items:center}
.c-vt{position:relative;height:72px;border-radius:12px;overflow:hidden}
.c-vt .art{position:absolute;inset:0}
.c-vt span{position:absolute;left:6px;bottom:5px;font-size:10.5px;font-weight:650;color:#fff;background:rgba(10,12,22,.55);border-radius:6px;padding:1px 6px;display:inline-flex;align-items:center;gap:3px}
.c-cmp{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--t2)}
.c-cmp .b-seg2{margin-left:auto;display:inline-flex;padding:3px;border-radius:10px;background:var(--chip)}
.c-cmp .b-seg2 span{height:24px;padding:0 10px;border-radius:7px;display:inline-flex;align-items:center;font-size:12px;font-weight:600;color:var(--t2)}
.c-cmp .b-seg2 span.on{background:var(--row-active);color:var(--t1);box-shadow:inset 0 0 0 .5px var(--hair)}
.c-li{display:flex;flex-direction:column;gap:2px}
.c-it{display:flex;align-items:center;gap:10px;padding:6px;border-radius:12px}
.c-it:hover{background:var(--row-hover)}
.c-it .st-thumb{width:52px;height:36px;border-radius:8px}
.c-it div{flex:1;min-width:0}
.c-it b{display:block;font-size:13px;font-weight:640;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.c-it small{display:block;font-size:11.5px;color:var(--t3);white-space:nowrap}
.c-it .st-price{margin-left:0}
.c-it .ibtn{width:28px;height:28px;border-radius:9px;color:var(--t3)}
.c-it .cbx{margin-left:2px}
.c-setnote{display:flex;align-items:center;gap:8px;padding:9px 10px;border-radius:12px;background:rgba(246,196,82,.10);box-shadow:inset 0 0 0 .5px rgba(246,196,82,.3);font-size:12px;color:var(--t2)}
.c-setnote .ic{color:var(--coin-t);flex:none}
.c-setnote b{color:var(--t1);font-weight:650}
.c-setnote .st-link{margin-left:auto}
.c-dr-f{flex:none;padding:12px 16px 16px;display:flex;flex-direction:column;gap:9px;box-shadow:inset 0 .5px 0 var(--hair)}
.c-sum{display:flex;align-items:baseline;gap:8px}
.c-sum span{font-size:13px;color:var(--t2)}
.c-sum .st-price{margin-left:auto}
.c-sum small{font-size:12px;color:var(--t3)}
.c-acts{display:flex;gap:8px}.c-acts .btn{flex:1;justify-content:center;height:40px}
.c-row2{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:12px;background:var(--field);box-shadow:inset 0 0 0 .5px var(--hair2);font-size:13px;font-weight:600}
.c-row2 div{flex:1;min-width:0}.c-row2 small{display:block;font-size:11.5px;color:var(--t3);font-weight:500;margin-top:1px}
/* empty + loading */
.c-emp{border-radius:18px;background:var(--field);box-shadow:inset 0 0 0 .5px var(--hair2);display:flex;flex-direction:column;align-items:center;padding:8px 20px 20px;flex:none}
.c-near{width:100%;display:flex;flex-direction:column;gap:10px;margin-top:6px}
.c-near-h{display:flex;align-items:center;gap:8px}
.c-near .c-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
.c-skm{display:grid;grid-template-columns:1.6fr 1fr 1fr;grid-template-rows:132px 118px;gap:10px;flex:none}
.c-skm .sk{border-radius:18px}.c-skm .sk:first-child{grid-row:1/3}.c-skm .sk:last-child{grid-column:2/4}
.c-skc{display:flex;flex-direction:column;gap:8px}.c-skc .t{height:110px;border-radius:14px}.c-skc .l1{height:12px;width:70%;border-radius:6px}.c-skc .l2{height:10px;width:45%;border-radius:5px}
@media (max-width:1024px){
  .st-search{display:none}.st-searchbtn{display:grid}
  .st-wallet small,.st-earn span{display:none}.st-earn{padding:0 7px}
  .c-kabin .lb,.c-inv span{display:none}.c-inv{width:36px;padding:0;justify-content:center}
  .c-inner{padding:2px 16px 24px}
  .c-ed p{display:none}.c-ed h1{font-size:22px}
  .c-mos,.c-skm{grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:150px 104px}
  .c-big{grid-row:auto;grid-column:1/4}
  .c-big p{display:none}
  .c-big .tx{top:14px;bottom:14px}
  .c-big h2{font-size:24px;margin-top:6px}
  .c-big-acts{margin-top:0;margin-left:auto}
  .c-big-buy{flex-wrap:nowrap}
  .c-big .c-buyrow{display:flex;align-items:flex-end;width:100%;margin-top:auto;gap:10px}
  .c-flags{grid-column:auto}
  .c-flags .fl{grid-template-columns:repeat(3,auto);right:12px;top:12px;gap:5px}
  .c-flags .fl .flag:nth-child(n+4){display:none}
  .c-flags .tx{max-width:none}
  .c-flags .st-link{display:none}
  .c-t:not(.c-big) .tx{flex-direction:column;align-items:flex-start;gap:3px}
  .c-t:not(.c-big) .tx>div{width:100%}
  .c-t:not(.c-big) .tx small{display:none}
  .c-skm .sk:first-child{grid-row:auto;grid-column:1/4}.c-skm .sk:last-child{grid-column:auto}
  .c-fil .lbl span,.c-res,.c-f.hide-n{display:none}
  .c-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
  .c-dr{width:340px}
}
`;

const top = (kabin = 3, open = false) => `<header class="st-top c-top">
  <span class="c-title">${ic("store", 18)}Mağaza</span>
  <span class="st-grow"></span>
  <div class="st-search" role="search">${ic("search", 16)}<span class="ph">Ürün, set veya renk ara</span><span class="kbd">Ctrl K</span></div>
  <button class="ibtn box st-searchbtn" aria-label="Mağazada ara">${ic("search", 17)}</button>
  <button class="btn gho c-kabin${open ? " on" : ""}" aria-label="Deneme kabini, ${kabin} ürün" aria-expanded="${open}">${ic("hanger", 16)}<span class="lb">Deneme kabini</span>${kabin ? `<span class="cnt">${kabin}</span>` : ""}</button>
  <button class="btn gho c-inv">${ic("package", 16)}<span>Envanter</span></button>
  <div class="st-wallet" title="DesCoin bakiyen">${coin("lg")}<b>4.280</b><small>bugün +60</small><span class="st-earn">${ic("plus", 13)}<span>Kazan</span></span></div>
</header>`;

const editorial = () => `<div class="c-ed"><div class="c-ed-tx"><div class="c-date">13 Aralık · Pazar</div><h1>Bu haftanın vitrini</h1><p>Kar Feneri seti geldi, kış temaları indirimde, 245 bayraktan birini profiline tak.</p></div><span class="st-grow"></span><span class="c-renew">${ic("refresh", 14)}Yeni vitrin yarın 00:00'da</span></div>`;

const FLAGS = ["TR", "JP", "BR", "DE", "KR", "AZ", "NL", "UA", "FR", "IT"];
const mosaic = () => `<section class="c-mos" aria-label="Haftanın vitrini">
  <article class="c-t c-big" tabindex="0">${sceneSVG("village", { vb: "50 14 250 120" })}<div class="shade"></div>
    <div class="tx"><div class="c-eye"><span class="st-bdg b-new">YENİ SET</span><span>KIŞ KOLEKSİYONU · 9 PARÇA</span></div>
      <h2>Kar Feneri</h2><p>Yamaç köyünde fener ışığı: banner, balon, aura, ses kutusu ve katılma sesi bir arada.</p>
      <div class="c-buyrow" style="margin-top:auto;width:100%"><div class="c-big-buy"><span class="st-price big"><s>6.250</s>${coin()}<b>4.690</b></span><span class="c-save">%25 set indirimi</span></div>
      <div class="c-big-acts"><button class="btn pri">Seti incele</button><button class="btn glass">${ic("hanger", 15)}Kabinde dene</button></div></div></div></article>
  <article class="c-t" tabindex="0">${art(X.kutupGecesi)}<div class="shade"></div><span class="st-bdgs"><span class="st-bdg b-sale">-%30</span><span class="st-bdg soft">${ic("clock", 11)}2 gün</span></span><div class="tx"><div><b>Kutup Gecesi</b><small>Tema · Efsanevi</small></div>${L.price(X.kutupGecesi)}</div></article>
  <article class="c-t is-hover" tabindex="0">${art(X.neonCarsi)}<div class="shade"></div><span class="st-bdgs"><span class="st-bdg b-new">YENİ</span></span><div class="tx"><div><b>Neon Çarşı</b><small>Banner · Destansı</small></div>${L.price(X.neonCarsi)}</div></article>
  <article class="c-t c-flags" tabindex="0"><div class="fl">${FLAGS.map((c) => flagSVG(c, 30, 20)).join("")}</div><div class="tx"><div><b>Ülkeler</b><small>245 bayrak · her biri 250 DesCoin</small><span class="st-link">Bayrağını seç${ic("chevR", 13)}</span></div></div></article>
</section>`;

const catChips = (on = "all", focus = "", shift = 0) => `<div class="c-cats${shift ? " is-shifted" : ""}" role="tablist" aria-label="Kategoriler"><div class="c-cats-in"${shift ? ` style="transform:translateX(-${shift}px)"` : ""}>
<span class="st-chip${on === "all" ? " on" : ""}" role="tab">Tümü <span class="n">${fmt(TOTAL)}</span></span>
${CATS.map((c) => `<span class="st-chip${on === c.id ? " on" : ""}${focus === c.id ? " is-focus" : ""}" role="tab" tabindex="0">${ic(c.ic, 14)}${c.tr}${on === c.id ? ` <span class="n">${c.n}</span>` : ""}</span>`).join("")}
</div></div>`;

const filters = ({ price = "250–800", hideOwned = false, n = "142 ürün" } = {}) => `<div class="c-fil" role="group" aria-label="Filtreler">
  <span class="lbl">${ic("sliders", 15)}<span>Filtre</span></span>
  <span class="c-f on" id="c-pf" tabindex="0">Fiyat <span class="v">${price}</span><span class="x" aria-label="Fiyat filtresini kaldır">${ic("x", 11)}</span></span>
  <span class="c-f${hideOwned ? " on" : ""}" tabindex="0">Sende olanları gizle<span class="tg${hideOwned ? " on" : ""}"></span></span>
  <span class="c-f hide-n" tabindex="0">${ic("sparkle", 13)}Yeni</span>
  <span class="c-f hide-n" tabindex="0">${ic("tag", 13)}İndirimde</span>
  <span class="st-grow"></span>
  <span class="c-res">${n}</span>
  <span class="c-sort" tabindex="0">${ic("sort", 14)}Önerilen${ic("chevD", 13)}</span>
</div>`;

// Card with a "Kabinde" marker (item is in the try-on drawer).
const inKabin = (s) => s.replace('class="st-card', 'class="st-card c-in').replace('</span></div><div class="st-nm">', `</span><span class="c-kb">${ic("hanger", 12)}Kabinde</span></div><div class="st-nm">`);
const T = { cat: true, tryOn: true };
const grid = () => `<div class="c-grid">
${inKabin(card(X.yamacKoyu, T))}${inKabin(card(X.kisAksami, T))}${inKabin(card(X.fenerHalesi, T))}${card(X.kisPenceresi, { ...T, hover: true })}${card(X.buzKristali, T)}
${card(X.fenerTaramasi, T)}${card(X.kardaAdim, T)}${card(X.lavanta, T)}${card(X.platin, { ...T, focus: true })}${card(X.japonya, T)}
${card(X.altinTarla, T)}${card(X.auroraHalkasi, T)}${card(X.kagitFener, T)}${card(X.neonSokak, T)}${card(X.konfeti, T)}
</div>`;

const catalog = (drawer = false) => `<div class="st-scroll c-scroll"><div class="c-inner">${editorial()}${mosaic()}${catChips("all", drawer ? "" : "theme")}${filters()}${grid()}</div></div>`;

// Try-on drawer: the tried items on your profile card, a chat line and a voice tile.
const drawer = () => `<aside class="c-dr frost" aria-label="Deneme kabini">
  <div class="c-dr-h"><span class="hi">${ic("hanger", 17)}</span><div><b>Deneme kabini</b><br><small>3 ürün · sadece sen görürsün</small></div><span class="st-grow"></span><button class="ibtn" aria-label="Kabini kapat">${ic("x", 17)}</button></div>
  <div class="c-dr-b">
    <div class="c-stage">
      ${profileCard({ banner: "village", fx: "snow", ring: ["#BFD4FF", "#FFE6A8"], aura: ["#FFD27A", "#FF9A4A"], color: ["#3A3F7A", "#1A1C3A"], short: true })}
      <div class="c-stage-row"><div>${chatLine(X.kisAksami.p, "Fenerler yandı, sese gel")}</div><div class="c-vt" title="Ses kutusu: Kış Penceresi">${art(X.kisPenceresi)}</div></div>
    </div>
    <div class="c-cmp">Görünüm<span class="b-seg2"><span>Şu anki</span><span class="on">Denenen</span></span></div>
    <div class="c-li">
      ${[X.yamacKoyu, X.kisAksami, X.fenerHalesi].map((it) => `<div class="c-it"><span class="st-thumb">${art(it)}</span><div><b>${it.name}</b><small>${L.CAT[it.cat].one}</small></div>${L.price(it)}<button class="ibtn" aria-label="${it.name} kabinden çıkar">${ic("x", 14)}</button></div>`).join("")}
    </div>
    <div class="c-setnote">${ic("stack", 15)}<span><b>Kar Feneri</b> · 3 / 9 parça</span><span class="st-link">Seti tamamla · %25</span></div>
  </div>
  <div class="c-dr-f">
    <div class="c-sum"><span>Toplam</span><small>sonra 2.410 kalır</small>${L.price({ price: 1870 }, { big: true })}</div>
    <div class="c-acts"><button class="btn gho">${ic("heart", 15)}Görünümü kaydet</button><button class="btn pri">Hepsini al</button></div>
  </div>
</aside>`;

// Drawer, confirm step.
const confirm = () => `<aside class="c-dr frost" role="dialog" aria-modal="false" aria-labelledby="c-cf-t">
  <div class="c-dr-h"><button class="ibtn" aria-label="Kabine dön">${ic("chevL", 18)}</button><div><b id="c-cf-t">3 ürünü al</b><br><small>Deneme kabininden</small></div></div>
  <div class="c-dr-b">
    <div class="c-li">
      ${[X.yamacKoyu, X.kisAksami, X.fenerHalesi].map((it) => `<div class="c-it"><span class="cbx on">${ic("check", 12)}</span><span class="st-thumb">${art(it)}</span><div><b>${it.name}</b><small>${L.CAT[it.cat].one}</small></div>${L.price(it)}</div>`).join("")}
    </div>
    <div><div class="kv">Ürünler (3)<b>${coin()}1.870</b></div><div class="kv">Bakiyen<b>${coin()}4.280</b></div><div class="kv tot">Sonra kalan<b>${coin("lg")}2.410</b></div></div>
    <div class="c-row2"><div>Hepsini hemen kuşan<small>Sisli Rıhtım, Şamandıra envanterinde kalır</small></div><span class="tg on"></span></div>
    <div class="note">${ic("undo", 14)}Her ürünü 10 dakika içinde ayrı ayrı geri alabilirsin, DesCoin'in iade edilir.</div>
  </div>
  <div class="c-dr-f"><button class="btn pri" style="height:42px;justify-content:center">Onayla · ${coin()} 1.870</button><button class="btn gho" style="height:38px;justify-content:center">Vazgeç</button></div>
</aside>`;

const emptyMain = () => `<div class="st-scroll c-scroll"><div class="c-inner">${editorial()}${catChips("call_overlay", "", 640)}${filters({ price: "250–600", hideOwned: true, n: "0 ürün" })}
<div class="c-emp"><div class="st-empty"><span class="em-ic">${ic("sliders", 28)}</span><h3>Bu filtrelerle ürün yok</h3><p>Arama Kaplamaları 670 DesCoin'den başlıyor. Fiyat aralığını genişletebilir ya da filtreleri temizleyebilirsin.</p><div class="acts"><button class="btn pri">En çok 1.300 yap</button><button class="btn gho">Filtreleri temizle</button></div></div>
<div class="c-near"><div class="c-near-h"><h2 class="st-h2" style="font-size:14px">Aralığın hemen dışında</h2><span class="st-grow"></span><span class="st-link">Tümünü gör${ic("chevR", 13)}</span></div>
<div class="c-grid">${card(X.fenerKulesi, T)}${card(X.neonSokak, T)}${card(X.kutupGokyuzu, T)}${card(X.gozlemevi, T)}</div></div></div>
</div></div>`;

const skCard = () => `<div class="c-skc"><div class="sk t"></div><div class="sk l1"></div><div class="sk l2"></div></div>`;
const loadingMain = () => `<div class="st-scroll c-scroll" aria-busy="true"><div class="c-inner">
<div style="display:flex;flex-direction:column;gap:8px;flex:none"><div class="sk" style="height:11px;width:110px;border-radius:5px"></div><div class="sk" style="height:26px;width:280px;border-radius:9px"></div></div>
<div class="c-skm"><div class="sk"></div><div class="sk"></div><div class="sk"></div><div class="sk"></div></div>
<div style="display:flex;gap:7px;flex:none">${[64, 104, 120, 104, 96, 82, 110, 92].map((w) => `<div class="sk" style="height:32px;width:${w}px;border-radius:16px;flex:none"></div>`).join("")}</div>
<div class="sk" style="height:46px;border-radius:14px;flex:none"></div>
<div class="c-grid">${skCard().repeat(5)}</div></div></div>`;

module.exports = () => L.page({
  title: "Mağaza · Taslak C · Haftalık vitrin",
  draftCss: css,
  states: [["home", "Mağaza"], ["try", "Deneme kabini"], ["buy", "Satın alma"], ["loading", "Yükleniyor"], ["empty", "Boş sonuç"]],
  main: `<div data-show="home loading">${top(3)}</div><div data-show="try buy">${top(3, true)}</div><div data-show="empty">${top(0)}</div>
<div class="c-body" data-show="home">${catalog()}</div>
<div class="c-body" data-show="try">${catalog(true)}${drawer()}</div>
<div class="c-body" data-show="buy">${catalog(true)}${confirm()}</div>
<div class="c-body" data-show="loading">${loadingMain()}</div>
<div class="c-body" data-show="empty">${emptyMain()}</div>`,
});
