# Otomatik rozet: "Rozet kazandın" penceresi, 3 taslak

Tarih: 5 Aralık 2026. Statik HTML taslaklar, uygulama koduna dokunulmadı. Her taslak tek uzun sayfa: masaüstü pencere (1280 px, uygulama arkada blur 28 px + 0.62 karartma ile, `styles/overlay.css` kuralı), birden çok rozet durumu, iPhone (390 px) üç durum (tek rozet, 3 rozet, çevrimdışıyken verildi) ve ekler. Görseller `draft-*.png` (1440 px genişlik, 2x, Playwright). Hepsi karanlık, ağır buzlu cam; marka mavisi #587AF5, gerçek Descall işareti (`frontend/public/brand/descall-mark.svg` satır içi). Rozetler `frontend/src/components/badges/specialBadgeArt.jsx` çizimlerinin birebir aktarımı (çerçeve, gradyanlar, parlaklık, gölgeli glif; Nadir / Epik / Efsanevi / Tekil renkleri). Emoji yok. Hareketler yalnızca transform / opacity, bir iki kez oynar ve durur; dinlenme anında sonsuz animasyon yok. Taslaklardaki CSS yalnızca başlangıç durumunu animasyonla verir, doğal stil son durumdur: hareketi azalt açıkken her şey zaten yerinde görünür.

## Taslaklar

**A · Sakin kart** (`draft-a.html`)
Ortada tek, sakin bir buzlu cam kart: büyük rozet ve hafif hale, "Rozet kazandın", ad + basamak + seri no, tek satır neden ("29 Ekim 2026'da çevrimiçi olduğun için"), Verildi / Sahibi / Seri no şeridi, "Şu an takılı: Beta" satırı, Sonra + Hemen tak, Profilde gör. 3 rozette rozetler yelpaze gibi açılır, altta tek seçimli liste ("Hangisini takalım?"), geriye dönük verilenlerde küçük etiket. iPhone'da alttan açılan sayfa.
Ekler: takınca BadgeToast "29 Ekim takıldı · Geri al", masaüstü bildirim kartı, sıradaki otomatik rozet ("Gece Vardiyası'na 1 adım", "Her Gün 87 / 100"), Ayarlar › Rozetler (Açılır kart / Yalnızca bildirim / Sessiz, masaüstü bildirimi, "Yeni rozeti hemen tak"), Rozetlerim'de "Yeni" etiketi, Profilde gör (rozet satırı bir kez vurgulanır).

