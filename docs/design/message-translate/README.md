# Mesaj çevirisi (taslaklar, Aralık 2026)

Başka dilde yazılmış bir mesajı okuyanın uygulama dilinde (en, tr, de, es, fr, pt-BR, ru) tek tıkla okumak. DM, grup ve sunucu kanalları. Bu klasör yalnız tasarım taslağıdır; uygulama kodu değişmedi.

- `drafts.html`: üç taslak yan yana.
- `draft-a.html` / `.png`: **Yerinde çeviri**. Araç çubuğunda Çevir; balon yerinde Türkçe olur, altında Topluluk çevirilerindeki dil işareti + "Rusçadan çevrildi · Orijinali göster".
- `draft-b.html` / `.png`: **Altında çeviri kartı**. Her yabancı mesajın altında "EN · Çevir" etiketi; çeviri orijinalin altına kart olarak eklenir.
- `draft-c.html` / `.png`: **Sohbet çevirisi**. Sohbet başına Kapalı / Sorduğumda / Her zaman; çevrilen mesajın adının yanında dil işareti, orijinal üzerine gelince.

Her taslakta: masaüstü koyu, masaüstü açık, iPhone; yükleniyor, hata, zaten okuyanın dilinde (düğme / etiket yok), uzun mesaj, korunan @kişi / @rol / #kanal / bağlantı / sunucu emojisi. Balonlar `styles/default-bubble-glass.css` ile aynı (gelen nötr cam, kendi mesajın marka mavisi gradyan). Dil işareti ve "Orijinali göster / Çeviriyi göster" `components/servers/l10n/ServerL10nBits.jsx` (`L10nMarker`, `ShowOriginalToggle`, `serverL10n.css`) ile aynı görünüm; uygulamada o bileşenler genişletilerek kullanılmalı. Hiçbir yerde emoji yok, simgeler Phosphor çizgisinde.

## Ortak altyapı (üç taslak için aynı)

### Çeviri nerede çalışır: yalnız sunucuda
- İstemci çeviri sağlayıcısına hiç bağlanmaz ve mesaj metni göndermez. İstemci yalnız **mesaj kimliğini** gönderir:
  `POST /api/translate/message { kind: "dm" | "group" | "server", conversationId, messageId }` (A, B, tek mesaj) ve
  `POST /api/translate/batch { kind, conversationId, messageIds: [...≤20] }` (C ve otomatik çeviri, yalnız ekranda görünen mesajlar).
