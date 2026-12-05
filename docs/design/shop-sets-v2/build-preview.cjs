"use strict";
// node docs/design/shop-sets-v2/build-preview.cjs -> preview.html (every draft in drafts/, self-contained)
const fs = require("fs");
const path = require("path");
const L = require("../../../frontend/backend/catalog/shop2/c1-lib");
const DIR = path.join(__dirname, "drafts");
const MARK = fs.readFileSync(path.join(__dirname, "../../../frontend/public/brand/descall-mark.svg"), "utf8");
const markUri = L.dataUri(MARK);
const drafts = fs.readdirSync(DIR).filter((f) => f.endsWith(".js") && !f.startsWith("_") && !f.startsWith(".")).map((f) => require(path.join(DIR, f)));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const by = (d, c) => d.pieces.find((p) => p.category === c);
const letters = "ABCDEFGHIJ";
const EXTRA_LABEL = { chat_bubble: "Sohbet balonu", profile_color: "Kart rengi", profile_aura: "Aura", avatar_effect: "Avatar efekti", voice_tile: "Ses kutusu", join_sound: "Katılma sesi" };

function setBlock(d, i) {
  const fr = by(d, "avatar_frame"), bn = by(d, "banner"), bd = by(d, "profile_badge");
  const x = d.extras || {};
  const pal = d.palette.map((c) => `<i style="background:${c}"></i>`).join("");
  const bub = x.chat_bubble || {};
  const col = x.profile_color || {};
  const card = `linear-gradient(${col.angle ?? 135}deg, ${(col.stops || [d.palette[1], d.palette[0]]).join(", ")})`;
  const total = d.pieces.reduce((s, p) => s + (p.price || 0), 0);
  return `<section class="set" style="--a:${d.palette[2]};--deep:${d.palette[0]}">
  <header><span class="tag">${letters[i]}</span><h2>${esc(d.name.tr)}</h2><span class="en">${esc(d.name.en)}</span><span class="pal">${pal}</span></header>
  <p class="pitch">${esc(d.pitch)}</p>
  <div class="hero">
    <div class="pcard" style="background:${card}">
      <div class="pbn"><img src="${L.dataUri(L.minifyBanner ? L.minifyBanner(bn.art()) : bn.art())}"></div>
      <div class="pav"><div class="av"><img src="${markUri}"></div><img class="frm" src="${L.dataUri(fr.art())}"></div>
      <div class="pname">Demir <img class="pbd" src="${L.dataUri(bd.art())}"></div>
      <div class="phandle">@demir</div>
    </div>
    <div class="right">
      <img class="banner" src="${L.dataUri(bn.art())}">
      <div class="trio">
        <figure><div class="frbox"><div class="av big"><img src="${markUri}"></div><img src="${L.dataUri(fr.art())}"></div><figcaption><b>${esc(fr.name.tr)}</b><br>${esc(fr.desc.tr)}</figcaption></figure>
        <figure><img class="bdbig" src="${L.dataUri(bd.art())}"><figcaption><b>${esc(bd.name.tr)}</b><br>${esc(bd.desc.tr)}</figcaption></figure>
        <figure class="chat"><div class="msg"><span class="who">Demir</span><div class="bubble" style="background:linear-gradient(135deg, ${(bub.gradient || [d.palette[1], d.palette[0]]).join(", ")});color:${bub.ink || "#fff"};box-shadow:inset 0 0 0 1px ${bub.edge || "rgba(255,255,255,.18)"}">Bu akşam 21.00'de sesteyim.</div></div><figcaption><b>${esc(bub.name)}</b><br>${esc(bub.desc)}</figcaption></figure>
      </div>
      <div class="banner-cap"><b>${esc(bn.name.tr)}</b> · ${esc(bn.desc.tr)}</div>
      <ul class="extras">${["profile_color", "profile_aura", "avatar_effect", "voice_tile", "join_sound"].map((k) => `<li><span>${EXTRA_LABEL[k]}</span><b>${esc(x[k]?.name)}</b> ${esc(x[k]?.desc)}</li>`).join("")}</ul>
      <div class="sum">9 parça · tek tek toplam ${total.toLocaleString("tr-TR")} D (3 çizim parçası) · çerçeve ${fr.price} · banner ${bn.price} · rozet ${bd.price}</div>
    </div>
  </div></section>`;
}

const rot = drafts.slice(0, 2);
function rotCard(d, big = false) {
  const bn = by(d, "banner");
  return `<div class="rcard${big ? " big" : ""}"><img src="${L.dataUri(bn.art())}"><div class="rmeta"><b>${esc(d.name.tr)}</b><span>9 parça · %15 set indirimi</span></div></div>`;
}
const rotation = rot.length === 2 ? `
<section class="rot"><h2>Satış düzeni: her 3 haftada 2 set</h2>
<p class="pitch">Setler sekmesinde yalnızca bu dönemin 2 seti görünür ve satın alınabilir; diğerleri gizlidir. 3 hafta dolunca sıradaki 2 set gelir. Sahip olduğun parçalar her zaman Envanter'de kalır ve takılabilir. Aşağıda bu bilginin Setler sekmesinde nasıl görünebileceğine dair 3 taslak var.</p>
<div class="rgrid">
 <div class="rdraft"><div class="rlabel">Taslak A · Üst şerit</div><div class="strip">Bu dönemin setleri <span class="pill">14 gün 6 sa sonra yeni setler</span></div><div class="two">${rot.map((d) => rotCard(d)).join("")}</div></div>
 <div class="rdraft"><div class="rlabel">Taslak B · Kart üstünde sayaç</div><div class="two">${rot.map((d) => rotCard(d).replace('<div class="rmeta">', '<div class="ribbon">14 gün 6 sa kaldı</div><div class="rmeta">')).join("")}</div></div>
 <div class="rdraft"><div class="rlabel">Taslak C · Büyük vitrin + sıra göstergesi</div>${rotCard(rot[0], true)}<div class="dots"><i class="on"></i><i class="on"></i><i></i><i></i><i></i><i></i></div><div class="strip small">Dönem 1 / 11 · sıradaki setler sürpriz</div></div>
</div></section>` : "";

