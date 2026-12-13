"use strict";
// Draft B: "Katalog ve canlı önizleme" — a category sub-nav inside the store pane, a grid
// catalog, and a sticky live preview (your profile card + a chat line wearing the hovered
// item). Purchase = the preview panel turns into a confirm sheet (no window scrim).
const L = require("./lib.cjs");
const { ic, ITEMS: X, CATS, TOTAL, card, coin, fmt, sceneSVG, profileCard, chatLine, art, rar } = L;

const css = `
.b-top{gap:12px}
.b-title{display:flex;flex-direction:column;gap:1px;padding-left:4px;min-width:0}
.b-title b{font-size:17px;font-weight:740;letter-spacing:-.02em;display:flex;align-items:center;gap:8px}
.b-title b .ic{color:var(--brand-hi)}
.b-title small{font-size:12px;color:var(--t3);white-space:nowrap}
.b-top .st-search{width:300px}
.b-body{flex:1;min-height:0;display:grid;grid-template-columns:204px minmax(0,1fr) 300px;position:relative}
/* sub-nav */
.b-nav{display:flex;flex-direction:column;padding:2px 10px 14px 12px;min-height:0;overflow:hidden}
.b-ns{font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--t3);padding:10px 10px 6px}
.b-ns:first-child{padding-top:4px}
.b-ni{height:32px;flex:none;display:flex;align-items:center;gap:10px;padding:0 10px;border-radius:10px;color:var(--t2);font-weight:580;font-size:13.5px;position:relative;outline:none;white-space:nowrap}
.b-ni .lb{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.b-ni .n{font-size:11.5px;color:var(--t4);font-weight:600;font-variant-numeric:tabular-nums}
.b-ni:hover{background:var(--row-hover);color:var(--t1)}
.b-ni.act{background:var(--row-active);color:var(--t1);font-weight:650}
.b-ni.act::before{content:"";position:absolute;left:-12px;top:8px;bottom:8px;width:4px;border-radius:0 4px 4px 0;background:var(--brand-hi)}
.b-ni.act .n{color:var(--t2)}
.b-ni:focus-visible,.b-ni.is-focus{box-shadow:0 0 0 2px var(--brand-hi),0 0 0 5px rgba(var(--brand-rgb),.22);color:var(--t1)}
.b-ni .hot{height:18px;padding:0 6px;border-radius:6px;background:#F2545B;color:#fff;font-size:10px;font-weight:750;display:inline-grid;place-items:center}
.b-ni .nw{height:18px;padding:0 6px;border-radius:6px;background:rgba(var(--brand-rgb),.22);color:var(--brand-hi);font-size:10px;font-weight:750;display:inline-grid;place-items:center}
.b-nav .b-inv{margin-top:auto;box-shadow:inset 0 .5px 0 var(--hair2);border-radius:0 0 10px 10px;padding-top:2px}
.b-nav .b-inv .b-ni{margin-top:8px}
/* catalog */
.b-cat{padding:2px 16px 16px 4px;display:flex;flex-direction:column;gap:16px;-webkit-mask-image:linear-gradient(180deg,#000 calc(100% - 24px),transparent);mask-image:linear-gradient(180deg,#000 calc(100% - 24px),transparent)}
.b-feat{display:grid;grid-template-columns:1.3fr 1fr;grid-template-rows:1fr 1fr;gap:10px;height:232px;flex:none}
.b-ft{position:relative;border-radius:16px;overflow:hidden;color:#fff;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.14),0 12px 28px -16px rgba(0,0,0,.6);outline:none;cursor:pointer}
.b-ft .art{position:absolute;inset:0}
.b-ft .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(8,10,24,0) 30%,rgba(8,10,24,.84))}
.b-ft.big{grid-row:1/3}
.b-ft .tx{position:absolute;left:14px;right:14px;bottom:12px;display:flex;align-items:flex-end;gap:10px}
.b-ft .tx>div{flex:1;min-width:0}
.b-ft .tx b{display:block;font-size:15px;font-weight:700;letter-spacing:-.015em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.b-ft.big .tx b{font-size:22px;letter-spacing:-.025em}
.b-ft .tx.col{flex-direction:column;align-items:stretch;gap:0}
.b-ft .tx .r1{display:flex;align-items:center;gap:10px}.b-ft .tx .r1 b{flex:1;min-width:0}
.b-ft .tx small{display:block;font-size:12px;color:rgba(255,255,255,.76);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.b-ft .st-price{color:#FFD27A;margin-left:0}.b-ft .st-price s{color:rgba(255,255,255,.55)}
.b-ft .st-bdgs{left:12px;top:12px}
.b-ft:hover,.b-ft.is-hover{box-shadow:inset 0 0 0 1px rgba(255,255,255,.3),0 16px 32px -14px rgba(0,0,0,.7)}
.b-ft:focus-visible{box-shadow:0 0 0 2px var(--brand-hi),0 0 0 5px rgba(var(--brand-rgb),.22)}
.b-pieces{display:flex;gap:4px;margin-top:8px}
.b-pieces span{width:26px;height:26px;border-radius:8px;display:grid;place-items:center;background:rgba(255,255,255,.14);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.25)}
.b-head{display:flex;align-items:center;gap:10px;min-height:32px}
.b-head .st-h2{white-space:nowrap}
.b-head .sub{color:var(--t3);font-size:12.5px;font-weight:550;white-space:nowrap}
.b-seg{display:inline-flex;padding:3px;border-radius:11px;background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair2)}
.b-seg span{height:26px;padding:0 10px;border-radius:8px;display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;color:var(--t2);white-space:nowrap}
.b-seg span.on{background:rgba(var(--brand-rgb),.24);color:var(--t1);box-shadow:inset 0 0 0 .5px rgba(var(--brand-rgb),.5)}
body.light .b-seg span.on{background:#fff;color:var(--t1);box-shadow:0 1px 3px rgba(20,30,60,.16)}
.b-sort{height:32px;padding:0 10px;border-radius:10px;display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--t2);background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair2);white-space:nowrap}
.b-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.b-grid .st-thumb{height:98px}
.b-grid .st-card.is-hover::after{content:"Önizlemede";position:absolute;right:12px;bottom:-9px;height:18px;padding:0 7px;border-radius:9px;background:var(--brand);color:#fff;font-size:10.5px;font-weight:700;display:grid;place-items:center;box-shadow:0 4px 10px -4px rgba(var(--brand-rgb),.8)}
.b-grid .st-card.is-hover{box-shadow:inset 0 0 0 1.5px rgba(var(--brand-rgb),.8),0 16px 32px -16px rgba(0,0,0,.6)}
/* preview panel */
.b-pv{margin:0 14px 14px 0;border-radius:20px;background:var(--card);box-shadow:inset 0 0 0 .5px var(--hair2),inset 0 1px 0 rgba(255,255,255,.05);padding:14px;display:flex;flex-direction:column;gap:12px;min-height:0;overflow:hidden;position:relative}
body.light .b-pv{background:rgba(255,255,255,.6);box-shadow:inset 0 0 0 .5px rgba(0,0,0,.07),0 8px 24px -14px rgba(20,30,60,.2)}
.b-pv-h{display:flex;align-items:center;gap:8px}
.b-pv-h .b-seg span{height:24px;padding:0 9px;font-size:12px}
.b-pvtag{position:absolute;right:10px;top:10px;z-index:2;height:22px;padding:0 9px;border-radius:11px;background:rgba(10,12,22,.62);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);color:#fff;font-size:11px;font-weight:650;display:inline-flex;align-items:center;gap:5px}
.b-pvtag i{width:6px;height:6px;border-radius:50%;background:#7E98FF}
.b-pv .pc{flex:none}
.b-chat{padding:10px 12px;border-radius:14px;background:var(--field);box-shadow:inset 0 0 0 .5px var(--hair2)}
.b-info b{display:block;font-size:18px;font-weight:720;letter-spacing:-.02em}
.b-info .meta{display:flex;align-items:center;gap:8px;margin-top:4px;font-size:12.5px;color:var(--t3)}
.b-info p{margin:6px 0 0;font-size:12.5px;color:var(--t2);line-height:1.45}
.b-cmp{display:flex;align-items:center;gap:10px;padding:8px;border-radius:12px;background:var(--field);box-shadow:inset 0 0 0 .5px var(--hair2);font-size:12.5px}
.b-cmp-l{font-size:12px;color:var(--t3);white-space:nowrap}
.b-stp-t{font-size:11.5px;color:var(--t3);white-space:nowrap;margin-left:2px}
.b-cmp .st-thumb{width:44px;height:30px;border-radius:7px}
.b-cmp div{flex:1;min-width:0}.b-cmp small{display:block;color:var(--t3);font-size:11.5px}.b-cmp b{font-weight:620;font-size:12.5px}
.b-foot{margin-top:auto;display:flex;flex-direction:column;gap:10px}
.b-foot-p{display:flex;align-items:center;justify-content:space-between}
.b-foot-p .st-price{margin-left:0}
.b-foot-p small{color:var(--t3);font-size:12px}
.b-acts{display:flex;gap:8px}
.b-acts .btn.pri{flex:1;justify-content:center;height:40px;border-radius:12px;font-size:14px}
.b-acts .ibtn{width:40px;height:40px;border-radius:12px;background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair2)}
.b-set-h{display:flex;align-items:center;gap:8px;margin-bottom:8px}
.b-set-r{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.b-set-r .st-thumb{height:44px;border-radius:9px}
/* confirm sheet inside the preview panel */
.b-sheet{position:absolute;inset:0;padding:14px;display:flex;flex-direction:column;gap:12px;border-radius:20px}
.b-sheet-h{display:flex;align-items:center;gap:6px}
.b-sheet-h b{font-size:16px;font-weight:720;letter-spacing:-.02em}
.b-step{display:flex;gap:6px;align-items:center;font-size:11.5px;color:var(--t3);font-weight:600}
.b-step i{width:18px;height:4px;border-radius:2px;background:var(--hair)}.b-step i.on{background:var(--brand)}
.b-mini{display:flex;align-items:center;gap:10px;padding:10px;border-radius:14px;background:var(--card);box-shadow:inset 0 0 0 .5px var(--hair2)}
.b-mini .st-thumb{width:72px;height:48px;border-radius:9px}
.b-mini b{display:block;font-size:14px;font-weight:680}.b-mini small{display:block;color:var(--t3);font-size:12px;margin-top:2px}
.b-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:var(--field);box-shadow:inset 0 0 0 .5px var(--hair2);font-size:13px;font-weight:550}
.b-row small{display:block;color:var(--t3);font-size:11.5px;font-weight:500}
.b-row div{flex:1}
.b-sheet .btn{height:40px;border-radius:12px;justify-content:center;font-size:14px}
/* empty + skeleton */
.b-emp{flex:1;border-radius:18px;background:var(--card);box-shadow:inset 0 0 0 .5px var(--hair2);display:grid;place-items:center}
body.light .b-emp{background:rgba(255,255,255,.5)}
.b-ph{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:6px;color:var(--t3);font-size:12.5px;padding:0 12px}
.b-ph .ic{color:var(--t3)}
.b-skf{height:232px;display:grid;grid-template-columns:1.3fr 1fr;grid-template-rows:1fr 1fr;gap:10px;flex:none}
.b-skf .sk:first-child{grid-row:1/3}
.b-skc{display:flex;flex-direction:column;gap:8px}
.b-skc .t{height:98px;border-radius:14px}.b-skc .l1{height:12px;width:70%;border-radius:6px}.b-skc .l2{height:10px;width:45%;border-radius:5px}
@media (max-width:1024px){
  .b-title small{display:none}
  .st-search{display:none}.st-searchbtn{display:grid}
  .st-wallet small,.st-earn span{display:none}.st-earn{padding:0 7px}
  .b-body{grid-template-columns:58px minmax(0,1fr) 252px}
  .b-nav{padding:2px 6px 14px 10px}
  .b-ns{font-size:0;height:1px;padding:0;margin:7px 8px;background:var(--hair2)}
  .b-ns:first-child{display:none}
  .b-ni{height:30px;width:38px;padding:0;justify-content:center;gap:0}
  .b-ni .lb,.b-ni .n,.b-ni .hot,.b-ni .nw{display:none}
  .b-ni.act::before{left:-10px}
  .b-feat{grid-template-columns:1fr 1fr;grid-template-rows:140px 92px;height:auto}
  .b-ft.big{grid-row:auto;grid-column:1/3}
  .b-ft:not(.big) .tx small{display:none}
  .b-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .b-head .sub{display:none}
  .b-pv .pc-sec,.b-pv .pc-body p{display:none}
  .b-info p,.b-set{display:none}
  .b-head .b-seg span:not(.on){display:none}
  .b-ft:not(.big) .tx{flex-direction:column;align-items:flex-start;gap:3px}
  .b-ft:not(.big) .tx>div{width:100%}
  .b-cmp-l,.b-pv-h .st-sec,.b-stp-t{display:none}
  .b-pv-h .b-seg{flex:1}.b-pv-h .b-seg span{flex:1;justify-content:center;padding:0 4px}
}
`;

