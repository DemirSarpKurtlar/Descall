# Ortak beyaz tahta

Arama sırasında ya da ses kanalında birlikte çizmek için: kalemler, renkler, silgi, şekil / metin, temizle, resim olarak sohbete gönder. Taslaklar tahtanın nasıl açıldığını ve görüntü / ekran paylaşımının yanında nasıl durduğunu masaüstünde ve iPhone'da gösteriyor.

## Taslak A · Sahnede tahta (`draft-a.html`, `draft-a.webp`)
Tahta, ekran paylaşımı gibi sahnenin ortasına geliyor ve en büyük alanı alıyor. Kişiler sağda dar bir şeride çekiliyor. Araçlar solda dikey duruyor. Herkesin imleci adıyla görünüyor. Alt çubukta yeni bir "Tahta" düğmesi var. Ekran paylaşımı açıkken sahne ikiye bölünüyor. Kapatırken "Sohbete gönder" PNG olarak paylaşıyor.
- Artı: En büyük çizim alanı burada. Ekran paylaşımına benzediği için öğrenmesi kolay. Masaüstü ve iPhone'da aynı düzen.
- Eksi: Tahta açıkken kameralar küçülüyor. Tahta kalıcı değil; sonra açıp devam edilemiyor.

## Taslak B · Kanalın tahtası (`draft-b.html`, `draft-b.webp`)
Tahta, ses odasının yanında sağ panel olarak açılıyor (üye panelinin yerinde) ve kameralar sahnede kalıyor. Tahta kanala ait: Plan / Harita / Liste gibi sayfaları var, kapanınca silinmiyor, seste olmayan biri de kanal listesinden açıp bakabiliyor. Köşedeki düğme tahtayı sahneye taşıyor. iPhone'da yarım ya da tam boy bir sayfa olarak açılıyor. Kimin çizebileceği kanal ayarlarından seçiliyor.
- Artı: Kameralar ve ekran paylaşımı büyük kalıyor. Hafta sonu planı ya da oyun stratejisi kanalda duruyor.
- Eksi: Panel dar; uzun çizimde büyütmek gerekiyor. Saklama için yeni tablo, kota ve silme kuralları lazım.

## Taslak C · Ekranın üstüne çiz (`draft-c.html`, `draft-c.webp`)
Ayrı bir tahta yok. Çizim, ekran paylaşımının üstüne saydam bir katman olarak geliyor. Herkesin kalemi kendi renginde. Varsayılan "sönen iz" kalemi 3 saniyede kayboluyor. Çizim yalnızca paylaşan kişi izin verirse açılıyor. Paylaşan kişi masaüstü uygulamasında çizimleri kendi ekranında görüyor. "Görüntü al" o anki kareyi çizimlerle birlikte sohbete gönderiyor. Paylaşım yoksa aynı araçlar boş bir sayfada çalışıyor.
- Artı: Bir şeyi "şuraya bak" diye göstermenin en hızlı yolu. Oyun haritası, kod ya da tasarım üstünde konuşmaya çok uygun.
- Eksi: Asıl güç ekran paylaşımına bağlı; boş sayfa ikinci planda kalıyor. Paylaşanın ekranında katman göstermek masaüstü kabuğunda ek iş. Görüntü hareket edince çizim eski yerde kalıyor.

## Teknik not
- **Repoda olanlar:** bugün tahta ya da çizim kodu yok. Kullanılabilecek parçalar:
  - Ses kanalı ve arama sahnesi.
  - Ekran paylaşımı kimliği (`classifyInboundMedia`) ve `ShareFilmstrip.jsx`.
  - Kanal izin modeli (`resolveChannelPermissions`, `emitChannelToViewers`).
  - Sohbete resim yükleme (`/api/media/upload` + `mediaSafety.screen`).
  - Menü / sayfa malzemeleri (`OverlayPortal`, `frost.css`, `menu-theme.css`).
- **İstemci:**
  - Canvas 2D çizim katmanı. Kalem darbeleri nokta listesi olarak, 0-1 normalize koordinatta tutulur; böylece her ekran boyutunda aynı yere düşer.
  - Araç çubuğu, imleç gösterimi ve PNG dışa aktarma (`canvas.toBlob` → normal medya yükleme yolu).
  - iPhone'da Pointer Events + palm rejection, iki parmakla yakınlaştırma.
  - C için ek olarak Electron / Tauri'de paylaşan kişinin ekranının üstünde saydam, tıklamayı geçiren bir pencere gerekir (tray / HUD overlay pencerelerinde benzer bir kalıp var).
- **Backend:**
  - Darbeler socket ile kanal / arama odasına aktarılır. Yalnızca o kanalı görebilenlere gider; sunucu `server_id` ve kanal kapsamını doğrular. Hız sınırı uygulanır.
  - A ve C için kalıcı veri yok; oturum bitince silinir.
  - B için yeni tablolar (`channel_boards`, sayfalar, darbe anlık görüntüleri), kanal başına sayfa sınırı (taslakta 20), kanal / sunucu silinince temizleme (`serverDeletion.js`) ve yeni izin bitleri ("Tahtada çiz") gerekir.
  - Dışa aktarılan resim, diğer yüklemeler gibi medya güvenlik kontrolünden geçer.
