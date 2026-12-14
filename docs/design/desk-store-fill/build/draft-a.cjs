"use strict";
// Draft A "Set panoları": the page as it is today (hero + Günün ürünleri), then
// "Bu dönemin setleri" = both rotation sets side by side as large panels (banner art header,
// the 9 pieces as tiles with name / kind / price, set price + discount + time left + Seti incele),
// then the night market strip (closed until 22:00).
const F = require("./fill-lib.cjs");
const { ic, im, price, TODAY, SETS, todayCard, hero, todayHead, nightClosed, pieceTile } = F;

const css = `
.fa-today{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
.fa-sets{display:grid;grid-template-columns:repeat(auto-fit,minmax(640px,1fr));gap:16px}
.fa-set{container-type:inline-size;position:relative;border-radius:20px;overflow:hidden;background:var(--card);box-shadow:inset 0 0 0 .5px var(--hair),0 18px 40px -24px rgba(0,0,0,.6)}
.fa-set-top{position:relative;height:90px;color:#fff}
.fa-set-top::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(6,10,26,.86),rgba(6,10,26,.42) 55%,rgba(6,10,26,.1)),linear-gradient(0deg,rgba(14,16,28,.9),transparent 60%)}
.fa-set-tx{position:absolute;left:20px;right:20px;bottom:10px;z-index:1;display:flex;align-items:flex-end;gap:14px}
.fa-set-tx h3{margin:0;font-size:22px;font-weight:780;letter-spacing:-.025em;line-height:1.05}
.fa-set-tx p{margin:4px 0 0;font-size:12.5px;color:rgba(255,255,255,.8);max-width:460px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fa-set-eye{position:absolute;left:20px;top:12px;z-index:1;display:flex;gap:8px;align-items:center;font-size:12px;font-weight:650;color:rgba(255,255,255,.85)}
.fa-timer{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 9px;border-radius:11px;background:rgba(255,255,255,.16);font-size:11.5px;font-weight:650;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.fa-pieces{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;padding:12px 12px 2px}
.fa-foot{display:flex;align-items:center;gap:10px;padding:10px 14px 12px}
.fa-foot .st-price{margin-left:0}
.fa-save{white-space:nowrap;height:22px;padding:0 8px;border-radius:7px;background:#F2545B;color:#fff;font-size:11.5px;font-weight:750;display:inline-flex;align-items:center}
.fa-sum{font-size:12px;color:var(--t3)}
.fa-foot .btn{height:34px}
.fa-pieces .pt.is-row .pt-art{height:44px;width:58px}
.fx-inner{gap:18px}
.ngt-strip{padding:12px 18px}
`;

const setPanel = (s) => `<article class="fa-set" aria-label="${s.name} seti">
  <div class="fa-set-top">${im(s.art.banner, "cover")}
    <div class="fa-set-eye"><span class="st-bdg b-new" style="box-shadow:none">SET</span>9 parça<span class="fa-timer">${ic("clock", 12)}${s.left} kaldı</span></div>
    <div class="fa-set-tx"><div style="min-width:0"><h3>${s.name}</h3><p>${s.pitch}</p></div></div>
  </div>
  <div class="fa-pieces">${s.pieces.map((p) => pieceTile(s, p, { row: true })).join("")}</div>
  <div class="fa-foot">${price(s.price, s.total, "big")}<span class="fa-save">%${s.save} set indirimi</span><span class="st-grow"></span><button class="btn gho">${ic("hanger", 15)}Üzerimde dene</button><button class="btn pri">${ic("stack", 15)}Seti incele</button></div>
</article>`;

const body = `<div class="fx-inner">
${hero()}
<section aria-label="Günün ürünleri">${todayHead()}
  <div class="fa-today">
    ${todayCard(TODAY[0])}
    ${todayCard(TODAY[1], { why: `${ic("tag", 13)}İndirimde · Derin Işıltı setinden` })}
    ${todayCard(TODAY[2])}
    ${todayCard(TODAY[3])}
  </div>
</section>
<section aria-label="Bu dönemin setleri">
  <div class="fx-head">${ic("stack", 18, "h")}<h2 class="st-h2">Bu dönemin setleri</h2><span class="cnt">2 set · 18 parça, hepsi tek tek de satışta</span><span class="st-grow"></span><span class="cnt">${ic("clock", 13)} 13 gün 6 sa sonra yeni setler</span></div>
  <div class="fa-sets">${setPanel(SETS.derin)}${setPanel(SETS.kar)}</div>
</section>
${nightClosed({ variant: "strip" })}
</div>`;

module.exports = () => F.page({ title: "Mağaza doluluk · Taslak A · Set panoları", draftCss: css, body });