const top = (q) => `<header class="st-top b-top">
  <span class="b-title"><b>${ic("store", 18)}Mağaza</b><small>${fmt(TOTAL)} ürün · vitrinin 00:00'da yenilenir</small></span>
  <span class="st-grow"></span>
  <div class="st-search${q ? " has-q" : ""}" role="search">${ic("search", 16)}<span class="ph">${q || "Ürün, set veya renk ara"}</span>${q ? `<span class="x">${ic("x", 12)}</span>` : `<span class="kbd">Ctrl K</span>`}</div>
  <button class="ibtn box st-searchbtn" aria-label="Mağazada ara">${ic("search", 17)}</button>
  <div class="st-wallet" title="DesCoin bakiyen">${coin("lg")}<b>4.280</b><small>bugün +60</small><span class="st-earn">${ic("plus", 13)}<span>Kazan</span></span></div>
</header>`;

const counts = { new: 12, sale: 8 };
const subnav = (act = "featured", focus = "profile_color") => `<nav class="b-nav" aria-label="Mağaza bölümleri">
  <div class="b-ns">Vitrin</div>
  <a class="b-ni${act === "featured" ? " act" : ""}" tabindex="0">${ic("sparkle", 17)}<span class="lb">Öne çıkanlar</span></a>
  <a class="b-ni" tabindex="0">${ic("clock", 17)}<span class="lb">Yeni gelenler</span><span class="nw">${counts.new}</span></a>
  <a class="b-ni" tabindex="0">${ic("tag", 17)}<span class="lb">İndirimde</span><span class="hot">${counts.sale}</span></a>
  <a class="b-ni" tabindex="0">${ic("stack", 17)}<span class="lb">Setler</span><span class="n">24</span></a>
  <div class="b-ns">Kozmetikler</div>
  ${CATS.map((c) => `<a class="b-ni${act === c.id ? " act" : ""}${focus === c.id ? " is-focus" : ""}" tabindex="0">${ic(c.ic, 17)}<span class="lb">${c.tr}</span><span class="n">${c.n}</span></a>`).join("")}
  <div class="b-inv"><a class="b-ni" tabindex="0">${ic("package", 17)}<span class="lb">Envanterim</span><span class="n">86</span></a></div>
</nav>`;

