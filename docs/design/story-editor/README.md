# Hikâye oluşturma (düzenleyici + Hikâye ekle düğmesi): 3 taslak

Tarih: 15 Aralık 2026. Yalnızca taslak; uygulama koduna dokunulmadı.

İki istek için: (1) hikâye düzenleyici Instagram kadar gelişmiş olsun (yazı taşınsın, büyüsün, dönsün; birden çok katman, çıkartma, çizim, filtre, kırpma), (2) **Hikâye ekle** düğmesi her zaman bulunsun. Bugün kendi balonun yalnızca hikâyen yokken düzenleyiciyi açıyor; hikâyen varken ikincisini eklemenin yolu yok, boş şeritte de düğme görünmüyor.

Hepsi tek sayfada: `drafts.html` (A / B / C bölümleri). Her taslakta 6 ekran, her ekranda masaüstü koyu + masaüstü açık + iki iPhone (393 x 852) koyu durumu:

1. **Hikâye ekle giriş noktaları** (`entry`): masaüstü şerit, kullanıcı paneli, boş şerit (ekran görüntündeki durum), kendi hikâyen; iPhone Sohbetler.
2. **Oluşturma başlangıcı** (`start`): kamera, dosya / galeri, yazı, kartlar.
3. **Yazı düzenleme** (`text`): birden çok yazı katmanı, köşe ve döndürme tutamaçları, kılavuzlar, yazı tipi, renk + damlalık, arka plan, hiza, boyut, sürükle-çöpe-at.
4. **Çıkartmalar** (`stickers`): Bahset, Soru, Anket, Tepki ölçer, Geri sayım, Sesli sohbet daveti, Şu an, Seri, Rozet, Saat, Tarih, Sözcük, süsler.
5. **Çizim, filtre ve kırpma** (`draw`): 4 fırça, renk, 7 filtre + ayarlar, kırp / döndür / aynala, sığdır ve medya arka plan rengi.
6. **Önizleme ve paylaş** (`share`): son kontrol (kim görür, 24 saat, bildirim gidenler), yükleme, taslak.

Görseller (`node render.cjs` ile üretilir): `draft-a.png`, `draft-b.png`, `draft-c.png` (taslağın tamamı, 2x) ve ekran ekran `draft-<a|b|c>-<entry|start|text|stickers|draw|share>.png`.

