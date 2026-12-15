/* Story editor drafts: A (sağ ray), B (alt dok), C (bağlamsal). Each screen returns
   { dd: desktop dark, dl: desktop light, p1: iPhone dark, p2: iPhone dark (second state), cd, cl, c1, c2: captions }. */
(function () {
"use strict";
const { P, ic, avatar } = K;
const D = window.DRAFTS;
const L = E.L;
const mi = (i, t, o = {}) => `<div class="mi ${o.hl ? "hl" : ""} ${o.red ? "red" : ""}">${ic(i, 18, o.w || "regular")}${t}${o.small ? `<small>${o.small}</small>` : ""}</div>`;
const chk = (i, t, s, right = "") => `<div class="chk"><span class="ci">${ic(i, 16)}</span><div><b>${t}</b><span>${s}</span></div>${right}</div>`;
const lockIc = () => `<span style="color:var(--t3)">${ic("LockSimple", 16)}</span>`;
const abs = (x, y, html, extra = "") => `<div style="position:absolute;left:${x}px;top:${y}px;${extra}">${html}</div>`;
const SHARE_ROWS = (o = {}) => chk("Users", "Sadece arkadaşların görür", "Sunucu üyeleri ve diğerleri göremez", lockIc())
  + chk("Clock", "24 saat sonra silinir", "Görenleri bu süre boyunca izleyebilirsin")
  + chk("At", "Ayşe'ye bildirim gider", "Bahset çıkartmasıyla andın")
  + (o.short ? "" : chk("ChatCircle", "Yanıtlar ve tepkiler", "DM'ine hikâyeden alıntıyla düşer", `<span class="sw on"></span>`)
  + chk("DownloadSimple", "Cihazına da kaydet", "Paylaşırken bir kopyasını indirir", `<span class="sw"></span>`));
const GAL = [["photo", ""], ["video", "0:12"], ["lake", ""], ["photo", "", "hue-rotate(150deg) saturate(1.2)"], ["video", "0:34", "hue-rotate(80deg)"], ["lake", "", "sepia(.5) hue-rotate(-20deg)"], ["photo", "", "grayscale(.6) contrast(1.1)"], ["lake", "0:08", "hue-rotate(200deg)"], ["video", "", "saturate(1.6)"]];
const gal = (n, o = {}) => `<div class="gal">${GAL.slice(0, n).map(([k, d, f], i) => {
  const s = (o.sel || []).indexOf(i);
  return `<div class="${s >= 0 ? "gsel" : ""}" style="${o.sq ? "aspect-ratio:1/1" : ""}"><div class="gi" style="filter:${f || "none"}">${K.thumb(k)}</div>${d ? `<small>${d}</small>` : ""}${o.multi ? `<span class="nb">${s >= 0 ? s + 1 : ""}</span>` : ""}</div>`;
}).join("")}</div>`;
const shutter = (y) => `<div style="position:absolute;left:28px;top:${y + 16}px;width:44px;height:44px;border-radius:12px;overflow:hidden;border:2px solid #fff"><div class="gi">${K.thumb("photo")}</div></div>
<div style="position:absolute;left:50%;top:${y}px;width:78px;height:78px;margin-left:-39px;border-radius:50%;border:5px solid #fff;padding:5px"><div style="width:100%;height:100%;border-radius:50%;background:#fff"></div></div>
<span class="ovb" style="position:absolute;right:28px;top:${y + 16}px">${ic("CameraRotate", 22)}</span>`;
const wheel = `<span class="ovb sm" style="background:conic-gradient(#FF4FA3,#FFB443,#30D158,#2FC1FF,#9B5CFF,#FF4FA3);border:2px solid #fff"></span>`;
const ZD = 0.85;

// ================================================================== A · Sağ ray
const RA = [["TextAa", "Yazı", "text"], ["Sticker", "Çıkartma", "stk"], ["Scribble", "Çizim", "draw"], ["MagicWand", "Filtre", "filter"], ["Crop", "Kırp", "crop"], ["Eye", "Önizle", "preview"], ["DownloadSimple", "Kaydet", "save"]];
const RA_PH = [["TextAa", "Yazı", "text"], ["Sticker", "Çıkartma", "stk"], ["Scribble", "Çizim", "draw"], ["MagicWand", "Filtre", "filter"], ["Crop", "Kırp", "crop"], ["DotsThree", "Daha", "more"]];
const RA_CAM = [["TextAa", "Yazı", "text"], ["SquaresFour", "Kart", "card"], ["Timer", "Zamanlayıcı", "timer"], ["Lightning", "Flaş", "flash"]];
const railA = (act, x, y, o = {}) => `<div class="ra ${o.ov ? "ov" : ""}" style="left:${x}px;top:${y}px">${(o.list || RA).map(([i, l, k]) => `<div class="t ${(o.off || []).includes(k) ? "off" : ""}"><span class="rb ${k === act ? "on" : ""}">${ic(i, 20, k === act ? "fill" : "regular")}</span>${l}</div>`).join("")}</div>`;
const CVA = { x: 390, y: 18, w: 340, h: 604 };
const modesA = (on = 0, ph) => `<div class="modes" style="position:absolute;${ph ? "left:0;right:0;top:792px" : "left:390px;width:340px;top:640px"}">${(ph ? ["FOTOĞRAF", "VİDEO", "YAZI", "KART"] : ["FOTOĞRAF / VİDEO", "YAZI", "KART"]).map((m, k) => `<span class="${k === on ? "on" : ""}">${m}</span>`).join("")}</div>`;
function deskA(theme, o) {
  const cv = E.cv({ ...CVA, ...(o.cv || {}) });
  return E.win(theme, `${E.title()}${E.undo(196, 17)}${o.pre || ""}${cv}${o.rail === false ? "" : railA(o.rail, 746, 18, { off: o.off })}${o.modes === false ? "" : modesA(o.mode || 0)}${o.panel ? `<div class="pn" style="left:850px;top:${o.pt || 20}px;width:330px">${o.panel}</div>` : ""}${o.foot === false ? "" : E.share(o.shareO)}${o.extra || ""}`);
}
function phA(o) {
  const cv = E.cv({ x: 0, y: 0, w: 393, h: 760, rad: "0 0 26px 26px", ...(o.cv || {}) });
  const top = o.top != null ? o.top : `<div class="ovt" style="left:14px;top:56px"><span class="ovb">${ic("X", 22, "bold")}</span><span class="ovb sm">${ic("ArrowUUpLeft", 18, "bold")}</span></div>`;
  const rail = o.rail === false ? "" : railA(o.rail, 333, 120, { ov: 1, list: o.list || RA_PH });
  const bot = o.bot != null ? o.bot : `<div class="pbot" style="top:690px;bottom:auto;height:56px;padding:0 14px">${D.audience("ph")}<i style="flex:1"></i><span class="pill-w">Paylaş</span></div>`;
  return E.phone(`${cv}${o.over || ""}${top}${rail}${bot}${o.modes === false ? "" : modesA(o.mode || 0, 1)}${o.extra || ""}`, 0.8);
}
const textPanelA = (t) => `<div class="pn-h">Yazı <span>Katman ${t.idx} / 4</span></div>
<div class="oh">Metin <span>${t.text.length}/120</span></div><div class="fld">${t.text}<i class="caret"></i></div>
<div class="oh">Yazı tipi</div>${E.fonts(t.font)}
<div class="oh">Renk</div>${E.pal(t.color)}
<div class="oh">Arka plan</div>${E.bgSeg(t.bg)}
<div class="oh">Hiza ve katman</div><div style="display:flex;gap:8px;align-items:center">${E.alignSeg(1)}<i style="flex:1"></i><span class="rb sm">${ic("Copy", 17)}</span><span class="rb sm">${ic("ArrowLineUp", 17)}</span><span class="rb sm">${ic("Trash", 17)}</span></div>`;
const quickA = `<div class="pn-h">Hızlı başla</div><div style="display:grid;gap:4px;margin-top:6px">${[
  ["TextAa", "Yazı hikâyesi", "Renkli zeminde yazı", D.COLORS[0]],
  ["Fire", "Seri kartı", "Mert ile 30 gün", "linear-gradient(135deg,#d94a2b,#a3163a)"],
  ["Medal", "Rozet kartı", "İlk 100 · Efsanevi", "linear-gradient(135deg,#c98a1b,#7a4f0c)"],
  ["MusicNotes", "Şu an", "Kuzey Işıkları çalıyor", "linear-gradient(135deg,#6a33c4,#c0397f)"],
  ["Microphone", "Sesli sohbet daveti", "Oyun gecesi · 21:00", "linear-gradient(135deg,#25a85a,#1a6e44)"],
].map(([i, t, s, g]) => `<div class="chk" style="border:0;padding:4px 0"><span class="ci" style="background:${g};color:#fff;width:40px;height:40px;border-radius:12px">${ic(i, 20, "fill")}</span><div><b>${t}</b><span>${s}</span></div>${ic("CaretRight", 16)}</div>`).join("")}</div><div class="note">${ic("Info", 14)} Yazı, çıkartma ve çizim her türün üstüne eklenebilir.</div>`;
const dropA = (hot) => `<div class="drop ${hot ? "hot" : ""}" style="left:402px;top:30px;width:316px;height:580px"><span class="ico">${ic(hot ? "DownloadSimple" : "CloudArrowUp", 30)}</span><b>${hot ? "Bırak, hikâyene eklensin" : "Fotoğraf ya da video sürükle"}</b>${hot ? "<span>Moda.jpg · 2,4 MB</span>" : `<span>ya da</span><div style="display:flex;gap:8px"><span class="btn pri sm">${ic("Images", 15)} Bilgisayardan seç</span><span class="btn gh sm">${ic("Camera", 15)} Kamera</span></div>`}<span style="font-size:12px;color:var(--t3);line-height:1.7">JPG, PNG, MP4 · en çok 60 sn<br>Panodan yapıştır: <span class="kb">Ctrl</span> <span class="kb">V</span></span></div>`;
const stkPanelA = `<div class="pn-h">Çıkartmalar <span>Tıkla ya da sürükle</span></div><div class="srch" style="margin:6px 0 10px">${ic("MagnifyingGlass", 15)}Çıkartma ara</div>${E.cats(["Hepsi", "Etkileşim", "Descall", "Süs"], 0)}<div class="sh-sec">Etkileşim</div>${E.tiles(E.TILES.inter, { on: "poll", h: 80 })}<div class="sh-sec">Descall</div>${E.tiles(E.TILES.descall, { h: 80 })}<div class="sh-sec">Süs</div>${E.shapes(6, { h: 44 })}`;

const A = {
  entry() {
    return {
      dd: E.deskApp("dark", { tray: E.tray("a", { ownHas: 1, hovOwn: 1 }), rows: D.deskRows("b", { n: 5 }), uvp: E.uvp("a", { ownHas: 1 }), overlay: `<div class="tip" style="left:150px;top:244px">${ic("Plus", 13, "bold")} Yeni hikâye ekle</div>` }),
      cd: "<b>Masaüstü, koyu · hikâyen varken.</b> Şeritteki ilk balonun <b>+</b> rozeti artık hep durur: fotoğrafa tıkla = hikâyeni gör, <b>+</b>'ya tıkla = yeni hikâye (ikinci, üçüncü hikâye de buradan). Kullanıcı panelinde mikrofonun solunda mavi <b>+</b> düğmesi her ekranda aynı işi yapar.",
      dl: E.deskApp("light", { tray: E.tray("a", { empty: 1 }), rows: E.plainRows(5), uvp: E.uvp("a"), empty: 1 }),
      cl: "<b>Masaüstü, açık · senin ekran görüntündeki durum.</b> Kimsenin hikâyesi yokken boş yazının altında doğrudan <b>Hikâye ekle</b> düğmesi çıkar; artı rozeti avatarda da durur.",
      p1: E.appPhone(E.sohbetler("a", { ownHas: 1, extra: `<div class="tip" style="left:14px;top:298px">${ic("Plus", 13, "bold")} Artı: yeni hikâye · Fotoğraf: hikâyeni gör</div>` })),
      c1: "<b>iPhone, Sohbetler.</b> Aynı kural: balonda artı hep durur. Sol üstteki kendi fotoğrafında da artı var.",
      p2: E.phone(E.ownViewer(`<div class="vadd" style="right:14px;top:110px">${ic("Plus", 16, "bold")} Yeni hikâye</div>`)),
      c2: "<b>iPhone, kendi hikâyen.</b> Kendi hikâyeni izlerken sağ üstte beyaz <b>Yeni hikâye</b> düğmesi.",
    };
  },
  start() {
    return {
      dd: deskA("dark", { cv: { bg: "empty" }, pre: "", extra: dropA(false), off: ["filter", "crop", "preview", "save"], panel: quickA, shareO: { off: 1 } }),
      cd: "<b>Masaüstü, koyu.</b> Düzenleyici boş tuvalle açılır: ortada sürükle-bırak alanı, <b>Bilgisayardan seç</b> ve <b>Kamera</b>; sağ ray (Filtre, Kırp, Önizle medya gelince açılır), sağda <b>Hızlı başla</b> kartları: yazı, seri, rozet, şu an, sesli sohbet daveti. Ctrl V ile panodan resim yapıştırılır.",
      dl: deskA("light", { cv: { bg: "empty" }, extra: dropA(true) + `<div class="ghost" style="left:540px;top:300px;width:110px;height:150px;border-radius:12px;overflow:hidden"><div class="gi">${K.thumb("photo")}</div></div><div class="cursor" style="left:640px;top:432px;color:#141826;filter:drop-shadow(0 1px 1px #fff)">${ic("Cursor", 26, "fill")}</div>`, off: ["filter", "crop", "preview", "save"], panel: quickA, shareO: { off: 1 } }),
      cl: "<b>Masaüstü, açık · dosya sürüklenirken.</b> Alan maviye döner, dosya adı ve boyutu görünür; bırakınca fotoğraf tuvale oturur ve araçlar açılır.",
      p1: phA({ cv: { bg: "lake" }, rail: null, list: RA_CAM, bot: `<div style="position:absolute;left:50%;top:600px;transform:translateX(-50%)">${D.audience("ph")}</div>${shutter(660)}`, top: `<div class="ovt" style="left:14px;right:14px;top:56px"><span class="ovb">${ic("X", 22, "bold")}</span><i style="flex:1"></i><span class="ovb sm">${ic("Gear", 18)}</span></div>` }),
      c1: "<b>iPhone, kamera.</b> Telefonda düzenleyici kamerayla açılır (bugünkü gibi). Sol altta galeri, ortada deklanşör (basılı tut = video), sağda kamera çevir; sağ rayda Yazı, Kart, Zamanlayıcı, Flaş.",
      p2: phA({ cv: { bg: "grad", layers: [E.txt({ x: 50, y: 30, s: 8.4, text: "Bir şey yaz", font: "bold", c: "rgba(255,255,255,.62)", caret: 1 })] }, rail: false, modes: false, bot: "",
        top: `<div class="ovt" style="left:14px;right:14px;top:56px"><span class="ovb sm">${ic("TextAlignCenter", 18)}</span>${wheel}<span class="ovb sm on" style="font:800 15px Inter">A</span><span class="ovb sm">${ic("PaintBucket", 18)}</span><span class="done">Bitti</span></div>`,
        extra: E.vsl({ x: 14, y: 150, h: 260, pos: 35, bub: "32" }) + `<div style="position:absolute;left:12px;right:0;top:512px;overflow:hidden"><div style="display:flex">${E.fonts(0, { ov: 1, nowrap: 1 })}</div></div>` + E.kbd("Bitti") }),
      c2: "<b>iPhone, YAZI modu.</b> Renkli zemin, solda boyut çubuğu, klavyenin üstünde yazı tipleri; üstte hiza, renk çarkı, yazı arka planı (A), zemin rengi ve Bitti.",
    };
  },
  text() {
    return {
      dd: deskA("dark", { cv: { layers: E.base({ cap: { sel: 1 } }), over: E.guideV(50) + E.gchip(50, 62, "Ortada") }, rail: "text", extra: E.vsl({ x: 350, y: 110, h: 300, pos: 38, bub: "28" }), panel: textPanelA({ idx: 2, text: "Moda'da gün batımı", font: 0, color: 1, bg: 1 }) }),
      cd: "<b>Masaüstü, koyu.</b> Birden çok yazı katmanı. Seçili yazıda kesik çerçeve, köşe tutamaçları (büyüt) ve üstte döndürme tutamacı; ortaya gelince mavi kılavuz ve \"Ortada\". Solda boyut çubuğu, sağdaki kartta metin, 6 yazı tipi, renk paleti + damlalık, arka plan (Yok / Dolu / Yarı saydam), hiza, kopyala, öne al, sil.",
      dl: deskA("light", { cv: { layers: [L.time(), L.cap(), L.sub({ x: 50, y: 58, r: 0, sel: 1 }), L.men()], over: E.guideV(50, "pink") + E.gchip(50, 66, "0° · düz", "pink") + E.trash(false) + `<div class="cursor" style="left:58%;top:60%">${ic("HandPointing", 26, "fill")}</div>` }, rail: "text", panel: textPanelA({ idx: 3, text: "21:00 sesli sohbet?", font: 1, color: 0, bg: 2 }) }),
      cl: "<b>Masaüstü, açık · yazıyı taşırken.</b> Fareyle sürükle; açı 0°'ye yaklaşınca yapışır (pembe kılavuz). Alttaki çöp kutusuna bırakılan katman silinir. Shift basılıyken 15° adımla döner.",
      p1: phA({ cv: { dim: 1, layers: [L.time({ op: 0.35 }), E.txt({ x: 50, y: 30, s: 8, text: "Moda'da gün batımı", font: "bold", c: "#141826", b: "#fff", bg: "solid", caret: 1 }), L.men({ op: 0.35 })] }, rail: false, modes: false, bot: "",
        top: `<div class="ovt" style="left:14px;right:14px;top:56px"><span class="ovb sm">${ic("TextAlignCenter", 18)}</span>${wheel}<span class="ovb sm on" style="font:800 15px Inter">A</span><span class="ovb sm">${ic("Sparkle", 18, "fill")}</span><span class="done">Bitti</span></div>`,
        extra: E.vsl({ x: 14, y: 150, h: 260, pos: 38, bub: "28" }) + `<div style="position:absolute;left:12px;right:0;top:512px;overflow:hidden"><div style="display:flex">${E.fonts(0, { ov: 1, nowrap: 1 })}</div></div>` + E.kbd("Bitti", ["gün", "günü", "güneş"]) }),
      c1: "<b>iPhone, yazı düzenleme.</b> Instagram'daki gibi: arka plan kararır, yazı ortada büyük; solda boyut, klavye üstünde yazı tipleri. Renk çarkına dokununca bu satır renk paletine (damlalık dahil) döner.",
      p2: phA({ cv: { layers: [L.time(), L.cap({ sel: 1, k: 1.15 }), L.sub(), L.men()], over: E.guideV(50) + E.gchip(50, 24, "%115 · -4°", "dark") + E.touch(16, 36) + E.touch(86, 29) }, rail: "text" }),
      c2: "<b>iPhone, iki parmak.</b> Kıstır = büyüt / küçült, çevir = döndür; ölçek ve açı anlık rozetle görünür. Tek parmakla sürükle, aşağıdaki çöpe at.",
    };
  },
  stickers() {
    return {
      dd: deskA("dark", { cv: { layers: [...E.base({ sub: false }), E.lay({ x: 52, y: 60, r: -2, sel: 1 }, E.stk("poll"))] }, rail: "stk", panel: stkPanelA, pt: 10 }),
      cd: "<b>Masaüstü, koyu.</b> Rayda Çıkartma seçilince sağdaki kart çıkartma rafına döner: arama, kategoriler; <b>Etkileşim</b> (Bahset, Soru, Anket, Tepki ölçer, Geri sayım, Sesli sohbet), <b>Descall</b> (Şu an, Seri, Rozet, Saat, Tarih, Sözcük) ve Phosphor çizimi <b>Süs</b>. Eklenen anket seçili gelir.",
      dl: deskA("light", { cv: { layers: [L.time(), L.cap(), L.sub(), L.men({ sel: 1, x: 36, y: 70 }).replace("<b>Ayşe</b>", "<b>ay</b><i class=\"caret\" style=\"background:#587AF5\"></i>")] }, rail: "stk",
        panel: `<div class="pn-h">Bahset <span>Sadece arkadaşların</span></div><div class="fld">@ay<i class="caret"></i></div><div class="oh">Arkadaşların</div><div class="fr on">${avatar(P.ayse, 30, {})}<b>Ayşe Yılmaz</b><span>@ayse</span><i>Enter</i></div><div class="fr">${avatar(P.selin, 30, {})}<b>Selin Aydın</b><span>@selin</span></div><div class="oh">Stil</div><div class="seg full"><span class="on">Renkli</span><span>Beyaz</span><span>Koyu</span></div><div class="note">${ic("Info", 14)} Ayşe bildirim alır. Hikâyeyi yine sadece arkadaşların görür; arkadaşın olmayan biri listede çıkmaz.</div>` }),
      cl: "<b>Masaüstü, açık · Bahset.</b> Çıkartmanın içine yazarken arkadaş listesi süzülür (ad ve soyadla), Enter ile seçilir.",
      p1: phA({ cv: { dim: 1, layers: E.base() }, rail: false, modes: false, bot: "", top: "",
        extra: `<div class="sheet-a" style="top:250px"><div class="grab"></div><div class="srch" style="margin-bottom:10px">${ic("MagnifyingGlass", 15)}Çıkartma ara</div>${E.cats(["Hepsi", "Etkileşim", "Descall", "Süs"], 0)}<div class="sh-sec">Etkileşim</div>${E.tiles(E.TILES.inter, { dk: 1, h: 78 })}<div class="sh-sec">Descall</div>${E.tiles(E.TILES.descall.slice(0, 3), { dk: 1, h: 78 })}<div class="sh-sec">Süs</div>${E.shapes(6, { dk: 1, h: 44 })}</div>` }),
      c1: "<b>iPhone, çıkartma rafı.</b> Raydan Çıkartma: alttan yükselen bulanık sayfa, yukarı kaydırınca tam ekran olur.",
      p2: phA({ cv: { dim: 1, layers: [E.lay({ x: 50, y: 32, k: 1.25 }, E.stk("poll", { caret: 1 }))] }, rail: false, modes: false, bot: "",
        top: `<div class="ovt" style="left:14px;right:14px;top:56px"><span class="ovb sm">${ic("Trash", 18)}</span><span class="done">Bitti</span></div>`,
        extra: `<div style="position:absolute;left:0;right:0;top:506px;display:flex;justify-content:center">${E.pal(-1, { ov: 1, colors: ["#FFFFFF", "#587AF5", "#FF4FA3", "#FFB443", "#30D158", "#141826"] })}</div>${E.kbd("Bitti")}` }),
      c2: "<b>iPhone, anketi düzenleme.</b> Soru ve iki seçenek yerinde yazılır, klavye üstündeki noktalar kart rengini değiştirir.",
    };
  },
  draw() {
    return {
      dd: deskA("dark", { cv: { layers: E.base(), draw: true, over: E.brushRing(77, 27, 4) }, rail: "draw",
        panel: `<div class="pn-h">Çizim <span>Katman: Çizim 1</span></div><div class="oh">Fırça</div>${E.brushes(2)}<div class="oh">Kalınlık</div>${E.sld("", 40, "12 px")}<div class="oh">Renk</div>${E.pal(3)}<div style="display:flex;gap:8px;margin-top:16px"><span class="btn gh sm">${ic("ArrowUUpLeft", 15, "bold")} Geri al</span><span class="btn gh sm">Temizle</span><i style="flex:1"></i><span class="btn pri sm">Bitti</span></div><div class="note">${ic("Info", 14)} Çizim ayrı bir katmandır; silgi yalnızca çizimi siler, fotoğrafa ve yazılara dokunmaz.</div>` }),
      cd: "<b>Masaüstü, koyu · Çizim.</b> Dört fırça: Kalem, Fosforlu (yarı saydam), Neon (parlayan), Silgi. Kalınlık, renk + damlalık, geri al, temizle. Tuvalde fırça boyunda halka imleç.",
      dl: deskA("light", { cv: { layers: E.base(), filter: "sicak" }, rail: "filter",
        panel: `<div class="pn-h">Filtre <span>Fotoğraf katmanı</span></div>${E.filterThumbs("sicak", { wrap: 1 })}<div style="margin-top:12px">${E.sld("Yoğunluk", 70, "70")}</div><div class="oh">Ayarla</div>${E.sld("Parlaklık", 56, "+12", { mid: 1 })}${E.sld("Kontrast", 50, "0", { mid: 1 })}${E.sld("Doygunluk", 62, "+24", { mid: 1 })}${E.sld("Sıcaklık", 60, "+20", { mid: 1 })}${E.sld("Vinyet", 30, "30")}` }),
      cl: "<b>Masaüstü, açık · Filtre ve ayarlar.</b> 7 hazır filtre canlı küçük önizlemeyle, yoğunluk; altta parlaklık, kontrast, doygunluk, sıcaklık, vinyet. Filtre yalnız fotoğrafa uygulanır, yazı ve çıkartmalar değişmez.",
      p1: phA({ cv: { layers: E.base(), draw: true, over: E.brushRing(78, 27, 4) }, rail: false, modes: false,
        top: `<div class="ovt" style="left:14px;right:14px;top:56px"><span class="ovb sm">${ic("ArrowUUpLeft", 18, "bold")}</span><i style="flex:1"></i>${E.BRUSH_ICONS.map(([i], k) => `<span class="ovb sm ${k === 2 ? "on" : ""}">${ic(i, 18, k === 2 ? "fill" : "regular")}</span>`).join("")}<i style="flex:1"></i><span class="done">Bitti</span></div>`,
        bot: `<div style="position:absolute;left:0;right:0;top:700px;display:flex;justify-content:center">${E.pal(3, { ov: 1 })}</div>`,
        extra: E.vsl({ x: 14, y: 150, h: 260, pos: 60, bub: "12" }) + `<div style="position:absolute;left:0;right:0;top:790px;text-align:center;font:600 13px Inter;color:rgba(235,238,255,.72)">Neon · Çizim 1 katmanı</div>` }),
      c1: "<b>iPhone, Çizim.</b> Üstte geri al, 4 fırça ve Bitti; solda kalınlık; altta palet + damlalık. Çizerken diğer araçlar gizlenir.",
      p2: phA({ cv: { bgTf: "rotate(6deg) scale(1.22)", over: `<div class="crop" style="left:10%;top:10%;width:80%;height:73.4%"><div class="g"></div><i class="c1"></i><i class="c2"></i><i class="c3"></i><i class="c4"></i></div>
<div style="position:absolute;left:14px;right:14px;top:648px;display:flex;align-items:center;gap:8px;z-index:4"><div class="seg"><span>Doldur</span><span class="on">Serbest</span></div><i style="flex:1"></i><span class="ovb sm">${ic("FlipHorizontal", 18)}</span><span class="ovb sm">${ic("ArrowClockwise", 18)}</span></div>
<div style="position:absolute;left:14px;right:14px;top:700px;display:flex;align-items:center;gap:8px;z-index:4;color:#fff;font:700 12.5px Inter">Arka plan<i style="flex:1"></i><span class="pill-d" style="height:30px">Bulanık</span>${E.pal(-1, { ov: 1, colors: ["#000000", "#FFFFFF", "#587AF5", "#FF4FA3"] })}</div>` }, rail: false, modes: false, bot: "",
        top: `<div class="ovt" style="left:16px;right:16px;top:58px;font:700 15px Inter"><span>Vazgeç</span><i style="flex:1"></i><b>Kırp ve döndür</b><i style="flex:1"></i><span class="done">Bitti</span></div>`,
        extra: `<div style="position:absolute;left:40px;right:40px;top:770px;color:#fff">${E.dial("6°")}</div>` }),
      c2: "<b>iPhone, Kırp.</b> İki parmakla yakınlaştır / kaydır; çarkla ince açı (6°), 90° döndür ve aynala. Fotoğraf ekranı doldurmazsa boşluk bulanık kopyayla ya da seçilen renkle (damlalık dahil) dolar.",
    };
  },
  share() {
    return {
      dd: deskA("dark", { cv: { layers: E.base(), over: E.viewerChrome() }, rail: "preview", modes: false, foot: false,
        panel: `<div class="pn-h">Paylaşmadan önce</div>${SHARE_ROWS()}<span class="btn pri big" style="width:100%;margin-top:14px">${ic("PaperPlaneRight", 16, "fill")} Hikâyende paylaş</span><span class="btn gh" style="width:100%;margin-top:8px">Düzenlemeye dön</span>` }),
      cd: "<b>Masaüstü, koyu · Önizle.</b> Tutamaçlar ve kılavuzlar kaybolur, hikâye görüntüleyicideki gibi (ilerleme çubuğu, \"Hikâyen · şimdi\") görünür. Sağda son kontrol: kim görür (kilitli), 24 saat, bildirim gidecek kişiler, yanıtlar, cihaza kaydet.",
      dl: E.deskApp("light", { tray: E.tray("a", { ownHas: 1, uploading: 1 }), rows: D.deskRows("b", { n: 5 }), uvp: E.uvp("a", { ownHas: 1 }),
        overlay: `<div class="toast2" style="left:88px;top:604px;width:280px">${avatar(P.me, 36, { draft: "b", state: "own", cls: "ring-loading" })}<div style="flex:1"><b>Hikâyen paylaşılıyor</b><span>%64 · kullanmaya devam edebilirsin</span><div class="prg" style="margin-top:6px"><i style="width:64%"></i></div></div></div>` }),
      cl: "<b>Masaüstü, açık · paylaşılıyor.</b> Düzenleyici kapanır, yükleme sol altta küçük bir kartta sürer; şeritte balonun halkası döner. Bitince kart \"Paylaşıldı · Görüntüle\" olur.",
      p1: phA({ cv: { layers: E.base(), over: E.viewerChrome({ top: "14cqw" }).replace('class="pvw-chrome"', 'class="pvw-chrome" style="top:16cqw"') }, rail: false, modes: false,
        top: `<div class="ovt" style="left:14px;top:110px"><span class="pill-d">${ic("CaretLeft", 14, "bold")} Düzenle</span></div>`,
        bot: `<div class="pbot" style="top:690px;bottom:auto;height:56px;padding:0 14px"><span class="pill-d" style="height:44px">${avatar(P.me, 28, {})} Hikâyen</span><i style="flex:1"></i><span class="ovb" style="background:#fff;color:#141826;width:52px;height:52px">${ic("PaperPlaneRight", 22, "fill")}</span></div>`,
        extra: `<div style="position:absolute;left:0;right:0;top:784px;display:flex;justify-content:center">${D.audience("ph")}</div>` }),
      c1: "<b>iPhone, önizle ve paylaş.</b> Altta <b>Hikâyen</b> ve gönder düğmesi; altında her zaman \"Sadece arkadaşların görür · 24 saat\".",
      p2: E.appPhone(E.sohbetler("a", { ownHas: 1, uploading: 1, extra: `<div class="upl-toast glass-h">${avatar(P.me, 36, { draft: "b", state: "own", cls: "ring-loading" })}<div><b>Hikâyen paylaşılıyor</b><span>Fotoğraf yükleniyor · %64</span></div></div>` })),
      c2: "<b>iPhone, yükleme.</b> Sohbetler'e dönülür, balon \"Paylaşılıyor\" der ve halkası döner; altta ilerleme.",
    };
  },
};

// ================================================================== B · Alt dok
const DB = [["TextAa", "Yazı", "text"], ["Sticker", "Çıkartma", "stk"], ["Scribble", "Çizim", "draw"], ["MagicWand", "Filtre", "filter"], ["Faders", "Ayarla", "adjust"], ["Crop", "Kırp", "crop"], ["Stack", "Katmanlar", "layers"]];
const dockB = (act, x, y, o = {}) => `<div class="dock ${o.ph ? "ph" : ""}" style="${o.ph ? "" : `left:${x}px;top:${y}px`}">${DB.filter((t) => !(o.skip || []).includes(t[2])).map(([i, l, k]) => `<div class="d ${k === act ? "on" : ""} ${(o.off || []).includes(k) ? "off" : ""}">${ic(i, 20, k === act ? "fill" : "regular")}${l}</div>`).join("")}</div>`;
function deskB(theme, o) {
  const cv = E.cv({ x: 240, y: 70, w: 320, h: 570, ...(o.cv || {}) });
  const right = o.topRight != null ? o.topRight : `${D.audience()}<span class="btn gh">${ic("Eye", 16)} Önizle</span><span class="btn pri">Paylaş ${ic("CaretRight", 15, "bold")}</span>`;
  const top = `${E.title()}${E.undo(362, 17)}<div class="ed-x" style="right:20px;top:14px;gap:12px">${right}</div>`;
  const dock = o.dock === false ? "" : dockB(o.dock, 138, 652, { off: o.off });
  const sheet = o.sheet ? `<div class="bsh" style="left:600px;top:70px;width:480px">${o.sheet}</div>` : "";
  return E.win(theme, top + cv + dock + sheet + (o.extra || ""));
}
function phB(o) {
  const cv = E.cv({ x: 16, y: 104, w: 361, h: 642, rad: 18, ...(o.cv || {}) });
  const top = o.top != null ? o.top : `<div class="ptop"><span class="ovb sm">${ic("X", 20, "bold")}</span><span class="ovb sm">${ic("ArrowUUpLeft", 18, "bold")}</span><span class="ovb sm">${ic("ArrowUUpRight", 18, "bold")}</span><i style="flex:1"></i><span class="pill-w" style="height:36px;font-size:14px">Paylaş</span></div>`;
  const sheet = o.sheet ? `<div class="bsh ph" style="top:${o.st}px;${o.sheetStyle || ""}"><div class="grab"></div>${o.sheet}</div>` : "";
  const dock = o.dock === false ? "" : dockB(o.dock, 0, 0, { ph: 1, skip: ["adjust"] });
  return E.phone(cv + (o.over || "") + top + sheet + dock + (o.extra || ""), 0.8);
}
const qtB = (list) => `<div class="qt">${list.map(([i, t, g]) => `<div style="background:${g}">${ic(i, 24, "fill")}${t}</div>`).join("")}</div>`;
const QT = { cam: ["Camera", "Kamera", "linear-gradient(135deg,#4B68D1,#3a4fb0)"], text: ["TextAa", "Yazı", "linear-gradient(135deg,#5B3FD9,#3a64c4)"], streak: ["Fire", "Seri kartı", "linear-gradient(135deg,#b83a1f,#8f1230)"], badge: ["Medal", "Rozet kartı", "linear-gradient(135deg,#8a5d0e,#5c3a07)"], now: ["MusicNotes", "Şu an", "linear-gradient(135deg,#6a33c4,#b0346f)"], cards: ["SquaresFour", "Kartlar", "linear-gradient(135deg,#b83a1f,#6a33c4)"] };
function modalB(theme, o) {
  return E.deskApp(theme, { tray: E.tray("b", { ownHas: 1 }), rows: D.deskRows("b", { n: 5 }), uvp: E.uvp("b", { ownHas: 1 }),
    overlay: `<div class="scrim"></div><div class="ov"><div class="glass-h" style="position:absolute;left:190px;top:56px;width:820px;height:648px;border-radius:24px;padding:22px 24px;color:var(--t1)">
<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px"><b style="font:800 20px Inter">Hikâyene ekle</b><span class="rb">${ic("X", 20, "bold")}</span></div>
${qtB([QT.cam, QT.text, QT.streak, QT.badge, QT.now])}
<div style="display:flex;gap:20px;margin-top:18px"><div style="position:relative;width:360px;height:392px;flex:none"><div class="drop" style="position:absolute;inset:0"><span class="ico">${ic("CloudArrowUp", 30)}</span><b>Bilgisayardan sürükle</b><span>ya da</span><span class="btn pri sm">${ic("Images", 15)} Dosya seç</span><span style="font-size:12px;color:var(--t3);line-height:1.7">JPG, PNG, MP4 · en çok 60 sn<br>En çok 10 dosya: her biri ayrı hikâye</span></div></div>
<div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b style="font-size:14px">Son seçtiklerin</b><span class="pill ${o.multi ? "" : "no"}" style="${o.multi ? "background:var(--brand-fill);color:#fff;border-color:transparent" : ""}">${ic("Copy", 13)} Birden çok seç</span></div><div style="border-radius:14px;overflow:hidden">${gal(6, { sq: 1, multi: o.multi, sel: o.multi ? [0, 2] : [] })}</div></div></div>
<div style="position:absolute;left:24px;right:24px;bottom:20px;display:flex;align-items:center;justify-content:space-between">${D.audience()}${o.multi ? `<span class="btn pri">2 hikâye olarak devam et ${ic("CaretRight", 15, "bold")}</span>` : `<span class="btn gh" style="opacity:.6">Devam</span>`}</div></div></div>` });
}
const bTabs = (list, on) => `<div class="tabs">${list.map((t, k) => `<span class="${k === on ? "on" : ""}">${t}</span>`).join("")}</div>`;
const B = {
  entry() {
    return {
      dd: E.deskApp("dark", { tray: E.tray("b", { ownHas: 1 }), rows: D.deskRows("b", { n: 5 }), uvp: E.uvp("b", { ownHas: 1 }),
        overlay: `<div class="menu" style="left:214px;top:318px">${mi("ChatCircle", "Yeni mesaj")}${mi("UsersThree", "Grup oluştur")}${mi("Camera", "Hikâye ekle", { hl: 1 })}</div>` }),
      cd: "<b>Masaüstü, koyu.</b> Şeridin ilk hücresi ayrı bir <b>Yeni</b> düğmesi (kesik çizgili daire, artı); kendi halkan onun yanında <b>Hikâyen</b> olarak durur. Böylece \"gör\" ve \"ekle\" hiç karışmaz. MESAJLAR'ın artısı da artık <b>Hikâye ekle</b> içerir.",
      dl: E.deskApp("light", { tray: E.tray("b", { empty: 1 }), rows: E.plainRows(5), uvp: E.uvp("b"), empty: 1 }),
      cl: "<b>Masaüstü, açık · hiç hikâye yokken.</b> Boş şeritte bile ilk hücre <b>Yeni</b>: ekleme düğmesi aranmaz.",
      p1: E.appPhone(E.sohbetler("b", { ownHas: 1 })),
      c1: "<b>iPhone, Sohbetler.</b> Başlıkta kamera düğmesi (dokun = hikâye kamerası) ve şeritte ilk hücre <b>Yeni</b>.",
      p2: E.phone(E.ownViewer(`<div class="vadd dk" style="left:14px;bottom:100px">${ic("Camera", 16, "fill")} Yeni</div>`)),
      c2: "<b>iPhone, kendi hikâyen.</b> Sol altta <b>Yeni</b>: izlerken yenisini eklemek tek dokunuş.",
    };
  },
  start() {
    return {
      dd: modalB("dark", {}),
      cd: "<b>Masaüstü, koyu.</b> Ekle düğmesi önce bir başlangıç penceresi açar: üstte büyük kutucuklar (Kamera, Yazı, Seri kartı, Rozet kartı, Şu an), solda sürükle-bırak, sağda son seçtiğin dosyalar. Seçince düzenleyici açılır.",
      dl: modalB("light", { multi: 1 }),
      cl: "<b>Masaüstü, açık · birden çok seç.</b> İki dosya seçildi (numaralı); her biri ayrı hikâye olur ve düzenleyicide sırayla açılır.",
      p1: E.phone(`<div style="position:absolute;inset:0;background:#0b0c12"></div><div class="ptop" style="justify-content:space-between"><span class="ovb sm">${ic("X", 20, "bold")}</span><b style="font:800 17px Inter">Hikâyene ekle</b><span class="ovb sm">${ic("Gear", 18)}</span></div>
<div style="position:absolute;left:12px;right:12px;top:108px">${qtB([QT.cam, QT.text, QT.cards, QT.now])}</div>
<div style="position:absolute;left:14px;right:14px;top:212px;display:flex;justify-content:space-between;align-items:center;color:#fff;font:700 15px Inter"><span style="display:flex;gap:6px;align-items:center">Son öğeler ${ic("CaretDown", 14, "bold")}</span><span class="pill-d">${ic("Copy", 14)} Birden çok seç</span></div>
<div style="position:absolute;left:0;right:0;top:256px">${gal(9)}</div>`),
      c1: "<b>iPhone, Hikâyene ekle.</b> Instagram'daki galeri ekranı: üstte Kamera, Yazı, Kartlar, Şu an; altında son fotoğraf ve videolar (süreleriyle).",
      p2: phB({ cv: { bg: "lake" }, dock: false, top: `<div class="ptop"><span class="ovb sm">${ic("X", 20, "bold")}</span><i style="flex:1"></i><span class="ovb sm">${ic("Lightning", 18, "fill")}</span><span class="ovb sm">${ic("Timer", 18)}</span></div>`,
        extra: shutter(640) + `<div style="position:absolute;left:50%;top:585px;transform:translateX(-50%)">${D.audience("ph")}</div><div style="position:absolute;left:0;right:0;top:770px;display:flex;justify-content:center"><div class="seg"><span>Galeri</span><span class="on">Kamera</span><span>Yazı</span><span>Kart</span></div></div>` }),
      c2: "<b>iPhone, kamera.</b> Kamera kutucuğundan: tuval çerçevesinde vizör, altında Galeri / Kamera / Yazı / Kart anahtarı.",
    };
  },
  text() {
    const fontSheet = `<div class="bsh-h">Yazı <span>Katman 2 / 4 · Moda'da gün batımı</span></div>${bTabs(["Yazı tipi", "Renk", "Arka plan", "Hiza"], 0)}<div class="sh-sec">Yazı tipi</div>${E.fontCards(0)}<div class="sh-sec">Boyut</div>${E.sld("", 42, "28")}<div class="sh-sec">Metin</div><div class="fld">Moda'da gün batımı<i class="caret"></i><em style="margin-left:auto">18/120</em></div><div class="sh-sec">Katman</div><div style="display:flex;gap:8px"><span class="btn gh sm">${ic("Copy", 15)} Kopyala</span><span class="btn gh sm">${ic("ArrowLineUp", 15)} Öne al</span><span class="btn gh sm">${ic("ArrowLineDown", 15)} Arkaya al</span><span class="btn gh sm red">${ic("Trash", 15)} Sil</span></div>`;
    return {
      dd: deskB("dark", { cv: { layers: E.base({ cap: { sel: 1 } }), over: E.guideV(50) + E.gchip(50, 62, "Ortada") }, dock: "text", sheet: fontSheet }),
      cd: "<b>Masaüstü, koyu.</b> Tuvalin altında araç doku (Yazı, Çıkartma, Çizim, Filtre, Ayarla, Kırp, Katmanlar). Seçilen aracın ayarları sağdaki sekmeli sayfada: Yazı tipi (6 kart, her biri kendi yazısıyla), Renk, Arka plan, Hiza; altta boyut, metin ve katman işlemleri.",
      dl: deskB("light", { cv: { layers: [L.time(), L.cap({ sel: 1, b: "#FFCF8A" }), L.sub(), L.men()] }, dock: "text",
        extra: `<div class="loupe" style="left:426px;top:404px;background:#FFCF8A"><b>#FFCF8A</b></div>`,
        sheet: `<div class="bsh-h">Yazı <span>Katman 2 / 4</span></div>${bTabs(["Yazı tipi", "Renk", "Arka plan", "Hiza"], 1)}<div class="sh-sec">Neyin rengi</div><div class="seg"><span>Yazı</span><span class="on">Arka plan</span></div><div class="sh-sec">Palet</div>${E.pal(-1, { eye: 1, big: 1 })}<div class="sh-sec">Damlalık</div><div class="fld"><span style="display:flex;gap:10px;align-items:center"><i style="width:22px;height:22px;border-radius:6px;background:#FFCF8A;display:block;border:1px solid var(--hair2)"></i>#FFCF8A</span><em>Tuvalden seçildi</em></div><div class="sh-sec">Son kullanılanlar</div>${E.pal(-1, { colors: ["#FFCF8A", "#141826", "#FF4FA3", "#2FC1FF"], noEye: 1 })}<div class="note">${ic("Info", 14)} Damlalıkla tuvalde bir noktaya tıkla, büyüteç rengi gösterir; Esc ile çık.</div>` }),
      cl: "<b>Masaüstü, açık · Renk ve damlalık.</b> Damlalık açıkken imleç büyüteç olur, altında renk kodu; tıklayınca yazının dolu arka planı güneşin rengini alır.",
      p1: phB({ cv: { layers: E.base({ cap: { sel: 1 } }), over: E.guideV(50) }, dock: "text", st: 470, sheet: `${bTabs(["Yazı tipi", "Renk", "Arka plan", "Hiza"], 0)}${E.fontCards(0)}<div style="margin-top:14px">${E.sld("Boyut", 42, "28")}</div>` }),
      c1: "<b>iPhone, Yazı.</b> Doktaki Yazı'ya dokununca alttan aynı sekmeli sayfa açılır; tuval üstte görünür kalır, değişiklik anında yansır.",
      p2: phB({ top: "", dock: false, cv: { layers: [L.time(), L.cap(), L.men(), L.sub({ x: 50, y: 86, r: 0, k: 0.7, op: 0.85 })], over: E.trash(true) + E.touch(50, 86) } }),
      c2: "<b>iPhone, silme.</b> Katman sürüklenirken dok ve üst çubuk gizlenir, altta çöp kutusu çıkar; üstüne gelince kırmızı olur, katman küçülür.",
    };
  },
  stickers() {
    return {
      dd: deskB("dark", { cv: { layers: [...E.base({ sub: false }), E.lay({ x: 50, y: 62, r: -3, sel: 1 }, E.stk("count"))] }, dock: "stk",
        sheet: `<div class="bsh-h">Çıkartma <span>Tıkla ya da tuvale sürükle</span></div><div class="srch" style="margin-bottom:8px">${ic("MagnifyingGlass", 15)}Çıkartma ara</div>${bTabs(["Etkileşim", "Descall", "Süs", "Sözcük"], 0)}<div style="margin-top:12px">${E.tiles(E.TILES.inter, { on: "count", h: 92 })}</div><div class="sh-sec">Süs</div>${E.shapes(12, { cols: 6, h: 52 })}` }),
      cd: "<b>Masaüstü, koyu.</b> Doktaki Çıkartma: sekmeler (Etkileşim, Descall, Süs, Sözcük), arama ve büyük kutucuklar. Geri sayım eklendi, tuvalde seçili.",
      dl: deskB("light", { cv: { layers: [...E.base({ sub: false }), E.lay({ x: 50, y: 62, r: -3, sel: 1 }, E.stk("count"))] }, dock: "stk",
        sheet: `<div class="bsh-h">Geri sayım <span>Çıkartma ayarları</span></div><div class="sh-sec">Başlık</div><div class="fld">Oyun gecesi<i class="caret"></i><em style="margin-left:auto">12/30</em></div><div class="sh-sec">Ne zaman</div><div style="display:flex;gap:8px"><div class="seg"><span class="on">Bugün</span><span>Yarın</span><span>Tarih seç</span></div><div class="fld" style="flex:1;justify-content:flex-start">${ic("Clock", 16)} 21:00</div></div><div class="sh-sec">Renk</div>${E.pal(2, { colors: ["#FFFFFF", "#587AF5", "#9B5CFF", "#FF4FA3", "#FFB443", "#141826"], noEye: 1 })}<div style="margin-top:10px">${chk("Bell", "Hatırlatma", "Dokunan arkadaşın 21:00'de bildirim alır", `<span class="sw on"></span>`)}${chk("Microphone", "Sesli sohbete bağla", "Süre dolunca kartta Katıl düğmesi çıkar", `<span class="sw"></span>`)}</div>` }),
      cl: "<b>Masaüstü, açık · Geri sayım ayarları.</b> Seçili çıkartmanın ayarları aynı sayfada: başlık, gün ve saat, renk, hatırlatma, sesli sohbete bağlama.",
      p1: phB({ cv: { layers: E.base() }, dock: "stk", st: 380, sheet: `${bTabs(["Etkileşim", "Descall", "Süs", "Sözcük"], 1)}<div style="margin-top:12px">${E.tiles(E.TILES.descall, { dk: 1, h: 84 })}</div>` }),
      c1: "<b>iPhone, Çıkartma · Descall sekmesi.</b> Şu an (şarkı / oyun), Seri, Rozet, Saat, Tarih, Sözcük. Hepsi uygulamanın kendi çizimi, logo yok.",
      p2: phB({ cv: { layers: [...E.base({ sub: false, men: false }), E.lay({ x: 50, y: 58, r: -2, sel: 1, k: 1.2 }, E.stk("now"))] }, dock: "stk", st: 560,
        sheet: `<div class="bsh-h">Şu an <span>Etkinlikten</span></div><div class="sgrid" style="grid-template-columns:repeat(3,1fr)"><div class="stile dk on" style="height:84px"><div class="art"><span class="ma ma-voice" style="background:#2a1b4a"><b style="background:linear-gradient(135deg,#7c3fd1,#2f6fd6)">${ic("MusicNotes", 12, "fill")}</b>Şarkı</span></div>Küçük</div><div class="stile dk" style="height:84px"><div class="art"><span class="ma ma-now">${ic("MusicNotes", 18, "fill")}</span></div>Kart</div><div class="stile dk" style="height:84px"><div class="art"><span class="ma ma-now" style="width:52px;height:52px;border-radius:12px">${ic("MusicNotes", 22, "fill")}</span></div>Kapak</div></div>` }),
      c2: "<b>iPhone, Şu an çıkartması.</b> Çalan şarkıdan gelir; Küçük / Kart / Kapak stilleri. Kapak yerine genel nota ikonu.",
    };
  },
  draw() {
    return {
      dd: deskB("dark", { cv: { layers: E.base(), draw: true, over: E.brushRing(77, 27, 4) }, dock: "draw",
        sheet: `<div class="bsh-h">Çizim <span>Yeni katman: Çizim 1</span></div><div class="sh-sec">Fırça</div>${E.brushes(2)}<div class="sh-sec">Kalınlık</div>${E.sld("", 40, "12 px")}<div class="sh-sec">Renk</div>${E.pal(3, { big: 1 })}<div style="display:flex;gap:8px;margin-top:18px"><span class="btn gh sm">${ic("ArrowUUpLeft", 15, "bold")} Geri al</span><span class="btn gh sm">${ic("ArrowUUpRight", 15, "bold")} Yinele</span><span class="btn gh sm">${ic("Trash", 15)} Çizimi temizle</span><i style="flex:1"></i><span class="btn pri sm">Bitti</span></div>` }),
      cd: "<b>Masaüstü, koyu · Çizim.</b> Fırça kartları önizlemeli (Kalem, Fosforlu, Neon, Silgi), kalınlık, geniş palet + damlalık, geri al / yinele / temizle.",
      dl: deskB("light", { cv: { layers: E.base(), filter: "soguk" }, dock: "filter",
        sheet: `<div class="bsh-h">Filtre <span>Fotoğraf</span></div>${bTabs(["Filtre", "Ayarla"], 0)}<div style="margin-top:12px">${E.filterThumbs("soguk", { wrap: 1 })}</div><div style="margin-top:14px">${E.sld("Yoğunluk", 80, "80")}</div><div class="sh-sec">Hızlı ayar</div>${E.sld("Parlaklık", 54, "+8", { mid: 1 })}${E.sld("Kontrast", 58, "+16", { mid: 1 })}${E.sld("Sıcaklık", 40, "-20", { mid: 1 })}` }),
      cl: "<b>Masaüstü, açık · Filtre.</b> Filtre ve Ayarla iki sekme; filtreler gerçek fotoğrafın küçük kopyasıyla, yoğunluk ve hızlı ayarlar altında.",
      p1: phB({ cv: { layers: E.base(), draw: true, over: E.brushRing(78, 27, 4) }, dock: "draw", st: 590, sheet: `${E.brushes(2)}<div style="margin-top:12px">${E.sld("Kalınlık", 40, "12")}</div><div style="margin-top:12px">${E.pal(3)}</div>` }),
      c1: "<b>iPhone, Çizim.</b> Kısa bir sayfa: fırçalar, kalınlık, palet. Tuvalin çoğu açık kalır, rahat çizilir.",
      p2: phB({ cv: { shrink: 1, bgColor: "#3a2a5e", layers: [] , over: `<div class="sel" style="inset:16cqh 6cqw"><i class="h tl"></i><i class="h tr"></i><i class="h bl"></i><i class="h br"></i></div>` }, dock: "crop", st: 520,
        sheet: `<div class="bsh-h">Kırp <span>Fotoğraf</span></div><div class="seg full"><span>Doldur</span><span class="on">Sığdır</span><span>Serbest</span></div><div style="margin-top:12px;color:#fff">${E.dial("0°")}</div><div class="sh-sec">Arka plan</div><div style="display:flex;gap:8px;align-items:center"><span class="pill-d" style="height:30px">Bulanık</span>${E.pal(-1, { colors: ["#000000", "#FFFFFF", "#3a2a5e", "#587AF5", "#FF4FA3"] })}</div>` }),
      c2: "<b>iPhone, Kırp · Sığdır.</b> Fotoğraf ekrana sığdırılır, kalan alan için arka plan: bulanık kopya ya da renk (damlalık fotoğraftan alır).",
    };
  },
  share() {
    return {
      dd: deskB("dark", { cv: { layers: E.base() }, dock: null, topRight: `${D.audience()}<span class="btn gh">${ic("Eye", 16)} Önizle</span><span class="btn pri" style="box-shadow:0 0 0 3px rgba(88,122,245,.45)">Paylaş ${ic("CaretRight", 15, "bold")}</span>`,
        sheet: `<div class="bsh-h">Son kontrol <span>Paylaşmadan önce</span></div><div style="display:flex;gap:16px;align-items:flex-start"><div style="position:relative;width:96px;height:170px;flex:none">${E.cv({ x: 0, y: 0, w: 96, h: 170, rad: 10, layers: E.base(), cls: "flat" })}</div><div style="flex:1;min-width:0">${SHARE_ROWS({ short: 1 })}</div></div><div class="sh-sec">Seçenekler</div>${chk("ChatCircle", "Yanıtlar ve tepkiler", "DM'ine hikâyeden alıntıyla düşer", `<span class="sw on"></span>`)}${chk("DownloadSimple", "Cihazına da kaydet", "Paylaşırken bir kopyasını indirir", `<span class="sw"></span>`)}<div style="display:flex;gap:10px;margin-top:16px"><span class="btn gh" style="flex:1">Taslak olarak sakla</span><span class="btn pri big" style="flex:1.4">${ic("PaperPlaneRight", 16, "fill")} Hikâyende paylaş</span></div>` }),
      cd: "<b>Masaüstü, koyu · Paylaş'a basınca.</b> Sağdaki sayfa son kontrole döner: küçük önizleme, kim görür (kilitli), 24 saat, bildirim gidenler, yanıtlar, cihaza kaydet; Taslak olarak sakla ya da paylaş.",
      dl: deskB("light", { cv: { layers: E.base() }, dock: null, extra: `<div class="scrim2"></div><div class="dlg" style="left:410px;top:230px"><h4>Taslak kaydedilsin mi?</h4><p>Hikâyende 4 katman var. Taslak olarak saklarsan sonra kaldığın yerden devam edersin; taslağı kimse görmez.</p><div class="acts"><span class="btn gh red">Sil</span><span class="btn gh">Vazgeç</span><span class="btn pri">Taslak olarak sakla</span></div></div>` }),
      cl: "<b>Masaüstü, açık · kapatırken.</b> Değişiklik varken X ya da Esc bu soruyu sorar: Sil, Vazgeç, Taslak olarak sakla.",
      p1: phB({ cv: { layers: E.base(), dim: 1 }, dock: false, top: "", st: 360, sheetStyle: "padding-bottom:40px",
        sheet: `<div class="bsh-h">Son kontrol <span>Paylaşmadan önce</span></div>${SHARE_ROWS({ short: 1 })}${chk("ChatCircle", "Yanıtlar ve tepkiler", "DM'ine alıntıyla düşer", `<span class="sw on"></span>`)}<span class="btn pri big" style="width:100%;margin-top:14px">${ic("PaperPlaneRight", 16, "fill")} Hikâyende paylaş</span>` }),
      c1: "<b>iPhone, son kontrol.</b> Paylaş'a dokununca alttan aynı özet ve büyük paylaş düğmesi.",
      p2: E.phone(`<div style="position:absolute;inset:0;background:#0b0c12"></div><div class="ptop" style="justify-content:space-between"><span class="ovb sm">${ic("X", 20, "bold")}</span><b style="font:800 17px Inter">Hikâyene ekle</b><span class="ovb sm">${ic("Gear", 18)}</span></div>
<div style="position:absolute;left:12px;right:12px;top:108px">${qtB([QT.cam, QT.text, QT.cards, QT.now])}</div>
<div style="position:absolute;left:14px;right:14px;top:212px;color:#fff"><div style="font:700 15px Inter;margin-bottom:10px">Taslaklar</div><div style="display:flex;gap:12px;align-items:center;padding:10px;border-radius:16px;background:rgba(255,255,255,.07)"><div style="position:relative;width:54px;height:96px;flex:none">${E.cv({ x: 0, y: 0, w: 54, h: 96, rad: 8, layers: E.base(), cls: "flat" })}</div><div style="flex:1"><b style="display:block;font-size:15px">Moda'da gün batımı</b><span style="font-size:13px;color:rgba(235,238,255,.72)">Dün 22:10 · 4 katman</span></div><span class="pill-w" style="height:34px;font-size:13.5px">Devam et</span></div></div>
<div style="position:absolute;left:14px;right:14px;top:368px;display:flex;justify-content:space-between;align-items:center;color:#fff;font:700 15px Inter"><span style="display:flex;gap:6px;align-items:center">Son öğeler ${ic("CaretDown", 14, "bold")}</span><span class="pill-d">${ic("Copy", 14)} Birden çok seç</span></div>
<div style="position:absolute;left:0;right:0;top:410px">${gal(6)}</div>`),
      c2: "<b>iPhone, taslaklar.</b> Saklanan taslak Hikâyene ekle ekranının en üstünde: dokununca düzenleyici kaldığı yerden açılır.",
    };
  },
};

// ================================================================== C · Bağlamsal
const HINTS = `<b style="color:var(--t1);font-size:13px">Kısayollar</b><span><span class="kb">Ctrl</span> <span class="kb">Z</span> geri al</span><span><span class="kb">Del</span> katmanı sil</span><span><span class="kb">Shift</span> + döndür: 15° adım</span><span><span class="kb">Ctrl</span> <span class="kb">D</span> kopyala</span>`;
function deskC(theme, o) {
  const top = `${E.title()}${E.undo(196, 17)}<div class="ed-x" style="left:600px;transform:translateX(-50%);top:16px"><div class="seg"><span class="${o.preview ? "" : "on"}">${ic("PencilSimple", 14)} Düzenle</span><span class="${o.preview ? "on" : ""}">${ic("Eye", 14)} Önizle</span></div></div><div class="ed-x" style="right:20px;top:14px;gap:14px">${D.audience()}<span class="btn pri">Paylaş ${ic("CaretRight", 15, "bold")}</span></div>`;
  const lp = o.lp === false ? "" : `<div class="lp" style="left:16px;top:68px;width:262px;height:636px">${o.lp}</div>`;
  const cv = E.cv({ x: 568, y: 72, w: 340, h: 604, ...(o.cv || {}) });
  const hint = o.hint === false ? "" : `<div class="pn" style="right:20px;bottom:16px;width:220px;padding:12px 14px;font-size:12.5px;color:var(--t2);display:grid;gap:7px">${HINTS}</div>`;
  return E.win(theme, top + lp + cv + hint + (o.extra || ""));
}
const LROWS = (on, o = {}) => {
  const rows = [...(o.add || []),
    ["time", `<span class="th">${ic("Clock", 16)}</span>`, "18:42", "Saat"],
    ["men", `<span class="th" style="color:#587AF5">${ic("At", 16, "bold")}</span>`, "@Ayşe", "Bahset"],
    ["sub", `<span class="th">Aa</span>`, "21:00 sesli sohbet?", "Yazı · Sade"],
    ["cap", `<span class="th" style="background:#fff;color:#141826;box-shadow:inset 0 0 0 1px rgba(20,24,38,.15)">Aa</span>`, "Moda'da gün batımı", "Yazı · Kalın"],
    ["photo", `<span class="th">${K.photoSunset()}</span>`, "Fotoğraf", "Arka plan · kilitli"]];
  return rows.map(([k, th, n, s]) => `<div class="lrow ${k === on ? "on" : ""} ${k === o.lift ? "lift" : ""}"><span class="hd">${ic("DotsSixVertical", 16, "bold")}</span>${th}<div class="nm">${n}<small>${s}</small></div><div class="ics">${ic(k === "photo" ? "LockSimple" : "Eye", 15)}</div></div>`).join("");
};
const lpLayers = (on, o = {}) => `<div class="tabs"><span class="on">Katmanlar</span><span>Ekle</span></div><div class="oh" style="margin-top:4px">Üstten alta <span>${5 + (o.add || []).length} katman</span></div>${LROWS(on, o)}<div class="note">${ic("Info", 14)} Sürükleyerek sırala. Göz simgesi katmanı gizler; gizli katman paylaşılmaz.</div>`;
const radial = (cx, cy, r, opts, o = {}) => `<div class="rad" style="left:${cx}px;top:${cy}px">${o.ring ? `<div class="ring" style="left:${-r}px;top:${-r}px;width:${2 * r}px;height:${2 * r}px"></div>` : ""}<div class="hub">${ic(o.hub || "X", 24, "bold")}</div>${opts.map(([i, l, ang, on, rr]) => {
  const R = rr || r, x = Math.cos((ang * Math.PI) / 180) * R, y = Math.sin((ang * Math.PI) / 180) * R;
  return `<div class="o ${on ? "on" : ""}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px"><span>${ic(i, 20, on ? "fill" : "regular")}</span>${l}</div>`;
}).join("")}</div>`;
const R6 = (on) => [["Images", "Fotoğraf", -90], ["Camera", "Kamera", -30], ["TextAa", "Yazı", 30], ["Sticker", "Çıkartma", 90], ["Scribble", "Çizim", 150], ["SquaresFour", "Kart", 210]].map((x) => [...x, x[1] === on]);
const ctbText = (x, y, o = {}) => `<div class="ctb" style="left:${x}px;top:${y}px"><span class="c on">${o.font || "Kalın"} ${ic("CaretDown", 12, "bold")}</span><span class="sep"></span><span class="c ${o.color ? "on" : ""}"><i class="dot" style="background:${o.dot || "#141826"}"></i></span><span class="c">${ic("Rectangle", 17, "fill")}</span><span class="c">${ic("TextAlignCenter", 17)}</span><span class="sep"></span><span class="c">${ic("Minus", 14, "bold")}</span><span class="c" style="min-width:26px;padding:0">${o.size || 28}</span><span class="c">${ic("Plus", 14, "bold")}</span><span class="sep"></span><span class="c">${ic("Copy", 17)}</span><span class="c">${ic("ArrowLineUp", 17)}</span><span class="c red">${ic("Trash", 17)}</span></div>`;
const ctbBrush = (x, y, o = {}) => `<div class="ctb" style="left:${x}px;top:${y}px">${E.BRUSH_ICONS.map(([i, l], k) => `<span class="c ${k === 2 ? "on" : ""}">${ic(i, 17, k === 2 ? "fill" : "regular")}${k === 2 && !o.compact ? ` ${l}` : ""}</span>`).join("")}<span class="sep"></span>${o.compact ? "" : `<span class="c">${ic("Minus", 14, "bold")}</span><span class="c" style="min-width:40px;padding:0">12 px</span><span class="c">${ic("Plus", 14, "bold")}</span><span class="sep"></span>`}<span class="c"><i class="dot" style="background:#2FC1FF"></i></span><span class="c">${ic("Eyedropper", 17)}</span><span class="sep"></span><span class="c" style="background:#4B68D1;padding:0 12px">Bitti</span></div>`;
function phC(o) {
  const cv = E.cv({ x: 0, y: 0, w: 393, h: 852, rad: 0, ...(o.cv || {}) });
  const top = o.top != null ? o.top : `<div class="ovt" style="left:14px;right:14px;top:54px"><span class="ovb sm">${ic("X", 20, "bold")}</span><i style="flex:1"></i><span class="pill-d" style="gap:16px;padding:0 14px">${ic("ArrowUUpLeft", 18, "bold")}${ic("ArrowUUpRight", 18, "bold")}${ic("Stack", 18)}${ic("Eye", 18)}</span><span class="pill-w" style="height:36px;font-size:14px">Paylaş</span></div>`;
  const bot = o.bot != null ? o.bot : `<div style="position:absolute;left:14px;right:14px;bottom:30px;display:flex;align-items:center;gap:10px;z-index:7">${D.audience("ph")}<i style="flex:1"></i><span class="ovb" style="background:#fff;color:#141826;width:52px;height:52px">${ic("Plus", 24, "bold")}</span></div>`;
  return E.phone(cv + (o.over || "") + top + bot + (o.extra || ""), 0.8);
}
const emptyCvText = (t) => `<div style="position:absolute;left:6cqw;right:6cqw;bottom:7cqh;text-align:center;font:600 3.4cqw/1.5 Inter;color:var(--t2)">${t}</div>`;
const C = {
  entry() {
    return {
      dd: E.deskApp("dark", { tray: E.tray("c", { ownHas: 1, hovOwn: 1 }), rows: D.deskRows("b", { n: 5 }), uvp: E.uvp("c", { ownHas: 1 }),
        overlay: `<div class="menu" style="left:92px;top:282px;width:236px">${mi("Play", "Hikâyeni gör", { w: "fill", small: "2" })}${mi("Plus", "Yeni hikâye ekle", { hl: 1, w: "bold" })}${mi("Eye", "Görenler", { small: "14" })}</div>` }),
      cd: "<b>Masaüstü, koyu.</b> Başlıkta her zaman <b>+ Ekle</b>. Kendi balonuna tıklayınca seçenek çıkar: Hikâyeni gör, Yeni hikâye ekle, Görenler. Yanlış dokunuşla görüntüleyici açılmaz.",
      dl: E.deskApp("light", { tray: E.tray("c", { empty: 1 }), rows: E.plainRows(5), uvp: E.uvp("c"), empty: 1,
        overlay: `<div class="menu" style="left:88px;top:548px">${mi("Circle", "Durum: Çevrimiçi", { small: "Değiştir" })}${mi("Plus", "Hikâye ekle", { hl: 1, w: "bold" })}${mi("User", "Profilini düzenle")}</div>` }),
      cl: "<b>Masaüstü, açık · boşken ve kullanıcı paneli.</b> Hiç hikâye yokken de başlıktaki <b>+ Ekle</b> görünür. Sol alttaki kendi avatarına tıklayınca açılan menünün ilk işi <b>Hikâye ekle</b>.",
      p1: E.appPhone(E.sohbetler("c", { ownHas: 1, extra: `<div class="ph-dim blur"></div><div style="position:absolute;left:16px;top:210px;z-index:24">${avatar(P.me, 66, { draft: "b", state: "own" })}</div><div class="lpmenu" style="left:16px;top:294px">${mi("Play", "Hikâyeni gör", { w: "fill", small: "2" })}${mi("Plus", "Yeni hikâye ekle", { hl: 1, w: "bold" })}${mi("Camera", "Kamerayı aç")}${mi("Eye", "Görenler", { small: "14" })}</div>` })),
      c1: "<b>iPhone, Sohbetler.</b> Kendi balonuna dokun = aynı küçük menü (uzun basmaya gerek yok); arka plan bulanıklaşır.",
      p2: E.phone(`<div style="position:absolute;inset:0;background:radial-gradient(60% 40% at 50% 30%,rgba(88,122,245,.3),transparent 70%),#0b0c12"></div><div class="ptop" style="justify-content:space-between"><span></span><span class="ovb sm">${ic("X", 20, "bold")}</span></div>
<div style="position:absolute;left:24px;right:24px;top:130px;color:#fff;text-align:center"><b style="font:800 24px Inter;display:block">Hikâyelerinin sonu</b><span style="font-size:14px;color:rgba(235,238,255,.74)">2 hikâye · toplam 14 kişi gördü</span></div>
<div style="position:absolute;left:0;right:0;top:220px;display:flex;justify-content:center;gap:14px">${[["lake", "14"], ["text", "9"]].map(([k, n]) => `<div style="position:relative;width:110px;height:196px;border-radius:14px;overflow:hidden" class="st">${k === "lake" ? `<div class="gi">${K.thumb("lake")}</div>` : K.story("text")}<span class="pill-d" style="position:absolute;left:8px;bottom:8px;height:26px;font-size:12px">${ic("Eye", 13, "fill")} ${n}</span></div>`).join("")}<div style="width:110px;height:196px;border-radius:14px;border:2px dashed rgba(255,255,255,.55);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:#fff;font:700 13px Inter"><span class="ovb" style="background:#4B68D1;border:0">${ic("Plus", 22, "bold")}</span>Yeni</div></div>
<div style="position:absolute;left:24px;right:24px;top:470px;display:grid;gap:10px"><span class="btn pri big">${ic("Plus", 16, "bold")} Yeni hikâye ekle</span><span class="btn gh" style="color:#fff">Kapat</span></div>`),
      c2: "<b>iPhone, kendi hikâyelerinin sonu.</b> Son hikâyeni geçince bir özet kartı: hikâyelerin (kaç kişi gördü) ve kesik çizgili <b>Yeni</b> kutusu.",
    };
  },
  start() {
    const empty = `<div class="tabs"><span class="on">Katmanlar</span><span>Ekle</span></div><div style="text-align:center;padding:90px 14px;color:var(--t2);font-size:13px;line-height:1.5"><span class="rb" style="margin:0 auto 12px;width:48px;height:48px">${ic("Stack", 22)}</span><b style="color:var(--t1);display:block;font-size:15px;margin-bottom:4px">Henüz katman yok</b>Ortadaki menüden başla ya da dosyayı tuvale sürükle.</div>`;
    const sub = [["Fire", "Seri", 182, 0, 205], ["Medal", "Rozet", 214, 0, 205], ["MusicNotes", "Şu an", 246, 0, 205]];
    return {
      dd: deskC("dark", { lp: empty, cv: { bg: "empty", over: emptyCvText("Dosya bırakabilir ya da Ctrl V ile yapıştırabilirsin") }, extra: radial(738, 360, 120, R6(""), { ring: 1 }) }),
      cd: "<b>Masaüstü, koyu.</b> Düzenleyici doğrudan açılır: solda Katmanlar paneli (boş), ortada tuval ve tuvalin üstünde yuvarlak menü: Fotoğraf, Kamera, Yazı, Çıkartma, Çizim, Kart. Üstte Düzenle / Önizle anahtarı.",
      dl: deskC("light", { lp: empty, cv: { bg: "empty", over: emptyCvText("Dosya bırakabilir ya da Ctrl V ile yapıştırabilirsin") }, extra: radial(738, 360, 120, [...R6("Kart"), ...sub], { ring: 1 }) }),
      cl: "<b>Masaüstü, açık · Kart açıldı.</b> Kart'a gelince dış halkada alt seçenekler: Seri, Rozet, Şu an.",
      p1: phC({ cv: { bg: "empty", over: `<div style="position:absolute;left:0;right:0;top:36%;text-align:center;color:#fff"><b style="font:800 7cqw Inter;display:block">Ne paylaşmak istersin?</b><span style="font:500 3.8cqw Inter;color:rgba(235,238,255,.74)">Seç ya da ekrana basılı tut</span></div>` }, bot: "",
        extra: radial(196, 712, 130, [["Images", "Fotoğraf", 180], ["Camera", "Kamera", 216], ["TextAa", "Yazı", 252], ["Sticker", "Çıkartma", 288], ["Scribble", "Çizim", 324], ["SquaresFour", "Kart", 360]], { ring: 0 }) }),
      c1: "<b>iPhone, başlangıç.</b> Ortadaki artıdan yelpaze gibi açılan seçenekler; başparmakla ulaşılır.",
      p2: phC({ cv: { layers: [] }, extra: `<div class="pill-d" style="position:absolute;left:50%;transform:translateX(-50%);top:420px;height:auto;padding:10px 14px;white-space:normal;width:280px;text-align:center;line-height:1.4;z-index:8">${ic("HandTap", 18)} Boş bir yere basılı tut: yeni katman ekle</div>` }),
      c2: "<b>iPhone, fotoğraf seçildi.</b> Fotoğraf ilk katman olur; ipucu bir kez görünür. Sağ alttaki artı aynı menüyü açar.",
    };
  },
  text() {
    return {
      dd: deskC("dark", { lp: lpLayers("cap"), cv: { layers: E.base({ cap: { sel: 1 }, sub: { y: 53 } }), over: E.guideV(50) }, extra: ctbText(523, 306) }),
      cd: "<b>Masaüstü, koyu.</b> Seçili katmanın hemen yanında küçük araç çubuğu: yazı tipi menüsü, renk, arka plan, hiza, boyut (− 28 +), kopyala, öne al, sil. Soldaki Katmanlar panelinde aynı katman vurgulu; sürükleyerek sırala, göz ile gizle, fotoğraf kilitli.",
      dl: deskC("light", { lp: lpLayers("sub"), hint: false, cv: { layers: [L.time(), L.cap(), L.sub({ sel: 1, x: 50, r: 0 }), L.men()], over: E.guideV(50, "pink") + `<div class="dist v" style="left:50%;top:37.5%;height:6.6%"><b>24 px</b></div>` },
        extra: ctbText(523, 392, { font: "Sade", color: 1, dot: "#fff", size: 22 }) + `<div class="pop" style="left:924px;top:300px;width:250px"><div class="oh">Yazı rengi</div><div class="pal" style="display:grid;grid-template-columns:repeat(6,1fr);gap:8px">${E.PAL.map((c, k) => `<i class="${k === 0 ? "on" : ""}" style="background:${c}"></i>`).join("")}<span class="eye">${ic("Eyedropper", 16)}</span></div><div class="oh">Hikâyedeki renkler</div>${E.pal(-1, { colors: ["#FFCF8A", "#9a4f8f", "#2a2f6b", "#ff9a6b"], noEye: 1 })}<div class="fld" style="margin-top:12px"><span style="display:flex;gap:8px;align-items:center"><i style="width:18px;height:18px;border-radius:5px;background:#fff;display:block"></i>#FFFFFF</span><span>${ic("Eyedropper", 16)}</span></div></div>` }),
      cl: "<b>Masaüstü, açık · renk ve aralık.</b> Renk noktası bir açılır kutu açar: palet, damlalık, hikâyedeki renkler, kod. İki katman arası pembe ölçüyle gösterilir (24 px), eşit aralıkta yapışır.",
      p1: phC({ cv: { layers: E.base({ cap: { sel: 1 } }), over: E.guideV(50) }, bot: "",
        extra: `<div class="ctb" style="left:50%;transform:translateX(-50%);top:176px"><span class="c on">Aa ${ic("CaretDown", 12, "bold")}</span><span class="c"><i class="dot" style="background:#141826"></i></span><span class="c">${ic("Rectangle", 17, "fill")}</span><span class="c">${ic("TextAlignCenter", 17)}</span><span class="c">${ic("Copy", 17)}</span><span class="c">${ic("DotsThree", 17, "bold")}</span></div><div class="cnr red" style="left:42px;top:266px">${ic("X", 15, "bold")}</div><div class="cnr blue" style="left:350px;top:242px">${ic("ArrowsClockwise", 15, "bold")}</div><div class="cnr" style="left:46px;top:322px">${ic("Copy", 15)}</div><div class="cnr blue" style="left:354px;top:300px">${ic("ArrowsOutSimple", 15, "bold")}</div>` }),
      c1: "<b>iPhone, seçili yazı.</b> Dört köşede eylem: sil (kırmızı), döndür, kopyala, tek parmakla büyüt. Üstte araç çubuğu; iki parmak hareketi de çalışır.",
      p2: phC({ cv: { layers: E.base(), dim: 1 }, bot: "", extra: `<div class="sheet-a" style="top:390px"><div class="grab"></div><h4>Katmanlar <span>5</span></h4>${LROWS("cap", { lift: "cap" })}</div>` }),
      c2: "<b>iPhone, Katmanlar.</b> Üst çubuktaki katman simgesi bu sayfayı açar; tutup sürükleyerek sırala, göz ile gizle.",
    };
  },
  stickers() {
    const addPanel = `<div class="tabs"><span>Katmanlar</span><span class="on">Ekle</span></div><div class="srch" style="margin-bottom:8px">${ic("MagnifyingGlass", 15)}Ara</div><div class="sh-sec" style="margin-top:6px">Etkileşim</div>${E.tiles(E.TILES.inter, { cols: 2, h: 80, on: "voice" })}<div class="sh-sec">Descall</div>${E.tiles(E.TILES.descall.slice(0, 4), { cols: 2, h: 80 })}`;
    return {
      dd: deskC("dark", { lp: addPanel, cv: { layers: E.base({ sub: false }), over: E.guideV(50) + E.guideH(62) + E.gchip(50, 70, "Bırak") },
        extra: `<div class="ghost" style="left:600px;top:478px"><div class="mini-st" style="width:340px">${E.stk("voice")}</div></div><div class="cursor" style="left:700px;top:520px">${ic("Cursor", 26, "fill")}</div>` }),
      cd: "<b>Masaüstü, koyu.</b> Sol panelin <b>Ekle</b> sekmesi çıkartma kitaplığı olur. Kutucuğu tuvale sürükle: bırakacağın yer kılavuzlarla gösterilir (burada Sesli sohbet daveti).",
      dl: deskC("light", { lp: lpLayers("poll", { add: [["poll", `<span class="th">${ic("ChartBar", 16, "fill")}</span>`, "Anket", "Bu akşam oyun gecesi?"]] }), cv: { layers: [...E.base({ men: { y: 86 } }), E.lay({ x: 50, y: 60, r: -2, sel: 1 }, E.stk("poll", { caret: 1 }))] },
        extra: `<div class="ctb" style="left:560px;top:500px"><span class="c">${ic("Palette", 17)} Stil</span><span class="sep"></span><span class="c on">${ic("ChartBar", 17)} Sonuçlar: Herkes</span><span class="sep"></span><span class="c">${ic("Copy", 17)}</span><span class="c red">${ic("Trash", 17)}</span></div>` }),
      cl: "<b>Masaüstü, açık · anket.</b> Anket yeni bir katman olarak eklenir, soru yerinde yazılır; araç çubuğunda stil ve sonuçları kimin göreceği.",
      p1: phC({ cv: { layers: E.base() }, bot: "", extra: `<div class="ph-dim" style="background:rgba(0,0,0,.35);z-index:8"></div>` + radial(196, 560, 96, [["TextAa", "Yazı", -90], ["Sticker", "Çıkartma", -30, 1], ["Scribble", "Çizim", 30], ["Images", "Fotoğraf", 90], ["SquaresFour", "Kart", 150], ["At", "Bahset", 210]], { ring: 1, hub: "Plus" }) }),
      c1: "<b>iPhone, basılı tut.</b> Boş bir yere basılı tutunca parmağın etrafında halka menü; parmağı kaydırıp bırakınca seçilir (Çıkartma).",
      p2: phC({ cv: { dim: 1, layers: [E.lay({ x: 50, y: 34, k: 1.4 }, E.stk("men", { name: "ay", caret: 1 }))] }, bot: "", top: `<div class="ovt" style="left:14px;right:14px;top:56px"><span class="ovb sm">${ic("Trash", 18)}</span><span class="done">Bitti</span></div>`,
        extra: `<div style="position:absolute;left:12px;right:12px;top:506px;display:flex;gap:8px;z-index:9"><span class="pill-w" style="height:38px;font-size:14px;padding:0 12px 0 5px">${avatar(P.ayse, 28, {})}Ayşe Yılmaz</span><span class="pill-d" style="height:38px;padding:0 12px 0 5px">${avatar(P.selin, 28, {})}Selin Aydın</span></div>${E.kbd("Bitti")}` }),
      c2: "<b>iPhone, Bahset.</b> @ yazarken klavyenin üstünde yalnızca arkadaşların çıkar; dokununca çıkartma adı alır.",
    };
  },
  draw() {
    const filtPop = `<div class="pop" style="left:924px;top:120px;width:252px"><div class="oh">Filtre</div>${E.filterThumbs("gunbatimi", { wrap: 1, ov: 1 })}<div style="margin-top:12px">${E.sld("Yoğunluk", 70, "70")}</div><div class="oh" style="margin-top:14px">Ayarla</div>${E.sld("Parlaklık", 56, "+12", { mid: 1 })}${E.sld("Kontrast", 50, "0", { mid: 1 })}${E.sld("Sıcaklık", 62, "+24", { mid: 1 })}</div>`;
    return {
      dd: deskC("dark", { lp: lpLayers("draw", { add: [["draw", `<span class="th" style="color:#2FC1FF">${ic("Scribble", 16, "bold")}</span>`, "Çizim 1", "Neon · çiziliyor"]] }), cv: { layers: E.base(), draw: true, over: E.brushRing(77, 27, 4) }, extra: ctbBrush(518, 84) }),
      cd: "<b>Masaüstü, koyu · Çizim.</b> Çizim kendi katmanını açar (solda Çizim 1). Tuvalin üstünde yüzen fırça çubuğu: 4 fırça, kalınlık, renk, damlalık, Bitti.",
      dl: deskC("light", { lp: lpLayers("photo"), hint: false, cv: { layers: E.base(), filter: "gunbatimi", over: `<div class="sel soft" style="inset:1.5cqw"></div>` },
        extra: `<div class="ctb" style="left:590px;top:620px"><span class="c">${ic("Crop", 17)} Kırp</span><span class="c on">${ic("MagicWand", 17, "fill")} Filtre</span><span class="c">${ic("Faders", 17)} Ayarla</span><span class="c">${ic("PaintBucket", 17)}</span><span class="c">${ic("ArrowsClockwise", 17)}</span></div>` + filtPop }),
      cl: "<b>Masaüstü, açık · fotoğraf katmanı seçili.</b> Fotoğraf da bir katman: seçince altta Kırp, Filtre, Ayarla, Arka plan rengi, Değiştir; filtre kutusu tuvalin yanında açılır.",
      p1: phC({ cv: { layers: E.base(), draw: true, over: E.brushRing(78, 27, 4) }, bot: `<div style="position:absolute;left:0;right:0;bottom:36px;display:flex;justify-content:center;z-index:7">${E.pal(3, { ov: 1 })}</div>`,
        top: `<div class="ovt" style="left:14px;top:54px"><span class="ovb sm">${ic("ArrowUUpLeft", 18, "bold")}</span></div>${ctbBrush(70, 54, { compact: 1 })}`, extra: E.vsl({ x: 352, y: 160, h: 260, pos: 60, bub: "" }) }),
      c1: "<b>iPhone, Çizim.</b> Üstte yüzen fırça çubuğu, sağda kalınlık, altta palet; sol üstte geri al.",
      p2: phC({ cv: { shrink: 1, bgColor: "#3a2a5e", layers: [], over: `<div class="sel" style="inset:16cqh 6cqw"><i class="h tl"></i><i class="h tr"></i><i class="h bl"></i><i class="h br"></i><i class="rot"></i></div>` + E.touch(22, 30) + E.touch(78, 70) + E.gchip(50, 12, "Sığdır · 0°", "dark") }, bot: "",
        extra: `<div class="pop" style="left:14px;right:14px;bottom:100px;padding:10px 12px"><div style="display:flex;align-items:center;gap:8px;font:700 13px Inter">Arka plan<i style="flex:1"></i><span class="pill-d" style="height:30px">Bulanık</span>${E.pal(2, { colors: ["#000000", "#FFFFFF", "#3a2a5e", "#FF4FA3"] })}</div></div><div class="ctb" style="left:50%;transform:translateX(-50%);bottom:34px"><span class="c">${ic("Crop", 17)} Kırp</span><span class="c">${ic("MagicWand", 17)} Filtre</span><span class="c">${ic("Faders", 17)}</span><span class="c on">${ic("PaintBucket", 17, "fill")}</span></div>` }),
      c2: "<b>iPhone, fotoğrafı yerleştir.</b> Fotoğraf da iki parmakla küçülür / döner; boş kalan alanın rengi alttaki kutudan seçilir.",
    };
  },
  share() {
    const reply = `<div style="position:absolute;left:3cqw;right:3cqw;bottom:3cqw;height:11cqw;border-radius:6cqw;border:.4cqw solid rgba(255,255,255,.5);display:flex;align-items:center;padding:0 4cqw;font:500 3.6cqw Inter;color:rgba(255,255,255,.85);z-index:4">Yanıtla...</div>`;
    const thumbs = [["lake", "14"], ["text", "9"], ["photo", "yeni"]];
    return {
      dd: deskC("dark", { preview: 1, hint: false, lp: `<div class="oh" style="margin-top:2px">Önizleme</div><div class="seg full"><span class="on">${ic("DeviceMobile", 14)} Telefon</span><span>${ic("Monitor", 14)} Masaüstü</span></div><div class="note">${ic("Info", 14)} Arkadaşların böyle görür: tutamaçlar ve gizli katmanlar görünmez.</div><div class="oh">Paylaşmadan önce</div>${SHARE_ROWS()}`,
        cv: { layers: E.base(), over: E.viewerChrome() + reply } }),
      cd: "<b>Masaüstü, koyu · Önizle.</b> Üstteki anahtar Önizle'de: tuval arkadaşının göreceği gibi (ilerleme, yanıt alanı). Sol panel son kontrole döner; Paylaş sağ üstte.",
      dl: E.deskApp("light", { tray: E.tray("c", { ownHas: 1, hovOwn: 1 }), rows: D.deskRows("b", { n: 5 }), uvp: E.uvp("c", { ownHas: 1 }),
        overlay: `<div class="pn" style="left:92px;top:262px;width:330px;z-index:20"><div class="pn-h">Hikâyelerin <span>3 · en eskisi 21 sa sonra silinir</span></div><div style="display:flex;gap:10px;margin-top:8px">${thumbs.map(([k, n]) => `<div style="position:relative;width:62px;height:110px;border-radius:10px;overflow:hidden" class="st">${k === "text" ? K.story("text") : `<div class="gi">${K.thumb(k)}</div>`}<span class="pill-d" style="position:absolute;left:4px;bottom:4px;height:22px;padding:0 7px;font-size:11px">${ic("Eye", 11, "fill")} ${n}</span></div>`).join("")}<div style="width:62px;height:110px;border-radius:10px;border:2px dashed var(--brand-hi);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:var(--brand-hi);font:700 12px Inter">${ic("Plus", 18, "bold")}Yeni</div></div></div>` }),
      cl: "<b>Masaüstü, açık · paylaşıldı.</b> Kendi balonuna tıklayınca hikâyelerin küçük kartlarla (kaç kişi gördü) ve yanında <b>Yeni</b> kutusu.",
      p1: phC({ cv: { layers: E.base(), over: E.viewerChrome().replace('class="pvw-chrome"', 'class="pvw-chrome" style="top:16cqw"') + reply.replace("bottom:3cqw", "bottom:24cqw") },
        top: `<div class="ovt" style="left:14px;top:118px"><span class="pill-d">${ic("CaretLeft", 14, "bold")} Düzenle</span></div>`,
        bot: `<div style="position:absolute;left:14px;right:14px;bottom:30px;display:flex;align-items:center;gap:10px;z-index:7">${D.audience("ph")}<i style="flex:1"></i><span class="pill-w">Paylaş</span></div>` }),
      c1: "<b>iPhone, önizle.</b> Arkadaşının ekranı gibi; Düzenle ile geri dön, Paylaş ile gönder.",
      p2: phC({ cv: { layers: E.base(), dim: 1 }, top: "", bot: "", extra: `<div class="lpmenu" style="left:12px;right:12px;bottom:34px;width:auto;padding:8px"><div style="padding:10px 10px 12px"><b style="font:800 17px Inter;display:block">Hikâyeden çıkılsın mı?</b><span style="font-size:13.5px;color:rgba(235,238,255,.74)">Taslağı saklarsan sonra devam edebilirsin.</span></div>${mi("FloppyDisk", "Taslak olarak sakla", { hl: 1 })}${mi("Trash", "Taslağı sil", { red: 1 })}${mi("X", "Vazgeç")}</div>` }),
      c2: "<b>iPhone, çıkarken.</b> X'e basınca alttan seçenekler: Taslak olarak sakla, Taslağı sil, Vazgeç.",
    };
  },
};

window.EDRAFTS = { a: A, b: B, c: C, ZD };
})();