const featured = () => `<section class="b-feat" aria-label="Öne çıkanlar">
  <div class="b-ft big" tabindex="0"><div class="art">${sceneSVG("village")}</div><div class="shade"></div><span class="st-bdgs"><span class="st-bdg b-new">YENİ SET</span><span class="st-bdg soft">${ic("clock", 11)}6 gün</span></span>
    <div class="tx col"><div class="r1"><b>Kar Feneri</b><span class="st-price big"><s>6.250</s>${coin()}<b>4.690</b></span></div><small>9 parça · %25 set indirimi</small><div class="b-pieces">${["image", "chat", "aura", "palette", "userSpark", "voiceTile"].map((n) => `<span>${ic(n, 14)}</span>`).join("")}<span style="width:auto;padding:0 7px;font-size:11.5px;font-weight:700">+3</span></div></div></div>
  <div class="b-ft" tabindex="0">${art(X.kutupGecesi)}<div class="shade"></div><span class="st-bdgs"><span class="st-bdg b-sale">-%30</span></span><div class="tx"><div><b>Kutup Gecesi</b><small>Tema · 2 gün</small></div>${L.price(X.kutupGecesi)}</div></div>
  <div class="b-ft" tabindex="0">${art(X.neonCarsi)}<div class="shade"></div><span class="st-bdgs"><span class="st-bdg b-new">YENİ</span></span><div class="tx"><div><b>Neon Çarşı</b><small>Banner · Destansı</small></div>${L.price(X.neonCarsi)}</div></div>
</section>`;

