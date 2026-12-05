# Yönetici Paneli eksik analizi (Aralık 2026)

Tarih: 5 Aralık 2026. Kapsam: `frontend/src/components/admin/**`, `frontend/backend/routes/admin*.js`, `legacyFeedbackAdmin.js`, `errors.js`, `frontend/backend/lib/adminPermissions.js` ve kullandıkları kütüphaneler, `frontend/ios/App/DescallWatch/WatchAdmin*.swift`, `supabase/migrations/`.

Yöntem:
- Kod okundu; her admin route dosyasındaki uç noktalar bir betikle çıkarıldı (474 uç nokta) ve `sectionForPath` ile hangi izin bölümüne düştükleri hesaplandı.
- İstemci tarafındaki `adminFetch` / `adminRawFetch` yolları route listesiyle iki yönlü karşılaştırıldı (UI'si olmayan route, route'u olmayan UI).
- Üretim veritabanında (Supabase, proje `pubpfuoymdlgrdevedxk`) yalnızca SELECT sorguları çalıştırıldı: tablo / kolon / fonksiyon varlığı (`to_regclass`, `information_schema`, `pg_proc`) ve birkaç sayım. Hiçbir şey yazılmadı.
- `node scripts/i18n-check.mjs` çalıştırıldı (salt okunur).

İşaretler: **[doğrulandı]** = kodda veya üretim veritabanında görüldü; **[muhtemel]** = koddan çıkarım, çalışırken denenmedi. Öncelik: P0 = bozuk / güvenlik, P1 = yüksek değer, P2 = iyi olur. Efor: S (saatler), M (1-3 gün), L (haftalar).

Genel not: Panel, beklenenden çok daha olgun. Menüdeki her bölümün ekranı ve sunucu route'u var, izin kuralları menüyle eşleşiyor, admin tabloları üretimde mevcut, 7 dilde çeviri kapsaması %100. Aşağıdaki boşlukların çoğu "eski kalıntı", "yetki tutarlılığı", "gözlemlenebilirlik" ve "operasyon süreçleri" türünden.

---

## Özet: en önemli 10 eksik

