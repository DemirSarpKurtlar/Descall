# Descall 4.3.2

## Mağaza envanteri artık boş görünmüyor
- Çok eşyası olan hesaplarda Mağaza > Envanter "Envanterin boş" diyordu: eşyalar tek bir dev sorguyla okunuyordu ve bu sorgu başarısız oluyordu. Artık eşyalar sayfa sayfa ve 150'lik parçalarla okunuyor.
  - Nerede: tüm platformlar (Mağaza > Envanter).
  - Nasıl denenir: çok eşyası olan bir hesapla Mağaza > Envanter'i aç. Beklenen: bütün eşyalar listeleniyor, takılı olanlar işaretli.

## Mikrofon ve ses çıkışı menüsü düğmenin yanında açılıyor
- Sol alttaki paneldeki ve arama ekranındaki cihaz menüleri ekranın soluna kayıyordu. Artık Discord'daki gibi düğmenin hemen üstünde, düğmeyle aynı sol kenardan açılıyor ve ekrandan taşmıyor.
  - Nerede: Windows uygulaması, web.
  - Nasıl denenir: mikrofon düğmesinin yanındaki oka, sonra kulaklık düğmesinin yanındaki oka bas. Beklenen: menü düğmenin üstünde açılıyor.

## Sunucu menüleri düzeltmeleri
- Topluluk ve Keşif penceresinde değişiklik yapıp dışarı tıklayınca ya da Esc'ye basınca değişiklikler sessizce kayboluyordu. Artık önce onay soruluyor.
- Herkese açık sayfa masasında kaydedilmemiş değişiklikle başka bölüme geçince onay soruluyor; "Topluluk" öğesi doğru yere gidiyor.
- "Kurallar" ve "Topluluk" kısayolları Topluluk ve Keşif penceresini açıyor.
- Sunucu silme sayfası telefonda büyük açılıyor, düğmeler kesilmiyor.
- Yasak kaldırmadan önce onay soruluyor ve yasağın sebebi gösteriliyor (sunucu ayarları ve moderasyon penceresi).
- Davet penceresinde "herkese açık yap" yalnızca sahibe ve Yönetici yetkisi olanlara görünüyor; açmadan önce onay soruluyor.
- Rol atamada, altında rol olmayan kişiye "yalnızca kendi rolünün altındaki rolleri verebilirsin" açıklaması çıkıyor; aramada sonuç yoksa "Sonuç yok" yazıyor.
- Açılır listelerde ok simgesi var; rol penceresinin genişliği sabit; açık temada sahiplik devri simgeleri okunuyor.
- Kanal adı alanındaki hata yazısı yazmaya başlayınca kayboluyor.
- Almanca: ses kanalı "Sprachkanal" olarak yazıyor.
  - Nerede: tüm platformlar (sunucu menüsü ve sunucu ayarları).
  - Nasıl denenir: Topluluk ve Keşif'te kuralları değiştir, Esc'ye bas. Beklenen: "kaydedilmemiş değişiklikler" onayı. Bir yasağı kaldır. Beklenen: önce onay ve sebep.

## Masaüstü (Rust) uygulaması Electron ile aynı davranıyor
- Bozuk bir güncelleme 75 saniyede açılmazsa önceki sürüme dönülüyor ve o sürüm bir daha önerilmiyor.
- Görev çubuğunda sağ tık listesi: son DM'ler ve durum kısayolları.
- Uyku, kilit ve kapanışta güncelleme kuralları Electron ile aynı.
- Tepki seçici sohbet başlığının altında kalmıyor; yer yoksa balonun altında açılıyor.
- Ayrı yönetici penceresinde başlık çubuğu çekmecelerin üstünde kalıyor.
  - Nerede: Windows masaüstü (Rust/Tauri sürümü); tepki seçici ve yönetici penceresi düzeltmesi tüm masaüstü sürümlerinde.
  - Nasıl denenir: görev çubuğundaki Descall simgesine sağ tıkla. Beklenen: son DM'ler listesi.

## Notlar
- Veritabanı değişikliği yok.
- iPhone sürümü TestFlight'a yüklendi; App Store incelemesine 4.3.0 onaylandıktan sonra gönderilecek.