const gridHead = (title, sub, seg = 0) => `<div class="b-head"><h2 class="st-h2">${title}</h2><span class="sub">${sub}</span><span class="st-grow"></span><span class="b-seg" role="tablist">${["Tümü", "Sende yok", "Sende"].map((t, i) => `<span class="${i === seg ? "on" : ""}">${t}</span>`).join("")}</span><button class="b-sort" aria-label="Sırala: Önerilen" title="Sırala: Önerilen">${ic("sort", 15)}${ic("chevD", 13)}</button></div>`;

const homeGrid = (sel) => `<div class="b-grid">
${card(X.kuzeyGecesi, { stack: true, hover: !sel, selected: sel })}${card(X.fenerTaramasi, { stack: true })}${card(X.auroraHalkasi, { stack: true })}
${card(X.gokKurdelesi, { stack: true })}${card(X.buzKristali, { stack: true })}${card(X.kutupIsiltisi, { stack: true })}
${card(X.karTanesi, { stack: true })}${card(X.konfeti, { stack: true })}${card(X.japonya, { stack: true })}
</div>`;

const catalog = (sel) => `<div class="st-scroll b-cat">${featured()}${gridHead("Bugünün vitrini", "Sana özel · 9", 0)}${homeGrid(sel)}</div>`;

