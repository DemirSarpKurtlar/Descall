"use strict";
// Draft A: "Vitrin rafları" — Discord-like hero carousel of featured sets, then category
// shelves (horizontal rows). Purchase = centered confirm dialog over the window scrim.
const L = require("./lib.cjs");
const { ic, ITEMS: X, CATS, TOTAL, card, coin, fmt, sceneSVG, profileCard, chatLine, art } = L;

const css = `
.a-top .st-pill{background:transparent;box-shadow:none;padding:0 4px;font-size:16px;font-weight:720;letter-spacing:-.015em}
.a-top .st-pill .ic{color:var(--brand-hi)}
.a-cats{flex:none;display:flex;align-items:center;gap:8px;padding:0 16px 12px 18px;position:relative;z-index:2}
.a-cats-row{flex:1;min-width:0;display:flex;gap:7px;overflow:hidden;-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 48px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 48px),transparent)}
.a-cats-row .st-chip .ic{opacity:.85}
.a-scroll{-webkit-mask-image:linear-gradient(180deg,#000 calc(100% - 28px),transparent);mask-image:linear-gradient(180deg,#000 calc(100% - 28px),transparent)}
.a-inner{padding:0 21px 28px;display:flex;flex-direction:column;gap:21px}
/* hero carousel */
.a-hero{position:relative;height:276px;border-radius:20px;overflow:hidden;flex:none;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.16),0 18px 40px -18px rgba(0,0,0,.6);color:#fff}
.a-hero-art{position:absolute;inset:0}.a-hero-art .scene{position:absolute;inset:0;width:100%;height:100%}
.a-hero-shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(9,11,30,.88) 0%,rgba(9,11,30,.62) 40%,rgba(9,11,30,.05) 72%)}
.a-hero-tx{position:absolute;left:28px;top:24px;bottom:22px;width:420px;display:flex;flex-direction:column}
.a-eyebrow{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:650;color:rgba(255,255,255,.8)}
.a-eyebrow .st-bdg{box-shadow:none}
.a-timer{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 9px;border-radius:11px;background:rgba(255,255,255,.14);font-size:11.5px;font-weight:650;color:#fff}
.a-hero h1{margin:12px 0 6px;font-size:34px;font-weight:780;letter-spacing:-.03em;line-height:1.05}
.a-hero p{margin:0;font-size:13.5px;color:rgba(255,255,255,.84);line-height:1.45;max-width:390px}
.a-hero-buy{display:flex;align-items:center;gap:10px;margin-top:auto;margin-bottom:12px}
.a-hero-buy .st-price{margin-left:0;color:#FFD27A}
.a-hero-buy .st-price s{color:rgba(255,255,255,.5)}
.a-save{height:22px;padding:0 8px;border-radius:7px;background:rgba(242,84,91,.92);font-size:11.5px;font-weight:750;display:inline-flex;align-items:center}
.a-hero-acts{display:flex;gap:8px}
.a-hero .btn.glass{background:rgba(255,255,255,.15);color:#fff;-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.3)}
.a-hero-look{position:absolute;right:32px;top:22px;width:236px}
.a-hero-chat{position:absolute;right:282px;bottom:22px;padding:10px 12px;border-radius:14px;background:rgba(14,16,30,.66);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);box-shadow:0 14px 30px -12px rgba(0,0,0,.6),inset 0 0 0 .5px rgba(255,255,255,.18)}
.a-hero-chat .cl-who small{color:rgba(255,255,255,.6)}
.a-hero-nav{position:absolute;right:32px;bottom:20px;display:flex;align-items:center;gap:10px}
.a-dots{display:flex;gap:6px;align-items:center;margin-right:4px}
.a-dots i{width:6px;height:6px;border-radius:3px;background:rgba(255,255,255,.4)}
.a-dots i.on{width:20px;background:#fff}
.a-round{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.16);color:#fff;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.3)}
/* sections */
.a-head{display:flex;align-items:center;gap:10px;margin-bottom:12px;min-height:30px}
.a-head .ic.h{color:var(--brand-hi)}
.a-head .cnt{color:var(--t3);font-size:12.5px;font-weight:600}
.a-seg{display:inline-flex;padding:3px;border-radius:11px;background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair2);margin-left:6px}
.a-seg span{height:26px;padding:0 11px;border-radius:8px;display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;color:var(--t2)}
.a-seg span.on{background:rgba(var(--brand-rgb),.24);color:var(--t1);box-shadow:inset 0 0 0 .5px rgba(var(--brand-rgb),.5)}
body.light .a-seg span.on{background:#fff;color:var(--t1);box-shadow:0 1px 3px rgba(20,30,60,.16)}
.a-arrows{display:flex;gap:6px;margin-left:8px}
.a-arrows .ibtn{width:30px;height:30px;border-radius:10px;background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair2)}
.a-arrows .ibtn.off{opacity:.4}
.a-feat{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;padding-top:4px;margin-top:-4px}
.a-feat .st-thumb{height:128px}
.a-why{display:flex;align-items:center;gap:6px;padding:0 4px;font-size:11.5px;font-weight:650;color:var(--t3)}
.a-why.is-sale{color:#FF8A8F}.a-why.is-new{color:var(--brand-hi)}
body.light .a-why.is-sale{color:#C2352A}
.a-feat .st-card{gap:6px}
.a-feat .st-nm{font-size:14.5px}
.a-row{display:grid;grid-auto-flow:column;grid-auto-columns:186px;gap:14px;overflow:hidden;padding:4px 0 2px;margin-top:-4px;-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 36px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 36px),transparent)}
.a-row .st-thumb{height:112px}
/* dialog */
.a-dlg{width:720px;border-radius:24px;display:grid;grid-template-columns:300px minmax(0,1fr);overflow:hidden}
.a-dlg-l{padding:22px;justify-content:center;background:radial-gradient(80% 60% at 50% 10%,rgba(var(--brand-rgb),.22),transparent 70%),rgba(255,255,255,.03);box-shadow:inset -.5px 0 0 var(--hair2);display:flex;flex-direction:column;gap:14px}
body.light .a-dlg-l{background:radial-gradient(80% 60% at 50% 10%,rgba(58,102,238,.12),transparent 70%),rgba(20,30,70,.03)}
.a-dlg-seg{align-self:center;margin:0}
.a-dlg-r{padding:22px 24px 22px;display:flex;flex-direction:column}
.a-dlg-h{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}
.a-dlg-h b{font-size:18px;font-weight:720;letter-spacing:-.02em}
.a-it{display:flex;align-items:center;gap:12px;padding:10px;border-radius:14px;background:var(--card);box-shadow:inset 0 0 0 .5px var(--hair2)}
.a-it .st-thumb{width:84px;height:56px;border-radius:9px}
.a-it b{display:block;font-size:14.5px;font-weight:680}
.a-it small{display:block;color:var(--t3);font-size:12px;margin-top:2px}
.a-lines{margin-top:12px}
.a-bal{margin-top:12px;display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:12px;background:rgba(246,196,82,.08);box-shadow:inset 0 0 0 .5px rgba(246,196,82,.25);font-size:13px;color:var(--t2)}
.a-bal b{color:var(--coin-t);font-weight:700;font-variant-numeric:tabular-nums}
.a-bal .ic{color:var(--t3)}
.a-opt{display:flex;align-items:center;gap:10px;margin-top:12px;font-size:13px;font-weight:550}
.a-opt small{display:block;color:var(--t3);font-size:12px;font-weight:500}
.a-dlg-f{display:flex;gap:8px;align-items:center;margin-top:18px}
.a-dlg-f .btn.pri{min-width:150px;justify-content:center}
/* empty search */
.a-res{display:flex;align-items:center;gap:10px}
.a-res b{font-size:16px;font-weight:700;letter-spacing:-.015em}
.a-empty{border-radius:20px;background:var(--card);box-shadow:inset 0 0 0 .5px var(--hair2);padding:10px}
body.light .a-empty{background:rgba(255,255,255,.55)}
/* skeleton */
.a-skhero{height:276px;border-radius:20px}
.a-skrow{display:grid;grid-template-columns:repeat(5,186px);gap:14px;overflow:hidden}
.a-skc{display:flex;flex-direction:column;gap:8px}
.a-skc .t{height:112px;border-radius:14px}.a-skc .l1{height:12px;width:70%;border-radius:6px}.a-skc .l2{height:10px;width:45%;border-radius:5px}
.a-skh{height:18px;width:160px;border-radius:7px;margin-bottom:14px}
.a-loadnote{display:flex;align-items:center;gap:8px;color:var(--t3);font-size:12.5px}
@media (max-width:1024px){
  .st-search{display:none}.st-searchbtn{display:grid}
  .st-wallet small,.st-earn span{display:none}.st-earn{padding:0 7px}
  .a-inv span{display:none}.a-inv{padding:0;width:36px;justify-content:center}
  .a-hero-look,.a-hero-chat{display:none}
  .a-hero-shade{background:linear-gradient(90deg,rgba(9,11,30,.88) 0%,rgba(9,11,30,.55) 60%,rgba(9,11,30,.2) 100%)}
  .a-hero-tx{width:auto;right:28px}
  .a-hero-nav{bottom:20px}
  .a-feat{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:262px;overflow:hidden;-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 36px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 36px),transparent)}
  .a-seg{display:none}
  .a-dlg{width:600px;grid-template-columns:240px minmax(0,1fr)}
}
`;

