"use strict";
// Draft C "Senin için paneli": two columns. Left = the set hero (its 9 pieces as a small grid on
// the art instead of the live look) and today's 4 cards as a 2x2 grid of large cards (stage +
// description + where it shows + price + actions). Right = a "Senin için" panel the full height
// of the page: the user's own profile card and chat line wearing the selected card (Önce / Sonra),
// buy box, then the other set of the period (Kar Feneri) as 9 mini pieces, and the night market
// countdown at the bottom.
const F = require("./fill-lib.cjs");
const { ic, im, price, avatar, TODAY, SETS, todayCard, hero, nightClosed, pieceVisual, PIECE_LABEL } = F;

const css = `
.fc{display:grid;grid-template-columns:minmax(0,1fr) clamp(330px,23vw,430px);gap:18px;padding:0 21px 24px;min-height:100%}
.fc-left{display:flex;flex-direction:column;gap:18px;min-width:0;min-height:0}
.fc .hr-tx{width:min(440px,52%)}
.fc-hstrip{position:absolute;right:28px;top:50%;transform:translateY(-50%);display:grid;grid-template-columns:repeat(3,82px);gap:6px 7px;z-index:1}
.fc-hstrip .pt-art{aspect-ratio:1/.66;border-radius:10px}
.fc-hstrip .pt-cat{font-size:10px;line-height:1;text-shadow:0 1px 3px rgba(0,0,0,.8)}
.fc-hstrip .fx-av{--s:30px!important}
.fc-hstrip .pcv-vt .fx-av{--s:22px!important}
.fc-hstrip .pcv-fx .d1{transform:translate(-20px,-9px)}.fc-hstrip .pcv-fx .d2{transform:translate(19px,-12px)}
.fc-hstrip .pt.is-compact{gap:3px}
.fc .hr-nav{right:auto;left:28px;bottom:auto;top:auto}
.fc .hr-nav{display:none}
.fc-hdots{position:absolute;left:28px;bottom:14px;display:none;gap:6px;z-index:1}
.fc-today{flex:1;min-height:0;display:flex;flex-direction:column}
.fc-grid{flex:1;min-height:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:1fr;gap:14px}
.fc-in{display:flex;gap:16px;height:100%;min-height:0}
.fc-card{container-type:inline-size;position:relative;display:block;padding:10px;border-radius:18px;background:var(--card);box-shadow:inset 0 0 0 .5px var(--hair2),inset 0 1px 0 rgba(255,255,255,.04);min-width:0;min-height:0;cursor:pointer}
.fc-card:hover{background:var(--card-hi)}
.fc-card.is-sel{background:rgba(var(--brand-rgb),.12);box-shadow:inset 0 0 0 1.5px rgba(var(--brand-rgb),.75),0 18px 40px -22px rgba(var(--brand-rgb),.7)}
.fc-stage{position:relative;flex:0 0 46%;border-radius:13px;overflow:hidden;background:radial-gradient(90% 90% at 50% 40%,rgba(255,255,255,.06),transparent 70%),#141626;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:14px;min-height:150px}
.fc-stage .td-glow{position:absolute;inset:0}
.fc-big{position:relative;width:min(44%,120px);aspect-ratio:1;filter:drop-shadow(0 10px 18px rgba(0,0,0,.5))}
.fc-plate{position:relative;display:flex;align-items:center;gap:8px;padding:7px 11px 7px 7px;border-radius:13px;background:rgba(10,12,24,.62);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.16);color:#fff}
.fc-plate b{font-size:13px;font-weight:720;display:flex;align-items:center;gap:5px}
.fc-plate b .im{width:16px;height:16px}
.fc-plate small{display:block;font-size:10.5px;color:rgba(255,255,255,.66)}
.fc-info{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px;padding:6px 4px 2px 0}
.fc-kind{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--t3);font-weight:600}
.fc-info h3{margin:0;font-size:21px;font-weight:760;letter-spacing:-.02em}
.fc-info p{margin:0;font-size:13px;color:var(--t2);line-height:1.45}
.fc-line{padding:9px 11px;border-radius:13px;background:rgba(0,0,0,.16);box-shadow:inset 0 0 0 .5px var(--hair2)}
.fc-line .lch-bub{font-size:12.5px;padding:6px 11px}
.fc-where{display:flex;flex-wrap:wrap;gap:6px}
.fc-where span{height:24px;padding:0 9px;border-radius:12px;display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;color:var(--t2);background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair2)}
.fc-buy{margin-top:auto;display:flex;align-items:center;gap:8px}
.fc-buy .st-price{margin-left:0;font-size:17px}
.fc-buy .btn{height:34px}
.fc-card .st-bdgs{left:17px;top:17px}
.fc-sel{position:absolute;right:10px;top:10px;z-index:2;height:22px;padding:0 9px;border-radius:11px;background:var(--brand);color:#fff;font-size:11px;font-weight:700;display:inline-flex;align-items:center;gap:4px}
@container (max-width:470px){.fc-in{flex-direction:column;gap:10px}.fc-stage{flex:none;height:150px;min-height:0}.fc-plate,.fc-where,.fc-line,.fc-info p{display:none}.fc-info h3{font-size:16px}}
/* right panel */
.fc-side{position:relative;display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:22px;background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.03));box-shadow:inset 0 0 0 .5px var(--hair),0 20px 50px -30px rgba(0,0,0,.7);min-height:0;overflow:hidden}
.fc-side-h{display:flex;align-items:center;gap:8px}
.fc-side-h b{font-size:16px;font-weight:720;letter-spacing:-.015em}
.fc-side-h .ic{color:var(--brand-hi)}
.fc-seg{display:inline-flex;padding:3px;border-radius:11px;background:var(--chip);box-shadow:inset 0 0 0 .5px var(--hair2);margin-left:auto}
.fc-seg span{height:24px;padding:0 10px;border-radius:8px;display:inline-flex;align-items:center;font-size:12px;font-weight:600;color:var(--t2)}
.fc-seg span.on{background:rgba(var(--brand-rgb),.24);color:var(--t1);box-shadow:inset 0 0 0 .5px rgba(var(--brand-rgb),.5)}
.fc-side .lc-body{padding-top:52px}
.fc-side .lc-ban{height:84px;background:linear-gradient(120deg,#2A3A7A,#4B2F7E 60%,#1C2244)}
.fc-side .lc-av{top:50px}
.fc-side .lc{--ca:#23305E!important;--cb:#141A33!important}
.fc-new{position:relative}
.fc-new::after{content:"";position:absolute;inset:-4px;border-radius:50%;box-shadow:0 0 0 2px var(--brand-hi),0 0 14px rgba(var(--brand-rgb),.8)}
.fc-callout{position:absolute;right:14px;top:96px;height:22px;padding:0 9px;border-radius:11px;background:rgba(var(--brand-rgb),.9);color:#fff;font-size:11px;font-weight:700;display:inline-flex;align-items:center;gap:4px}
.fc-chat{padding:10px 12px;border-radius:14px;background:rgba(0,0,0,.18);box-shadow:inset 0 0 0 .5px var(--hair2)}
.fc-box{display:flex;flex-direction:column;gap:9px;padding:12px;border-radius:14px;background:var(--card);box-shadow:inset 0 0 0 .5px var(--hair2)}
.fc-box-r{display:flex;align-items:center;gap:8px;font-size:13px}
.fc-box-r .st-price{margin-left:auto;font-size:16px}
.fc-box .btn{justify-content:center;width:100%}
.fc-opt{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--t2)}
.fc-div{height:.5px;background:var(--hair);margin:2px 0}
.fc-oset-h{display:flex;align-items:center;gap:8px;white-space:nowrap}
.fc-oset-h b{font-size:14px;font-weight:700}
.fc-oset-h small{color:var(--t3);font-size:12px;font-weight:600;display:inline-flex;align-items:center;gap:4px;margin-left:auto}
.fc-mini{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.fc-mini .mp{display:flex;flex-direction:column;gap:3px;min-width:0}
.fc-mini .pt-art{aspect-ratio:1/.74;border-radius:9px}
.fc-mini .mp-l{display:flex;align-items:center;gap:4px;font-size:11px;color:var(--t3);font-weight:600;padding:0 2px;white-space:nowrap}
.fc-mini .mp-l .st-price{margin-left:auto;font-size:11.5px}
.fc-mini .mp-l .coin{width:11px;height:11px}
.fc-oset-f{display:flex;align-items:center;gap:8px}
.fc-oset-f .st-price{margin-left:0;font-size:15px}
.fc-oset-f .fc-save{white-space:nowrap;height:20px;padding:0 7px;border-radius:7px;background:#F2545B;color:#fff;font-size:11px;font-weight:750;display:inline-flex;align-items:center}
.fc-oset-f .btn{margin-left:auto;height:30px;font-size:12.5px;border-radius:10px}
.fc-side .ngt-pill{margin-top:auto}
`;

