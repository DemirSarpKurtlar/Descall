# Sunucu kuralları onayı (3 taslak)

Tarih: 12 Aralık 2026. Bu klasördeki dosyalar yalnızca taslak; uygulama kodunda henüz bir değişiklik yok.

Sunucu sahibi ya da yöneticisi Sunucu Ayarları'nda kısa bir kural listesi yazar. Her kuralın bir numarası ve başlığı vardır; ayrıntı isteğe bağlıdır. Ardından **"Yeni üyeler kuralları kabul etsin"** anahtarını açar. Sonradan katılan üye kanalları okuyabilir ama kuralları okuyup onay kutusunu işaretleyene ve **Kabul ediyorum**'a basana kadar mesaj yazamaz, tepki veremez ve ses kanalına katılamaz. Mevcut üyeler bundan etkilenmez.

| Dosya | İçerik |
| --- | --- |
| `drafts.html` | Üç taslak yan yana, her biri tek cümleyle |
| `draft-a.html` / `.png` | A · Kapıda kabul (ortada açılan kart) |
| `draft-b.html` / `.png` | B · Sohbetin içinde (yazma alanının yerinde duran kart) |
| `draft-c.html` / `.png` | C · Karşılama ekranı (tam ekran, göz atma modu) |

Her sayfada şu kareler var: koyu masaüstü (ayarlar ve yeni üyenin gördüğü istem), açık masaüstü (kilitli yazma alanı ve kabul sonrası), iPhone (dört ekran). Sayfalar tek başına açılır, ağ bağlantısı gerektirmez. İkonlar Phosphor çizgisinde elle çizilmiş SVG; emoji yok. Tepki çipleri de emoji yerine ikonla çizildi.

## Bugün kodda olanlar (başlangıç noktası)

Basit bir sürüm zaten var. Yeni özellik bunun üzerine kurulmalı, ikinci bir sistem yazılmamalı:

- `servers.rules_text` düz metin olarak saklanıyor; her satır bir kural sayılıyor (`hub/hubData.js` `rulesList`). Düzenleme ekranı `hub/pagesGeneral.jsx` `RulesPage`; burada tek bir çok satırlı alan var.
- Kapı yalnızca `servers.community_enabled` açıkken çalışıyor. `server_members.rules_accepted_at` alanı var. Kabul işlemi `POST /servers/:id/accept-rules` ile yapılıyor (`routes/servers.js`).
- `backend/lib/serverRulesGate.js` `needsRulesAcceptance` şu yerlerde çağrılıyor: mesaj gönderme (`serverChannelHandlers.js`, `RULES_REQUIRED`), ses kanalına katılma (`serverVoiceHandlers.js`), LiveKit jetonu (`routes/webrtc.js`) ve oyun odaları (`casinoRoomAccess.js`).
- İstem ekranları: masaüstünde `ServerRulesModal.jsx`, telefon ve tablette `hub/sheets.jsx` `RulesGateSheet`. Davet önizlemesi `needsRulesAccept` alanını döndürüyor.

Bu sürümdeki eksikler:

1. **Mevcut üyeler de kilitleniyor.** Topluluk özelliği açılınca `rules_accepted_at` alanı boş olan herkes kilitlenir, yani istenen davranışın tersi oluyor.
2. Tepkiler (`reaction:add`), yazıyor bildirimi, anket oyu ve zamanlanmış mesajlar kapıdan geçmiyor.
3. Kurallar başlık ve ayrıntı olarak ayrı saklanmıyor, sürüm numarası yok. "Herkes yeniden kabul etsin" seçeneği de yok.
4. Kapı her mesajda iki veritabanı sorgusu yapıyor (sunucu ve üyelik), önbellek yok. Bu, AGENTS.md'deki "Gentle on the database" kuralına aykırı.
5. Yöneticinin kimin kabul ettiğini göreceği bir ekran yok.

## Veri

Migration önerisi: `supabase/migrations/20261212b_rules_screening.sql`. Yalnızca ekleme yapar, var olan hiçbir şeyi silmez veya değiştirmez. Uygulanmadan önce kod bugünkü davranışla çalışır.

