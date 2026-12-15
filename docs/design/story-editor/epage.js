/* Story editor drafts: page assembly (3 drafts x 6 screens, each desktop dark + desktop light + 2 iPhone states). */
(function () {
"use strict";
const { ic } = K;
const X = window.EDRAFTS;
const ZD = X.ZD;
const zoomWin = (html) => `<div class="zw" style="width:${1200 * ZD}px;height:${760 * ZD}px"><div style="zoom:${ZD}">${html}</div></div>`;
const fig = (html, cap) => `<div class="fig">${html}<div class="cap">${cap}</div></div>`;
const SCREENS = [
  ["entry", "Ekran 1", "Hikâye ekle giriş noktaları", "Masaüstü şerit, kullanıcı paneli, kendi hikâyen; iPhone Sohbetler"],
  ["start", "Ekran 2", "Oluşturma başlangıcı", "Kamera, galeri / dosya, yazı, kartlar"],
  ["text", "Ekran 3", "Yazı düzenleme", "Birden çok yazı katmanı, tutamaçlar, kılavuzlar, yazı tipi, renk, arka plan"],
  ["stickers", "Ekran 4", "Çıkartmalar", "Bahset, soru, anket, geri sayım, sesli sohbet, şu an, seri, rozet, süs"],
  ["draw", "Ekran 5", "Çizim, filtre ve kırpma", "Fırçalar, renk, filtreler, ayarlar, kırp / döndür, medya arka planı"],
  ["share", "Ekran 6", "Önizleme ve paylaş", "Son kontrol, yükleme, taslak"],
];
const INFO = {
  a: { name: "Sağ ray", color: "linear-gradient(135deg,#587AF5,#2FC1FF)", sw: ["#0b0c12", "#171925", "#4B68D1", "#4FD1FF", "#FF4FA3"],
    sum: "Bugünkü düzenleyiciyi (B \"Tam ekran\") büyütür, Instagram'a en yakın.",
    bul: [
      ["Fikir", "Tuvalin sağındaki dikey araç rayı kalır ve çoğalır: Yazı, Çıkartma, Çizim, Filtre, Kırp, Önizle, Kaydet. Masaüstünde seçilen aracın ayarları sağdaki kartta; telefonda Instagram'daki gibi tam ekran modlar (yazarken klavye üstünde yazı tipleri, solda boyut çubuğu). Ekleme: şeritteki kendi balonunda <b>+</b> her zaman durur, kullanıcı panelinde ayrıca mavi <b>+</b>."],
      ["Renkler", "Siyah sahne #0b0c12 (açık temada #eef1f8), kart #171925 / beyaz, seçili araç #4B68D1, hizalama kılavuzu #4FD1FF, açı kılavuzu #FF4FA3."],
      ["Hareket", "Ray öğesine basınca kart yerinde değişir (0,18 sn soldurma). Katman sürüklenirken çöp kutusu alttan yükselir, üstüne gelince büyür ve kırmızı olur. Kılavuza yaklaşınca yapışır (telefonda hafif titreşim). Reduce Motion'da yalnızca soldurma."],
      ["Artı", "Kullanıcı bu düzeni Instagram'dan biliyor; bugünkü koddan en kısa yol (ray, kart, mod şeridi zaten var); masaüstünde bir aracın tüm ayarları tek bakışta."],
      ["Eksi", "Sağdaki kart çok şey taşır, çıkartma rafında kaydırma gerekir; katman listesi yok, üst üste binen küçük katmanları seçmek zorlaşabilir."],
    ] },
  b: { name: "Alt dok", color: "linear-gradient(135deg,#9B5CFF,#587AF5)", sw: ["#0b0c12", "#171925", "#4B68D1", "#FFCF8A", "#FF453A"],
    sum: "Araçlar tuvalin altında sabit bir dokta, ayarlar sekmeli sayfalarda.",
    bul: [
      ["Fikir", "Dok: Yazı, Çıkartma, Çizim, Filtre, Ayarla, Kırp, Katmanlar. Bir araca basınca masaüstünde sağda, telefonda alttan sekmeli bir sayfa açılır. Başlangıç bir <b>Hikâyene ekle</b> penceresi (kamera, yazı, kartlar, son dosyalar, birden çok seçim); bitiş bir <b>Son kontrol</b> sayfası; taslaklar saklanır. Ekleme: şeridin ilk hücresi ayrı bir <b>Yeni</b> düğmesi, Sohbetler başlığında kamera."],
      ["Renkler", "Aynı siyah sahne, dok ve sayfalar #171925 / beyaz, seçili araç #4B68D1, damlalık büyüteci beyaz halka, silme kırmızısı #FF453A."],
      ["Hareket", "Sayfa yandan / alttan yayla kayar (0,28 sn), sekmeler yatay kayar. Katman sürüklenirken dok aşağı iner, yerine çöp kutusu çıkar."],
      ["Artı", "En düzenli ve öğrenmesi kolay; telefonda her şey başparmak bölgesinde. \"Gör\" ve \"ekle\" hiç karışmaz. Taslak, çoklu seçim ve paylaşmadan önce kontrol gibi eksikleri de kapatır."],
      ["Eksi", "Bir ayar için iki adım (araç + sekme); sayfa açıkken telefonda tuvalin altı kapanır; en çok ekran ve kod bu taslakta."],
    ] },
  c: { name: "Bağlamsal", color: "linear-gradient(135deg,#FF4FA3,#9B5CFF)", sw: ["#0b0c12", "#16182A", "#4B68D1", "#4FD1FF", "#FF4FA3"],
    sum: "Canva / Figma gibi: katman paneli ve seçili katmanın yanında beliren araçlar.",
    bul: [
      ["Fikir", "Masaüstünde solda <b>Katmanlar</b> (sırala, gizle, kilitle) ve <b>Ekle</b> sekmesi; ayarlar seçili katmanın hemen üstünde küçük bir çubukta. Yeni katman yuvarlak menüyle eklenir (telefonda boş yere basılı tutunca parmağın etrafında). Fotoğraf da bir katman. Ekleme: başlıkta her zaman <b>+ Ekle</b>, kendi balonuna tıklayınca Gör / Ekle menüsü, kendi hikâyelerinin sonunda <b>Yeni</b> kartı."],
      ["Renkler", "Siyah sahne, yüzen çubuklar koyu cam #16182A (açık temada da koyu kalır, okunurluk için), kılavuz #4FD1FF, aralık ölçüsü #FF4FA3."],
      ["Hareket", "Yuvarlak menü merkezden açılır (öğeler 30 ms arayla), araç çubuğu katmanı izler ve sürüklerken soluklaşır, Önizle anahtarı tutamaçları söndürür."],
      ["Artı", "Çok katmanda en rahat: seçmek, sıralamak, gizlemek kolay; ayar tam düzenlediğin yerin yanında; masaüstünde en güçlüsü."],
      ["Eksi", "Instagram'dan gelen kullanıcıya en yabancı; basılı tutma ipucu ister; yüzen çubuklar küçük ekranda tuvalin bir kısmını kapatabilir."],
    ] },
};
function section(d) {
  const I = INFO[d];
  const drafts = X[d];
  const screens = SCREENS.map(([k, no, title, desc]) => {
    const s = drafts[k]();
    return `<div class="scr" id="${d}-${k}"><div class="scr-h"><span class="no">${no}</span><h3>${title}</h3><span class="d">${desc}</span></div>
<div class="r1">${fig(zoomWin(s.dd), s.cd)}${fig(s.p1, s.c1)}</div><div class="r2">${fig(zoomWin(s.dl), s.cl)}${fig(s.p2, s.c2)}</div></div>`;
  }).join("");
  return `<section class="draft" id="draft-${d}"><div class="dh"><div class="letter" style="background:${I.color}">${d.toUpperCase()}</div><div><h2>${d.toUpperCase()} · ${I.name}</h2><div class="sum">${I.sum}</div>
<ul class="bul">${I.bul.map(([k, v]) => `<li><b>${k}</b>${v}</li>`).join("")}</ul><div class="swatches">${I.sw.map((c) => `<i style="background:${c}"></i>`).join("")}<span>${I.sw.join(" · ")}</span></div></div></div>${screens}</section>`;
}
const intro = `<div class="intro"><h1>Hikâye oluşturma: 3 taslak</h1>
<p>Tarih: 15 Aralık 2026. Yalnızca taslak, uygulama koduna dokunulmadı. İki istek: hikâye düzenleyici Instagram kadar gelişmiş olsun (yazı taşınsın, büyüsün, dönsün; çok katman, çıkartma, çizim, filtre) ve <b>Hikâye ekle</b> düğmesi her zaman bulunsun (bugün hikâyen varken ikincisini ekleyecek yer yok). Her ekran: masaüstü koyu, masaüstü açık ve iki iPhone (393 x 852) koyu durumu.</p>
<div class="rules"><div><b>Ortak araçlar</b>En çok 20 katman, her katman sürükle / büyüt / döndür (fare: köşe ve döndürme tutamacı, telefon: iki parmak), ortaya ve kenarlara yapışan kılavuzlar, sürükle-çöpe-at, geri al / yinele (Ctrl Z / Ctrl Shift Z), katman kopyala, öne al / arkaya al.</div>
<div><b>Yazı, çizim, filtre</b>6 yazı tipi (Kalın, Sade, Daktilo, Klasik, Neon, Yumuşak), 9 renk + damlalık, yazı arka planı Yok / Dolu / Yarı saydam, hiza, boyut. 4 fırça (Kalem, Fosforlu, Neon, Silgi). 7 filtre + yoğunluk, 5 ayar. Kırp, döndür, aynala, sığdır / doldur ve medya arka plan rengi.</div>
<div><b>Çıkartmalar ve gizlilik</b>Bahset (yalnız arkadaşlar), Soru, Anket, Tepki ölçer, Geri sayım, Sesli sohbet daveti, Şu an, Seri, Rozet, Saat, Tarih, Sözcük, Phosphor süsleri. GIF ve konum yok, emoji ve üçüncü taraf logosu yok. Hikâyeyi yalnızca arkadaşlar görür, 24 saat; bu her ekranda yazılı.</div></div>
<div class="nav"><a href="#draft-a">A · Sağ ray</a><a href="#draft-b">B · Alt dok</a><a href="#draft-c">C · Bağlamsal</a></div></div>`;
const Q = new URLSearchParams(location.search);
const only = Q.get("draft");
document.getElementById("root").innerHTML = `<div class="page">${only ? "" : intro}${["a", "b", "c"].filter((d) => !only || d === only).map(section).join("")}</div>`;
})();
