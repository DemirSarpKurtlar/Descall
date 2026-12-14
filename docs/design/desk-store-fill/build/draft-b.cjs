"use strict";
// Draft B "Ekranla büyüyen vitrin": nothing new to read, the same offer just grows with the
// window. The hero and today's 4 cards get taller with the window height; each card's thumb is a
// live stage (the item big, then the user's name plate and a chat line wearing it) with Önizle /
// Al always visible. Below: the 9 pieces of the set in the hero (switch to the other set) and the
// night market card counting down to 22:00.
const F = require("./fill-lib.cjs");
const { ic, im, price, avatar, TODAY, SETS, todayCard, hero, todayHead, nightClosed, pieceTile } = F;

const css = `
.fb .fx-inner{gap:18px}
.fb .hr{height:clamp(276px,25vh,340px)}
.fb .hr-look{width:clamp(236px,15vw,288px)}
.fb .hr-chat{right:calc(clamp(236px,15vw,288px) + 48px)}
.fb .hr-look ~ .hr-nav{right:calc(clamp(236px,15vw,288px) + 46px)}
.fb .hr h1{font-size:clamp(34px,3.4vh,42px)}
.fb-today{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
.fb .td .td-thumb{height:clamp(168px,calc(100vh - 995px),300px);container-type:size;display:block}
.fb-stage{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px}
.fb-big{position:relative;width:clamp(72px,34cqh,112px);aspect-ratio:1;filter:drop-shadow(0 10px 18px rgba(0,0,0,.5))}
.fb-plate{display:flex;align-items:center;gap:9px;padding:8px 12px 8px 8px;border-radius:14px;background:rgba(10,12,24,.62);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.16);color:#fff;max-width:100%}
.fb-plate b{font-size:13.5px;font-weight:720;display:flex;align-items:center;gap:5px;white-space:nowrap}
.fb-plate b .im{width:17px;height:17px;flex:none}
.fb-plate small{display:block;font-size:11px;color:rgba(255,255,255,.66);white-space:nowrap}
.fb-where{position:absolute;left:10px;bottom:9px;font-size:10.5px;font-weight:650;color:rgba(255,255,255,.55);letter-spacing:.02em}
@container (max-height:230px){.fb-plate{display:none}.fb-where{display:none}}
.fb .td .st-hov{display:none}
.fb-acts{display:flex;gap:8px;padding:2px 4px 0;margin-top:auto}
.fb-acts .btn{height:32px;flex:1;justify-content:center;border-radius:10px;font-size:12.5px}
.fb-acts .btn.pri{flex:1.3}
.fb-acts .btn .coin{width:13px;height:13px}
.fb .td .st-meta{font-size:12.5px}
.fb .td .st-nm{font-size:15px}
.fb-bottom{display:grid;grid-template-columns:minmax(0,3fr) minmax(300px,1fr);gap:16px;align-items:stretch}
.fb-set{position:relative;border-radius:20px;overflow:hidden;background:var(--card);box-shadow:inset 0 0 0 .5px var(--hair);padding:14px 0 14px 16px;display:flex;flex-direction:column;gap:10px;min-width:0}
.fb-set::before{content:"";position:absolute;inset:0;background:radial-gradient(60% 90% at 0% 0%,rgba(47,245,230,.12),transparent 70%),radial-gradient(40% 80% at 100% 0%,rgba(255,63,216,.10),transparent 70%);pointer-events:none}
.fb-set-h{position:relative;display:flex;align-items:center;gap:10px;padding-right:16px;white-space:nowrap}
.fb-set-h h3{margin:0;font-size:16px;font-weight:720;letter-spacing:-.015em}
.fb-set-h .cnt{color:var(--t3);font-size:12.5px;font-weight:600;display:inline-flex;align-items:center;gap:5px}
.fb-seg{display:inline-flex;padding:3px;border-radius:11px;background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair2)}
.fb-seg span{height:26px;padding:0 11px;border-radius:8px;display:inline-flex;align-items:center;font-size:12.5px;font-weight:600;color:var(--t2)}
.fb-seg span.on{background:rgba(var(--brand-rgb),.24);color:var(--t1);box-shadow:inset 0 0 0 .5px rgba(var(--brand-rgb),.5)}
.fb-row{position:relative;display:grid;grid-auto-flow:column;grid-auto-columns:118px;gap:8px;overflow:hidden;padding-right:16px;-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 40px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 40px),transparent)}
.fb-row .pt-art{aspect-ratio:1/.8}
.fb-row .pt-meta .st-price{margin-left:auto}
.fb-row .pt-meta .st-rar i{display:none}
.fb-row .pt-art{aspect-ratio:1/.72}
.fb .ngt-card{gap:10px;padding:14px 16px}
.fb .ngt-card .ngt-deck i{width:36px;height:50px;margin-left:-14px}
.fb .ngt-big b{font-size:26px}
.fb-set-f{position:relative;display:flex;align-items:center;gap:10px;padding-right:16px}
.fb-set-f .st-price{margin-left:0}
.fb-save{white-space:nowrap;height:22px;padding:0 8px;border-radius:7px;background:#F2545B;color:#fff;font-size:11.5px;font-weight:750;display:inline-flex;align-items:center}
.fb-set-f .note{font-size:12px}
`;

