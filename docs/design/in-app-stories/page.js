/* In-app stories: page assembly (3 drafts x 6 screens) + live viewer (tap-through, hold to pause, progress). */
(function () {
"use strict";
const { P, ic, esc, avatar } = K;
const D = window.DRAFTS;
const { SETS, SEQ, segsNew, segsSeen } = D;

// ------------------------------------------------------------------ layout helpers
const Z1 = 0.892;                 // row-1 iPhone (852 -> 760)
const fig = (html, cap, cls = "") => `<div class="fig ${cls}">${html}${cap ? `<div class="cap">${cap}</div>` : ""}</div>`;
function screen(id, no, title, desc, r1, r2) {
  return `<div class="scr" id="${id}"><div class="scr-h"><span class="no">${no}</span><h3>${title}</h3><span class="d">${desc}</span></div><div class="r1">${r1}</div><div class="r2">${r2}</div></div>`;
}
const zoomWin = (html, z) => `<div class="zw" style="width:${1200 * z}px;height:${760 * z}px"><div style="zoom:${z}">${html}</div></div>`;
function row2(deskHtml, deskCap, minis) {
  const zd = minis.length > 3 ? 0.7 : 0.75;
  const zm = minis.length > 3 ? 0.43 : 0.545;
  return fig(zoomWin(deskHtml, zd), deskCap) + `<div class="minis">${minis.map(([h, c]) => `<div class="mini">${h(zm)}<div class="cap">${c}</div></div>`).join("")}</div>`;
}

// ------------------------------------------------------------------ screen 1: rings in context
function s1(d) {
  const deskDark = D.deskHome(d, "dark", { overlay: d === "a" || d === "c" ? `<div class="ov-local">${D.hoverCard(d, 640, 96)}</div>` : `<div class="ov-local">${D.hoverCard(d, 640, 96)}</div>` , own: "add" });
  const shelfDark = d === "c" ? D.deskHome(d, "dark", { overlay: `<div class="ov-local">${D.hoverCard(d, 640, 96)}</div>`, shelf: 1 }) : deskDark;
  const ph = D.phoneSohbetler(d, { zoom: Z1 });
  const deskLight = K.deskWindow("light", { column: D.serverColumn(d), main: D.serverChat(d), overlay: `<div class="ov-local">${D.profilePop(d, 650, 128)}</div>` });
  const capDesk = {
    a: "<b>Masaüstü, koyu.</b> Sol sütundaki DM satırlarında halka: Ayşe, Mert ve Can'ın görülmemiş hikâyesi var (mavi-mor halka), Zeynep ve Elif görüldü (ince gri). Kendi avatarında hikâye yokken küçük <b>+</b>. Sohbet başlığındaki Ayşe ve açık kart (üzerine gelince) da halkalı; karttaki halkaya tıklamak hikâyeyi açar, sağ tık eski profil menüsünü açar.",
    b: "<b>Masaüstü, koyu.</b> Sütunun üstünde Instagram gibi bir <b>Hikâyeler</b> şeridi (ilk balon Hikâyen +, sonra görülmemişler, en sonda görülenler soluk). DM satırları, sohbet başlığı ve açık kart da halkalı; halka kalın ve hafif parlak.",
    c: "<b>Masaüstü, koyu.</b> Halka parçalı: her hikâye bir yay, görülenler gri (Zeynep iki hikâyenin ikisini de görmüş). Sütunda <b>Hikâyeler</b> satırı ayrı bir sayfa açar; DM listesi aynı kalır. Sohbet başlığı ve açık kart aynı parçalı halkayı taşır.",
  }[d];
  const capPh = { a: "<b>iPhone, Sohbetler.</b> Şerit yok; halka satırın avatarında. Sol üstteki kendi fotoğrafında + ile hikâye eklenir.", b: "<b>iPhone, Sohbetler.</b> Başlığın altında yatay hikâye şeridi (66 pt balonlar), satırlarda da aynı halka.", c: "<b>iPhone, Sohbetler.</b> Başlığın altında küçük kart rafı: her kart son hikâyenin önizlemesi, sol altta parçalı halkalı avatar. Satırlarda da halka." }[d];
  const r1 = fig(d === "c" ? shelfDark : deskDark, capDesk) + fig(ph, capPh);
  const minis = [
    [(z) => D.phoneFriends(d, z), "Arkadaşlar sekmesi: satırdaki halka, alt satırda \"2 yeni hikâye\"."],
    [(z) => D.phoneChat(d, z), "DM başlığında halka. Hikâyeye verilen yanıt sohbete alıntıyla düşer."],
    [(z) => D.phoneProfile(d, z), "Profil sayfası: büyük halka + \"Hikâyeyi gör\" düğmesi."],
  ];
  const r2 = row2(deskLight, "<b>Masaüstü, açık.</b> Sunucuda: üye listesinde yalnızca arkadaşların halkası var (Kaan sunucu üyesi, arkadaş değil: halkası hiç görünmez). Üye listesinden açılan profil penceresi ve kendi kullanıcı panelin (sol alt, kendi hikâyen var: halka).", minis);
  return screen(`${d}-rings`, "Ekran 1", "Halkalar yerinde", "DM listesi, sohbet başlığı, kart, profil, arkadaşlar, üye listesi, kendi panelin", r1, r2 + `</div><div class="rspec-wrap"><div class="tag">Halka ölçüleri ve durumları (yükleniyor: kesikli halka döner)</div>${D.ringSpec(d)}`);
}

// ------------------------------------------------------------------ screen 2: viewer
function s2(d) {
  const o = { kind: "photo", who: P.ayse, n: 2, cur: 0, p: 0.42, time: "3 sa" };
  const deskDark = D.deskViewer(d, "dark", o);
  const live = `<div class="live" data-draft="${d}">${D.phoneViewer(d, { ...o, p: STATICP(0.42) })}</div>`;
  const deskLight = D.deskViewer(d, "light", { ...o, kind: "text", cur: 1, p: 0.3, time: "1 sa" });
  const cap = {
    a: "<b>Masaüstü, koyu.</b> Ortada 9:16 kart, arkada uygulama bulanık ve karartılmış (overlay.css ile aynı perde). Yanlarda önceki / sonraki kişiler küçük ve soluk kartlar, üzerlerinde halkalı avatar. Ok tuşları ve ← → kişi değiştirir, Boşluk duraklatır, Esc kapatır. Altta hızlı tepkiler ve \"Yanıtla...\" alanı (yanıt DM'e hikâyeden alıntıyla gider).",
    b: "<b>Masaüstü, koyu.</b> Pencerenin tamamı hikâyeye ayrılır: arka plan hikâyenin kendi renginden büyük bir bulanıklık, ortada büyük hikâye, yanlarda önizlemeli komşu kartlar. Kontroller hikâyenin içinde, sade beyaz ikonlar; cam kullanılmaz.",
    c: "<b>Masaüstü, koyu.</b> Görüntüleyici bir örtü değil, ana alanda bir sayfa: solda hikâyesi olan arkadaşlar, ortada kart, sağda yazar, açıklama, tepki ve yanıt. Sol sütun ve sohbetler yerinde kalır, hikâye izlerken DM'ye geçmek tek tık.",
  }[d];
  const capPh = { a: "<b>iPhone, tam ekran (canlı).</b> Sol üçte bire dokun = önceki, sağa dokun = sonraki, basılı tut = duraklat. Üstte parçalı ilerleme, yazar, süre; cam düğmeler.", b: "<b>iPhone, tam ekran (canlı).</b> Hikâye köşeleri yuvarlak, altta siyah bant: yanıt alanı, kalp, gönder. Kontroller beyaz ve gölgeli.", c: "<b>iPhone (canlı).</b> Hikâye kenarlardan boşluklu bir kart; yazar, süre ve kontroller kartın altında, yanıt ve tepkiler en altta." }[d];
  const minis = [
    [(z) => K.phone(D.phoneViewerInner(d, { kind: "photo", who: P.ayse, n: 2, cur: 0, p: 0.42, paused: 1, field: d === "b" ? "Renkler çok güzel|" : "Renkler çok güzel|", replyFocus: d === "b" }), { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: z, cls: `pvw pvw-${d}` }), d === "b" ? "Yanıt alanına dokununca hikâye durur, büyük hızlı tepkiler açılır." : "Yanıt yazarken hikâye durur (\"Durduruldu\")."],
    [(z) => K.phone(D.phoneViewerInner(d, { kind: "lake", who: P.me, n: 2, cur: 0, p: 0.6, own: 1, time: "3 sa" }), { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: z, cls: `pvw pvw-${d}` }), "Kendi hikâyen: altta Görenler (sayı + yüzler), Sil ve Daha fazla."],
    [(z) => K.phone(D.phoneViewerInner(d, { kind: "video", who: P.zeynep, n: 2, cur: 0, p: 0.5, muted: 1, time: "5 sa" }), { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: z, cls: `pvw pvw-${d}` }), "Videoda ses düğmesi; ilk açılışta sessiz, bir kez açınca oturum boyunca açık."],
  ];
  const r1 = fig(deskDark, cap) + fig(live, capPh);
  const r2 = row2(deskLight, "<b>Masaüstü, açık.</b> Aynı görüntüleyici açık temada: hikâye içeriği aynı, çevresi temaya uyar.", minis);
  return screen(`${d}-viewer`, "Ekran 2", "Hikâye görüntüleyici", "İlerleme, yazar, süre, duraklat, ses, kapat, yanıt ve tepkiler, kendi hikâyen", r1, r2);
}
const STATICP = (p) => p;

// ------------------------------------------------------------------ screen 3: content types
function s3(d) {
  const v = (kind, who, extra = {}) => ({ kind, who, n: 1, cur: 0, p: 0.5, time: extra.time || "2 sa", ...extra });
  const deskDark = D.deskViewer(d, "dark", v("video", P.zeynep, { n: 2, muted: 1, time: "5 sa" }));
  const ph = D.phoneViewer(d, v("photo", P.ayse, { n: 2, time: "3 sa" }));
  const deskLight = D.deskViewer(d, "light", v("music", P.zeynep, { n: 2, cur: 1, time: "4 sa" }));
  const mk = (kind, who, t) => (z) => K.phone(D.phoneViewerInner(d, v(kind, who, { time: t })), { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: z, cls: `pvw pvw-${d}` });
  const minis = [
    [mk("text", P.ayse, "1 sa"), "<b>Yazı</b>: renkli zeminde kalın yazı."],
    [mk("streak", P.mert, "2 sa"), "<b>Seri kartı</b>: 4.5.7 seri kartı, uygulama içi (QR yok); dokununca DM açılır."],
    [mk("badge", P.can, "6 sa"), "<b>Rozet kartı</b>: rozet, basamak, sıra no; dokununca rozet sayfası."],
    [mk("game", P.elif, "45 dk"), "<b>Şu an · oyun</b>: etkinlikten; logo yok, genel kumanda ikonu."],
  ];
  const r1 = fig(deskDark, "<b>Video</b> (masaüstü, koyu): sessiz başlar, sağ üstte süre; ses düğmesi kontrollerde.") + fig(ph, "<b>Fotoğraf</b>: üstüne yazı etiketi eklenmiş.");
  const r2 = row2(deskLight, "<b>Şu an · şarkı</b> (masaüstü, açık): etkinlik verisinden şarkı adı, sanatçı, ilerleme. Kapak yerine genel nota ikonu; \"Ne dinliyorsun diye sor\" DM açar.", minis);
  return screen(`${d}-types`, "Ekran 3", "İçerik türleri", "Fotoğraf, video, yazı, seri kartı, rozet kartı, şu an (şarkı / oyun)", r1, r2);
}

// ------------------------------------------------------------------ screen 4: composer
function typeTabs(sel, cls = "") { return `<div class="ttabs ${cls}">${D.TYPES.map(([i, l, k]) => `<span class="${k === sel ? "on" : ""}">${ic(i, 16, k === sel ? "fill" : "regular")}${l}</span>`).join("")}</div>`; }
function composerA(theme, sel) {
  const { preview, opts } = D.composerDesk("a", theme, { sel, pw: 250, ph: 444 });
  const modal = `<div class="scrim"></div><div class="ov"><div class="cma glass-h"><div class="cma-h"><b>Hikâye oluştur</b><span class="cma-x">${ic("X", 18, "bold")}</span></div>${typeTabs(sel)}<div class="cma-b"><div class="cma-prev">${preview}</div><div class="cma-opts">${opts}</div></div><div class="cma-f">${D.audience()}<i></i><span class="btn gh">Vazgeç</span><span class="btn pri">${ic("PaperPlaneRight", 16, "fill")} Paylaş</span></div></div></div>`;
  return D.deskHome("a", theme, { overlay: modal });
}
function textEditorPhone(d, z, o = {}) {
  const tabs = d === "b" ? `<div class="bmodes"><span>FOTOĞRAF</span><span>VİDEO</span><span class="on">YAZI</span><span>SERİ</span><span>ROZET</span><span>ŞU AN</span></div>` : typeTabs("text", "ph");
  const bg = D.COLORS[o.color || 0];
  return K.phone(`<div class="ted" style="background:${bg}"><div class="ted-top"><span class="ted-b">${ic("X", 20, "bold")}</span><i></i><span class="ted-b">${ic("TextAa", 20)}</span><span class="ted-b">${ic("Palette", 20)}</span></div>
<div class="ted-txt">Bu akşam 21:00'de sesli sohbette buluşalım mı?<i class="caret"></i></div>
<div class="ted-dots">${D.COLORS.map((c, k) => `<i class="${k === (o.color || 0) ? "on" : ""}" style="background:${c}"></i>`).join("")}</div>
${tabs}<div class="ted-foot">${D.audience("ph")}<span class="btn pri">Paylaş</span></div></div>`, { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: z });
}
function sheetOverComposer(d, z, title, body, sub) {
  return K.phone(`<div class="ted" style="background:#0d1124"><div class="ted-top"><span class="ted-b">${ic("X", 20, "bold")}</span></div></div><div class="ph-dim"></div><div class="ph-sheet glass-h th-dark"><div class="grab"></div><h3>${title}</h3><div class="shsub">${sub}</div>${body}<div class="sh-foot">${D.audience("ph")}<span class="btn pri">Paylaş</span></div></div>`, { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: z });
}
function uploadingPhone(d, z) {
  if (d === "b") {
    return D.phoneSohbetler("b", { zoom: z, extra: `<div class="upl-toast glass-h">${avatar(P.me, 36, { draft: "b", state: "own", cls: "ring-loading" })}<div><b>Hikâyen paylaşılıyor</b><span>Video hazırlanıyor · %64</span></div></div>`, rows: D.phoneRows("b", { n: 4 }) });
  }
  if (d === "c") {
    return K.phone(`${K.phHeader("c", "Sohbetler", {})}<div class="trayc ph"><div class="trayc-row"><div class="tc upl" style="width:92px;height:140px"><div class="st tc-st">${K.thumb("lake")}</div><div class="tc-sh"></div><div class="upl-ring"><svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="3"/><circle cx="22" cy="22" r="19" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="${2 * Math.PI * 19 * 0.64} 200" transform="rotate(-90 22 22)" stroke-linecap="round"/></svg><b>%64</b></div><div class="tc-n"><b>Yükleniyor</b></div></div>${["ayse", "mert", "can"].map((k) => D.cardThumb(k, { w: 92, h: 140, av: 32 })).join("")}</div></div><div class="ph-list">${D.phoneRows("c", { n: 4 })}</div><div class="upl-note glass-h">${ic("CloudArrowUp", 18)}<div><b>Arka planda yükleniyor</b><span>Uygulamadan çıkabilirsin; bitince halkan dolar.</span></div></div>${K.tabBar(0)}`, { theme: "dark", zoom: z });
  }
  return K.phone(`<div class="pv-a">${`<div class="st vw-st" style="width:393px;height:852px">${K.story("lake")}</div>`}<div class="upl-a"><div class="upl-card glass-h"><svg width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="5"/><circle cx="32" cy="32" r="27" fill="none" stroke="#7C9BFF" stroke-width="5" stroke-dasharray="${2 * Math.PI * 27 * 0.64} 400" transform="rotate(-90 32 32)" stroke-linecap="round"/></svg><b>Paylaşılıyor · %64</b><span>Video sıkıştırılıyor. Uygulamayı kapatabilirsin, arka planda biter.</span><div class="upl-btns"><span class="btn gh">Vazgeç</span></div></div></div></div>`, { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: z });
}
function composerB(theme, sel) {
  const { preview, opts } = D.composerDesk("b", theme, { sel, pw: 338, ph: 600 });
  const tools = [["TextAa", "Yazı"], ["Palette", "Renk"], ["Fire", "Seri"], ["Medal", "Rozet"], ["MusicNotes", "Şu an"], ["DownloadSimple", "Kaydet"]];
  const ov = `<div class="cmb th-${theme}"><div class="cmb-top"><span class="cmb-x">${ic("X", 22, "bold")}</span><b>Yeni hikâye</b></div><div class="cmb-canvas">${preview}</div>
<div class="cmb-tools">${tools.map(([i, l], k) => `<div class="cmb-t ${(sel === "streak" && k === 2) || (sel === "photo" && k === 0) ? "on" : ""}"><span>${ic(i, 22, "fill")}</span><b>${l}</b></div>`).join("")}</div>
${sel === "streak" ? `<div class="cmb-panel glass-h"><div class="opt-h">Hangi seri</div>${D.streakPicker(true)}</div>` : `<div class="cmb-panel glass-h"><div class="opt-h">Yazı</div><div class="opt-field">Moda'da gün batımı<i class="caret"></i></div><div class="opt-h">Renk</div><div class="dots">${["#fff", "#141826", "#587AF5", "#ff5c8a", "#ffb443", "#30d158"].map((c, k) => `<i class="${k === 0 ? "on" : ""}" style="background:${c}"></i>`).join("")}</div></div>`}
<div class="cmb-modes"><span class="${sel === "photo" ? "on" : ""}">FOTOĞRAF / VİDEO</span><span>YAZI</span><span class="${sel === "streak" ? "on" : ""}">SERİ KARTI</span><span>ROZET KARTI</span><span>ŞU AN</span></div>
<div class="cmb-share">${D.audience()}<span class="btn pri big">Paylaş ${ic("CaretRight", 16, "bold")}</span></div></div>`;
  return D.deskHome("b", theme, { overlay: ov });
}
function cameraB(z) {
  return K.phone(`<div class="cam"><div class="cam-vf">${K.thumb("lake")}</div><div class="cam-top"><span>${ic("X", 26, "bold")}</span><span>${ic("Lightning", 24, "fill")}</span><span>${ic("Gear", 24)}</span></div>
<div class="cam-tools">${[["TextAa", "Yazı"], ["Fire", "Seri"], ["Medal", "Rozet"], ["MusicNotes", "Şu an"]].map(([i, l]) => `<div><span>${ic(i, 22, "fill")}</span><b>${l}</b></div>`).join("")}</div>
<div class="cam-aud">${ic("Users", 14, "fill")} Sadece arkadaşlar · 24 sa</div>
<div class="cam-bot"><div class="cam-gal">${K.thumb("photo")}</div><div class="cam-shut"><i></i></div><div class="cam-flip">${ic("ArrowsClockwise", 24, "bold")}</div></div>
<div class="bmodes cam-m"><span class="on">FOTOĞRAF</span><span>VİDEO</span><span>YAZI</span><span>SERİ</span><span>ROZET</span></div></div>`, { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: Z1 });
}
function composerC(theme, step) {
  const steps = `<div class="cst"><span class="${step === 1 ? "on" : "done"}"><i>${step > 1 ? ic("Check", 12, "bold") : "1"}</i>Tür</span><em></em><span class="${step === 2 ? "on" : ""}"><i>2</i>Düzenle</span><em></em><span><i>3</i>Paylaş</span></div>`;
  let body;
  if (step === 1) {
    const cards = [["photo", "Fotoğraf / Video", "Galeriden ya da kameradan", "Image"], ["text", "Yazı", "Renkli zeminde kısa yazı", "TextAa"], ["streak", "Seri kartı", "Mert ile 30 gün", "Fire"], ["badge", "Rozet kartı", "İlk 100 · Efsanevi", "Medal"], ["music", "Şu an", "Kuzey Işıkları çalıyor", "MusicNotes"]];
    body = `<div class="ctypes">${cards.map(([k, t, s, i], n) => `<div class="ctype ${n === 2 ? "on" : ""}"><div class="st ctype-st">${k === "photo" ? K.thumb("photo") : K.story(k)}</div><div class="ctype-i">${ic(i, 18, "fill")}</div><b>${t}</b><span>${s}</span></div>`).join("")}</div>`;
  } else {
    const { preview } = D.composerDesk("c", theme, { sel: "badge", pw: 300, ph: 533 });
    body = `<div class="cedit"><div class="cedit-l"><div class="opt-h">Hangi rozet</div>${D.badgePicker()}<div class="opt-h">Kartta göster</div><div class="cr2"><span>Sıra numarası (#0042)</span><span class="sw on"></span></div><div class="cr2"><span>Kazanma tarihi</span><span class="sw on"></span></div></div><div class="cedit-p">${preview}</div></div>`;
  }
  const main = `<div class="cpage"><div class="cpage-h"><span class="pch-back2">${ic("ArrowLeft", 18, "bold")}</span><b>Hikâye oluştur</b>${steps}<i></i></div>${body}<div class="cpage-f">${D.audience()}<i></i><span class="btn gh">Vazgeç</span><span class="btn pri">${step === 1 ? "Devam" : `${ic("PaperPlaneRight", 16, "fill")} Paylaş`}</span></div></div>`;
  return K.deskWindow(theme, { column: D.homeDesk("c", theme, { storiesAct: 1, act: false }).column, main });
}
function typeSheetC(z) {
  const cards = [["photo", "Fotoğraf / Video", "Image"], ["text", "Yazı", "TextAa"], ["streak", "Seri kartı", "Fire"], ["badge", "Rozet kartı", "Medal"], ["music", "Şu an", "MusicNotes"]];
  return K.phone(`${K.phHeader("c", "Sohbetler", {})}${D.trayC({ phone: 1 })}<div class="ph-list">${D.phoneRows("c", { n: 3 })}</div><div class="ph-dim"></div><div class="ph-sheet glass-h"><div class="grab"></div><h3>Hikâye oluştur</h3><div class="shsub">${ic("Users", 13, "fill")} Sadece arkadaşların görür · 24 saat</div><div class="ctypes ph">${cards.map(([k, t, i], n) => `<div class="ctype ${n === 0 ? "wide" : ""}"><div class="st ctype-st">${k === "photo" ? K.thumb("photo") : K.story(k)}</div><div class="ctype-i">${ic(i, 16, "fill")}</div><b>${t}</b></div>`).join("")}</div></div>`, { theme: "dark", zoom: z });
}
function s4(d) {
  let r1, r2;
  if (d === "a") {
    r1 = fig(composerA("dark", "photo"), "<b>Masaüstü, koyu.</b> Cam pencere: üstte tür sekmeleri, solda canlı önizleme (yazı etiketi seçili, sürüklenebilir), sağda seçenekler. Altta her zaman \"Sadece arkadaşların görür · 24 saat\" ve Paylaş.") + fig(textEditorPhone("a", Z1), "<b>iPhone, Yazı hikâyesi.</b> Renk noktaları, yazı tipi, türler altta cam sekmeler.");
    r2 = row2(composerA("light", "streak"), "<b>Masaüstü, açık · Seri kartı.</b> Hangi seri: sadece aktif seriler, alevin basamağıyla.", [
      [(z) => sheetOverComposer("a", z, "Rozet kartı", D.badgePicker(), "Paylaşmak istediğin rozeti seç"), "Rozet kartı seçimi."],
      [(z) => sheetOverComposer("a", z, "Şu an", D.nowPicker(), "Etkinliğinden bir kart"), "Şu an: şarkı ya da oyun."],
      [(z) => uploadingPhone("a", z), "Yükleme / işleme durumu."],
    ]);
  } else if (d === "b") {
    r1 = fig(composerB("dark", "photo"), "<b>Masaüstü, koyu.</b> Tam pencere düzenleyici: ortada büyük tuval, sağda dikey araç çubuğu ve seçili aracın paneli, altta mod şeridi (Instagram gibi), sağ altta kitle + Paylaş.") + fig(cameraB(), "<b>iPhone, kamera.</b> Açılış kamera; sağda Yazı / Seri / Rozet / Şu an, altta mod şeridi ve galeri.");
    r2 = row2(composerB("light", "streak"), "<b>Masaüstü, açık · Seri kartı.</b> Tuval seri kartına döner, panelde seri seçimi.", [
      [(z) => textEditorPhone("b", z, { color: 1 }), "Yazı hikâyesi; altta mod şeridi."],
      [(z) => sheetOverComposer("b", z, "Rozet kartı", D.badgePicker(), "Paylaşmak istediğin rozeti seç"), "Rozet seçimi alt sayfada."],
      [(z) => uploadingPhone("b", z), "Paylaşılıyor: kendi balonunda dönen halka."],
    ]);
  } else {
    r1 = fig(composerC("dark", 1), "<b>Masaüstü, koyu · 1. adım.</b> Hikâyeler sayfasında üç adım: Tür, Düzenle, Paylaş. Türler canlı önizlemeli büyük kartlar (seri ve rozet kartı gerçek verinle).") + fig(typeSheetC(Z1), "<b>iPhone.</b> Raftaki \"Hikâye ekle\" kartı tür sayfasını açar.");
    r2 = row2(composerC("light", 2), "<b>Masaüstü, açık · 2. adım, Rozet kartı.</b> Solda seçim ve kartta gösterilecekler, sağda önizleme.", [
      [(z) => textEditorPhone("c", z, { color: 2 }), "Yazı hikâyesi."],
      [(z) => sheetOverComposer("c", z, "Seri kartı", D.streakPicker(), "Hangi seriyi paylaşacaksın?"), "Seri kartı seçimi."],
      [(z) => uploadingPhone("c", z), "Rafta yükleme kartı; arka planda biter."],
    ]);
  }
  return screen(`${d}-composer`, "Ekran 4", "Hikâye oluşturma", "Tür seçimi, düzenleme, kitle satırı, Paylaş, yükleme", r1, r2);
}

// ------------------------------------------------------------------ screen 5: viewers list + empty
const VIEWERS = [[P.ayse, "12 dk önce", "Heart"], [P.mert, "40 dk önce"], [P.can, "1 sa önce", "Fire"], [P.zeynep, "2 sa önce"], [P.elif, "2 sa önce", "HandsClapping"], [P.selin, "3 sa önce"], [P.emre, "3 sa önce"]];
const reColor = { Heart: "#FF4D6A", Fire: "#FF8A2A", HandsClapping: "#FFC94D" };
function viewerList(n = 7) {
  return `<div class="vlist">${VIEWERS.slice(0, n).map(([p, t, r]) => `<div class="vr">${avatar(p, 40, {})}<div class="vt"><b>${p.full}</b><span>${t}</span></div>${r ? `<span class="vre" style="color:${reColor[r]}">${ic(r, 18, "fill")}</span>` : ""}<span class="vmsg">${ic("ChatCircle", 17)}</span></div>`).join("")}</div>`;
}
const vHead = () => `<div class="vh"><b>Görenler</b><span class="vh-n">14</span><i></i><div class="seg sm"><span class="on">${ic("Eye", 13, "fill")} 14</span><span>${ic("Heart", 13, "fill")} 3</span><span>${ic("ChatCircle", 13, "fill")} 2</span></div></div>`;
const vFoot = () => `<div class="vfoot">${ic("Lock", 12, "fill")} Listeyi yalnızca sen görürsün. Hikâyeyi yalnızca arkadaşların görebilir.</div>`;
function viewersPhone(d, z) {
  const o = { kind: "lake", who: P.me, n: 2, cur: 0, p: 0.6, own: 1, paused: 1, time: "3 sa" };
  return K.phone(D.phoneViewerInner(d, o) + `<div class="ph-dim"></div><div class="ph-sheet glass-h th-dark vsheet"><div class="grab"></div>${vHead()}${viewerList(6)}${vFoot()}</div>`, { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: z, cls: `pvw pvw-${d}` });
}
function endCard(d, z) {
  return K.phone(`<div class="endc"><div class="endc-ic">${ic("Check", 34, "bold")}</div><b>Hepsini gördün</b><span>Yeni bir hikâye gelince halkası yeniden mavi olur.</span><div class="endc-row">${["ayse", "mert", "can"].map((k) => avatar(SETS[k].p, 52, { draft: d, state: "seen", segs: segsSeen(SETS[k].items.length) })).join("")}</div><span class="btn pri">${ic("Plus", 16, "bold")} Hikâye ekle</span><span class="btn gh">Sohbetlere dön</span></div>`, { theme: "dark", zoom: z });
}
function emptyPhone(d, z) {
  if (d === "b") return D.phoneSohbetler("b", { zoom: z, empty: 1, rows: plainRows("b", 5) });
  if (d === "c") return D.phoneSohbetler("c", { zoom: z, empty: 1, rows: plainRows("c", 4) });
  return K.phone(`${K.phHeader("a", "Sohbetler", {})}<div class="ea-card glass-h">${avatar(P.me, 46, { draft: "a", state: "add" })}<div><b>Arkadaşlarından şu an hikâye yok</b><span>Biri paylaşınca adının çevresinde mavi bir halka görürsün.</span></div></div><div class="ph-list">${plainRows("a", 5)}</div>${K.tabBar(0)}`, { theme: "dark", zoom: z });
}
function plainRows(d, n) {
  const ps = [[P.burak, "Tamamdır, haber ver", "Dün", "off"], [P.selin, "Fotoğrafları attım", "Pzt", "on"], [P.emre, "Görüşürüz", "Paz", "off"], [P.zeynep, "Yarın görüşürüz", "17:02", "idle"], [P.mert, "Akşam görüşürüz", "16:20", "on"]];
  return ps.slice(0, n).map(([p, pr, t, s]) => K.phRow(d, p, { prev: pr, time: t, status: s })).join("");
}
function replySent(d, z) {
  const o = { kind: "text", who: P.ayse, n: 2, cur: 1, p: 0.7, time: "1 sa" };
  return K.phone(D.phoneViewerInner(d, o) + `<div class="sent glass-h">${ic("PaperPlaneRight", 16, "fill")}<div><b>Ayşe'ye gönderildi</b><span>Sohbette hikâyeden alıntıyla görünür.</span></div></div>`, { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: z, cls: `pvw pvw-${d}` });
}
function s5(d) {
  const own = { kind: "lake", who: P.me, n: 2, cur: 0, p: 0.6, own: 1, paused: 1, time: "3 sa" };
  let deskDark, deskLight, capD, capL;
  if (d === "a") {
    const side = `<div class="vside glass-h">${vHead()}${viewerList(7)}${vFoot()}</div>`;
    deskDark = D.deskViewer("a", "dark", { ...own, side }).replace('class="ov"', 'class="ov has-side"');
    capD = "<b>Masaüstü, koyu.</b> Kendi hikâyende Görenler'e basınca kart sola kayar, sağda cam panel: kim, ne zaman, tepki bıraktıysa ikonu, yanında DM'e git. Sekmeler: Görenler / Tepkiler / Yanıtlar.";
    const pop = `<div class="ea-pop glass-h"><div class="ea-pop-h">${ic("Circle", 18, "bold")}<b>Hikâyeler</b></div><p>Arkadaşlarından şu an hikâye yok. Biri paylaşınca adının çevresinde mavi bir halka görürsün.</p><div class="ea-pop-b"><span class="btn pri">${ic("Plus", 15, "bold")} Hikâye oluştur</span><span class="btn gh">Ayarlar</span></div><i class="ea-tail"></i></div>`;
    deskLight = K.deskWindow("light", { column: K.homeColumn("a", plainDeskRows("a"), { own: "add" }), main: K.dmChat("a", P.mert, { ring: "none", peerSub: "Çevrimiçi" }), overlay: `<div class="ov-local">${pop}</div>` });
    capL = "<b>Masaüstü, açık · boş durum.</b> Kimsenin hikâyesi yokken halka yok; kendi avatarındaki + bu küçük kartı açar.";
  } else if (d === "b") {
    deskDark = D.deskViewer("b", "dark", { ...own, side: `<div class="vbsheet glass-h th-dark">${`<div class="grab"></div>`}${vHead()}${viewerList(5)}${vFoot()}</div>` });
    capD = "<b>Masaüstü, koyu.</b> Görenler, hikâyenin altından yukarı açılan sayfa; hikâye küçülüp yukarı kayar (Instagram gibi). Liste kaydırılır, bir kişiye tıklayınca DM açılır.";
    deskLight = D.deskHome("b", "light", { empty: 1, rowsHtml: plainDeskRows("b", 6), main: K.dmChat("b", P.mert, { ring: "none", peerSub: "Çevrimiçi" }) });
    capL = "<b>Masaüstü, açık · boş durum.</b> Şeritte yalnızca Hikâyen + balonu ve kısa açıklama kalır.";
  } else {
    deskDark = D.deskViewer("c", "dark", { ...own });
    capD = "<b>Masaüstü, koyu.</b> Kendi hikâyen seçiliyken sağ sütun Görenler listesine döner; Kaydet ve Sil burada.";
    const empty = `<div class="cpage"><div class="cpage-h"><b>Hikâyeler</b><span class="pill">${ic("Lock", 12, "fill")} Sadece arkadaşlar</span><i></i><span class="btn pri sm">${ic("Plus", 15, "bold")} Hikâye ekle</span></div><div class="cempty"><div class="cempty-ill"><div class="ce1"></div><div class="ce2"></div><div class="ce3">${ic("Plus", 26, "bold")}</div></div><b>Bugün kimse paylaşmadı</b><span>Arkadaşların bir fotoğraf, yazı ya da seri kartı paylaşınca burada kart kart görünür. Hikâyeler 24 saat kalır.</span><div class="cempty-b"><span class="btn pri">${ic("Plus", 15, "bold")} İlk sen paylaş</span><span class="btn gh">${ic("Fire", 15, "fill")} Seri kartı paylaş</span></div></div></div>`;
    deskLight = K.deskWindow("light", { column: D.homeDesk("c", "light", { storiesAct: 1, act: false }).column, main: empty });
    capL = "<b>Masaüstü, açık · boş durum.</b> Hikâyeler sayfasında kimse yokken: kısa açıklama ve iki kolay başlangıç.";
  }
  const r1 = fig(deskDark, capD) + fig(viewersPhone(d, Z1), "<b>iPhone.</b> Kendi hikâyende yukarı kaydır ya da Görenler'e dokun: alt sayfa, hikâye durur.");
  const r2 = row2(deskLight, capL, [
    [(z) => emptyPhone(d, z), "Boş durum, telefonda."],
    [(z) => endCard(d, z), "Son hikâyeden sonra: Hepsini gördün."],
    [(z) => replySent(d, z), "Yanıt gönderildi bildirimi."],
  ]);
  return screen(`${d}-viewers`, "Ekran 5", "Görenler ve boş durum", "Görenler listesi, tepkiler, boş durum, liste sonu", r1, r2);
}
function plainDeskRows(d, n = 7) {
  const ps = [[P.mert, "Akşam görüşürüz", "16:20", "on", 1], [P.zeynep, "Yarın görüşürüz", "17:02", "idle"], [P.can, "Tamam", "16:40", "on"], [P.elif, "Oyuna giriyorum", "Dün", "dnd"], [P.burak, "Tamamdır, haber ver", "Dün", "off"], [P.selin, "Fotoğrafları attım", "Pzt", "on"], [P.emre, "Görüşürüz", "Paz", "off"]];
  return ps.slice(0, n).map(([p, pr, t, s, a]) => K.dmRow(d, p, { prev: pr, time: t, status: s, act: a })).join("");
}

// ------------------------------------------------------------------ screen 6: settings + mute
function s6(d) {
  const deskLight = D.deskHome(d, "light", { act: false, menuAyse: 1, overlay: `<div class="ov-local">${D.dmContextMenu("light")}${D.mutedToast()}</div>`, main: K.dmChat(d, P.mert, { ring: "new", peerSub: "Çevrimiçi" }) });
  const r1 = fig(D.settingsDesk(d, "dark"), "<b>Ayarlar › Gizlilik › Hikâyeler</b> (masaüstü, koyu). Kitle sabit: Sadece arkadaşlar (Önerilen); değiştirilemez, kilit ikonu. Sağda Gizlilik v4'teki gibi \"Başkaları ne görüyor\": arkadaş görür, sunucu üyesi ve diğerleri göremez.") + fig(D.settingsPhone(d, Z1), "<b>iPhone.</b> Aynı ayarlar gruplu listede; bildirimler ayrı grupta.");
  const r2 = row2(deskLight, "<b>Masaüstü, açık.</b> DM satırına sağ tık: \"Hikâyelerini sessize al\". Kişiye bildirim gitmez; halkası gri kalır, hikâyeleri en sona düşer. Alttaki bildirimde Geri al.", [
    [(z) => D.phoneViewerMenu(d, z, false), "Görüntüleyicide ••• : sessize al, bildir."],
    [(z) => D.phoneViewerMenu(d, z, true), "Kendi hikâyende ••• : kaydet, ayarlar, sil."],
    [(z) => D.phoneLongPress(d, z), "Sohbetler'de uzun basma menüsü."],
  ]);
  return screen(`${d}-settings`, "Ekran 6", "Sessize alma ve gizlilik", "Hikâyelerini sessize al, Ayarlar › Gizlilik, bildirimler", r1, r2);
}

// ------------------------------------------------------------------ drafts meta
const META = {
  a: { name: "Cam halka", color: "linear-gradient(135deg,#7C9BFF,#8B5CFF)", sw: ["#587AF5", "#7C9BFF", "#8B5CFF", "#1d1f2c", "#A3B6FF"],
    sum: "<b>Fikir:</b> bugünkü Descall cam görünümüne en yakın. Hikâyeler yeni bir yer açmaz; avatarın etrafındaki ince halka tek giriş noktası. Görüntüleyici uygulamanın üstünde ortalanmış bir cam kart, arkada uygulama bulanık. Oluşturma, cam bir pencerede sekmelerle. <b>Renkler:</b> logo mavisi #587AF5 ile mor #8B5CFF arası halka, görülen gri. <b>Hareket:</b> yeni hikâye gelince halka bir kez çizilerek dolar; açarken avatar karta büyür (yaylı, 0.35 sn), kapanınca geri küçülür; yüklenirken halka kesikli döner." },
  b: { name: "Tam ekran", color: "linear-gradient(135deg,#2FC1FF,#9B5CFF 60%,#FF4FA3)", sw: ["#2FC1FF", "#587AF5", "#9B5CFF", "#FF4FA3", "#08090d"],
    sum: "<b>Fikir:</b> Instagram'a en yakın, cesur. DM listesinin üstünde bir Hikâyeler şeridi, kalın ve hafif parlayan halka. Görüntüleyici tüm pencereyi kaplar; arka plan hikâyenin kendi renginden yapılmış dev bir bulanıklık. Oluşturma kamera ile açılır, tam ekran düzenleyici ve mod şeridi. <b>Renkler:</b> buz mavisi, logo mavisi, mor ve pembe geçişli halka, siyah sahne. <b>Hareket:</b> şeritteki balon basınca hafif içe çöker, hikâye balondan büyüyerek açılır; kişiler arası geçiş küp dönüşü yerine yatay kaydırma (daha sakin)." },
  c: { name: "Hikâye rafı", color: "linear-gradient(135deg,#6E8BFF,#7C5CFF)", sw: ["#587AF5", "#7C5CFF", "#6E8BFF", "#12131c", "#ffbe73"],
    sum: "<b>Fikir:</b> hikâyeler kendi yerinde dursun. Parçalı halka (her hikâye bir yay) kaç hikâye kaldığını gösterir. Telefonda Sohbetler'in üstünde küçük önizleme kartlarından bir raf; masaüstünde sol sütunda bir Hikâyeler satırı ve ana alanda bir sayfa: solda kişiler, ortada kart, sağda yazar, yanıt ve tepkiler. Görüntüleyici örtü değil, sohbetler hep bir tık uzakta. <b>Renkler:</b> mavi-mor yaylar, görülenler gri, sakin koyu zemin. <b>Hareket:</b> izlenen hikâyenin yayı görüldü olunca griye döner; raftaki kart açılınca sayfadaki karta akar (paylaşılan öğe geçişi)." },
};
const PROS = {
  a: ["Uygulamanın diline bire bir uyar, yeni bir alan ya da sekme açmaz.", "Halka zaten görülen her yerde (DM, kart, üye listesi) tek kuralla çalışır.", "Masaüstünde bağlamı kaybettirmez: arkada sohbet görünür."],
  b: ["En tanıdık model; kullanıcı ne yapacağını hemen bilir.", "Şerit hikâyeleri öne çıkarır, paylaşımı ve izlenmeyi en çok artırır.", "Tam ekran, foto ve videoya en çok yer verir."],
  c: ["Kaç hikâye kaldığı halkadan okunur; raf kartları ne paylaşıldığını önceden gösterir.", "Masaüstünde hikâye ile sohbet yan yana; örtü yok, Esc'e gerek yok.", "Yanıt ve tepkiler için geniş, sakin bir sütun."],
};
const CONS = {
  a: ["Şerit olmadığı için hikâyeler daha az fark edilir, keşif halkaya bağlı.", "İnce halka küçük avatarlarda (24 px) zor seçilir."],
  b: ["Şerit DM listesinden 1 satır (masaüstü) ve telefonda 100 pt yer alır.", "Daha gürültülü; Descall'ın sakin cam dilinden uzaklaşır, parlak halka uzun listede yorabilir."],
  c: ["Yeni bir sayfa ve raf = daha çok tasarım ve kod; telefonda Sohbetler biraz aşağı iner.", "Parçalı halka 6+ hikâyede incelir; küçük boyda tek halkaya düşmeli."],
};
function draft(d) {
  const m = META[d];
  const head = `<div class="dh"><div class="letter" style="background:${m.color}">${d.toUpperCase()}</div><div><h2>Taslak ${d.toUpperCase()} · ${m.name}</h2><div class="sum">${m.sum}</div>
<div class="pc"><div><b>Artıları</b><ul>${PROS[d].map((x) => `<li>${x}</li>`).join("")}</ul></div><div><b>Eksileri</b><ul>${CONS[d].map((x) => `<li>${x}</li>`).join("")}</ul></div></div>
<div class="swatches">${m.sw.map((c) => `<i style="background:${c}"></i>`).join("")}<span>Halka ve vurgu renkleri</span></div></div></div>`;
  return `<section class="draft d${d}" id="draft-${d}">${head}${s1(d)}${s2(d)}${s3(d)}${s4(d)}${s5(d)}${s6(d)}</section>`;
}

// ------------------------------------------------------------------ page
const only = Q("draft");
function Q(k) { return new URLSearchParams(location.search).get(k); }
const intro = `<div class="intro"><h1>Uygulama içi hikâyeler · 3 taslak</h1>
<p>Tarih: 15 Aralık 2026. Yalnızca taslak; uygulama koduna dokunulmadı. Sahibin sabit kararları her taslakta aynı: hikâyeleri <b>sadece kabul edilmiş arkadaşlar</b> görür, 24 saat sonra silinir; türler fotoğraf / video, yazı, seri kartı, rozet kartı ve "şu an" (şarkı / oyun) kartı; hikâyesi olan kişinin avatarının çevresinde Instagram gibi halka (görülmemiş = marka geçişi, görülmüş = ince gri, kendi hikâyen yokken küçük +). Halkaya dokunmak hikâyeyi açar; sağ tık / uzun basma eski profil işlemlerini açar.</p>
<p>Her taslakta 6 ekran: (1) halkalar yerinde, (2) görüntüleyici, (3) içerik türleri, (4) oluşturma, (5) görenler ve boş durum, (6) sessize alma ve gizlilik. Her ekran masaüstü koyu, masaüstü açık ve iPhone koyu (393 x 852) içerir. iPhone görüntüleyicileri (Ekran 2) canlıdır: sola / sağa tıkla, basılı tut.</p>
<div class="nav"><a href="#draft-a">A · Cam halka</a><a href="#draft-b">B · Tam ekran</a><a href="#draft-c">C · Hikâye rafı</a></div></div>`;
document.getElementById("root").innerHTML = `<div class="page">${only ? "" : intro}${["a", "b", "c"].filter((d) => !only || d === only).map(draft).join("")}</div>`;

// ------------------------------------------------------------------ live viewers
if (!D.STATIC) {
  document.querySelectorAll(".live").forEach((el) => {
    const d = el.dataset.draft;
    let idx = 0, t0 = performance.now(), paused = false, pausedAt = 0;
    const dur = (k) => (k === "video" ? 7000 : 5000);
    const render = (p) => {
      const [key, i] = SEQ[idx];
      const s = SETS[key];
      const it = s.items[i];
      const scr = el.querySelector(".ph-scr");
      const html = D.phoneViewerInner(d, { kind: it.k, who: s.p, n: s.items.length, cur: i, p, time: it.t, paused, muted: true });
      scr.querySelectorAll(":scope > :not(.ph-status):not(.ph-island):not(.ph-home)").forEach((n) => n.remove());
      scr.insertAdjacentHTML("afterbegin", html);
    };
    const step = (dir) => { idx = (idx + dir + SEQ.length) % SEQ.length; t0 = performance.now(); render(0); };
    const tick = (now) => {
      if (!paused) {
        const [key, i] = SEQ[idx];
        const p = (now - t0) / dur(SETS[key].items[i].k);
        if (p >= 1) step(1);
        else { const b = el.querySelectorAll(".vw-prog i")[i]; if (b) b.firstElementChild.style.width = p * 100 + "%"; }
      }
      requestAnimationFrame(tick);
    };
    el.addEventListener("pointerdown", () => { paused = true; pausedAt = performance.now(); });
    el.addEventListener("pointerup", (e) => {
      const held = performance.now() - pausedAt;
      paused = false; t0 += held;
      if (held < 220) { const r = el.getBoundingClientRect(); step(e.clientX - r.left < r.width / 3 ? -1 : 1); }
    });
    el.addEventListener("pointerleave", () => { if (paused) { paused = false; t0 += performance.now() - pausedAt; } });
    render(0);
    requestAnimationFrame(tick);
  });
}
})();