**Not:** Bu ortamda tarayıcı indirmesi engelli olduğu için (Playwright'ın Chromium indirme adresi kapalı, diskte Chrome yok) PNG'ler henüz üretilemedi. Chrome olan bir bilgisayarda:

```
cd docs/design/story-editor
npm i playwright            # bir kez, başka bir klasörde de olabilir
npx playwright install chromium
node render.cjs             # ya da: node render.cjs b
```

`PLAYWRIGHT` (playwright paketinin yolu) ve `CHROME` (Chrome / Chromium yolu) ortam değişkenleriyle başka kurulum kullanılabilir. `drafts.html` doğrudan tarayıcıda da açılır; `drafts.html?draft=b` yalnız B'yi gösterir.

Dosyalar: `base.css`, `kit.js`, `base-drafts.js` uygulama içi hikâye taslaklarının (`../in-app-stories/`) kopyası (aynı kişiler, halkalar, pencere ve iPhone çerçevesi), `icons.js` uygulamanın kendi `@phosphor-icons/react` 2.1.10 paketinden `gen-icons.cjs` ile çıkarıldı. Yeni parçalar: `editor.css`, `ekit.js` (tuval, katmanlar, çıkartmalar, palet, klavye), `edrafts.js` (A / B / C ekranları), `epage.js` (sayfa).

Ortak kurallar: hikâyeyi yalnızca kabul edilmiş arkadaşlar görür, 24 saat sonra silinir; "Sadece arkadaşların görür · 24 saat" her paylaşım ekranında yazılı. Her taslakta aynı örnek hikâye: Moda'da gün batımı fotoğrafı, iki yazı katmanı ("Moda'da gün batımı", "21:00 sesli sohbet?"), saat çıkartması ve @Ayşe; böylece karşılaştırılan şey yalnızca araçların yeri ve davranışı. Ortak araç seti: en çok 20 katman; her katman sürükle / büyüt / döndür (fare: köşe ve döndürme tutamacı, telefon: iki parmak), ortaya ve kenarlara yapışan kılavuzlar, sürükle-çöpe-at, geri al / yinele, kopyala, öne / arkaya al; 6 yazı tipi (Kalın, Sade, Daktilo, Klasik, Neon, Yumuşak), 9 renk + damlalık, yazı arka planı Yok / Dolu / Yarı saydam; 4 fırça (Kalem, Fosforlu, Neon, Silgi); 7 filtre (Normal, Gün batımı, Soğuk, Sıcak, Siyah beyaz, Soluk, Canlı) + yoğunluk + 5 ayar. Bahset yalnızca arkadaşları listeler ve o kişiye bildirim gider. GIF ve konum çıkartması yok, emoji ve üçüncü taraf logosu yok (Şu an kartında genel nota / kumanda ikonu), yazı Inter, ikonlar Phosphor, metin kontrastı en az 4.5:1.

## A · Sağ ray
- **Fikir:** Bugünkü düzenleyiciyi (B "Tam ekran") büyütür, Instagram'a en yakın. Tuvalin sağındaki dikey araç rayı kalır ve çoğalır: Yazı, Çıkartma, Çizim, Filtre, Kırp, Önizle, Kaydet. Masaüstünde seçilen aracın ayarları sağdaki kartta (bugünkü kart gibi); telefonda Instagram'daki tam ekran modlar: yazarken arka plan kararır, klavyenin üstünde yazı tipleri, solda boyut çubuğu, üstte hiza / renk çarkı / yazı arka planı; çıkartma rafı alttan bulanık sayfa. Hikâye ekle: şeritteki kendi balonunda **+** her zaman durur (fotoğrafa tıkla = hikâyeni gör, **+**'ya tıkla = yeni hikâye), kullanıcı panelinde mikrofonun solunda mavi **+**, kendi hikâyeni izlerken sağ üstte **Yeni hikâye**, boş şeritte **Hikâye ekle** düğmesi.
- **Renkler:** siyah sahne #0b0c12 (açık temada #eef1f8), kart #171925 / beyaz, seçili araç #4B68D1, hizalama kılavuzu #4FD1FF, açı kılavuzu #FF4FA3.
- **Hareket:** ray öğesine basınca kart yerinde değişir (0,18 sn soldurma); katman sürüklenirken çöp kutusu alttan yükselir, üstüne gelince büyür ve kırmızı olur; kılavuza yaklaşınca yapışır (telefonda hafif titreşim); Reduce Motion'da yalnızca soldurma.
- **Artı:** bu düzen Instagram'dan zaten biliniyor; bugünkü koddan en kısa yol (ray, sağ kart, mod şeridi, kamera zaten var), yani "birebir ve hatasız" yapmak en kolay olanı; masaüstünde bir aracın tüm ayarları tek bakışta.
- **Eksi:** sağdaki kart çok şey taşır, çıkartma rafında kaydırma gerekir; katman listesi yok, üst üste binen küçük katmanları seçmek zorlaşabilir.

## B · Alt dok
- **Fikir:** Araçlar tuvalin altında sabit bir dokta: Yazı, Çıkartma, Çizim, Filtre, Ayarla, Kırp, Katmanlar. Bir araca basınca masaüstünde sağda, telefonda alttan sekmeli bir sayfa açılır (ör. Yazı: Yazı tipi / Renk / Arka plan / Hiza). Başlangıç bir **Hikâyene ekle** penceresi (Kamera, Yazı, Seri, Rozet, Şu an kutucukları, sürükle-bırak, son dosyalar, birden çok seçim: her dosya ayrı hikâye); bitiş bir **Son kontrol** sayfası; kapatırken **Taslak olarak sakla**, taslaklar başlangıç ekranının en üstünde. Hikâye ekle: şeridin ilk hücresi ayrı bir **Yeni** düğmesi (kendi halkan yanında "Hikâyen"), MESAJLAR artısında **Hikâye ekle**, telefonda Sohbetler başlığında kamera, kendi hikâyende sol altta **Yeni**.
- **Renkler:** aynı siyah sahne, dok ve sayfalar #171925 / beyaz, seçili araç #4B68D1, damlalık büyüteci beyaz halka, silme kırmızısı #FF453A.
- **Hareket:** sayfa yandan / alttan yayla kayar (0,28 sn), sekmeler yatay kayar; katman sürüklenirken dok aşağı iner, yerine çöp kutusu çıkar.
- **Artı:** en düzenli ve öğrenmesi kolay; telefonda her şey başparmak bölgesinde; "gör" ve "ekle" hiç karışmaz; taslak, çoklu seçim ve paylaşmadan önce kontrol gibi eksikleri de kapatır.
- **Eksi:** bir ayar için iki adım (araç + sekme); sayfa açıkken telefonda tuvalin altı kapanır; en çok ekran ve kod bu taslakta (başlangıç penceresi, taslaklar).

## C · Bağlamsal
- **Fikir:** Canva / Figma gibi. Masaüstünde solda **Katmanlar** paneli (sırala, göz ile gizle, fotoğraf kilitli) ve **Ekle** sekmesi (çıkartmalar tuvale sürüklenir); ayarlar seçili katmanın hemen yanında küçük bir araç çubuğunda (yazı tipi, renk, arka plan, hiza, − boyut +, kopyala, öne al, sil); iki katman arası pembe ölçü. Yeni katman tuvalin ortasındaki yuvarlak menüyle eklenir (telefonda boş yere basılı tutunca parmağın etrafında; telefonda seçili yazının köşelerinde sil / döndür / kopyala / büyüt). Fotoğraf da bir katman. Üstte Düzenle / Önizle anahtarı. Hikâye ekle: şerit başlığında her zaman **+ Ekle**, kendi balonuna tıklayınca Gör / Yeni hikâye ekle / Görenler menüsü, kullanıcı paneli menüsünde **Hikâye ekle**, kendi hikâyelerinin sonunda **Yeni** kartı.
- **Renkler:** siyah sahne, yüzen çubuklar koyu cam #16182A (açık temada da koyu kalır, okunurluk için), kılavuz #4FD1FF, aralık ölçüsü #FF4FA3.
- **Hareket:** yuvarlak menü merkezden açılır (öğeler 30 ms arayla), araç çubuğu katmanı izler ve sürüklerken soluklaşır, Önizle anahtarı tutamaçları söndürür.
- **Artı:** çok katmanda en rahat olanı: seçmek, sıralamak, gizlemek kolay; ayar tam düzenlediğin yerin yanında; masaüstünde en güçlüsü.
- **Eksi:** Instagram'dan gelen kullanıcıya en yabancı; basılı tutma bir ipucu ister; yüzen çubuklar küçük ekranda tuvalin bir kısmını kapatabilir; katman paneli ve yuvarlak menü yeni kod demek.

## Öneri
**A · Sağ ray.** İstediğin şey "Instagram kadar gelişmiş" ve A bunun en tanıdık hâli; bugünkü düzenleyicinin üstüne kurulduğu için (ray, sağ kart, mod şeridi, kamera duruyor) birebir ve hatasız yapması en kolay ve en az riskli olanı. Ekleme sorununu da en doğrudan çözer: kendi balonundaki **+** hiç kaybolmaz, kullanıcı panelinde de ayrı bir **+** var. Katman sayısı çok artarsa C'deki Katmanlar paneli, taslak ihtiyacı çıkarsa B'deki "Taslak olarak sakla" sonradan A'ya eklenebilir.