const LINES = { kalp: "Akşam 21:00'de seste miyiz?", deniz: "Yeni rozetim nasıl?", muhafiz: "Bu akşam ben kaleyi tutarım.", atom: "Deney tamam, sonuçlar geldi." };
const where = `<div class="fc-where"><span>${ic("userSpark", 13)}Profil kartı</span><span>${ic("chat", 13)}Sohbette adının yanı</span><span>${ic("presence", 13)}Üye listesi</span></div>`;

function bigCard(it, sel) {
  return `<article class="fc-card${sel ? " is-sel" : ""}" tabindex="0" role="button" aria-label="${it.name}" aria-pressed="${sel}"><div class="fc-in">
  <div class="fc-stage"><span class="td-glow" style="--g:${it.glow}"></span>${im(it.art, "fc-big")}<span class="fc-plate">${avatar(28)}<span><b>Deniz${im(it.art)}</b><small>@deniz · Çevrimiçi</small></span></span>${sel ? `<span class="fc-sel">${ic("eye", 12)}Sağda önizleniyor</span>` : ""}</div>
  ${F.bdgs(it)}
  <div class="fc-info">
    <div class="fc-kind">${ic("seal", 14)}${it.cat}${F.rar(it.rarity)}${it.set ? `<span>· ${it.set} setinden</span>` : ""}</div>
    <h3>${it.name}</h3>
    <p>${it.desc}</p>
    <div class="fc-line">${F.liveChat({ plain: true, badge: it.art, av: 28, text: LINES[it.id] })}</div>
    ${where}
    <div class="fc-buy">${price(it.price, it.old)}<span class="st-grow"></span><button class="btn gho">${ic("eye", 14)}Önizle</button><button class="btn pri">Al</button></div>
  </div>
</div></article>`;
}