```
servers
  rules_screening       boolean not null default false   -- "Yeni üyeler kuralları kabul etsin"
  rules                 jsonb                             -- [{ id, title, detail }], en fazla 15
  rules_version         int not null default 0            -- "herkes yeniden kabul etsin" ile artar
  rules_updated_at      timestamptz
server_members
  rules_pending         boolean not null default false   -- kapı bu alana bakar
  rules_accepted_at     timestamptz                       -- (zaten var)
  rules_accepted_version int
```

- `rules` kuralları: başlık 1-80 karakter, ayrıntı 0-300 karakter, en fazla 15 kural, `id` kısa ve sabit bir değer (sürükleyip sıralamada ve "okundu" işaretinde kullanılır). Doğrulama sunucuda yapılır (`lib/rulesScreening/model.js`); aynı kurallar istemcide `src/lib/rulesScreening.js` içinde de bulunur ve bir eşlik testi ikisinin aynı kaldığını denetler.
- `rules_text` alanı silinmez. Kaydetme sırasında `rules` içeriğinden `1. Başlık: ayrıntı` biçiminde yeniden üretilir. Böylece eski istemciler (`RulesGateSheet`, davet önizlemesi, `serverPublicPage`) aynı metni göstermeye devam eder.
- **Mevcut üyeler etkilenmez:** `rules_pending = true` yalnızca `insertJoinMembership` içinde atanır, o da sunucuda `rules_screening` açıksa. Anahtar sonradan açıldığında kimsenin satırına dokunulmaz.
- "Herkes yeniden kabul etsin" (Taslak A'da kaydetme seçeneği, Taslak B'de "Değişince yeniden sor" anahtarı) açıkça seçilmesi gereken bir eylemdir. Seçilirse `rules_version` bir artar ve sahip ile muaf olanlar dışındaki tüm üyelerde `rules_pending = true` yapılır. Bu yüzden onay penceresi kaç kişinin kilitleneceğini sayıyla gösterir. Varsayılan seçenek "Sadece yeni üyeler"dir.
- Sahip, Yönetici (ADMINISTRATOR) izni olanlar ve Sunucuyu Yönet (MANAGE_GUILD) izni olanlar hiçbir zaman kilitlenmez; kapı önce bu muafiyeti kontrol eder.
- Anahtar kapatılınca kapı hemen açılır. `rules_pending` satırları silinmez; anahtar yeniden açılırsa bekleyenler yine bekler, yeni katılanlar da eklenir.
- Geçici üyeler (`temporary`) de kapıdan geçer.

## Sunucu tarafında zorlama

Tek kural: `rulesGate(serverId, userId, resolved)` yalnızca şu durumda kilitli döner: sunucuda `rules_screening` açık, kullanıcı muaf değil ve üyelik satırında `rules_pending` true. Yeni kapı `serverRulesGate.js` dosyasındaki `needsRulesAcceptance` işlevinin yerini alır ve aynı adla dışa aktarılır. Böylece bugün çağrılan dört yer değişmeden yeni kurala geçer. Kapı yalnızca `rules_screening` alanına bakar; `community_enabled` kontrolü kaldırılır.

Engellenen her işlem `{ code: "RULES_REQUIRED", errorKey: "rsc.err.required" }` döner. İstemci bu kodu `descall:server-rules-required` olayına çevirir; bu olay bugün de var ve istemi açmak için kullanılır.

| Yol | Dosya | Durum |
| --- | --- | --- |
| Kanal mesajı gönderme (metin, dosya, sesli not, çıkartma, slash komutu) | `socket/serverChannelHandlers.js` `server:channel:message` | var, yeni kurala geçer |
| Mesaj düzenleme | aynı dosya, `server:channel:message:edit` | eklenir (bekleyen üyenin mesajı yok, ama kapı tutarlı olmalı) |
| Tepki ekleme ve kaldırma (sunucu kanalı) | `socket/handlers.js` `reaction:add` / `reaction:remove` | **eklenir** |
| Anket oyu | anket oyu yolu | eklenir |
| Yazıyor bildirimi | `typing:start` (sunucu kanalı) | sessizce düşürülür, hata dönmez |
| Ses ve sahne kanalına katılma, kanal taşıma | `socket/serverVoiceHandlers.js` | var |
| LiveKit ses ve ekran jetonu | `routes/webrtc.js` (`livekit-screen-token` dahil) | var, ekran jetonu eklenir |
| Zamanlanmış mesaj oluşturma | `lib/scheduledMessages.js` create | eklenir |
| Bildirimden hızlı yanıt | `lib/notifyActions` reply (sunucu kanalı) | eklenir |
| Oyun odaları | `lib/casinoRoomAccess.js` | var |
| Okuma, geçmiş, arama, üye listesi, kanal gezme | | açık kalır |

