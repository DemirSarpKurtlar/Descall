# Mağaza (masaüstü, tam sayfa) taslakları

Sol menüde Mağaza'ya tıklayınca açılan büyük mağaza ekranı için üç yön. Sunucu şeridi (72 px)
ve ana sütun (296 px, 1024 px'te 272 px) `docs/design/desktop-nav/draft-a.html` ile birebir
aynı; Mağaza satırı seçili, mağaza sohbet alanının yerini alıyor. Platform: Tauri masaüstü ve
tabletler. Sadece taslak, uygulama koduna dokunulmadı.

Üçünde ortak olanlar:

- Bütün güncel kategoriler (14): Bannerlar, Avatar Efektleri, Kart Renkleri, Temalar, Ülkeler,
  İsim Efektleri, Balonlar, Durum Işıkları, Auralar, Yazma Efektleri, Tepkiler, Arama
  Kaplamaları, Ses Kutuları, Katılma Sesleri. Kaldırılan kategoriler (profil rozetleri, profil
  arka planları, unvanlar, avatar çerçeveleri, ses paketleri) hiçbir yerde yok.
- Ürün adları, fiyatlar ve setler mağaza kataloğundan (Kar Feneri, Kuzey Işığı, Gece Limanı,
  Neon Çarşı ...); nadirlik Yaygın / Nadir / Destansı / Efsanevi / Mitik.
- DesCoin bakiyesi (+ Kazan), "Sende" / "Kuşanılı" durumları, indirim rozeti (-%25, -%30),
  YENİ rozeti, kartlarda hover (Önizle / Al) ve klavye odağı halkası, 10 dakikalık iade notu.
- Emoji yok; bayraklar basit SVG şekilleri, ikonlar Phosphor çizgileri (satır içi SVG).
- Ekran boyu 800 px'in altındaysa şeritteki Yönetici Paneli kutusu gizleniyor (1024 x 768'de
  şerit taşmasın diye).

## Taslak A · Vitrin rafları

Discord Mağazası'na en yakın yön. Üstte büyük bir set vitrini (karusel: Kar Feneri, sayaç,
set indirimi, profil kartı ve sohbet balonu üzerinde canlı görünüm), altında "Öne çıkanlar"
(Tümü / Yeni / İndirimde) ve her kategori için yatay raflar. Kategoriler üstte çip satırı.

- Satın alma: ortada pencere karartmalı onay penceresi (Önce / Sonra önizleme, fiyat, indirim,
  kalan bakiye, "Satın alınca hemen kuşan", Hediye et).
- Durumlar: Mağaza, Satın alma, Yükleniyor (iskelet), Boş arama ("mor kedi" + öneriler).
- 1024 px: arama ve envanter ikona, bakiye kısa, karuseldeki canlı görünüm gizli, öne
  çıkanlar ve raflar yatay kaydırma (sağ kenarda solma).

## Taslak B · Katalog ve canlı önizleme

Mağaza panelinin içinde solda kendi alt menüsü (Vitrin: Öne çıkanlar, Yeni gelenler,
İndirimde, Setler; Kozmetikler: 14 kategori sayılarıyla; altta Envanterim), ortada ızgara
katalog, sağda sabit "Önizleme" paneli: profil kartın, sohbet satırın ve ses kutun üzerinde
seçili ürün, şu an kuşanılı olanla karşılaştırma, aynı setin diğer parçaları.

- Satın alma: sağ panel yerinde onay adımına dönüşüyor (pencere karartması yok): fiyat,
  bakiye, sonra kalan, "Hemen kuşan", "Arkadaşlarıma göster".
- Durumlar: Mağaza, Satın alma, Yükleniyor, Boş liste (Katılma Sesleri + "Sende" filtresi).
- 1024 px: alt menü sadece ikon (58 px), önizleme 252 px, ızgara 2 sütun.

## Taslak C · Haftalık vitrin

Dergi gibi bir vitrin: tarih satırı ve "Bu haftanın vitrini" başlığı, büyük mozaik (Kar
Feneri seti, Kutup Gecesi -%30, Neon Çarşı, 245 bayraklı Ülkeler kutusu), ikonlu kategori
çipleri ve gerçek filtreler (Fiyat aralığı, Sende olanları gizle, Yeni, İndirimde, sıralama,
sonuç sayısı) üstünde 5 sütunlu yoğun ızgara.

- Deneme kabini: kartlarda "Dene"; seçilenler sağdan açılan çekmecede profil kartında, sohbet
  balonunda ve ses kutusunda birlikte görünür, set ilerlemesi, toplam, "Görünümü kaydet",
  "Hepsini al". Satın alma = çekmecenin onay adımı (ürün başına onay kutusu).
- Durumlar: Mağaza, Deneme kabini, Satın alma, Yükleniyor, Boş sonuç (filtreler çok dar:
  "En çok 1.300 yap" / "Filtreleri temizle" + "Aralığın hemen dışında" önerileri).
- 1024 px: mozaik yığılıyor (set tam genişlik, üç küçük kutu altında), ızgara 3 sütun,
  kabin ve envanter düğmeleri ikon.

## Dosyalar

- `draft-a.html`, `draft-b.html`, `draft-c.html`: tek dosya, ağ isteği yok. Alttaki
  anahtarla durum ve tema değişir (`?state=home|buy|loading|empty|try&theme=dark|light`).
- `draft-<x>-<durum>-<tema>.png`: 1440 x 900, `-1024` ekli olanlar 1024 x 768.
- `build/`: taslakları üreten betikler. Yeniden üretmek için:

```
node docs/design/desk-store/build/build.cjs
PLAYWRIGHT_CORE=<playwright-core yolu> node docs/design/desk-store/build/shots.cjs [a|b|c]
```