const kar = SETS.kar;
const mini = (s) => `<div class="fc-mini">${s.pieces.map(([cat, name, pr]) => `<div class="mp" title="${name} · ${PIECE_LABEL[cat]}"><div class="pt-art">${pieceVisual(s, cat)}</div><div class="mp-l">${PIECE_LABEL[cat]}${price(pr)}</div></div>`).join("")}</div>`;

const side = `<aside class="fc-side" aria-label="Senin için">
  <div class="fc-side-h">${ic("userSpark", 18)}<b>Senin için</b><span class="fc-seg" role="tablist"><span role="tab">Önce</span><span class="on" role="tab">Sonra</span></span></div>
  <div style="position:relative">${F.liveCard({ set: SETS.derin, frame: false, nameCol: false, banner: "none", badge: "dBadge" }).replace('class="im im-dBadge lc-badge"', 'class="im im-dBadge lc-badge fc-new"')}</div>
  <div class="fc-chat">${F.liveChat({ set: SETS.derin, plain: true, badge: "dBadge", text: "Rozetim yeni, fark eden var mı?" })}</div>
  <div class="fc-box">
    <div class="fc-box-r"><span class="st-bdg b-sale" style="box-shadow:none">-%27</span><span>Bugünün vitrini · Rozet</span>${price(220, 300)}</div>
    <label class="fc-opt"><span class="cbx on">${ic("check", 12)}</span>Satın alınca hemen kuşan</label>
    <button class="btn pri">Satın al · ${F.coin()} 220</button>
  </div>
  <div class="fc-div"></div>
  <div class="fc-oset-h">${ic("stack", 16)}<b>Diğer set: ${kar.name}</b><small>${ic("clock", 12)}${kar.left}</small></div>
  ${mini(kar)}
  <div class="fc-oset-f">${price(kar.price, kar.total)}<span class="fc-save">%${kar.save}</span><button class="btn gho">${ic("stack", 14)}Seti incele</button></div>
  ${nightClosed({ variant: "pill" })}
</aside>`;

const d = SETS.derin;
const heroStrip = `<div class="fc-hstrip">${d.pieces.map((p) => F.pieceTile(d, p, { compact: true })).join("")}</div>`;
const heroHtml = hero({ look: false }).replace('<div class="hr-nav">', `${heroStrip}<div class="hr-nav">`).replace(/<div class="hr-nav">[\s\S]*?<\/div>\n<\/section>/, `<div class="fc-hdots hr-dots"><i class="on"></i><i></i></div>\n</section>`);

const body = `<div class="fc">
<div class="fc-left">
${heroHtml}
<section class="fc-today" aria-label="Günün ürünleri">${F.todayHead()}
  <div class="fc-grid">${TODAY.map((it, i) => bigCard(it, i === 1)).join("")}</div>
</section>
</div>
${side}
</div>`;

module.exports = () => F.page({ title: "Mağaza doluluk · Taslak C · Senin için paneli", draftCss: css, body });