const top = (q) => `<header class="st-top a-top">
  <span class="st-pill">${ic("store", 18)}Mağaza</span>
  <span class="st-grow"></span>
  <div class="st-search${q ? " has-q" : ""}" role="search">${ic("search", 16)}<span class="ph">${q || "Ürün, set veya renk ara"}</span>${q ? `<span class="x">${ic("x", 12)}</span>` : `<span class="kbd">Ctrl K</span>`}</div>
  <button class="ibtn box st-searchbtn" aria-label="Mağazada ara">${ic("search", 17)}</button>
  <div class="st-wallet" title="DesCoin bakiyen">${coin("lg")}<b>4.280</b><small>bugün +60</small><span class="st-earn">${ic("plus", 13)}<span>Kazan</span></span></div>
  <button class="btn gho a-inv" style="height:36px">${ic("package", 16)}<span>Envanter</span></button>
</header>`;

const chips = (onId = "all") => `<div class="a-cats" role="tablist" aria-label="Kategoriler"><div class="a-cats-row">
<span class="st-chip${onId === "all" ? " on" : ""}" role="tab">Tümü <span class="n">${fmt(TOTAL)}</span></span>
<span class="st-chip" role="tab">${ic("sparkle", 14)}Öne çıkanlar</span>
<span class="st-chip" role="tab">${ic("stack", 14)}Setler <span class="n">24</span></span>
${CATS.map((c) => `<span class="st-chip" role="tab">${ic(c.ic, 14)}${c.tr}</span>`).join("")}
</div><button class="btn gho" style="height:32px;border-radius:16px">${ic("grid", 15)}Kategoriler</button></div>`;