**Veritabanı yükü:** Kapı yeni sorgu açmaz. Mesaj gönderme yolu üyelik satırını zaten okuyor, `rules_pending` o sorguya eklenir. Sunucu satırı `lib/dbLoad/cachedLoader.js` ile 60 saniye önbellekte tutulur ve sunucu ayarı kaydedilince geçersiz kılınır. Kabul edilince `(serverId, userId)` önbelleği hemen silinir. Anahtar kapalıysa üyelik satırına hiç bakılmaz.

**Kabul uç noktası:** `POST /servers/:id/accept-rules { version }`.
- `version` güncel değilse (üye okurken kurallar değiştiyse) 409 `RULES_CHANGED` döner ve yanıtta yeni kurallar gelir. İstem kendini yeniler, onay kutusu temizlenir.
- Kabul tek bir koşullu güncellemedir: `rules_pending = false`, `rules_accepted_at = now()`, `rules_accepted_version = version`. Aynı istek tekrar gelirse sonuç değişmez.
- Kabulün ardından kullanıcının diğer oturumlarına `server:rules:accepted` gönderilir; diğer sekme ve cihazlarda kilit kalkar ve istem kapanır. Bekleyenleri izleme izni olanlara da `server:rules:member` `{ userId, acceptedAt }` gönderilir. Bu olay sunucu odasının tamamına yayınlanmaz.
- Sınır: üye başına dakikada 10 istek.

**Ayarlar:** `PUT /servers/:id/rules { screening, rules, reaccept }` için MANAGE_GUILD gerekir; zaman aşımında olan yönetici reddedilir. Sunucu denetim kaydına `RULES_UPDATE`, `RULES_SCREENING_ON`, `RULES_SCREENING_OFF` ve `RULES_REACCEPT` (kaç üyenin etkilendiğiyle birlikte) yazılır. `server:updated` olayı `rules`, `rulesVersion` ve `rulesScreening` alanlarını taşır; üyeye özel alan içermez. Davet önizlemesi (`ServerInviteLanding`) "Bu sunucuda 5 kural var, katıldıktan sonra kabul edeceksin" satırını gösterebilir. Bu satır yalnızca sayıyı gösterir, kural metni giriş yapmadan gösterilmez.

## Yönetici kimin kabul ettiğini nasıl görür

`GET /servers/:id/rules/acceptance?status=pending|accepted&cursor=` uç noktası MANAGE_GUILD veya KICK_MEMBERS izni ister. Yanıtta sayılar (kabul eden, bekleyen) ve sayfalı bir liste bulunur: üye, katılma tarihi, kabul tarihi ve kabul edilen sürüm. Taslak C için ek olarak son 7 günün hunisi gelir: katılanlar, istemi açanlar ve kabul edenler. "İstemi açtı" yalnızca sayı olarak tutulur ve kişiye bağlanmaz. Sonuç 30 saniye önbellekte tutulur.

- **A:** Ayarlar > Kurallar sağ kartında sayılar ve son bekleyenler, "Kimler kabul etti" bağlantısı. Telefonda "Kabul etti / Bekliyor" satırları.
- **B:** Üyeler sayfasında Tümü / Bekliyor / Kabul filtresi. Bir üyeye dokununca kabul tarihi ve sürümü görünür.
- **C:** Karşılama ayarlarında son 7 günün hunisi ve ortalama kabul süresi, "Bekleyen 7 üye" listesi.
- Üye listesindeki `rulesPending` alanı yalnızca bu izinlere sahip olanlara gönderilir. Diğer üyeler kimin beklediğini görmez.

