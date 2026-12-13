# Masaüstü sol menü: analiz (Aralık 2026)

Sahibin isteği: telefonda hiçbir şey değişmeyecek; masaüstünde (web, Windows, Mac) en solda sunucular, yanındaki sütunda Mağaza, Başla, Arkadaşlar ve tek listede gruplar + DM'ler. Yeni menü önce yalnızca Tauri masaüstü uygulamasında açılacak.

## 1. Bugün sol taraf

Izgara `.app-root` = ray | liste | ana alan. Glass masaüstünde ray 72 px, liste 296-380 px (1024 px altında 64 / 272). `.app-sidebar-shell` `display: contents`. Kullanıcı ve ses paneli `.uvp` `grid-column: 1/3` ile rayın ve listenin altına yayılıyor.

- **Ray (`NavigationRail.jsx`):** logo (ana görünüm; yöneticide Yönetici Paneli), görünümler Sohbetler / Gruplar / Sunucular / Arkadaşlar / Etkinlik / Aramalar (`navConfig.js`), rozetler (`lib/navBadges.js`: DM toplamı, grup toplamı, kanal toplamı, arkadaşlık + mesaj istekleri), Descall+ (satışta ya da üyeyse), Yeni, Ayarlar, altta avatar + durum menüsü (çevrimiçi / boşta / rahatsız etmeyin / görünmez, özel durum, Ayarlar, yönetici). Aynı menü kullanıcı panelinden (`UVP_STATUS_EVENT`) ve glass çubuktan (`GLASS_STATUS_EVENT`) da açılıyor. İpuçları portal ile.
- **Liste (`ServerSidebar.jsx`):** başlıkta Ara, Duyurular (sayılı), Yeni (+). Üstte Başla satırı (`StartSidebar.jsx`, ilk beş gün) ve `WinbackCallCard`. DM satırı: 40 px avatar + durum, ad, saat, sabit, sessiz, önizleme, yazıyor (yalnızca glass), taslak, seri kapsülü, okunmamış. Grup satırı: `GroupIcon` 36 px, köşe 10, üye yığını, üye sayısı. DM menüsü: sabitle, okundu / okunmadı, sessize al, bildirim seçenekleri, kapat, engelle, şikayet. Grup menüsü: ayrıl, ad, üye ekle, davet, fotoğraf. Arkadaşlar: istekler, mesaj istekleri, giden istekler, davet bağlantısı, hızlı ekleme. Aramalar: geçmiş. Türkçe harf duyarsız arama, `NewCreateModal`, `AnnouncementsSheet`.
- **Sunucular (`ServersSidebar.jsx`):** arama, klasörler, sürükleyerek sıralama, sunucu satırında yalnızca okunmamış sayısı, sağ tık modeli `lib/serverContextMenu.js`, Oluştur / Katıl / Keşfet. Sunucu açıkken: geri, başlık menüsü, kanal ağacı, seste olanlar, sahne, Etkinlikler (CANLI), Descall+ seviyesi.
- **Kullanıcı paneli (`UserVoicePanel.jsx`):** ses satırı (oda, ping, paylaşım, ayrıl), mikrofon ve kulaklık cihaz menüleri, ayarlar, durum alt satırı, 372 px altında sıkışık mod, tepsi.
- **Kısayollar (`lib/shortcuts.js`):** Ctrl+/ yardım, Ctrl+Shift+F arama, Alt+Yukarı/Aşağı sohbet, Alt+Shift+Yukarı/Aşağı okunmamış, Shift+PageUp, Ctrl+Shift+M/D. Ctrl+K `BROWSER_KEYS` içinde: kullanılmamalı.

## 2. Kalabalık ve tutarsız olanlar