| # | Eksik | Öncelik | Efor |
|---|---|---|---|
| 1 | 7 admin hesabından 6'sında ne TOTP ne passkey var ve 7'sinin de `admin_permissions` değeri NULL (eski "her bölüm" varsayılanı); ayrıca Yöneticiler ve Güvenlik Merkezi ekranları passkey'i ikinci adım saymıyor | P1 | S |
| 2 | Sahip API token'ı: süresiz, IP listesi boş, kapsam (scope) yok ve her yazma işleminde step-up'ı atlıyor | P1 | M |
| 3 | Yetki tutarsızlığı: rapordan ban / timeout (`/reports/:id/ban`) yalnızca "reports" bölümü istiyor, doğrudan ban "moderation" istiyor | P1 | S |
| 4 | Parçalı denetim kaydı: `promo_audit` (29 satır) ve `maintenance_audit` (3 satır) İşlem kaydı konsolunda görünmüyor; eski geri bildirim silme ve eski hata kaydı silme hiç kaydedilmiyor | P1 | M |
| 5 | Masaüstü geçişi (Electron'dan Tauri'ye) konsolunun 5 sunucu route'u var, ekranı yok | P1 | M |
| 6 | `routes/admin.js` içinde eski, ekranı olmayan ve riskli uç noktalar: tüm arkadaşlık grafiği, bellek içi "genel sohbet" mesajları ve dışa aktarımı, bellek içi DM engeli, iki kez tanımlı `/errors`, hâlâ "mod" rolü dönen `/permissions` | P1 | S |
| 7 | Önbelleksiz ağır okumalar: `/admin/analytics` her açılışta tüm `users` tablosunu iki kez ve 30 günlük `analytics_visitor_days` tablosunu (üretimde 35.566 satır) sayfa sayfa okuyor; Genel Bakış 20 saniyede bir önbelleksiz yenileniyor | P1 | S |
| 8 | Raporlar, itirazlar, işaretli içerik ve geri bildirim kuyruklarında SLA, yaş ve geciken iş uyarısı yok | P1 | M |
| 9 | Operasyon görünürlüğü yok: arka plan işleri (süpürücüler), DB devre kesici (breaker) durumu, 429 / rate-limit isabetleri admin panelinde görünmüyor; Genel Bakış'taki "son 1 saatteki hata" sayısı Hata Kayıtları'ndan değil, sunucu başına bellekteki listeden geliyor | P1 | M |
| 10 | Ses / arama kalitesi panosu yok (link-failed telemetrisi yalnızca Hata Kayıtları'na yazılıyor); KVKK / GDPR silme ve veri talebi takibi yok | P1 | L |

---

## 1. Envanter

Menü kaynağı: `frontend/src/components/admin/adminNav.js:10-22` (`ADMIN_NAV_GROUPS`). Sekme tanımları: `AdminPanel.jsx:97-157`. Toplam 46 menü sayfası (Genel 10, Kişiler 10, Premium 10, İçerik 8, Sistem 8). İzin kuralları: `backend/lib/adminPermissions.js:71-124` (`RULES`), verilebilir bölümler `:16-52` (`GRANTABLE_SECTIONS`), hassas bölümler `:59` (`dmReview`, `serverReview`, `premium`).

Sunucu zinciri (`routes/admin.js:65-76`): `requireAuth` > `requireAdmin` > `adminRateLimit` > `requireAdmin2fa` > denetim bağlamı > step-up endpoint'leri > `requireStepUp` (her POST/PUT/PATCH/DELETE) > `requireAdminSection`. Ayrı bağlananlar: `/admin/antibot` (`server.js:550`, kendi limiti), `/admin/shop2` (`server.js:552`, `adminShop2.js:410-414`), `/api/feedback` (`server.js:674`), `/api/errors` (`server.js:584`).

| Grup | Menü id | Ne yapar | Route dosyası | İzin bölümü |
|---|---|---|---|---|
| Genel | overview | KPI'lar, aktif / yeni üyeler, Yapılacaklar, son işlemler | `adminOverview.js:107`, `admin.js:207` (`/stats`), `admin.js:476` (`/member-pulse`) | overview (her zaman) |
| Genel | maintenance | Bakım pencereleri | `adminMaintenance.js:33-74` | maintenance |
| Genel | agent | Claude yönetici asistanı, planlar, zamanlanmış görevler | `adminAgent.js`, `adminAgentPlans.js` | agent |
| Genel | analytics | Ziyaret / kayıt hunisi, kaynaklar | `admin.js:261` (`/attribution`), `admin.js:290` (`/analytics`) | analytics |
| Genel | signupStats | Kayıt istatistikleri, kaynak ayrımı, CSV | `adminSignupStats.js:89-114` | signupStats |
| Genel | retention | Elde tutma | `adminGrowth.js` (`/growth/retention`, `/growth/onboarding`) | retention |
| Genel | reengage | Yeniden kazanma konsolu | `adminReengage.js` | retention (`adminNav.js:41`) |
| Genel | economy | DesCoin ekonomisi | `adminGrowth.js` (`/growth/economy`) | economy |
| Genel | invites | Davet ödülleri, bekletme / iptal / kurallar | `adminInvites.js` | invites |
| Genel | topUsers | En aktifler | `admin.js:942` | topUsers |
| Kişiler | directory | Kullanıcı listesi | `admin.js:131`, `admin.js:426` | directory |
| Kişiler | people | Kullanıcı dosyası, notlar, oturumlar, Gözünden, KVKK dışa aktarım | `adminPeople.js` | people (dışa aktarım `dmReview` + step-up, `adminPeople.js:238`) |
| Kişiler | reports | Rapor vakaları, atama, zaman çizelgesi | `adminPeople.js:252-458` | reports |
| Kişiler | feedback | Geri bildirim v3, Bug Avcısı | `admin.js:1721-1849`, `adminBugHunter.js`, `legacyFeedbackAdmin.js` | feedback |
| Kişiler | moderation | İşlem masası, şablonlar, eskalasyon, yaptırımlar, işaretli kuyruk, kelime filtresi | `adminModerationDesk.js`, `admin.js:671-870` | moderation |
| Kişiler | appeals | Ban itirazları | `adminAppeals.js:38,52` | moderation |
| Kişiler | dmReview | DM / grup inceleme (gerekçeli görüntüleme) | `admin.js:1053-1158` | dmReview (hassas) |
| Kişiler | serverReview | Sunucu inceleme | `adminServerReview.js` | serverReview (hassas) |
| Kişiler | suspicious | Anti-bot / şüpheli hesaplar | `adminAntibot.js` | suspicious (kendi kontrolü, `adminAntibot.js:44`) |
| Kişiler | accessBans | IP / ağ / cihaz yasakları | `adminAccess.js` | accessBans |
| Premium | premiumWorkspace ... premiumPlans (10 sayfa) | Descall+ / Ultra yönetimi, toplu işlem, finans, kampanyalar, iadeler | `adminPremium.js`, `adminPlus.js` | premium (hassas) |
| İçerik | shop | Mağaza masası (katalog, vitrin, kampanya, hediye, mutabakat) | `adminShopDesk.js`, `admin.js:2092-2366` | shop; DesCoin ve hediye kısmı casino (`adminPermissions.js:110-111`) |
| İçerik | shop2 | Vitrin ve setler | `adminShop2.js` | shop |
| İçerik | promo | Promosyon kodları | `adminPromo.js` | promo |
| İçerik | specialBadges | Özel rozetler + otomatik kurallar | `adminSpecialBadges.js` | specialBadges |
| İçerik | announcements | Duyurular (onay, şablon, diller, push) | `adminAnnouncements.js` | announcements |
| İçerik | serverTranslations | Topluluk çevirileri | `adminServerTranslations.js` | announcements |
| İçerik | livepopup | Canlı popup kampanyaları | `adminLivePopup.js`, `admin.js:1320-1324` | livepopup |
| İçerik | casino | Oyunlar / Kredi | `adminCasino.js`, `admin.js:1955-2047` | casino |
| Sistem | system | Kontrol merkezi: bayraklar, anahtarlar, limitler, yayın, yedek, güvenli yeniden başlatma | `adminSystem.js`, `admin.js:1202-1250` | system |
| Sistem | nodes | Sunucu ağı (hibrit) | `adminNodes.js` | yalnız sahip (RULES `null` + route kontrolü) |
| Sistem | security | Güvenlik merkezi | `adminSecurity.js` | security |
| Sistem | adminToken | Admin API token'ları | `adminTokens.js` | yalnız sahip |
| Sistem | errors | Hata Kayıtları (gruplu) | `adminErrors.js:40-112` | errors |
| Sistem | perf | Performans (RUM, sürüm gerilemeleri, Lighthouse) | `adminPerf.js` | perf |
| Sistem | audit | İşlem kaydı konsolu | `adminAuditConsole.js` | audit |
| Sistem | staff | Yöneticiler ve bölüm yetkileri | `adminStaff.js:23-84` | staff (yalnız sahip) |
| Menüde yok | (watch games) | Apple Watch oyun skorları | `adminWatchGames.js` | games (yalnız sahip) |
| Menüde yok | (desktop migration) | Electron'dan Tauri'ye geçiş konsolu | `adminDesktopMigration.js:104-180` | system (listelenmemiş yol) |

Apple Watch yönetici menüsü (`WatchAdminModels.swift:289-290`): reports, feedback, errors, maintenance, accessBans, people + Genel Bakış + oyunlar. Kullandığı tüm uç noktalar sunucuda var [doğrulandı] (`WatchAdminViews.swift:484-1062` ile `adminPeople.js`, `admin.js`, `adminErrors.js`, `adminMaintenance.js`, `adminAccess.js` eşleşiyor).

Menü ile izinler arasında eksik eşleşme yok [doğrulandı]: `menuSections()` ile `GRANTABLE_SECTIONS` + sahip sayfaları birebir örtüşüyor; bunu `adminStaff.selftest.mjs` de kontrol ediyor.

---

## 2. Bozuk veya yarım kalanlar

### 2.1 Route var, ekran yok

| Öncelik | Efor | Bulgu | Kanıt | Öneri |
|---|---|---|---|---|
| P1 | M | Masaüstü geçişi konsolu (yüzde, allowlist, kill switch, önizleme, huni) sadece sunucuda. `src` içinde `desktop-migration` geçen tek bir istemci dosyası yok [doğrulandı] | `adminDesktopMigration.js:1-16, 104-180` | Sistem altında bir "Masaüstü geçişi" sekmesi ekleyin veya route'ları kaldırın; şu an kill switch yalnızca curl / token ile kullanılabiliyor |
| P1 | S | `GET /friends/graph` tüm arkadaşlık grafını ve bekleyen istekleri döndürüyor, ekranı yok, okuma denetlenmiyor; "directory" yetkisi yetiyor [doğrulandı] | `admin.js:1192-1200` | Kaldırın |
| P1 | S | Bellek içi "genel sohbet" araçları: listele / düzenle / sil / tepkileri sil / kullanıcının tüm mesajlarını sil / işaretle ve `GET /export/messages` (denetimsiz tam dökme). Ekranı yok [doğrulandı] | `admin.js:963-1044` | Kaldırın; mesaj silme işleri DM / Sunucu inceleme üzerinden yapılıyor |
| P2 | S | `POST /dm/block`, `/dm/unblock` sadece bellekte (`state.dmBlockPairs`), yeniden başlatmada kaybolur, ekranı yok [doğrulandı] | `admin.js:1173-1190` | Kaldırın veya kalıcı hale getirip DM incelemeye bağlayın |
| P2 | S | `POST /users/bulk` (eski toplu işlem) ekranı yok; yenisi `/moderation/bulk` [doğrulandı] | `admin.js:870`, `moderation/ActionDesk.jsx:394` | Kaldırın |
| P2 | S | `GET /users/:id/activity`, `GET /users/:id/analytics`, `GET /sockets`, `POST /sockets/kick/:userId`, `POST /chat/freeze`, `/chat/slowmode`, `/maintenance` (eski bayrak), `/profanity` ve `GET /popup/recent` için istemci çağrısı yok [doğrulandı, betik + grep] | `admin.js:917, 403, 1416, 1406, 1271-1307, 1320` | Kaldırın; aynı işler Sistem, Moderasyon ve Bakım sekmelerinde |
| P2 | S | Eski, bellekteki hata kaydı araçları (`/errors` liste, sil, toplu sil, arşivle, dışa aktar) ekranı yok; Hata Kayıtları artık `/error-groups` kullanıyor [doğrulandı] | `admin.js:1427-1960` | Kaldırın (bkz. 2.4) |

Ters yön (UI var, route yok): betik karşılaştırmasında gerçek bir eksik route bulunmadı [doğrulandı]; çıkan eşleşmeyenlerin hepsi sorgu dizesi eklenmiş şablon yollardı.

### 2.2 Kullanılmayan (ölü) istemci kodu

| Öncelik | Efor | Bulgu | Kanıt | Öneri |
|---|---|---|---|---|
| P2 | S | Hiçbir yerden import edilmeyen bileşenler: `AdminShop.jsx` (794 satır, yerini `shopdesk/AdminShopDesk.jsx` aldı), `AdminDescoinReconcile.jsx`, `AdminEdgeRealtime.jsx` (yerini Sistem > bayraklar aldı), `AdminUserAnalytics.jsx` [doğrulandı, import aranarak] | `components/admin/AdminShop.jsx:195`, `AdminEdgeRealtime.jsx:13` | Silin; `AdminShop.jsx` iki selftest tarafından hâlâ okunuyor (`auraOverlayPreview.selftest.mjs:13`, `avatarEffectGeometry.selftest.mjs:59`), onları `shopdesk`'e çevirin |
| P2 | S | `AdminPanel.jsx` içinde kullanılmayan durum ve yükleyiciler: `loadGrowth` (500 kullanıcıyla istemci tarafı büyüme hesabı), `loadErrors`, `filteredUsers`, `usersOnlineCount`, `usersAdminCount`, `attributionStats` | `AdminPanel.jsx:411-415, 472-478, 600-650, 714-731` | Silin; dosya 1082 satır |

### 2.3 Eksik migration / 503 durumları

Üretimde kontrol edilen tüm admin tabloları mevcut [doğrulandı]: `admin_audit` (istek kolonlarıyla), `admin_audit_views/rules/reviews/notes`, `access_bans`, `access_ban_hits`, `error_group_state`, `error_logs.fingerprint/platform/app_version`, `user_report_notes`, `user_reports.assignee_id`, `admin_user_notes`, `credit_ledger`, `user_game_limits(+history)`, `maintenance_windows/audit`, `ban_appeals`, `moderation_templates/rules`, `profanity_rules(+hits)`, `flagged_messages`, `security_events`, `security_setting_changes`, `popup_*`, `perf_*`, `lighthouse_runs`, `admin_api_token*`, `node_*`, `agent_*`, `admin_agent_*`, `referral_*`, `premium_*`, `descoin_watchlist`, `descoin_reconcile_*`, `shop_campaigns`, `shop_storefront_sections`, `desktop_migration_config`, `auto_badge_rules`, `server_content_l10n/translations`, `server_deletion_log`, `admin_watch_game_*`; fonksiyonlar `admin_server_overview`, `admin_server_channel_stats`, `admin_activity_days`, `admin_descoin_flow`, `special_badge_auto_grant`; kolonlar `server_messages.edit_history`, `users.admin_permissions`, `users.is_super_admin`, `users.totp_*`.

Dolayısıyla tablo eksikliği yüzünden 503 / `not_ready` dönen bir admin özelliği bulunmadı. Kalan bilinmeyenler:

| Öncelik | Efor | Bulgu | Kanıt | Öneri |
|---|---|---|---|---|
| P2 | S | "Taslak çevir" (Duyurular, Topluluk çevirileri) ve Admin asistanı `ANTHROPIC_API_KEY` ister; ortam değişkeni bu çalışmada doğrulanmadı [muhtemel] | `adminServerTranslations.js` (`TRANSLATE_UNAVAILABLE`) | Sistem sağlık kartına "AI anahtarı var / yok" satırı ekleyin |
| P2 | S | Belgeler eskimiş: AGENTS.md `20261114_server_review.sql` için "not applied" diyor, ama `edit_history` ve iki fonksiyon üretimde var [doğrulandı] | AGENTS.md "Sunucu inceleme" girdisi | Belgeyi güncelleyin |
| P2 | S | `world_game_scores` üretimde yok; beklenen durum ("not applied", oyunlar bağlı değil) [doğrulandı] | `supabase/migrations/20261105_world_game_scores.sql` | Yok |

### 2.4 Tutarsız / hatalı davranış

| Öncelik | Efor | Bulgu | Kanıt | Öneri |
|---|---|---|---|---|
| P1 | S | Rapordan ban / timeout yalnızca "reports" bölümü istiyor; aynı kalıcı ban `/users/:id/ban` üzerinden "moderation" istiyor. Sadece "reports" verilen bir admin kalıcı ban atabilir (Watch da bu yolu kullanıyor) [doğrulandı] | `adminPermissions.js:89` ve `:113`, `adminPeople.js:286-335, 457-458`, `WatchAdminViews.swift:558` | `applyFromReport` içinde `canOpen(..., "moderation")` isteyin, ya da bunu bilinçli kural olarak belgeleyin |
| P1 | S | Genel Bakış ve Watch'taki "son 1 saatteki hata" sayısı `state.serverErrorLog`'dan (sunucu başına bellek, eski `appendErrorLog`) okunuyor; Hata Kayıtları ise `error_logs` tablosunu gösteriyor. PC node + Render varken sayı sadece o node'un. Yapılacaklar'daki hata satırı da Hata Kayıtları yerine Sistem sekmesine gidiyor [doğrulandı] | `adminOverview.js:115`, `runtime/sharedState.js:109-123`, `adminOverviewModel.js:91` | KPI'yı `error_logs` / `error_group_state` üzerinden hesaplayın, `tab: "errors"` yapın |
| P1 | S | Yöneticiler ekranı ve Güvenlik Merkezi "2FA açık / kapalı" bilgisini yalnızca `totp_enabled_at`'ten alıyor; Aralık 2026'dan beri passkey de admin ikinci adımı sayılıyor. Sadece passkey'i olan admin "kapalı" görünür, "2FA hatırlat" ona da gider, güvenlik skoru düşer [doğrulandı] | `adminStaff.js:37,54`, `securityCenter.js:66-77, 207-213` | `passkey_credentials` (askıya alınmamış) kontrolünü ekleyin |
| P2 | S | İki kez tanımlı route'lar: `GET /errors` (`admin.js:1469` ve `:1548`, ikincisine hiç ulaşılmaz), `POST /errors/bulk-delete` (`:1675` ve `:1881`) [doğrulandı] | `admin.js` | Eski hata kodunu topluca silin |
| P2 | S | `GET /permissions` hâlâ `["user", "mod", "admin"]` ve "mod" matrisini dönüyor; sahip kuralı moderatör rolünü yasaklıyor [doğrulandı] | `admin.js:1528-1537` | Kaldırın |
| P2 | S | DesCoin işlemleri (hediye, bakiye verme, mutabakat düzeltme) Mağaza masasında duruyor ama "casino" (Oyunlar / Kredi) iznine bağlı. Sadece "shop" yetkisi olan admin bunları göremez, sadece "casino" olan admin DesCoin basabilir. AGENTS.md kredilerin "DesCoin değil" olduğunu söylüyor [doğrulandı] | `adminPermissions.js:110-111`, `shopdesk/AdminShopDesk.jsx:82-192` | Ayrı bir "wallet" / "economyOps" bölümü açın, `SENSITIVE_SECTIONS`'a ekleyin |
| P2 | S | Genel Bakış'ın yedek yolu (`loadLegacyOverview`) izin kontrolü yapmadan 7 uç noktayı çağırıyor; dar yetkili adminde her biri 403 ve "access_denied" denetim kaydı üretir [doğrulandı] | `AdminOverview.jsx:120-131` | `can(...)` kontrolleri ekleyin |
| P2 | S | Tüm adminler (`is_admin`) soket "admin" odasına giriyor ve bölüm iznine bakılmadan tüm `admin:update` / `admin:audit` olaylarını alıyor (rapor hedef id'leri, popup başlıkları vb.). Tam `admin:sync` ise sadece `admin` kullanıcı adına gidiyor [doğrulandı] | `socket/handlers.js:805-809`, `socket/adminHandlers.js:36-37, 153-156`, `lib/auditRuntime.js:90` | Olayları bölüme göre filtreleyin veya bölüm başına oda kullanın |
| P2 | S | Watch'tan ban her zaman kalıcı, kategori "other", gerekçe yok; denetim kaydında neden boş kalır [doğrulandı] | `WatchAdminViews.swift:1062`, `:558` | Hazır gerekçe seçici (spam, taciz, ...) ekleyin |
| P2 | S | Bütün içerik filtresi kuralları `mask` eyleminde (80 kural, 88 isabet), bu yüzden `flagged_messages` hiç dolmamış (0 satır); işaretli içerik kuyruğu fiilen kullanılmıyor. `ban_appeals` da hiç satır almamış [doğrulandı, üretim sayımı] | üretim: `profanity_rules.action`, `flagged_messages`, `ban_appeals` | Ağır kurallar için "flag" eylemi tanımlayın; itiraz formunun kullanıcıya ulaştığını uçtan uca test edin |

### 2.5 TODO / yer tutucu

`TODO|FIXME|XXX|HACK|coming soon|yakında|not implemented|lorem` araması admin kodunda (istemci, route'lar, Watch) yer tutucu bulmadı [doğrulandı]. Eşleşmeler "Yapılacaklar" (`buildTodo`) ve "Yakında bitiyor" metniydi.

### 2.6 i18n

- `node scripts/i18n-check.mjs`: tr, de, es, fr, pt-BR, ru %100 (23.293/23.293) [doğrulandı]. Admin metinlerinde eksik çeviri yok.
- Watch admin metinleri (`WatchStrings.swift`) her anahtarda 7 dili içeriyor [doğrulandı, betikle].
- P2 / M: sabit kodlanmış kullanıcıya görünen metin tabanında admin dosyaları 261 kayıt tutuyor; en büyüğü `backend/routes/admin.js` (104), `lib/adminTokens/mcp.js` (40), `adminAntibot.js` (35), `adminPeople.js` (11). Bunlar çoğunlukla `errorKey` taşımayan İngilizce `{ error: "..." }` yanıtları; Türkçe panelde İngilizce hata görünür. Bir yanıt Türkçe sabit kodlu: `adminPeople.js:453` ("Not eklenemedi."). Kanıt: `frontend/scripts/i18n-hardcoded-baseline.json`. Öneri: `apiError(...)` + `errorKey` kullanın.

### 2.7 Telefon genişliği ve Watch

- `AdminShell` telefon düzeni (üst çubuk + tam ekran çekmece) var; `readAdminLayout` 720 px altını "phone" sayıyor (`AdminPanel.jsx:191-195`). Admin stil dosyalarının çoğunda `@media` / `@container` kuralı var. `admin-signup-stats.css` hiç medya sorgusu içermiyor ama telefon için `st3-phone` sınıfı kullanılıyor (`SignupStatsWindow.jsx:868`). Ekranlar tek tek telefonda görsel olarak denenmedi [muhtemel: çalışıyor].
- P2 / M: Watch admin menüsünde itirazlar, işaretli içerik, şüpheli hesaplar, Premium ve Sistem acil kilitleri yok (`WatchAdminModels.swift:289-290`). Yalnızca passkey'i olan admin Watch'tan değişiklik yapamaz (kod istiyor, AGENTS.md'de belgeli).

---

## 3. Eksik özellikler

Her madde koddan arandı. "Var" diyenler kanıtla, "yok" diyenler arama terimiyle verildi.

| Konu | Durum | Kanıt | Öncelik / Efor | Öneri |
|---|---|---|---|---|
| Toplu moderasyon | Var (Moderasyon > İşlem masası, banlar tek tek BanDialog kuyruğundan) | `adminModerationDesk.js:159`, `moderation/ModerationDesk.jsx:8` | - | - |
| Ban itirazları | Var, ama üretimde hiç itiraz yok | `adminAppeals.js:38-52`; üretim `ban_appeals` = 0 | P2 / S | Kullanıcı akışını uçtan uca test edin |
| Kuyruk SLA'ları (rapor, itiraz, işaretli, geri bildirim) | Yok: `sla`, `overdue`, `dueAt` admin kodunda geçmiyor | grep 0 sonuç | P1 / M | Her kuyruğa yaş, hedef süre, geciken rozeti ve Genel Bakış Yapılacaklar satırı ekleyin |
| İçerik filtresi / kelime listesi | Var | `adminModerationDesk.js:382-451` | - | (bkz. 2.4, hepsi mask) |
| Otomatik spam tespiti incelemesi | Var (Şüpheli: anti-bot) | `adminAntibot.js` | - | - |
| İade / abonelik yönetimi | Var (Plus çalışma alanı: iade talepleri, uzatma, iade) | `adminPlus.js:189-296`, `premium/PlusWorkspace.jsx` | - | - |
| DesCoin dolandırıcılık incelemesi | Var (izleme listesi, mutabakat, anti-bot). İzleme listesi üretimde boş | `adminShopDesk.js:940-1224`; üretim `descoin_watchlist` = 0 | P2 / S | İzleme kurallarının tetiklendiğini doğrulayın |
| Mağaza katalog ve set zamanlama | Var (kampanyalar, vitrin bölümleri, set / gece pazarı) | `adminShopDesk.js:572-742`, `adminShop2.js` | - | - |
| Duyuru / yayın | Var (Duyurular onay akışıyla, Sistem > Yayın, Canlı popup) | `adminAnnouncements.js`, `adminSystem.js:508` | - | - |
| Push kampanyaları | Kısmen: duyurunun `push` bayrağı var; ayrı push kampanyası, segment, gönderim / açılma ölçümü yok | `adminAnnouncements.js:141, 214` | P2 / M | Duyuru kitlesini push kampanyası olarak da sunun, teslim / açılma sayın |
| Özellik bayrakları ve kademeli açılış | Var (mod, yüzde, platform, ekip; geçmiş, geri alma, otomatik geri çekme) | `lib/systemFlags.js:6, 53-76, 308`, `adminSystem.js:352-417` | - | - |
| A/B testleri | Yok: deney + metrik eşlemesi yok (yalnızca shop2'de set varyantları) | grep `experiment|abTest` | P2 / L | Bayrak yüzdelerine metrik karşılaştırması ekleyin |
| Kullanıcı segmentasyonu / dışa aktarım | Kısmen: duyuru kitle önizlemesi, Premium toplu işlem, kayıt CSV'si; genel segment oluşturucu ve kullanıcı listesi CSV'si yok [muhtemel] | `adminAnnouncements.js:330`, `adminSignupStats.js:98-114` | P2 / M | Dizine filtrelenmiş CSV dışa aktarım (denetimli) ekleyin |
| Sunucu / topluluk sağlığı | Var (Sunucu inceleme: risk skoru, hacim, rapor, ban) | `adminServerReview.js`, `lib/serverReview.js` | - | - |
| Ses kalitesi panosu | Yok: yalnızca `voicejoin` süresi Performans'ta; düşme oranı, link-failed türleri, TURN / relay kullanımı `callDiag` ile `error_logs`'a gidiyor, panosu yok | `perf/perfAdminModel.js:14`, `lib/callDiag.js:82-110` | P1 / M | Hata Kayıtları'ndaki `call:telemetry` satırlarından ses sağlığı kartı (platform, link türü, gün) |
| Platform başına sürüm benimseme | Kısmen: Performans'ta sürüm kartı (oturum sayısı) var; mağaza / masaüstü sürüm dağılımı ayrı değil | `perf/AdminPerf.jsx:554, 795-824` | P2 / S | Sistem'e "aktif sürümler" grafiği |
| Platform başına çökme raporu | Var (Hata Kayıtları platform ve sürüm alanlarıyla gruplu) | `adminErrors.js`, üretim `error_logs.platform/app_version` | - | iOS / Android yerel çökmeleri (Crashlytics benzeri) yok [muhtemel] |
| Destek gelen kutusu / geri bildirim SLA | Gelen kutusu var (Geri bildirim v3), SLA yok | `feedback3/AdminFeedbackV3.jsx` | P1 / S | Bkz. SLA satırı |
| Hukuki talepler (KVKK / GDPR silme, dışa aktarım takibi) | Kısmen: kullanıcı başına KVKK dışa aktarım (denetimli) var; silinmiş / silinmeyi bekleyen hesaplar, kullanıcının kendi veri talepleri ve resmi talepler için kayıt / liste yok | `adminPeople.js:238-248`; admin kodunda `deletion|anonymi` yok; `auth.js:2519` kullanıcı silme | P1 / M | "Hukuki talepler" sekmesi: talep, son tarih, durum, ilgili dışa aktarım / silme |
| Admin etkinlik uyarıları | Var (İşlem kaydı anomalileri, inceleme / onay) | `adminAuditConsole.js:429-430` | - | - |
| Rol / izin denetimi | Var (Yöneticiler + İşlem kaydı) | `adminStaff.js:84` | P2 / S | Bölüm değişikliklerini kişi başına zaman çizelgesi olarak gösterin |
| Admin başına 2FA zorunluluğu durumu | Var ama passkey'i saymıyor (bkz. 2.4) | `adminStaff.js:54` | P1 / S | - |
| Veri saklama ayarları | Yok: saklama süreleri kod sabitleri (anti-bot, perf, token çağrıları 7 gün) | `adminAntibot.js` (`RETENTION_DAYS`), migration `20261121_admin_api_tokens.sql` | P2 / M | Sistem'de salt okunur "saklama politikası" tablosu |
| Sistem durumu / olay sayfası | Kısmen: genel durum sayfası statik not + API yoklaması; admin'den olay (incident) yayınlama, zaman çizelgesi, olay sonrası rapor yok. Bakım pencereleri ve popup "incident" şablonu var | `src/site/pages/StatusPage.jsx:25-77`, `adminLivePopup.js` | P2 / M | Bakım penceresinin yanına "olay" türü ekleyip durum sayfasına bağlayın |
| Zamanlanmış işler görünümü | Yok: statusExpiry, scheduledMessages, autoBadges, dmStreak bildirimleri, firstWeekNotify, premium planlayıcı, davet temizliği, perfJobs; son çalışma / hata / süre görünmüyor | grep `sweeper|cron` admin kodunda yalnız mutabakat | P1 / M | Her işten kalp atışı alıp Sistem'de tablo |
| DB yükü / breaker durumu | Yok: `lib/dbLoad/dbBreaker.js` admin sağlık çıktısında yok | `lib/systemHealth.js` (dbLoad import yok), grep 0 | P1 / S | Sağlık kartına breaker durumu, son açılma, istek / hata oranı |
| Rate-limit panosu | Kısmen: Sistem > Limitler ayarı var, 429 isabet sayıları yok | `adminSystem.js:463-474` | P2 / S | Limit başına son 24 saat 429 sayısı |
| Global varlık araması | Yok: Ctrl K yalnızca menü bölümlerini arıyor; kullanıcı / sunucu / mesaj id'si ile tek arama yok | `adminNav.js:112-130` | P2 / M | Ctrl K'ya id / kullanıcı adı / sunucu araması |

---

## 4. Genel kalite

### 4.1 Gezinme ve bilgi mimarisi

- P2 / M: 46 menü sayfası; Premium tek başına 10 sayfa (Çalışma alanı ve Pano çakışıyor). Benzer işler dağınık: Kullanıcılar (directory) ve Kişiler (people); Mağaza ve Vitrin ve Setler; Şüpheli, Güvenlik ve Erişim yasakları; Analitik, Kayıt İstatistikleri, Elde tutma, Ekonomi, Yeniden kazanma. Kanıt: `adminNav.js:11-21`. Öneri: Premium'u tek sayfa + iç sekmeler yapın; "Büyüme" grubunu ayırın.
- P2 / S: İtirazlar hem `/appeals` hem `/moderation/appeals` ile okunuyor (iki uç nokta). Kanıt: `adminAppeals.js:38`, `adminModerationDesk.js:464`.

### 4.2 Bölümler arası tutarlılık

- Denetim kaydı farklı tablolara yazılıyor ve konsol yalnızca `admin_audit` + `moderation_actions` okuyor (`lib/auditConsoleStore.js:164, 227`). Üretimde `promo_audit` 29, `maintenance_audit` 3 satır; `admin_audit` içinde promo / bakım işlemi 0 [doğrulandı]. Promosyon yazmaları yalnızca DB fonksiyonunda kaydediliyor (`adminPromo.js:6`), bakım yalnız `maintenance_audit`'e (`maintenanceService.js:12, 66`). P1 / M: ikisini de `state.appendAudit` ile çift yazın veya konsol birleştirmesine ekleyin.
- Hata yanıtları: yeni route'lar `apiError` + `errorKey` kullanıyor, eski `admin.js` çıplak İngilizce `{ error }` dönüyor (bkz. 2.6).

### 4.3 Performans

| Öncelik | Efor | Bulgu | Kanıt | Öneri |
|---|---|---|---|---|
| P1 | S | `/analytics`: her açılışta tüm `users` (1.214 satır) ve 30 günlük `analytics_visitor_days` (35.566 satır, yaklaşık 36 PostgREST sayfası) + `analytics_events`; ayrıca `loadSourceBreakdown` tüm kullanıcıları bir kez daha okuyor. Önbellek yok | `admin.js:250-310` | `cachedLoader` ile 5-10 dk önbellek ya da SQL özet fonksiyonu (Aralık DB olaylarındaki kurallarla uyumlu) |
| P2 | S | Genel Bakış 20 sn'de bir ve her varlık değişiminde (en sık 10 sn) yaklaşık 14 sorguyla yeniden hesaplanıyor, sunucuda önbellek yok | `AdminOverview.jsx:187-196`, `adminOverview.js` (8 sorgu) + `lib/adminOverview.js` (6 sorgu) | 15-30 sn tek uçuşlu önbellek |
| P2 | S | `/growth/*` ve `/signup-stats` de sayfalı tam taramalar yapıyor [muhtemel, önbellek görülmedi] | `adminGrowth.js:89-268` | Aynı önbellek |

### 4.4 Güvenlik

| Öncelik | Efor | Bulgu | Kanıt | Öneri |
|---|---|---|---|---|
| P1 | S | 7 admin hesabının 6'sında ne TOTP ne askıya alınmamış passkey var; bu hesaplar panele girince 2FA kapısına takılır. 7'sinin de `admin_permissions` değeri NULL, yani hassas olmayan tüm bölümler (Sistem, Güvenlik, İşlem kaydı, casino ile DesCoin basma, Admin asistanı dahil) 2FA kurulduğu anda açılır [doğrulandı, üretim sayımı] | `adminPermissions.js:60, 151`; üretim `users` | Kullanılmayan admin bayraklarını kaldırın, kalanlara dar bölüm listesi verin |
| P1 | M | Admin API token'ları sahip gibi davranıyor, kapsamları yok ve step-up'ı tamamen atlıyor (`req.apiToken`). Üretimde 1 aktif token: süresiz, IP listesi boş [doğrulandı] | `middleware/adminSecondFactor.js:132, 166, 184`, `requireAdmin.js:12`, migration `20261121_admin_api_tokens.sql:3-8` | Salt okunur / bölüm kapsamlı token, yazma için kısa ömür, zorunlu IP listesi veya süre |
| P1 | S | Denetimsiz yazmalar: `DELETE /api/feedback/:id` kullanıcı geri bildirimini kalıcı siliyor, kayıt yok; eski hata kaydı silme / arşiv uç noktaları da kayıtsız [doğrulandı] | `legacyFeedbackAdmin.js:91-99`, `admin.js:1664-1700, 1881-1915` | Kaydı ekleyin veya route'ları kaldırın |
| P2 | S | `/api/feedback` ve `/api/errors` admin route'ları `adminRateLimit` ve denetim bağlamı (`auditRuntime`) olmadan bağlanmış | `legacyFeedbackAdmin.js:19`, `errors.js:124-159` | Aynı zinciri kullanın |
| P2 | S | Denetimsiz hassas okumalar: `/friends/graph`, `/export/messages` (bkz. 2.1) | `admin.js:1041, 1192` | Kaldırın |

Step-up ve bölüm kontrolü kapsamı: admin router'ı altındaki tüm yazma route'ları `requireStepUp` ve `requireAdminSection` arkasında [doğrulandı, `admin.js:74-76`]; ayrı bağlanan `shop2`, `antibot`, `/api/feedback`, `/api/errors` de step-up kullanıyor [doğrulandı]. Sezgisel taramada kayıt kelimesi geçmeyen yazma route'larının çoğu kaydı kütüphanede yapıyor (örnek: `adminCasino.js` `adjustCredits`, `adminSystem.js` `systemSettingsChange`, `adminDesktopMigration.js` başlık notu); gerçek denetimsiz olanlar yukarıdaki tabloda.

### 4.5 Denetlenebilirlik

- İyi: kalıcı, ekleme-yalnız `admin_audit`, istek bilgileri (maskeli IP, user agent, request id, endpoint, step-up), anomali kuralları, geri alma, notlar. Üretimde ilk kayıt 30 Ekim 2026, toplam 155 satır [doğrulandı].
- Eksik: ayrı denetim tabloları birleşmiyor (4.2); Watch'tan banlar gerekçesiz (2.4).

### 4.6 Boş durumlar ve arama

- Boş durumlar bölüm bölüm görsel olarak denenmedi. Yeni bölümler (Genel Bakış Yapılacaklar, İşlem kaydı, Mağaza masası) açık boş durum metinleri içeriyor [muhtemel: tutarlı].
- Arama: menü araması Türkçe katlamalı (`adminNav.js:98-104`); kişi araması (`/people/search`), İşlem kaydı sorgu çubuğu, Sunucu inceleme araması var. Bölümler arası global arama yok (bkz. 3).

---

## Doğrulanmayanlar

- Ekranlar tarayıcıda veya telefonda çalıştırılmadı; telefon düzeni yalnızca koddan değerlendirildi.
- Ortam değişkenleri (`ANTHROPIC_API_KEY`, ödeme sağlayıcı anahtarları) kontrol edilmedi.
- Watch uygulaması derlenmedi; yalnızca kaynak ve uç nokta eşleşmesi kontrol edildi.
- Üretim sorguları yalnız SELECT idi; hiçbir veri değiştirilmedi.
