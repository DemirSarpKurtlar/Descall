# Hikâye paylaşımı (seri eşiği ve yeni rozet): 3 taslak

Tarih: 14 Aralık 2026. Yalnızca taslak; uygulama koduna dokunulmadı. Hepsi tek sayfada: `drafts.html` (A / B / C bölümleri, her bölümde "Canlı önizleme" düğmeleriyle 5 sn videonun kendisi oynatılabilir). Görseller: `draft-a.png`, `draft-b.png`, `draft-c.png` (her taslağın dört parçası, 2x) ve 1080 x 1920 son kareler `draft-<a|b|c>-streak.png`, `draft-<a|b|c>-badge.png`. Yeniden üretmek için: `node render.cjs` (Playwright).

Ortak: örnek Ayşe ile Mert'in 30 günlük serisi (Kızıl alev, 4. basamak) ve Ayşe'nin İlk 100 rozeti (Efsanevi, #0042, 100 sahibi). Kartta iki avatar ve iki ad; Mert profil fotoğrafını paylaşıma kapatmış, gizlilik yedeği olarak baş harfi görünür (Ayşe'nin "fotoğrafı" çizilmiş bir yer tutucu). Her kartta davet bağlantısı `descall.com/r/ayse` ve gerçek, taranabilir QR kod (qrcode paketiyle üretildi, altı görselde jsQR ile okunup doğrulandı). Instagram güvenli alanı: üst 250 px ve alt 340 px'te önemli yazı yok. Alev ve rozet çizimleri uygulamanın kendi SVG'leri (StreakIcons, specialBadgeArt), Descall işareti `public/brand/descall-mark.svg`, ikonlar Phosphor yolları, yazı Inter. Emoji ve üçüncü taraf logosu yok; Instagram / TikTok düğmelerinde genel kamera ve nota ikonu. Paylaşım ekranı (koyu tema, masaüstü ve iPhone alt sayfası): önizleme + 5 sn rozeti, Video / Görsel seçimi, Instagram Hikâyesi, TikTok, Kaydet (video + görsel), Diğer (sistem paylaşımı), Bağlantıyı kopyala ve "Instagram'da Bağlantı çıkartması ekle" ipucu.

## A · Gece camı
- **Fikir:** uygulamanın bugünkü görünümüne en yakın. Gece laciverti, aurora ışıkları, buzlu cam kart. Alev iki avatarın arasında, ikisini birleştiren bir halkanın ortasında; altında dev sayı, adlar ve eşik çipleri (3, 7, 14, 30 yanık; 50, 100 sırada). Altta cam şerit: QR, "Benimle Descall'da konuş", bağlantı.
- **Renkler:** #0d1124 / #111733 zemin, marka mavisi #587AF6, mor #7a5cff, alevin basamak rengi (Kızıl #cf1f48), rozette altın #ffd36b.
- **Hareket:** kor alevle başlar; avatarlar yanlardan gelir, sayı 1'den 30'a sayarken alev Kıvılcım > Alev > Ateş > Kızıl olarak büyür ve halka dolar; Kızıl'da bir nabız, sonra QR şeridi yükselir. Rozet arka yüzünden (Descall işareti) bir buçuk tur dönüp ön yüzde durur, altın ışınlar yavaşça döner.
- **Artı:** uygulamayla bire bir aynı dil, sakin ve premium; eşik çipleri "sıradaki hedef"i gösterir.
- **Eksi:** Instagram akışında koyu hikâyeler arasında daha az göze çarpar; cam bulanıklığı videoda daha ağır işlenir.

## B · Poster ve çıkartma
- **Fikir:** hikâyelerde dikkat çeken cesur poster. Tam ekran marka mavisi, dönen güneş ışınları, yarım ton noktalar. Alev, avatarlar, ad etiketleri ve QR kalın beyaz kenarlı çıkartmalar; dev sayı mürekkep gölgeli krem harflerle, altında sarı bant "GÜNLÜK SERİ". Rozet kartında zemin efsanevi altına döner, bilet koçanı "No 0042" ve mavi bant "100 KİŞİDEN BİRİ".
- **Renkler:** #587AF6, mürekkep #0E1030, krem #FFF4E0, sarı #FFD75A, altın #FFC23D.
- **Hareket:** her parça hafifçe taşarak ekrana "yapışır" (alev, Ayşe, Mert, bant, QR); sayı 1'den 30'a sayarken alev basamak basamak büyür; ışınlar video boyunca döner. Rozet iki tam tur dönerek yapışır.
- **Artı:** hikâye akışında en çok fark edilen, en "paylaşılabilir" taslak; TikTok'a da uygun.
- **Eksi:** uygulamanın cam görünümünden uzak, daha gürültülü; uzun adlarda etiketler daha çok yer kaplar.

## C · Editoryal
- **Fikir:** dergi kapağı. Kâğıt dokulu krem zemin, mürekkep siyahı yazı, ince çizgiler, künye ("Sayı 30 · Aralık 2026"). Dev ince "30", yanında kâğıdın üstünde gölgesiyle duran alev; "Otuz gün, hiç ara vermeden." başlığı, iki kişi, istatistik satırı. Rozet bir müze nesnesi gibi gölgesiyle durur, altında müze etiketi (sıra no, sahibi, kazanan, tarih).
- **Renkler:** kâğıt #F1ECE3, mürekkep #16161D, kızıl #b8323f, altın kahve #94650d, bağlantının altında marka mavisi çizgi.
- **Hareket:** çizgi soldan çizilir, alevin hattı mürekkeple çizilir ve aşağıdan yukarı renkle dolar (rengi basamakla değişir), ince rakam 1'den 30'a sayar, yazılar sırayla belirir. Rozet yavaşça bir tur döner, gölgesi dönüşle daralır.
- **Artı:** en zarif ve "yetişkin" görünüm, fotoğraf gibi; uzun ömürlü, yazı ağırlıklı.
- **Eksi:** açık zemin uygulamanın koyu temasından ayrışır; küçük yazılar telefonda daha az okunur, akışta B kadar dikkat çekmez.