const hero = () => `<section class="a-hero" aria-roledescription="carousel" aria-label="Öne çıkan setler">
  <div class="a-hero-art">${sceneSVG("village", { vb: "0 28 300 86" })}</div><div class="a-hero-shade"></div>
  <div class="a-hero-tx">
    <div class="a-eyebrow"><span class="st-bdg b-new">YENİ SET</span>Kış koleksiyonu · 9 parça<span class="a-timer">${ic("clock", 12)}6 gün 4 sa</span></div>
    <h1>Kar Feneri</h1>
    <p>Karlı bir yamaç köyü ve sıcak fener ışığı. Banner, balon, aura, ses kutusu ve katılma sesi tek palette.</p>
    <div class="a-hero-buy"><span class="st-price big"><s>6.250</s>${coin()}<b>4.690</b></span><span class="a-save">%25 set indirimi</span></div>
    <div class="a-hero-acts"><button class="btn pri">${ic("stack", 16)}Seti incele</button><button class="btn glass">${ic("hanger", 16)}Üzerimde dene</button></div>
  </div>
  <div class="a-hero-look">${profileCard({ banner: "village", color: ["#B8862A", "#4A2F1A"], fx: "snow", ring: ["#BFD4FF", "#FFE6A8"], aura: ["#FFD27A", "#FF9A4A"], short: true })}</div>
  <div class="a-hero-chat">${chatLine(X.kisAksami.p, "Fenerleri yaktım, sese gel")}</div>
  <div class="a-hero-nav"><span class="a-dots" aria-label="1 / 5"><i class="on"></i><i></i><i></i><i></i><i></i></span><button class="a-round" aria-label="Önceki">${ic("chevL", 15)}</button><button class="a-round" aria-label="Sonraki">${ic("chevR", 15)}</button></div>
</section>`;

