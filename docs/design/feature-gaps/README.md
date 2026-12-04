# Eksik özellikler: sıralı liste ve 1 numara için taslaklar

Tarih: 4 Aralık 2026. Kaynaklar: kod taraması (AGENTS.md envanteri, `frontend/src`, `frontend/backend`, `supabase/migrations`) ve canlı veritabanından yalnızca okuma, yalnızca toplam sayılar (kişisel veri yok). Geri bildirim tablosundan sadece mesaj metni okundu.

## Veri ne diyor

Son 30 gün:

| Ölçü | Değer |
| --- | --- |
| Yeni kayıt | 803 (`signup_completed` 798, `first_message` 326) |
| DM mesajı / DM yazan kişi | 3.032 / 416 |
| Grup mesajı | 885 |
| Sunucu mesajı / sunucuda yazan kişi | 391 / 62 |
| DM araması / grup araması | 1.037 / 278 |
| Yeni açılan sunucu | 115, **bunların 87'sine hiç mesaj yazılmadı** |
| Mesaj alan sunucu | 29 (toplam 169 sunucu, 92'si tek üyeli, sadece 3'ü 20+ üyeli) |
| Anket | toplam 2 |
| Sunucu mesajlarında yanıt (reply) | 4 |

Kısacası insanlar Descall'u arkadaşlarıyla DM ve sesli arama için kullanıyor, sunucu açıyorlar ama sunucu canlanmıyor. Kayıt olanların yarısından azı ilk mesajı atıyor. En büyük kazanç, bir topluluğa **belirli bir saatte bir araya gelme sebebi** vermekte ve insanları o saatte geri çağırmakta.

Geri bildirimler (14 kayıt) çoğunlukla ses ve ekran paylaşımı hataları. Özellik isteğine en yakın olanlar: ekran paylaşımıyla dizi izlerken arayüzün altyazıyı kapatması (24 Kasım) ve macOS kullanıcısının sesli bağlanamaması (27 Ekim).

## Puanlama

Puan = talep kanıtı (1-5) x elde tutma etkisi (1-5) / emek (S = 1, M = 2, L = 3).

## İlk 10