- Sunucu metni veritabanından okur (istemcinin metnine asla güvenmez), erişimi geçmiş uç noktalarıyla aynı kuralla doğrular (`routes/search.js` `resolveScope`: DM = kabul edilmiş arkadaş, grup = üye ya da `removed_until`, kanal = VIEW_CHANNEL + READ_MESSAGE_HISTORY; gizli kanal 404). Başka sunucunun kanalı / mesajı 404 (sunucu kapsamı kuralı, `serverCrossScope.integration.test.cjs`'e vaka eklenir).
- Hedef dil = okuyanın uygulama dili (`resolveLang`, yalnız live diller). Kaynak dil gönderilmez; sağlayıcı algılar, yanıttaki dil kodu `source` olarak döner.
- Çevrilmeyenler: kendi mesajların, `__voice__:N` sesli mesajlar, arama kartları, yalnız `:ds-…:` çıkartması / emoji olan mesajlar, anketler, sistem / bot kartları. Kod blokları ve satır içi kod aynen kalır.

### Etiketler ve biçim korunur
- Gönderimden önce metin parçalara ayrılır ve şunlar numaralı yer tutuculara dönüşür: `<@id>`, `<@&roleId>`, `<#channelId>`, `<:ad:id>` / `<a:ad:id>`, `<sticker:…>`, `:ds-…:`, bağlantılar, kod, `**kalın**` işaretleri (`lib/messageMarkdown.js` ile aynı kurallar). Sağlayıcıya kişi adı, kullanıcı adı, kimlik gitmez.
- Dönüşte her yer tutucu tam bir kez bulunmalı; eksik / fazla ise çeviri **reddedilir** ve "Çevrilemedi" gösterilir (yanlış kişiyi etiketleyen bir çeviri asla gösterilmez). Türkçe ek etiketin dışına yazılır (`@Moderatör` + `'e`).
- İstemci çeviriyi normal `MessageContent` ile çizer; sunucu emojileri `emojiServerId` kuralıyla (DM / grupta çözülmez), bağlantı önizlemesi orijinalden gelir.

### Dil algılama (düğme / etiket ne zaman görünür)
- Sunucu, mesaj kaydedilirken ağa çıkmayan küçük bir algılayıcıyla (yerel n-gram modeli, örn. `eld` sınıfı) `lang` alanını yazar: `dm_messages.lang`, `group_messages.lang`, `server_messages.lang` (nullable, ek migration). 20 harften kısa ya da emin olunamayan mesaj = `null`.
- Düğme / etiket / şerit yalnız `lang` biliniyor, okuyanın dilinden farklı ve "Bu dilleri çevirme" listesinde değilse görünür. Sağ tık / basılı tut menüsündeki **Çevir** her metin mesajında vardır (algılama yanılsa da).
- Migration'dan önceki mesajlar: istemci aynı modeli tembel yükleyerek (yalnız çeviri açıkken, ayrı chunk) tahmin eder.

### Önbellek: mesaj + dil başına, herkes için ortak
- Tablo `public.message_translations (kind, message_id, target_lang, source_lang, text, content_hash, provider, created_at)`, birincil anahtar `(kind, message_id, target_lang)`; service role, RLS açık, grant yok.
- `content_hash` = mesajın o anki içeriğinin sha256'sı. Mesaj düzenlenince hash tutmaz: eski çeviri gösterilmez, işaret "Orijinal değişti · Yeniden çevir" olur. Mesaj silinince çevirisi de silinir (silme yollarında aynı işlem; sunucu silmede `serverDeletion.js` kapsamına eklenir).
- Önünde süreç içi `lib/dbLoad/cachedLoader.js` (tek uçuş + TTL): bir kanalda 50 kişi aynı mesajı çevirirse sağlayıcıya **bir** istek gider. Satırlar 30 gün sonra süpürülür (`opsJobs` kayıtlı, lider-only, DB breaker açıkken atlar; boşta veritabanını yoklamaz, sonraki son kullanma zamanına kadar uyur).
- Migration'dan önce: yalnız bellek önbelleği, `ready:false` değil, çalışır (tablo yoksa 10 dk duraklama + bir uyarı).

### Hız sınırları ve bütçe
- Kullanıcı başına dakikada 30, günde 500 **sağlayıcı** çevirisi; önbellekten gelen çeviriler sayılmaz. IP başına dakikada 120. Toplu uç: istek başına ≤20 mesaj, ≤8.000 karakter.
- Aşınca 429 `TRANSLATE_RATE_LIMITED` + `retryAfter` (`lib/apiError.js` ile `errorKey`); istemci satırı "Biraz bekle · 20 sn" yapar, düğme o süre soluk kalır. Sayaçlar `lib/opsRateLimits.js` `hit()` ile Operasyon'da görünür.
- Küresel günlük karakter bütçesi (sistem yapılandırmasında `translateDailyChars`) ve kapatma anahtarı `translateEnabled` (Yönetici Paneli › Sistem, `platformPolicy` gibi uygulanır; kapalıyken düğmeler gizlenir, uç 503 `TRANSLATE_OFF`). Sağlayıcı hataları için kendi devre kesicisi (art arda hata = 60 sn açık, istemci "Çevrilemedi · Tekrar dene").
- Mesaj başına en fazla 4.000 karakter çevrilir; daha uzunu ilk 4.000 + "Devamı çevrilmedi" notu.

### Sağlayıcı
- Hazır seçenek: duyurularda kullanılan Anthropic istemcisi (`lib/announcements/service.js` `translate()`, `ANTHROPIC_API_KEY`); mesajlar için ayrı, kısa zaman aşımlı (8 sn) bir çağrı, yer tutucuları koruma talimatıyla. Alternatif: DeepL / Google Cloud Translation (yer tutucu etiket desteği var). Seçim sahibin kararı; arayüz sağlayıcıdan bağımsız.
- Anahtar yoksa özellik kapalıdır (düğmeler görünmez).

### Gizlilik notu (Ayarlar'da ve Gizlilik Politikası'nda)
- Çevrilmek istenen mesajın **metni** üçüncü taraf çeviri hizmetine gönderilir. Gönderen / okuyan adı, kullanıcı adları, kimlikler, sohbet adı ve etiketlenen kişiler gönderilmez (yer tutucu).
- Gönderim yalnız okuyan istediğinde olur: tek mesaj (A, B) ya da okuyanın açtığı otomatik / sohbet çevirisi (C). Otomatik çeviri varsayılan **kapalı** (C'de varsayılan "Sorduğumda": şerit sorar, sen basmadan hiçbir şey gitmez).
- Çeviri metni sunucuda en fazla 30 gün saklanır, mesaj silinince / düzenlenince silinir. Çeviri metni loglara, hata kayıtlarına ve analitiğe yazılmaz; yalnız sayılar (istek, önbellek isabeti, hata kodu) tutulur.
- KVKK dışa aktarma: çeviriler türetilmiş ve herkes için ortak olduğu için kişinin dosyasına girmez; `notes` alanında açıklanır. Yönetici DM incelemesi çevirileri göstermez (gerekçeli görüntüleme kuralı değişmez).
- Gizlilik Politikası'na çeviri sağlayıcısı alt işleyen olarak eklenmeli (sahip adımı).

### İstemci
- Saf model `src/lib/messageTranslate.js` (+ selftest): hangi mesajda düğme / etiket / şerit, durum makinesi (boşta → yükleniyor → çevrildi / hata / sınır), oturum boyunca "orijinali göster" seçimi (`serverL10n.js` `toggleShowingOriginal` deseni), içerik hash eşleşmesi.
- Görünüm: `L10nMarker` + `ShowOriginalToggle` genişletilir (kaynak dil adı `i18n/format.js` `displayName`; Türkçe ayrılma eki "Rusçadan" `lib/trSuffix.js`).
- Dizeler `mtr.*` (`i18n/locales/mtr.<locale>.js`, 7 dil).
- Masaüstü araç çubuğu: `MessageList` düğme listesine Çevir (placement `lib/hoverToolbarPlacement.js` değişmez; dar modda `is-compact` iken de kalır). iPhone: `glassMessageMenu.js` menüsüne Çevir / Orijinali göster. Klavye kısayolu önerilmez (`lib/shortcuts` çakışma listeleri kontrol edilmeden).
- Bildirimler (push) v1'de çevrilmez.

## Testler (uygulanırken)
- `node backend/lib/messageTranslate/model.selftest.cjs` (yer tutucu koruma, eksik etiket reddi, hash, limitler).
- `node backend/test/messageTranslate.integration.test.cjs` (erişim kuralları, başka sunucu 404, önbellek tek istek, 429, düzenleme / silme).
- `node backend/test/serverCrossScope.integration.test.cjs` (yeni uçlar için vaka).
- `node src/lib/messageTranslate.selftest.mjs`; e2e masaüstü + iPhone, koyu + açık.