const featCard = (it, why, whyCls) => card(it, { cls: "a-fc", cat: true }).replace('<div class="st-nm">', `<div class="a-why ${whyCls}">${why}</div><div class="st-nm">`);

const featured = () => `<section aria-label="Öne çıkanlar">
  <div class="a-head">${ic("sparkle", 18, "h")}<h2 class="st-h2">Öne çıkanlar</h2><span class="a-seg" role="tablist"><span class="on">Tümü</span><span>Yeni</span><span>İndirimde</span></span><span class="st-grow"></span><span class="st-link">Hepsi${ic("chevR", 14)}</span></div>
  <div class="a-feat">
    ${featCard(X.kutupGecesi, `${ic("tag", 13)}İndirimde · 2 gün kaldı`, "is-sale")}
    ${featCard(X.neonCarsi, `${ic("sparkle", 13)}Yeni · Neon Çarşı seti`, "is-new")}
    ${featCard(X.altinVarak, `${ic("tag", 13)}İndirimde · bu hafta`, "is-sale")}
  </div>
</section>`;

const shelf = (catId, items) => {
  const c = L.CAT[catId];
  return `<section aria-label="${c.tr}"><div class="a-head">${ic(c.ic, 18, "h")}<h2 class="st-h2">${c.tr}</h2><span class="cnt">${c.n} ürün</span><span class="st-grow"></span><span class="st-link">Tümünü gör${ic("chevR", 14)}</span><span class="a-arrows"><button class="ibtn off" aria-label="Geri">${ic("chevL", 15)}</button><button class="ibtn" aria-label="İleri">${ic("chevR", 15)}</button></span></div><div class="a-row">${items.join("")}</div></section>`;
};

const homeBody = () => `<div class="st-scroll a-scroll"><div class="a-inner">
${hero()}
${featured()}
${shelf("banner", [card(X.kuzeyGecesi, { hover: true }), card(X.sisliRihtim), card(X.kumTepeleri, { focus: true }), card(X.zumrutKoru), card(X.altinTarla), card(X.lavNehri), card(X.morSis)])}
${shelf("avatar_effect", [card(X.karSerpintisi), card(X.fenerTaramasi), card(X.kutupDalgasi), card(X.simsekHalkasi), card(X.atesBocekleri), card(X.korYapraklari)])}
</div></div>`;

const skCard = () => `<div class="a-skc"><div class="sk t"></div><div class="sk l1"></div><div class="sk l2"></div></div>`;
const loadingBody = () => `<div class="st-scroll a-scroll" aria-busy="true"><div class="a-inner">
<div class="sk a-skhero"></div>
<div><div class="sk a-skh"></div><div class="a-skrow">${skCard().repeat(6)}</div></div>
<div><div class="sk a-skh" style="width:120px"></div><div class="a-skrow">${skCard().repeat(6)}</div></div>
</div></div>`;

