/* Davet anları: 3 taslak x 3 ekran (masaüstü ses odasında yalnız, masaüstü yeni sunucu, iPhone ses odasında yalnız). */
(function () {
"use strict";
const ic = (n, s = 20, w = "regular") => {
  const m = (window.ICONS[n] || {})[w];
  if (m == null) throw new Error("icon " + n + " " + w);
  return `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${m}</svg>`;
};
const av = (l, bg, s = 32) => `<span class="av" style="width:${s}px;height:${s}px;background:${bg};font-size:${Math.round(s * 0.42)}px">${l}</span>`;
const ME = av("D", "linear-gradient(135deg,#ff8f6b,#ffd9c2)", 40);
const MARK = "M67.58 62.5A27.25 27.25 0 1 1 37.5 32.42A5.75 5.75 0 0 1 38.76 43.85A15.75 15.75 0 1 0 56.15 61.24A5.75 5.75 0 0 1 67.58 62.5ZM32.42 37.5A27.25 27.25 0 1 1 62.5 67.58A5.75 5.75 0 0 1 61.24 56.15A15.75 15.75 0 1 0 43.85 38.76A5.75 5.75 0 0 1 32.42 37.5ZM44.25 50a5.75 5.75 0 1 0 11.5 0a5.75 5.75 0 1 0 -11.5 0Z";
const mark = (s) => `<svg width="${s}" height="${s}" viewBox="0 0 100 100"><path fill="#587AF5" d="${MARK}"/></svg>`;
const LINK = "descall.com/r/deniz";
const SLINK = "descall.com/s/gece-ekibi";

function qr() {
  // decorative QR-like grid (not a real code)
  let cells = "";
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) {
    const finder = (x < 7 && y < 7) || (x > 13 && y < 7) || (x < 7 && y > 13);
    let on;
    if (finder) { const fx = x > 13 ? x - 14 : x, fy = y > 13 ? y - 14 : y; on = fx === 0 || fx === 6 || fy === 0 || fy === 6 || (fx > 1 && fx < 5 && fy > 1 && fy < 5); }
    else on = rnd() > 0.52;
    if (on) cells += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
  }
  return `<svg class="qr" viewBox="0 0 21 21" shape-rendering="crispEdges"><g fill="#0b0c12">${cells}</g></svg>`;
}

function rail(active) {
  const srv = [["GE", "#7c5cff"], ["VL", "#e5484d"], ["MC", "#2f8f5e"]];
  return `<div class="rail">
    <div class="rt"><div class="rs rg">${mark(26)}</div></div><div class="rsep"></div>
    ${srv.map(([l, c], i) => `<div class="rt">${i === active ? '<span class="rpill"></span>' : ""}<div class="rs" style="background:${c}">${l}</div></div>`).join("")}
    <div class="rt"><div class="rs rg" style="color:var(--green)">${ic("plus", 20)}</div></div>
    <div class="rt"><div class="rs rg">${ic("compass", 20)}</div></div></div>`;
}

function serverCol({ inVoice = true, fresh = false } = {}) {
  const voiceUsers = inVoice ? `<div class="vu">${av("D", "linear-gradient(135deg,#ff8f6b,#ffd9c2)", 22)} Deniz</div>` : "";
  return `<div class="col glass">
    <div class="srv-h">Gece Ekibi ${ic("caret-down", 16)}</div>
    <div class="cat">${ic("caret-down", 12)} Metin kanalları</div>
    <div class="ch ${fresh ? "act" : ""}">${ic("hash", 18)} genel</div>
    <div class="ch">${ic("hash", 18)} duyurular</div>
    <div class="ch">${ic("hash", 18)} klipler</div>
    <div class="cat">${ic("caret-down", 12)} Ses kanalları</div>
    <div class="ch ${fresh ? "" : "act"}">${ic("speaker-high", 18)} Sohbet</div>${voiceUsers}
    <div class="ch">${ic("speaker-high", 18)} Oyun</div>
    <div class="ch">${ic("speaker-high", 18)} AFK</div>
    <div class="me-bar glass-h">
      ${inVoice ? `<div class="vc">${ic("speaker-high", 18, "fill")}<div>Ses bağlandı<small>Sohbet / Gece Ekibi</small></div><span style="margin-left:auto;color:var(--t2)">${ic("phone-disconnect", 18)}</span></div>` : ""}
      <div class="me" style="${inVoice ? "" : "border:0;margin:0;padding:0"}">${av("D", "linear-gradient(135deg,#ff8f6b,#ffd9c2)", 32)}<div><b>Deniz</b><small>Çevrim içi</small></div>
      <div class="ctl"><span>${ic("microphone", 18)}</span><span>${ic("headphones", 18)}</span><span>${ic("gear", 18)}</span></div></div>
    </div></div>`;
}

function win(main, { inVoice = true, fresh = false } = {}) {
  return `<div class="win"><div class="aurora"></div>
    <div class="tb"><span style="display:flex;gap:8px;align-items:center">${mark(16)} Descall</span><span style="letter-spacing:18px">— ▢ ✕</span></div>
    <div class="body">${rail(0)}${serverCol({ inVoice, fresh })}<div class="main glass">${main}</div></div></div>`;
}

function voiceMain(extraStage = "", afterStage = "") {
  return `<div class="mh">${ic("speaker-high", 20)} Sohbet <span class="muted" style="font-weight:600;font-size:13px">1 kişi</span><span class="sp"></span><span class="ib">${ic("users-three", 20)}</span><span class="ib">${ic("chat-circle", 20)}</span></div>
    <div class="stage">${extraStage}</div>${afterStage}
    <div class="ctrls"><span class="cb">${ic("microphone", 22)}</span><span class="cb">${ic("video-camera", 22)}</span><span class="cb">${ic("monitor-arrow-up", 22)}</span><span class="cb">${ic("user-plus", 22)}</span><span class="cb red">${ic("phone-disconnect", 22)}</span></div>`;
}
const meTile = (w = 360, h = 220) => `<div class="tile" style="width:${w}px;height:${h}px">${av("D", "linear-gradient(135deg,#ff8f6b,#ffd9c2)", 84)}<span class="nm">${ic("microphone", 14)} Deniz</span></div>`;

function serverMain(inner, members = true) {
  return `<div class="mh">${ic("hash", 20)} genel<span class="sp"></span><span class="ib">${ic("bell", 20)}</span><span class="ib">${ic("users-three", 20)}</span></div>
    <div class="split"><div class="cm">${inner}<div class="composer glass-h">${ic("plus", 20)} #genel kanalına mesaj gönder<span style="margin-left:auto">${ic("smiley", 20)}</span></div></div>
    ${members ? `<div class="members"><div class="cat">Çevrim içi — 1</div><div class="mem">${av("D", "linear-gradient(135deg,#ff8f6b,#ffd9c2)", 32)} Deniz ${ic("crown", 14, "fill")}</div></div>` : ""}</div>`;
}

function phone(inner) {
  return `<div class="phone"><div class="aurora"></div><div class="ph-island"></div>
    <div class="ph-sb"><span>21:14</span><span>5G ▮▮▮</span></div>${inner}</div>`;
}
function phoneVoice(extra = "", stage) {
  return phone(`<div class="ph-h">${ic("speaker-high", 22)} Sohbet <span class="muted" style="font-weight:600;font-size:13px">Gece Ekibi</span><span style="margin-left:auto;color:var(--t2)">${ic("users-three", 22)}</span></div>
    <div class="ph-stage">${stage || `<div class="ph-tile">${av("D", "linear-gradient(135deg,#ff8f6b,#ffd9c2)", 110)}<span class="nm" style="position:absolute;left:14px;bottom:12px;padding:5px 11px;border-radius:9px;background:rgba(0,0,0,.45);font-weight:700;font-size:14px">Deniz</span></div>`}</div>
    <div class="ph-ctrls glass-h"><span class="cb">${ic("microphone", 24)}</span><span class="cb">${ic("video-camera", 24)}</span><span class="cb">${ic("user-plus", 24)}</span><span class="cb red">${ic("phone-disconnect", 24)}</span></div>${extra}`);
}

// ------------------------------------------------------------------ A: Boş koltuklar
function draftA() {
  const seat = (hov) => `<div class="seat ${hov ? "hov" : ""}"><span class="plus">${ic("user-plus", 24)}</span>Davet et</div>`;
  const pop = `<div class="pop glass-h" style="left:540px;top:310px">
      <div class="it hi">${ic("link", 18)} Davet linkini kopyala<small>${LINK}</small></div>
      <div class="it">${ic("whatsapp-logo", 18)} WhatsApp ile gönder</div>
      <div class="it">${ic("instagram-logo", 18)} Instagram'a gönder</div>
      <div class="it">${ic("qr-code", 18)} QR kod göster</div><hr>
      <div class="it">${av("A", "linear-gradient(135deg,#a7d6e4,#f2c6a4)", 24)} Ayşe'yi odaya çağır<small>çevrim içi</small></div>
      <div class="it">${av("M", "linear-gradient(135deg,#c3ceff,#6d7fe0)", 24)} Mert'i odaya çağır<small>çevrim içi</small></div></div>`;
  const s1 = win(voiceMain(`<div class="seats">${meTile(260, 220)}${seat(true)}${seat()}${seat()}</div>${pop}`));
  const welcome = `<div class="chat"><div class="welcome"><h3>Gece Ekibi'ne hoş geldin</h3><p>Sunucun hazır. İlk arkadaşların gelince burası canlanır.</p></div>
      <div class="seats" style="gap:12px">${["Ayşe?", "Mert?", "Zeynep?"].map(() => `<div class="seat" style="width:150px;height:150px"><span class="plus">${ic("user-plus", 22)}</span>Davet et</div>`).join("")}</div>
      <div class="lnk" style="max-width:520px">${ic("link", 18)}<span class="u">${SLINK}</span><span class="btn sm">${ic("copy", 14)} Kopyala</span><span class="btn sm wa">${ic("whatsapp-logo", 14)} WhatsApp</span></div></div>`;
  const s2 = win(serverMain(welcome), { inVoice: false, fresh: true });
  const s3 = phoneVoice("", `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;width:340px">
      <div class="ph-tile" style="width:164px;height:200px">${av("D", "linear-gradient(135deg,#ff8f6b,#ffd9c2)", 76)}</div>
      ${[0, 1, 2].map(() => `<div class="seat" style="width:164px;height:200px">${`<span class="plus">${ic("user-plus", 24)}</span>Davet et`}</div>`).join("")}</div>`);
  return {
    key: "a", color: "#587AF5", name: "Boş koltuklar",
    sum: "Odada yalnızken senin kutunun yanında <b>kesik çizgili boş koltuklar</b> durur. Birine basınca küçük bir menü açılır: link, WhatsApp, Instagram, QR ve çevrim içi arkadaşları odaya çağırma. Hiç yazı eklemez, boşluğu davet yerine çevirir. <b>En sakin seçenek.</b> Zayıf yanı: kimse basmazsa hiç fark edilmeyebilir.",
    shots: [
      [s1, "Masaüstü · ses odasında yalnız", "Boş koltuklar sadece odada senden başka kimse yokken çıkar; biri gelince koltuk onun kutusuna dönüşür. Menünün altında çevrim içi arkadaşlar var (Descall'daki arkadaşı çağırmak), üstte yeni kişi getiren link."],
      [s2, "Masaüstü · sunucu yeni kuruldu", "Boş #genel kanalında 3 boş koltuk ve sunucu linki. Sunucuda 3 kişi olunca bu bölüm kendiliğinden kalkar."],
      [s3, "iPhone · ses odasında yalnız", "Telefonda koltuğa basınca iOS'un kendi paylaşım ekranı açılır (WhatsApp, Instagram, Mesajlar)."],
    ],
  };
}

// ------------------------------------------------------------------ B: Davet şeridi
function draftB() {
  const strip = (t, s, link) => `<div class="strip glass-h"><span style="width:38px;height:38px;border-radius:12px;display:grid;place-items:center;background:rgba(88,122,245,.22);color:var(--brand-hi)">${ic("user-plus", 20)}</span>
      <div style="flex:1;min-width:0"><div class="t">${t}</div><div class="s">${s}</div></div>
      <div class="lnk">${ic("link", 16)}<span class="u">${link}</span></div>
      <span class="btn sm pri">${ic("copy", 14)} Kopyala</span><span class="btn sm wa">${ic("whatsapp-logo", 14)} WhatsApp</span><span class="btn sm">${ic("qr-code", 14)}</span><span class="x">${ic("x", 18)}</span></div>`;
  const s1 = win(voiceMain(meTile() + strip("Odada yalnızsın, arkadaşını çağır", `Linkle gelen her yeni arkadaş için <span class="coin">${ic("coins", 13, "fill")} 100 DesCoin</span>, ona da 50`, LINK)));
  const welcome = `<div class="chat" style="position:relative"><div class="welcome"><h3>Gece Ekibi'ne hoş geldin</h3><p>Sunucun hazır. Kanallar şablondan geldi, istediğin gibi değiştirebilirsin.</p></div></div>`;
  const s2 = win(serverMain(strip("Sunucun hazır, ekibini getir", "Linke basan Descall'a kaydolur ve doğrudan bu sunucuya girer", SLINK) + welcome), { inVoice: false, fresh: true });
  const phStrip = `<div class="ph-strip glass-h"><div style="display:flex;gap:10px;align-items:center"><span style="width:36px;height:36px;border-radius:12px;display:grid;place-items:center;background:rgba(88,122,245,.22);color:var(--brand-hi)">${ic("user-plus", 20)}</span>
      <div style="flex:1"><div style="font-weight:800;font-size:15px">Odada yalnızsın</div><div class="muted" style="font-size:12.5px;font-weight:600;margin-top:2px">Gelen her arkadaş için <span class="coin">${ic("coins", 12, "fill")} 100</span></div></div><span class="x">${ic("x", 18)}</span></div>
      <div style="display:flex;gap:8px;margin-top:10px"><span class="btn pri" style="flex:1;justify-content:center">${ic("share-network", 16)} Davet et</span><span class="btn wa">${ic("whatsapp-logo", 16)}</span><span class="btn">${ic("qr-code", 16)}</span></div></div>`;
  const s3 = phoneVoice(phStrip);
  return {
    key: "b", color: "#30A46C", name: "Davet şeridi",
    sum: "Odada <b>20 saniye yalnız</b> kalınca ya da sunucu yeni kurulunca, ekranın üstünde <b>ince bir şerit</b> çıkar: link hazır, tek tıkla kopyala, WhatsApp'a at ya da QR göster. Ödül satırı (mevcut davet ödülü: sana 100, arkadaşına 50 DesCoin) neden davet etmesi gerektiğini söyler. Bir kez kapatınca o gün bir daha çıkmaz. <b>Önerim bu:</b> hiçbir şeyi kapatmaz, ama gözden de kaçmaz.",
    shots: [
      [s1, "Masaüstü · ses odasında yalnız", "Şerit sahnenin üstünde, sesi ve kontrolleri kapatmaz. X ile kapanır; kapatan kişiye o gün bir daha gösterilmez."],
      [s2, "Masaüstü · sunucu yeni kuruldu", "Sunucu linki kullanılıyor: linke basan kişi kayıt olur ve doğrudan bu sunucuya girer. Not: şu an davet ödülü sadece kişisel linkte işliyor, sunucu linkiyle gelenler ödül saymıyor. Bunu açmak ayrı bir küçük iş."],
      [s3, "iPhone · ses odasında yalnız", "Davet et düğmesi iOS paylaşım ekranını açar, WhatsApp ve QR yanında kısayol."],
    ],
  };
}

// ------------------------------------------------------------------ C: Ödül kartı
function draftC() {
  const card = `<div class="rcard glass-h"><div style="display:flex;gap:10px;align-items:center"><span style="color:var(--gold)">${ic("gift", 26, "fill")}</span><div style="flex:1"><div style="font-weight:800;font-size:15px">3 arkadaşını getir</div><div class="muted" style="font-size:12.5px;font-weight:600">Profilin için özel bir ödül açılır</div></div><span class="x">${ic("x", 18)}</span></div>
      <div class="prog"><span class="p">${ic("user-plus", 20)}</span><span class="p">${ic("user-plus", 20)}</span><span class="p gift">${ic("gift", 22, "fill")}</span></div>
      <div style="font-size:12.5px;color:var(--t2);font-weight:600;margin-bottom:12px">0 / 3 · her biri için <span class="coin">${ic("coins", 12, "fill")} 100 DesCoin</span></div>
      <span class="btn pri" style="width:100%;justify-content:center;height:40px">${ic("share-network", 16)} Arkadaşını çağır</span></div>`;
  const s1 = win(voiceMain(meTile() + card));
  const modal = `<div class="scrim"><div class="modal glass-h"><span style="color:var(--gold);display:inline-block">${ic("confetti", 44, "fill")}</span>
      <h3>Gece Ekibi hazır!</h3><p>Ekibin bu linkle tek adımda kaydolur ve sunucuya girer.</p>
      <div style="display:flex;gap:18px;align-items:center;margin-top:18px;text-align:left">${qr()}<div style="flex:1"><div class="lnk">${ic("link", 16)}<span class="u">${SLINK}</span></div>
      <div class="share4"><span class="s"><i>${ic("copy", 22)}</i>Kopyala</span><span class="s"><i style="color:#25D366">${ic("whatsapp-logo", 22)}</i>WhatsApp</span><span class="s"><i>${ic("instagram-logo", 22)}</i>Instagram</span><span class="s"><i>${ic("share-network", 22)}</i>Diğer</span></div></div></div>
      <div style="margin-top:18px;color:var(--t3);font-size:13px;font-weight:600">Sonra yaparım</div></div></div>`;
  const s2 = win(serverMain(`<div class="chat"></div>`) + modal, { inVoice: false, fresh: true });
  const sheet = `<div class="sheet glass-h"><div class="grab"></div><div style="display:flex;gap:10px;align-items:center"><span style="color:var(--gold)">${ic("gift", 28, "fill")}</span><div><div style="font-weight:800;font-size:17px">3 arkadaşını getir</div><div class="muted" style="font-size:13px;font-weight:600">0 / 3 · her biri için 100 DesCoin</div></div></div>
      <div class="prog"><span class="p">${ic("user-plus", 20)}</span><span class="p">${ic("user-plus", 20)}</span><span class="p gift">${ic("gift", 22, "fill")}</span></div>
      <span class="btn pri" style="width:100%;justify-content:center;height:48px;font-size:15px">${ic("share-network", 18)} Arkadaşını çağır</span></div>`;
  const s3 = phoneVoice(sheet);
  return {
    key: "c", color: "#D97706", name: "Ödül kartı",
    sum: "Davet bir <b>görev</b> gibi sunulur: 3 arkadaş getirince profil için özel bir ödül açılır (davet sistemindeki 3 / 10 / 25 basamakları zaten var), ilerleme kutularda görünür. Sunucu kurulunca <b>tam ekran kutlama</b> açılır: link, QR ve paylaşım. <b>En güçlü itici</b> ama en çok araya giren seçenek; sık görünürse rahatsız edebilir.",
    shots: [
      [s1, "Masaüstü · ses odasında yalnız", "Sağ altta ödül kartı, ilerleme 0 / 3. Kart X ile kapanır."],
      [s2, "Masaüstü · sunucu yeni kuruldu", "Sunucu kurulur kurulmaz bir kez açılan kutlama penceresi. QR telefondan okutmak için. (Görseldeki QR temsilidir.)"],
      [s3, "iPhone · ses odasında yalnız", "Alttan açılan sayfa, kontrollerin üstünde. Aşağı kaydırınca kapanır."],
    ],
  };
}

const drafts = [draftA(), draftB(), draftC()];
const only = (window.ONLY_DRAFT || "");
document.getElementById("root").innerHTML = `<div class="page">
  <div class="intro"><h1>Davet anları · 3 taslak</h1>
  <p>Amaç: yeni gelenlerin çoğu kimseyi davet etmiyor (son 30 günde yeni gelenlerin ~%7'si birini getirdi). Davet isteğini kişinin gerçekten ihtiyaç duyduğu iki ana koyuyoruz: <b>ses odasında yalnız kaldığında</b> ve <b>yeni sunucu kurduğunda</b>.</p>
  <p>Üçü de mevcut linkleri kullanır (kişisel davet linki ve sunucu linki), yeni bir sistem gerekmez. Paylaşımlar PR #558 ile ölçülebilir hale geliyor, hangisinin işe yaradığını sayılarla göreceğiz.</p></div>
  ${drafts.filter((d) => !only || d.key === only).map((d) => `<section class="draft" id="draft-${d.key}">
    <div class="dh"><span class="letter" style="background:${d.color}">${d.key.toUpperCase()}</span><div><h2>${d.name}</h2><p class="sum">${d.sum}</p></div></div>
    ${(() => { const sh = ([html, title, cap], w) => `<div class="shot" style="width:${w}px"><span class="tag">${title}</span>${html}<p class="cap">${cap}</p></div>`;
      return `<div class="row">${sh(d.shots[0], 1240)}${sh(d.shots[2], 400)}</div><div class="row">${sh(d.shots[1], 1240)}</div>`; })()}
  </section>`).join("")}</div>`;
})();