| # | Özellik | Kanıt | Emek | Puan |
| --- | --- | --- | --- | --- |
| 1 | **Etkinlikler** (sunucu ve grup etkinlikleri, katılım, hatırlatma, ses kanalına bağlı) | 115 yeni sunucudan 87'si hiç mesaj almadı; asıl kullanım planlı sesli buluşma (30 günde 1.315 arama). `serverPermissions.js` içinde `MANAGE_EVENTS` / `CREATE_EVENTS` tanımlı ama hiçbir yerde kullanılmıyor. `server_public_events` tablosu (herkese açık sayfa için) boş ve uygulama içinde karşılığı yok. Geri bildirimde birlikte dizi izleme var. | M | 4 x 5 / 2 = **10** |
| 2 | **Sunucu emojileri ve çıkartmaları** | Descall+ takviye seviyeleri `emojiSlots` 100 / 150 / 250 ve 3. seviyede çıkartma vaat ediyor (`backend/lib/plus/config.js`, `src/plus2/model.js`), ama yükleme ekranı, tablo veya route yok. Parası ödenen bir vaat karşılıksız. | M | 4 x 3 / 2 = **6** |
| 3 | **Kaydedilenler** (mesajı her sohbetten tek listeye kaydet) | Sabitleme var ama kişisel değil (DM'de toplam 4, sunucuda 3 sabit mesaj). Kodda yer imi / kaydedilen mesaj yok. | S | 2 x 3 / 1 = **6** |
| 4 | **Ses paneli (soundboard)** | `USE_SOUNDBOARD` izin biti tanımlı, özellik yok. Sesli arama ana kullanım. Mağazadaki ses paketleri Eylül'de kaldırıldı, sesle eğlence boşluğu kaldı. | M | 3 x 3 / 2 = **4,5** |
| 5 | **İzleme modu** (ekran paylaşımında dizi / film için sade görünüm, altyazıyı kapatmayan kontroller, ortak tepki) | 24 Kasım geri bildirimi: tam ekrandan çıkma yazısı altyazıyı kapatıyor. DM ve grupta ekran paylaşımı yaygın. | M | 3 x 3 / 2 = **4,5** |
| 6 | **Sohbet medyası paneli** (Medya / Dosyalar / Bağlantılar sekmeleri) | 30 günde 77 medyalı DM. `MessageList` içindeki galeri sadece açık görüntüleyici için; sohbet başına liste yok. | S | 2 x 2 / 1 = **4** |
| 7 | **AutoMod** (sunucu sahibi için kelime filtresi, spam, davet bağlantısı engeli) | Moderasyon platform düzeyinde (rapor, yasak, erişim yasağı); sunucu sahibinin kendi kural motoru yok. Bugün sadece 3 büyük sunucu var, büyüme ile önemi artar. | M | 2 x 3 / 2 = **3** |
| 8 | **Kanal bildirim beslemeleri** (gelen webhook: YouTube, Twitch, RSS duyuruları) | Kodda sunucu kanalına gelen webhook yok (`plusWebhooks.js` sadece ödeme). Bot mağazası olmadığını açıkça söylüyoruz, gelen webhook bunu bozmadan topluluk içeriği getirir. | M | 2 x 2 / 2 = **2** |
| 9 | **macOS masaüstü uygulaması** | 27 Ekim macOS geri bildirimi. Tauri kabuğu (`desktop/app`) var ama yalnızca Windows çıkıyor; kamuya açık sınır olarak da yazıyor. | L | 2 x 2 / 3 = **1,3** |
| 10 | **Konular ve forum kanalları** | `MANAGE_THREADS`, `CREATE_PUBLIC_THREADS` vb. izin bitleri tanımlı, özellik yok. Ancak sunucularda 30 günde sadece 4 yanıt var; büyük topluluklar oluşana kadar talep düşük. | L | 1 x 3 / 3 = **1** |

Listeye alınmayanlar (zaten var): anketler, sahne kanalları, sabitleme, sunucu şablonları, keşif / dizin, mesaj araması, zamanlanmış mesaj, Descall logo çıkartmaları, sesli mesaj, bağlantı önizleme, rol bahsetme, sunucu herkese açık sayfası, kural kabul ekranı. Uçtan uca şifreleme listede yok: talep kanıtı yok, emek L ve arama / moderasyon akışlarıyla çakışıyor.

Not: anket özelliği olmasına rağmen toplam 2 anket açılmış. Yani tek başına bir özellik sunucuyu canlandırmıyor; etkinlikler mutlaka hatırlatma bildirimiyle ve ses kanalına doğrudan geçişle birlikte gelmeli.

## 1 numara: Etkinlikler, üç taslak

Ortak kurallar: koyu yoğun cam, marka mavisi `#587af5`, emoji yok, arayüz metni Türkçe, oyun ödülü ve DesCoin yok (okey gecesi sadece puanla). Tarihler 4 Aralık 2026 Cuma'ya göre.

### Taslak A · Kanal içi etkinlik kartı

Sunucunun içinde yaşar. Kanal listesinin üstünde "Etkinlikler" satırı ve sıradaki etkinliğin kartı, sohbete düşen etkinlik kartı, sağda ayrıntı çekmecesi. Oluşturma telefonda 3 adımlı sayfa (Nerede, Ne zaman, Ayrıntılar). En az emekle en hızlı sonuç.

Ek küçük özellikler:
1. Hatırlatma süresi seçimi (başlarken, 15 dk, 1 saat, 1 gün önce) ve bildirimden "Kanala git" / "10 dk ertele".
2. Takvime ekle: Apple Takvim, Google Takvim, `.ics` dosyası; tekrar eden etkinlikler takvimde güncellenir.
3. Tekrarla: her hafta aynı gün.
4. Oluştururken bir role haber ver ("Sinema ekibine haber ver").
5. İlgilenenler listesinde önce arkadaşlar.

### Taslak B · Ajanda

Etkinlikler tüm sunucular ve gruplar için tek bir sayfada (masaüstünde ray simgesi, telefonda Etkinlik sekmesi). Haftalık şerit, gün gün liste, ay takvimi, kaynak filtreleri. Grup sohbetinde "Plan yap" ile saat oylaması açılır, kazanan saat tek tuşla etkinliğe çevrilir.

Ek küçük özellikler:
1. Saat oylaması (zaman anketi) ve "Etkinliğe çevir".
2. Çakışma uyarısı ve iki etkinliği yan yana görme.
3. "Arkadaşların gidiyor" kartı ve "Sen de gel".
4. Pazartesi 09:00 haftalık özet bildirimi.
5. Kilit ekranı widget'ı: sıradaki etkinlik.

### Taslak C · Canlı an

Etkinlik ses kanalında bir an olarak yaşar: geri sayımlı lobi, canlı yayın sırasında ev sahibi araçları, bittiğinde özet. Etkinlik bağlantısı üye olmayanlara da önizleme sayfası açar. Sunucu büyütmeye ve tekrar gelmeye en çok odaklanan taslak, emeği de en yüksek olan.

Ek küçük özellikler:
1. Kapı 10 dk önce açılır, lobide geri sayım ve gelenler.
2. Ev sahibi araçları: el kaldıranları onayla, izleyicileri sessize al, 30 dk uzat, bitir ve özeti paylaş.
3. Etkinliğe özel bağlantı (`descall.com/e/...`) ve "Sunucuya katıl ve gel" / "Sadece hatırlat".
4. Gelmeyenleri "Dürt" (2 kişi yolda).
5. Etkinlik özeti: süre, katılan, yeni üye, katılım serisi ve gelecek haftanın filmi oylaması.

## Dosyalar

- `index.html`: üç taslağın girişi
- `draft-a.html`, `draft-a.png`: Taslak A (masaüstü + 3 telefon)
- `draft-b.html`, `draft-b.png`: Taslak B (masaüstü + 3 telefon)
- `draft-c.html`, `draft-c.png`: Taslak C (masaüstü + 3 telefon)

HTML dosyaları tek başına çalışır: CSS ve simgeler içinde, dış ağ isteği yok. PNG'ler Playwright Chromium ile, `deviceScaleFactor: 2` olarak alındı.