const emptyBody = () => `<div class="st-scroll a-scroll"><div class="a-inner">
<div class="a-res"><b>“mor kedi” için sonuç yok</b><span class="st-grow"></span><span class="cnt" style="color:var(--t3);font-size:12.5px">Tüm kategorilerde arandı</span></div>
<div class="a-empty"><div class="st-empty"><span class="em-ic">${ic("search", 28)}</span><h3>Bu aramayla eşleşen ürün yok</h3><p>Ürün adı, set adı ya da bir renk dene. Yazım farkları ve Türkçe harfler sorun değil.</p>
<div class="acts"><span class="st-chip">${ic("search", 13)}Mor Sis</span><span class="st-chip">${ic("search", 13)}Leylak</span><span class="st-chip">${ic("search", 13)}Lavanta Tarlası</span><button class="btn gho" style="height:32px">${ic("x", 14)}Aramayı temizle</button></div></div></div>
${shelf("banner", [card(X.morSis), card(X.kuzeyGecesi), card(X.neonCarsi), card(X.lavNehri), card(X.kumTepeleri), card(X.altinTarla)]).replace("Bannerlar</h2>", "Mor tonlarda olabilir</h2>").replace('<span class="cnt">87 ürün</span>', "")}
</div></div>`;

const dialog = () => `<div class="st-scrim is-modal" data-show="buy" role="presentation"><div class="a-dlg frost" role="dialog" aria-modal="true" aria-labelledby="a-dlg-t">
  <div class="a-dlg-l"><span class="a-seg a-dlg-seg"><span>Önce</span><span class="on">Sonra</span></span>
    ${profileCard({ banner: "fields", color: ["#2C5E9E", "#13264A"], fx: "sweep", ring: ["#5AD0FF", "#2B4FA8"] })}
    <div class="note">${ic("info", 14)}Profilin, hover kartın ve arkadaş listesinde böyle görünür.</div>
  </div>
  <div class="a-dlg-r">
    <div class="a-dlg-h"><b id="a-dlg-t">Satın almayı onayla</b><button class="ibtn" aria-label="Kapat">${ic("x", 18)}</button></div>
    <div class="a-it"><span class="st-thumb">${art(X.altinTarla)}</span><div><b>Altın Tarla</b><small>Banner · Destansı · Altın Hasat seti</small></div></div>
    <div class="a-lines">
      <div class="kv">Fiyat<b>${coin()}880</b></div>
      <div class="kv minus">İndirim (%25)<b>−220</b></div>
      <div class="kv tot">Toplam<b>${coin("lg")}660</b></div>
    </div>
    <div class="a-bal">${ic("tag", 15)}Bakiyen<b>4.280</b>${ic("arrowR", 14)}<b>3.620</b><span class="st-grow"></span><span style="font-size:12px;color:var(--t3)">yeterli</span></div>
    <div class="a-opt"><span class="cbx on">${ic("check", 12)}</span><div>Satın alınca hemen kuşan<small>Sisli Rıhtım envanterinde kalır</small></div></div>
    <div class="note" style="margin-top:12px">${ic("undo", 14)}10 dakika içinde tek tıkla geri alabilirsin, DesCoin'in iade edilir.</div>
    <div class="a-dlg-f"><button class="btn gho">${ic("gift", 15)}Hediye et</button><span class="st-grow"></span><button class="btn gho">Vazgeç</button><button class="btn pri">Satın al · ${coin()} 660</button></div>
  </div>
</div></div>`;

module.exports = () => L.page({
  title: "Mağaza · Taslak A · Vitrin rafları",
  draftCss: css,
  states: [["home", "Mağaza"], ["buy", "Satın alma"], ["loading", "Yükleniyor"], ["empty", "Boş arama"]],
  main: `<div data-show="home buy loading">${top()}</div><div data-show="empty">${top("mor kedi")}</div>
<div data-show="home buy loading" style="display:contents">${chips()}</div><div data-show="empty" style="display:contents">${chips()}</div>
<div data-show="home buy" style="display:contents">${homeBody()}</div>
<div data-show="loading" style="display:contents">${loadingBody()}</div>
<div data-show="empty" style="display:contents">${emptyBody()}</div>`,
  overlay: dialog(),
});