## Üç taslak

**A · Kapıda kabul.** Üye katılır katılmaz ortada bir kart açılır (telefonda alttan sayfa). Kartta numaralı kurallar, onay kutusu, **Kabul ediyorum** ve **Şimdilik sadece oku** düğmeleri var. Kart kapatılırsa yazma alanı kilit kapsülüne dönüşür ("Kuralları aç"). Tepki düğmeleri soluk görünür, ses kanallarında kilit ikonu olur ve tıklanınca küçük bir ipucu çıkar. Kabul edince bir bildirim görünür ve sohbette yalnızca üyenin gördüğü bir satır kalır. Ayarlar klasik bir form: anahtar, kilitlenenleri gösteren çipler, sıralanabilir kural satırları, sağda kabul durumu ve "değişiklik kaydedilince" seçimi.

**B · Sohbetin içinde.** Pencere açılmaz. Kanal açılınca kurallar yazma alanının yerinde katlanabilir bir kart olarak durur ve mesajlar üstte okunmaya devam eder. Satırlar açıldıkça okundu olarak işaretlenir; bu yalnızca bilgi amaçlıdır, zorunlu değildir. Kart kapatılınca bir kilit çubuğuna dönüşür. Kilitli bir şeye dokunulduğunda (tepki, ses) ayrı uyarı açılmaz, kilit çubuğu vurgulanır. Kabul edince kart yazma alanına döner ve yalnızca üyenin gördüğü bir not çıkar. Ayarlarda üyelerin göreceği kartın kendisi doğrudan düzenlenir.

**C · Karşılama ekranı.** Kanal listesinin en üstünde bir "Karşılama" satırı bulunur. Kabul etmemiş üye sunucuya her girdiğinde buraya düşer. Ekran tam boyuttur: sunucu kapağı, davet eden kişi, üç adım (Kuralları oku, Kabul et, Sohbete katıl), kural kartları ve "Kabul ediyorum ve katıl" düğmesi. **Önce göz at** kanalları açar; üstte bir göz atma şeridi ve kesik çizgili, kilitli bir yazma alanı kalır. Kabulden sonra Hazırsın ekranı ilk adımları gösterir. Ayarlarda hazır kural çipleri ve kabul hunisi var. Ek seçenek olarak "7 günde kabul etmeyen sunucudan çıkarılsın" anahtarı bulunur; kapalı başlar ve yalnızca bu taslakta önerilir.

## Ortak kurallar (hangi taslak seçilirse seçilsin)

- Bütün katmanlar `OverlayPortal` üzerinden açılır; perde `overlay.css` listesinde, yüzeyler `frost.css` listelerinde yer alır. Reduce Transparency, `a11y-solid` ve `gd-lite` altında düz ve opak görünür.
- Hareket yalnızca transform ve opacity ile yapılır, sonsuz animasyon yoktur. Reduce Motion açıkken kısa bir geçiş kullanılır.
- Metinler `rsc.*` anahtarlarıyla 7 dilde bulunur (`i18n/locales/rsc.<locale>.js`). Türkçe ekler `lib/trSuffix.js` ile üretilir ("Kahve ve Kod'a"). Emoji kullanılmaz.
- Yönetici paneli odak kuralı burada da geçerlidir: istem açılınca metin alanına kendiliğinden odaklanılmaz. Onay kutusu klavyeyle kullanılabilir. Taslak A'da Esc "Şimdilik sadece oku" ile aynı işi yapar.
- Testler: `backend/lib/rulesScreening/model.selftest.cjs` (doğrulama, kapı, muafiyetler, sürüm), `backend/test/rulesScreening.integration.test.cjs` (yukarıdaki tablodaki her yol için bir durum: mevcut üye geçer, yeni üye engellenir, kabulden sonra geçer, `RULES_CHANGED`, izin olmadan liste 403 döner), `backend/test/serverCrossScope.integration.test.cjs` dosyasına kabul listesi uç noktası için bir durum, `src/lib/rulesScreening.selftest.mjs` ve masaüstü ile iPhone için koyu ve açık temada bir e2e testi.