- Ray bir görünüm değiştirici; sunucular bir görünümün içinde liste. Sunucuya gitmek iki tık ve raydan hangi sunucuda okunmamış olduğu görünmüyor.
- Sohbetler ve Gruplar ayrı listeler: son etkinlik sırası ve okunmamış rozetleri ikiye bölünüyor.
- Mağaza yalnızca Ayarlar içinde bir sekme.
- Başla satırı yalnızca ilk beş günde var ve sohbet satırlarıyla hizasız (`.fw-side` 8 px, `.conv-row` 16 px).
- Sunucu satırında bahsetme ayrımı yok ("seni andılar" ile "biri yazdı" aynı görünüyor).
- Yönetici girişi gizli (logo ya da durum menüsü); Descall+ raydan çıkınca yeni yer istiyor.
- Etkinlik ve Aramalar ray yeri harcıyor; Duyurular sayısı gözden kaçıyor.
- Kullanıcı paneli iki sütuna yayılıyor, sunucu rayında ikonların altını kesiyor.
- Yazıyor gösterimi yalnızca glass'ta.

## 3. Birleşen listenin ihtiyaçları

- Sıra: son etkinlik (mesaj, arama, sesli mesaj); sabitlenenler üstte.
- Grup köşeli kare + kişiler işareti (asla daire), kişi yuvarlak + durum noktası; satırda üye sayısı.
- Durumlar: okunmamış, sessiz (soluk, gri sayı), yazıyor, seste ("Seste · 3 kişi" / "Bağlısın"), taslak, seri, son mesaj türü.
- İsteğe bağlı filtre: Tümü / Okunmamış / Gruplar / Kişiler.
- Arama kişi, grup ve sunucuyu bulur; sonuçtan sohbet başlatılır, + ile grup kurulur.
- Sağ tık: ortak öğeler + türe özel öğeler.
- Alt+Yukarı/Aşağı tek listede dolaşır.
- Uzun liste: sanal kaydırma ya da sayfa sayfa yükleme.

## 4. Korunacaklar

Durum menüsü ve üç açılış yeri; kullanıcı panelinin tüm işlevleri; sunucu klasörleri, sürükleme, sağ tık modeli, Keşfet / oluştur / katıl; kanal ağacı, seste olanlar, sahne, Etkinlikler, Descall+ seviyesi, `ServerHeaderMenu`; arkadaşlık ve mesaj istekleri, davet bağlantısı; Descall+ ve yönetici girişi; Duyurular; Etkinlik ve Aramalar (yeni yerde); ilk beş gün planı; kısayollar; 40 px opak pencere çubuğu (altında tıklanır bir şey yok); temalar, açık tema, `a11y-solid` / `gd-lite` / azaltılmış saydamlık ve hareket; telefon düzeninin tamamı (`navInventory.selftest.mjs`).

## 5. Sunucu açıkken

- Ray: seçili sunucu vurgulu; diğerlerinde okunmamış noktası ve bahsetme sayısı.
- Sütun kanal listesine döner: sunucu başlığı (banner) ve menüsü, Etkinlikler, kategoriler, seste olanlar kanalın altında.
- Kullanıcı paneli yerinde kalır; mesajlara dönüş raydaki Descall işaretiyle (okunmamış DM'ler işaretin üstünde rozet).

## 6. Açık sorular

1. iPad / Android tablet (geniş glass-desktop düzeni) de değişsin mi?
2. Etkinlik ve Aramalar nereye gitsin?
3. Başla beş günden sonra ne olsun?
4. Mağaza kalıcı satır mı olsun?
5. Kullanıcı paneli nerede dursun (A ray + liste, C / D liste altı, E yüzen kapsül)?

## 7. Teknik notlar

- `NavigationRail.jsx` sunucu rayına dönüşür (klasör ve sürükleme mantığı `ServersSidebar.jsx`'ten); `ServerSidebar.jsx` DMList + GroupList birleşir; `navBadges.js` sunucu başına rozet üretir.
- 1280 px pencerede ana alan en az ~880 px kalmalı; rayın kendi kaydırması olmalı, klasörler kapalı başlamalı.
- Yeni menü bir anahtarın arkasında: önce yalnızca Tauri masaüstü uygulamasında açık.
