# Mağaza ana sayfası: boş alanı doldurma taslakları

Sahip bildirimi: geniş pencerede (2000 x 1240) mağaza ana sayfasında Günün ürünleri'nin altı,
pencerenin yaklaşık %60'ı, boş kalıyor ("burası çok boş"). Üç farklı çözüm. Hepsi kurala uyuyor:
sadece Market 2.0'ın şu an sattığı şeyler (bugünün 4 vitrin kartı, bu dönemin 2 setinin 9'ar
parçası, açıkken gece pazarı kartları); kategori rafı, kategori çipi, "Öne çıkanlar" ya da
katalog yok. Emoji yok, ikonlar Phosphor çizgileri. Görseller gerçek katalog çizimleri (Derin
Işıltı ve Kar Feneri çerçeve / afiş / rozet, Kalp Atışı, Muhafız, Atom rozetleri). Gece pazarı
üçünde de kapalı ("22:00'de açılır", açılmasına 4 sa 27 dk), vitrin "6 sa 27 dk sonra yenilenir".
Sadece taslak; uygulama koduna dokunulmadı.

## Taslak A · Set panoları

- Bugünkü sayfa aynen kalıyor (set vitrini + Günün ürünleri), altına "Bu dönemin setleri" geliyor.
- İki set yan yana büyük pano: üstte setin afişi, adı, "13 gün 6 sa kaldı"; altında 9 parça
  3 x 3 liste (küçük görsel, ad, tür, fiyat).
- Pano altında set fiyatı (5.670 üstü çizili, 4.252, %25 set indirimi), Üzerimde dene, Seti incele.
- En altta tek satır gece pazarı şeridi: saat, kart / hak / indirim bilgisi, geri sayım.
  1440 px'te panolar alt alta dizilir.

## Taslak B · Ekranla büyüyen vitrin

- Yeni bölüm eklemek yerine aynı içerik pencereyle büyüyor: set vitrini ve bugünün kartları
  pencere yüksekliğine göre uzuyor.
- Her kartın görsel alanı canlı sahne: ürün büyük, altında "Deniz [rozet] · Çevrimiçi" isim
  plakası ("Adının yanında böyle görünür"); Önizle ve "Al · fiyat" düğmeleri hep görünür.
- Altta solda vitrindeki setin 9 parçası tek sıra (Derin Işıltı / Kar Feneri seçici, set fiyatı,
  Seti incele), sağda gece pazarı kartı (kapalı kart destesi, büyük geri sayım, 6 kart, 3 hak,
  %60'a varan indirim). Pencere kısaysa isim plakası gizlenir, kartlar eski boyuna döner.

## Taslak C · Senin için paneli

- İki sütun. Solda set vitrini canlı profil yerine setin 9 parçasını küçük kutular olarak gösteriyor,
  altında bugünün 4 ürünü 2 x 2 büyük kart (sahne, açıklama, sohbet satırında görünüşü, nerede
  görünür: Profil kartı / Sohbette adının yanı / Üye listesi, fiyat, Önizle, Al).
- Sağda sayfa boyu "Senin için" paneli: seçili kartı (Denizanası) senin profil kartında ve sohbet
  satırında Önce / Sonra gösterir, altında indirimli fiyat, "Satın alınca hemen kuşan", Satın al.
- Panelin devamında diğer set (Kar Feneri) 9 mini parça + set fiyatı, en altta gece pazarı
  geri sayımı. 1440 px'te kartlar dikey düzene geçer, panel 330 px'e iner.

## Dosyalar

- `draft-a.html`, `draft-b.html`, `draft-c.html`: tek dosya, ağ isteği yok.
- `draft-<x>.png`: 2000 x 1240, `draft-<x>-1440.png`: 1440 x 900 (deviceScaleFactor 1).
- `build/`: taslakları üreten betikler (sol menü ve üst çubuk `docs/design/desk-store/build/lib.cjs`
  ile aynı). Yeniden üretmek için:

```
node docs/design/desk-store-fill/build/build.cjs
PLAYWRIGHT_CORE=<playwright-core yolu> node docs/design/desk-store-fill/build/shots.cjs [a|b|c]
```