const preview = () => `<aside class="b-pv" aria-label="Canlı önizleme">
  <div class="b-pv-h"><span class="st-sec">Önizleme</span><span class="st-grow"></span><span class="b-seg"><span class="on">Profil</span><span>Sohbet</span><span>Ses</span></span></div>
  <div style="position:relative">${profileCard({ banner: "aurora" })}<span class="b-pvtag"><i></i>Kuzey Gecesi</span></div>
  <div class="b-chat">${chatLine()}</div>
  <div class="b-info"><b>Kuzey Gecesi</b><div class="meta">Banner ${rar(X.kuzeyGecesi)}<span>Kuzey Işığı seti</span></div><p>Karlı dağların üstünde dalgalanan yeşil ve mor ışık perdesi.</p></div>
  <div class="b-cmp"><span class="st-thumb">${art(X.sisliRihtim)}</span><div><small>Şu an kuşanılı</small><b>Sisli Rıhtım</b></div><span class="b-cmp-l">Karşılaştır</span><span class="tg"></span></div>
  <div class="b-set"><div class="b-set-h"><span class="st-sec">Kuzey Işığı seti</span><span class="st-grow"></span><span class="st-link">Seti tamamla · %25${ic("chevR", 13)}</span></div><div class="b-set-r">${[X.kutupDalgasi, X.perdeIsigi, X.auroraSahnesi, X.auroraAkoru].map((it) => `<span class="st-thumb" title="${it.name}">${art(it)}</span>`).join("")}</div></div>
  <div class="b-foot"><div class="b-foot-p">${L.price(X.kuzeyGecesi, { big: true })}<small>Sonra 3.480 kalır</small></div><div class="b-acts"><button class="btn pri">Satın al</button><button class="ibtn" aria-label="İstek listesine ekle">${ic("heart", 18)}</button><button class="ibtn" aria-label="Hediye et">${ic("gift", 18)}</button></div></div>
</aside>`;

