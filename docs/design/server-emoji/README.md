# Sunucu emojileri ve çıkartmaları (3 taslak)

Tarih: 4 Aralık 2026. Descall+ takviye seviyeleri 100 / 150 / 250 emoji yeri ve 3. seviyede çıkartma vaat ediyor, ama özellik yoktu (`docs/design/feature-gaps/README.md` satır 2). Bu klasörde arayüz için üç taslak var. Arka uç ve mesajda gösterim taslaktan bağımsız olduğu için şimdiden yapıldı (aşağıda "Hazır olanlar").

Üç taslak da aynı dört yüzeyi gösteriyor: Sunucu Ayarları > Emoji ve Çıkartmalar yönetimi (yükleme, ad, yuva sayacı, yükleyen, silme, yeniden adlandırma), sohbet emoji seçicisinde sunucu bölümü, özel emoji ve çıkartma içeren mesaj, çıkartma seçici.

## Taslak A · Ayarlarda tablo, sohbette tek seçici

Masaüstünde Sunucu Ayarları içinde bir tablo; telefonda sohbet ve altta tek panelli seçici (önce sunucunun emojileri, sonra çıkartmaları). En tanıdık düzen.

Ekstralar:
1. Toplu yükleme kuyruğu: birden çok dosya, ad dosya adından önerilir, 256 KB'ı aşan dosya için "Kırp ve küçült".
2. Kullanım istatistikleri: her emoji için 30 günlük kullanım ve küçük grafik, ayın toplamı.
3. Üye istekleri: üyeler emoji önerir, diğerleri oy verir, yönetici onaylar veya reddeder.
4. Az kullanılanlar: 60 günde 5'ten az kullanılanları listeler, tek dokunuşla seçip yer açar.
5. Sunucu dışında: açıkken Descall+ üyeleri bu emojileri diğer sunucularda ve DM'lerde kullanabilir.
6. Sabit ve animasyonlu emoji yuva çubuğunda ayrı renkte.

## Taslak B · Kenar paneli ve kart galerisi

Masaüstünde seçici sohbetin sağında yerleşik bir panel: üstte emoji ızgarası, altta büyük çıkartma kartları. Telefonda yönetim bir kart galerisi; karta dokununca alttan detay açılır.

Ekstralar:
1. Mesajdaki görselden çıkartma: sağ tık > "Çıkartma yap" (arka planı silme seçeneğiyle) veya "Emoji yap".
2. Popülerlik: haftanın en çok kullanılan emojileri, kişi sayısı ve haftalık değişim.
3. Sezon paketi: belirli tarihler arasında açık kalan emoji grubu (ör. Kış paketi), bitince arşive.
4. Görseli değiştir: ad ve kimlik aynı kalır, eski mesajlardaki emoji de yenilenir.
5. Yazarken çıkartma öner: "selam", "günaydın" gibi kelimelerde ilgili çıkartma önerilir.
6. Telefonda yuva halkaları ve detayda "en çok hangi kanalda" bilgisi.

## Taslak C · Sohbetin içinden: yan panel ve hızlı seçici

Yönetim ayarlara gitmeden sohbetin yan panelinde. Masaüstünde emoji seçici besteleyicinin üstünde açılır. Telefonda çıkartma sekmesi paketlere ayrılır.

Ekstralar:
1. Takviye merdiveni: 50 / 100 / 150 / 250 + 60 çıkartma, kaç takviyede açıldığı ve kalan yer.
2. Sohbete bırakılan görselden emoji veya çıkartma: görseli panele bırak, adlandır, türünü seç, ekle.
3. Favoriler: seçicinin başında sabitlenen emojiler; çıkartmalarda yıldızlı olanlar.
4. Silineni geri al: silinen emoji 7 gün arşivde kalır.
5. Diğer sunucularının emojileri (Descall+): seçicide ayrı bölüm olarak.
6. İstekler `#emoji-istekleri` kanalından toplanır, oylar panelde görünür.

## Hazır olanlar (taslaktan bağımsız)

- Tablolar: `supabase/migrations/20261204a_server_expressions.sql` (`server_emojis`, `server_stickers`; RLS açık, yalnızca service role). **Uygulanmadı.** Uygulanana kadar listeler boş döner, yükleme / ad değiştirme / silme 503 `not_ready` verir.
- Uç noktalar: `GET|POST /servers/:id/emojis`, `PATCH|DELETE /servers/:id/emojis/:itemId`, aynısı `/stickers` için (`frontend/backend/routes/serverExpressions.js`). Liste sunucunun üyelerine açık; yükleme, ad değiştirme ve silme `MANAGE_EMOJIS_AND_STICKERS` ister. Her işlem `server_audit_logs`'a yazılır (`EMOJI_CREATE|UPDATE|DELETE`, `STICKER_*`) ve sunucu odasına `server:emojis:updated` gider.
- Yuvalar takviye seviyesinden (`lib/plus/config.js` `levels`): ücretsiz 50 emoji, 2 / 5 / 10 takviyede 100 / 150 / 250. Çıkartma 3. seviyede açılır, 60 yer (ayarda sayı yoktu, 60 seçildi).
- Dosyalar: PNG, GIF, WebP. Emoji en fazla 256 KB, çıkartma 512 KB. Sunucuda WebP'ye çevrilip küçültülür (emoji 128 px, çıkartma 320 px), animasyon korunur. `media` kovasında `server-expressions/<sunucu>/<tür>/<id>.<uzantı>`. Sunucu silinince dosyalar da silinir.
- Mesaj biçimi: `<:ad:id>`, animasyonlu `<a:ad:id>`; çıkartma tüm mesaj olarak `<sticker:ad:id>`. Sunucu mesajı gönderirken ve düzenlerken başka sunucunun ya da silinmiş emojinin belirtecini `:ad:` yazısına çevirir. İstemci yalnızca o sunucunun kanalında resim çizer; DM ve gruplarda `:ad:` görünür. Liste önizlemeleri ve bildirimler `:ad:` / "Çıkartma" yazar.
- İstemci: `src/lib/serverEmojis.js` (ayrıştırma ve kayıt defteri), `src/hooks/useServerExpressions.js`, `src/api/servers.js` (`getServerEmojis`, `uploadServerExpression` ...). `MessageContent` emojiyi satır içinde, `MessageList` çıkartmayı büyük çizer.

Seçimden sonra yapılacak: yönetim ekranı, seçici, (seçilen taslakta varsa) ekstralar ve tepkilerde sunucu emojisi.

## Dosyalar

`draft-a.html`, `draft-b.html`, `draft-c.html` tek başına açılır (dış kaynak yok). PNG'ler Playwright Chromium ile, deviceScaleFactor 2. Emoji ve çıkartma çizimleri bu taslaklar için çizildi; logo `frontend/public/brand/descall-mark.svg`.