// Thumb of a today card: the item big, then the user's name plate wearing it.
const stage = (it) => `<span class="td-glow" style="--g:${it.glow}"></span><span class="fb-stage">${im(it.art, "fb-big")}<span class="fb-plate">${avatar(30)}<span><b>Deniz${im(it.art)}</b><small>@deniz · Çevrimiçi</small></span></span></span><span class="fb-where">Adının yanında böyle görünür</span>`;
const acts = (it) => `<div class="fb-acts"><button class="btn gho">${ic("eye", 14)}Önizle</button><button class="btn pri">Al · ${F.coin()} ${F.fmt(it.price)}</button></div>`;

const setStrip = (s) => `<section class="fb-set" aria-label="${s.name} seti">
  <div class="fb-set-h">${ic("stack", 18, "h")}<h3>Setin parçaları</h3><span class="fb-seg" role="tablist"><span class="on" role="tab">${SETS.derin.name}</span><span role="tab">${SETS.kar.name}</span></span><span class="cnt">9 parça · hepsi tek tek de satışta</span><span class="st-grow"></span><span class="cnt">${ic("clock", 13)}${s.left} kaldı</span></div>
  <div class="fb-row">${s.pieces.map((p, i) => pieceTile(s, p, { sel: i === 2 })).join("")}</div>
  <div class="fb-set-f">${price(s.price, s.total, "big")}<span class="fb-save">%${s.save} set indirimi</span><span class="note">${ic("info", 14)}Tek tek almaya göre ${F.fmt(s.total - s.price)} DesCoin daha az</span><span class="st-grow"></span><button class="btn gho">${ic("hanger", 15)}Üzerimde dene</button><button class="btn pri">${ic("stack", 15)}Seti incele</button></div>
</section>`;

const body = `<div class="fx-inner">
${hero()}
<section aria-label="Günün ürünleri">${todayHead()}
  <div class="fb-today">
    ${TODAY.map((it, i) => todayCard(it, { stage, extra: acts(it), why: i === 1 ? `${ic("tag", 13)}İndirimde · Derin Işıltı setinden` : "", hover: i === 1 })).join("")}
  </div>
</section>
<div class="fb-bottom">${setStrip(SETS.derin)}${nightClosed({ variant: "card" })}</div>
</div>`;

module.exports = () => F.page({ title: "Mağaza doluluk · Taslak B · Ekranla büyüyen vitrin", draftCss: css, body: `<div class="fb" style="display:contents">${body}</div>` });