const sheet = () => `<aside class="b-pv" aria-label="Satın alma"><div class="b-sheet frost" role="dialog" aria-modal="false" aria-labelledby="b-sh-t">
  <div class="b-sheet-h"><button class="ibtn" aria-label="Önizlemeye dön">${ic("chevL", 18)}</button><b id="b-sh-t">Satın al</b><span class="b-stp-t">2 / 3 · Onay</span><span class="st-grow"></span><span class="b-step"><i class="on"></i><i class="on"></i><i></i></span></div>
  <div class="b-mini"><span class="st-thumb">${art(X.kuzeyGecesi)}</span><div><b>Kuzey Gecesi</b><small>Banner · Efsanevi</small></div></div>
  <div><div class="kv">Fiyat<b>${coin()}800</b></div><div class="kv">Bakiyen<b>${coin()}4.280</b></div><div class="kv tot">Sonra kalan<b>${coin("lg")}3.480</b></div></div>
  <div class="b-row"><div>Hemen kuşan<small>Sisli Rıhtım envanterinde kalır</small></div><span class="tg on"></span></div>
  <div class="b-row"><div>Arkadaşlarıma göster<small>Etkinlik akışında bir kez görünür</small></div><span class="tg"></span></div>
  <div class="note">${ic("undo", 14)}10 dakika içinde geri alabilirsin, DesCoin'in iade edilir.</div>
  <div style="margin-top:auto;display:flex;flex-direction:column;gap:8px"><button class="btn pri">Onayla · ${coin()} 800</button><button class="btn gho">Vazgeç</button></div>
</div></aside>`;

const emptyMain = () => `<div class="st-scroll b-cat">${gridHead("Katılma Sesleri", "Sende olanlar", 2)}
<div class="b-emp"><div class="st-empty"><span class="em-ic">${ic("wave", 28)}</span><h3>Henüz bir katılma sesin yok</h3><p>Ses kanalına girdiğinde odadaki herkes bunu duyar. Önce dinle, beğenirsen al.</p><div class="acts"><button class="btn pri">${ic("wave", 15)}Katılma seslerine göz at</button><button class="btn gho">Filtreyi kaldır</button></div></div></div></div>`;

const emptyPreview = () => `<aside class="b-pv" aria-label="Canlı önizleme">
  <div class="b-pv-h"><span class="st-sec">Önizleme</span><span class="st-grow"></span><span class="b-seg"><span>Profil</span><span>Sohbet</span><span class="on">Ses</span></span></div>
  <div class="st-thumb" style="height:150px;border-radius:16px">${art(X.geceVardiyasi)}</div>
  <div class="b-ph">${ic("eye", 26)}<b style="color:var(--t1);font-size:14px">Şu anki görünümün</b>Bir ürünün üzerine gel ya da seç, burada üzerinde görünsün. Katılma seslerinde Boşluk ile dinlersin.</div>
</aside>`;

const skCard = () => `<div class="b-skc"><div class="sk t"></div><div class="sk l1"></div><div class="sk l2"></div></div>`;
const loadingMain = () => `<div class="st-scroll b-cat" aria-busy="true"><div class="b-skf"><div class="sk"></div><div class="sk"></div><div class="sk"></div></div><div class="sk" style="height:20px;width:180px;border-radius:7px;flex:none"></div><div class="b-grid">${skCard().repeat(6)}</div></div>`;
const loadingPreview = () => `<aside class="b-pv" aria-busy="true"><div class="sk" style="height:14px;width:120px;border-radius:6px"></div><div class="sk" style="height:220px;border-radius:16px"></div><div class="sk" style="height:56px;border-radius:14px"></div><div class="sk" style="height:18px;width:60%;border-radius:7px"></div><div class="sk" style="height:12px;width:80%;border-radius:6px"></div><div style="margin-top:auto" class="sk"><div style="height:40px"></div></div></aside>`;

module.exports = () => L.page({
  title: "Mağaza · Taslak B · Katalog ve canlı önizleme",
  draftCss: css,
  states: [["home", "Mağaza"], ["buy", "Satın alma"], ["loading", "Yükleniyor"], ["empty", "Boş liste"]],
  main: `${top()}
<div class="b-body" data-show="home">${subnav()}${catalog(false)}${preview()}</div>
<div class="b-body" data-show="buy">${subnav("featured", "")}${catalog(true)}${sheet()}</div>
<div class="b-body" data-show="loading">${subnav("featured", "")}${loadingMain()}${loadingPreview()}</div>
<div class="b-body" data-show="empty">${subnav("join_sound", "")}${emptyMain()}${emptyPreview()}</div>`,
});