const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>Yeni setler · taslaklar</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:radial-gradient(1200px 600px at 20% -10%,#22284a,#0f1019 60%);color:#e9ebf7;font:14px/1.45 Inter,system-ui,sans-serif;padding:28px}
h1{font-size:26px;margin:0 0 4px}.lead{color:#a9aecb;margin:0 0 24px;max-width:900px}
.set,.rot{background:linear-gradient(180deg,rgba(255,255,255,.06),rgba(255,255,255,.02)),rgba(20,21,32,.86);border-radius:22px;padding:20px 22px;margin:0 0 22px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08),0 20px 50px rgba(0,0,0,.35)}
header{display:flex;align-items:center;gap:12px}header h2{margin:0;font-size:22px}.en{color:#9aa0c3}.tag{display:grid;place-items:center;width:32px;height:32px;border-radius:10px;background:#587af5;font-weight:800}
.pal{margin-left:auto;display:flex;gap:6px}.pal i{width:22px;height:22px;border-radius:7px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.2)}
.pitch{color:#b8bdd9;margin:6px 0 14px}
.hero{display:grid;grid-template-columns:300px 1fr;gap:20px;align-items:start}
.pcard{border-radius:18px;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);padding-bottom:16px}
.pbn img{display:block;width:100%;height:100px;object-fit:cover}.pav{position:relative;width:96px;height:96px;margin:-48px 0 0 14px}
.pav .av{position:absolute;inset:14px;border-radius:50%;background:#1b1e33;display:grid;place-items:center;overflow:hidden}.pav .av img{width:70%}.pav .frm{position:absolute;inset:0;width:100%}
.pname{font-weight:800;font-size:17px;padding:6px 16px 0;display:flex;align-items:center;gap:6px}.pbd{width:22px}.phandle{padding:0 16px;color:rgba(255,255,255,.7)}
.right .banner{width:100%;border-radius:14px;display:block}.banner-cap{color:#b8bdd9;margin:8px 0 10px;font-size:13px}
.trio{display:grid;grid-template-columns:180px 140px 1fr;gap:16px;margin-top:14px}figure{margin:0}figcaption{font-size:12px;color:#b8bdd9;margin-top:6px}
.frbox{position:relative;width:170px;height:170px}.frbox>img{position:absolute;inset:0;width:100%}.av.big{position:absolute;inset:24px;border-radius:50%;background:#1b1e33;display:grid;place-items:center}.av.big img{width:64%}
.bdbig{width:120px;height:120px}
.chat .msg{background:rgba(0,0,0,.25);border-radius:14px;padding:12px}.who{display:block;font-weight:700;font-size:13px}.bubble{margin-top:6px;padding:10px 14px;border-radius:16px 16px 16px 6px;display:inline-block}
.extras{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:1fr 1fr;gap:6px 18px;font-size:12.5px}.extras li span{display:inline-block;min-width:92px;color:#8f95b8}
.sum{margin-top:10px;font-size:12px;color:#8f95b8}
.rgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.rdraft{background:rgba(0,0,0,.22);border-radius:16px;padding:12px}.rlabel{font-weight:800;margin-bottom:8px}
.strip{display:flex;align-items:center;gap:8px;font-weight:700;margin-bottom:10px}.strip.small{font-weight:500;color:#a9aecb;font-size:12px;margin-top:8px}.pill{margin-left:auto;background:rgba(88,122,245,.25);color:#c9d4ff;border-radius:999px;padding:3px 10px;font-size:12px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.rcard{position:relative;border-radius:14px;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)}.rcard img{display:block;width:100%;height:84px;object-fit:cover}.rcard.big img{height:150px}
.rmeta{padding:8px 10px;display:grid;font-size:12px;background:rgba(15,16,25,.9)}.rmeta span{color:#a9aecb}.ribbon{position:absolute;top:8px;left:8px;background:rgba(10,11,18,.82);border-radius:999px;padding:3px 9px;font-size:11px;font-weight:700}
.dots{display:flex;gap:6px;justify-content:center;margin-top:10px}.dots i{width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.2)}.dots i.on{background:#587af5}
</style></head><body><h1>Yeni setler · taslaklar</h1><p class="lead">${drafts.length} aday set. Her birinin çerçevesi, banner'ı ve rozeti mağazadaki gerçek çizim araçlarıyla, mevcut setlerle aynı kalitede çizildi; profil kartı, sohbet balonu ve kart rengi örnekte giyili gösteriliyor. Diğer 4 parça (aura, avatar efekti, ses kutusu, katılma sesi) seçimden sonra aynı temada yapılacak. Beğendiğin 5 seti harfleriyle söyle.</p>
${drafts.map(setBlock).join("\n")}${rotation}</body></html>`;
fs.writeFileSync(path.join(__dirname, "preview.html"), html);
console.log(`preview.html: ${drafts.length} sets`);