**B · Kutlama** (`draft-b.html`)
Ekran kararır, ışık hüzmeleri yarım tur dönüp durur, rozet bir koleksiyon kartının arkasından önüne çevrilir (üstte basamak şeridi "NADİR", köşede #0012, altta "DESCALL ROZETİ"), birkaç yıldız bir kez parlar, kartın üzerinden iki kez ışık geçer. Büyük "Rozet kazandın", neden, "1.284 kişiden biri oldun", Hemen tak / Paylaş / Sonra. 3 rozet kapalı kartlar (Descall işaretli arka yüz) olarak gelir; kullanıcı tek tek çevirir ya da "Hepsini aç"; hepsi açılınca yatay kaydırılan kartlardan biri takılır. Çevrimdışı durum: kapalı kart ve "Bir rozetin var · Açmak için karta dokun".
Ekler: hikâye boyu paylaşım kartı (descall.com/r/deniz), sohbette rozet kartı, masaüstü bildirimi ("Kartı aç"), hareketi azalt görünümü, sıradaki rozet için kilitli kart, Ayarlar (kutlama efektleri, ses, masaüstü bildirimi).

**C · Koleksiyon** (`draft-c.html`)
Geniş panel: solda yeni rozet, neden, seri no, sahibi ve basamaktaki yeri; sağda 41 yuvalık koleksiyon (basamak basamak, sahip olunanlar renkli, eksikler kesik çizgili basamak çerçevesi ve kilit). Rozet yukarıdan düşüp kendi yuvasına oturur, "YENİ" etiketi, ilerleme çubuğu 11'den 12'ye uzar ("12 / 41", "+1"), takılı rozetin yuvasında küçük çizgi. Altta "Sıradaki otomatik: Gece Vardiyası · 1 adım kaldı". 3 rozette üçü sırayla düşer (9 → 12), solda tek seçimli liste. iPhone'da sayfa yalnızca rozetin basamağını (Nadir 10 / 18) gösterir.
Ekler: sıradaki otomatik rozetler ve ilerlemeleri (Gece Vardiyası, Her Gün 87 / 100, Sessiz Dinleyici 62 / 100 sa, 1000 Saat 412 / 1000 sa), profil vitrini "Rozetler · 12 / 41", Rozetlerim'de "Otomatik 4 / 13" süzgeci ve "Nasıl" satırı, masaüstü bildirimi (koleksiyon çubuğuyla), Ayarlar (bildirimler, ipuçları, koleksiyonu profilde göster), takvim rozeti geri sayımı ("Yılbaşı '27'ye 26 gün").

## Senaryo (üç taslakta aynı)

- Kullanıcı Deniz; şu an takılı rozeti Beta (#0457).
- Tek rozet: **29 Ekim** (`ekim29`, Nadir, #0012), 29 Ekim 2026'da çevrimiçi olduğu için; 30 Ekim 00:05'te verildi, 1.284 kişide var. Koleksiyon 11 → 12 / 41.
- Toplu: geriye dönük dağıtımla bir sonraki girişte **1. Yıl** (`yil1`, #0388, hesap 14 Kasım'da 1 yaşına bastı) + **İlk Arama** (`ilkarama`, #2041, Elif ile ilk sesli arama, 3 Mart) + **29 Ekim** (#0012). Koleksiyon 9 → 12 / 41.
- Çevrimdışı: rozet uygulama kapalıyken verildi, bir sonraki açılışta "Sen yokken geldi · 30 Ekim 00:05" etiketiyle aynı pencere.
- Deniz'in 12 rozeti: Beta, Tester, Öneri, Destekçi, Dost, İlk Selam, Glitch, 1. Yıl, İlk Arama, 29 Ekim (Nadir 10 / 18), Sezon 1, v1 (Epik 2 / 13).
- Otomatik sayılan rozetler (taslaklarda "Otomatik 4 / 13"): 29 Ekim, Yılbaşı '27, Gece Vardiyası, Sessiz Dinleyici, 1. Yıl, Her Gün, İlk Selam, İlk Arama, 1000 Saat, 404, Seri 100 / 500 / 1000. Liste ürün kararıdır, taslak varsayımı.

## Ortak kurallar

- Profilde aynı anda tek özel rozet takılır: birden çok rozet gelince seçim tek seçimli; varsayılan seçim en yeni rozet; diğerleri Rozetlerim'de bekler.
- "Sonra" rozeti kaybettirmez: Rozetlerim'de "Yeni" etiketiyle kalır. Esc, dış tıklama ve iPhone'da aşağı çekme = Sonra.
- "Hemen tak" mevcut takma akışını kullanır ve BadgeToast ile 5 sn geri alınabilir (eski rozet geri takılır).
- Pencere `createPortal(document.body)` ile açılır, arka plan `overlay.css` ortak kuralı (blur 28 px + 0.62 karartma, a11y-solid / gd-lite / backdrop-filter yokken opak).
- Bekleyen otomatik rozetler sunucuda tutulur; çevrimdışıyken verilenler bir sonraki açılışta tek pencerede toplanır (aynı anda 2+ rozet = toplu görünüm). Aynı rozet iki cihazda iki kez gösterilmez (birinde görülünce diğerinde düşer).
- Hareket: A = kart 0.42 sn süzülür, rozet 0.7 sn oturur, hale bir kez parlar. B = hüzmeler 3.4 sn yarım tur, kart 1.15 sn çevrilir, yıldızlar bir kez, ışık iki geçiş; kapalı kart iki kez kıpırdar. C = rozet yuvasına 0.6 sn düşer, çubuk 0.7 sn uzar. Hepsi sonra durur. Hareketi azalt / saydamlığı azalt: yalnızca 200 ms solma, hüzme ve kart çevirme yok.
- iPhone: Hemen tak ve kart çevirmede dokunsal geri bildirim (`src/lib/haptics.js`).
- Masaüstü bildirimi yalnızca uygulama arka plandayken; tıklama uygulamayı öne getirip aynı pencereyi açar.

## Açık sorular

- Seri numarası biçimi: uygulamadaki `formatSerial` bugün 3 haneye tamamlar ("#012"); taslaklar istenen örneğe göre 4 hane ("#0012") kullanıyor. Hangisi kalacak?
- Otomatik rozet listesinin kesinleşmesi (yukarıdaki 13 rozet varsayım).
- B'deki paylaşım kartı ve sohbette paylaşım yeni bir yüzey; profil gizliliği kapalıysa paylaşım düğmesi gizlenmeli mi?
- C'deki "Koleksiyonu profilde göster" yeni bir gizlilik anahtarı demek (Profil v4 görünürlük kurallarına eklenmeli).
