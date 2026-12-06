# Yönetici bildirimleri: analiz ve yapılanlar (Aralık 2026)

## Özet

- Önceden yöneticilere giden uyarılar dağınıktı:
  - bir kısmı yalnızca e-posta ile gidiyordu,
  - bir kısmı yalnızca panel açıkken socket ile geliyordu,
  - yalnızca birkaç tanesi iPhone push olarak gidiyordu (Node anahtarları, performans, antibot).
- Artık tek bir yol var: `backend/lib/adminNotify` (`notify(kind, payload)`).
  - **Alıcı:** olayın bölümünü açabilen yöneticiler. Sahip (`admin` / `is_super_admin`) her zaman alır.
  - **Kişi başı tercih:** her olay için push / panel ayrı ayrı açılıp kapatılır. Sessiz saatler de kişi başıdır.
  - **Tekrar önleme:** her olayın kendi penceresi var (throttle + dedupe). Pencere içinde bekletilenler bir sonraki bildirimde "+N daha" olarak görünür.
  - **Teslim kanalları:**
    - socket `admin:notify` (paneldeki zil),
    - uygulama içi bildirim (`notification:new`, tip `admin_notify`),
    - push: iOS APNs ve web push.
  - **Önem derecesi:** info / warning / critical.
    - Critical sessiz saatleri ve iPhone'daki Rahatsız Etme'yi atlar.
    - iOS'ta `interruption-level: time-sensitive` ile gider.
- Panelde:
  - üstte bir zil ve gelen kutusu var; bir bildirime basınca ilgili bölüm açılır;
  - "Ayarlar" sekmesi = Bildirimler kartı.
- iPhone'da bildirime dokunmak Yönetici Paneli'ni o bölümde açar. Masaüstü uygulamasında yönetici penceresi `?tab=` ile açılır.

## Olay tablosu

Sütunlar:

- **Önce:** bu değişiklikten önce yöneticiye nasıl ulaşıyordu.
- **Şimdi:** `kind` / bölüm / önem / push varsayılanı.
- **Neden:** bu olayın neden bildirim gerektirdiği.

| Olay | Önce | Şimdi | Neden |
|---|---|---|---|
| Yeni rapor | E-posta (`reportAlertEmail`), `admin:update` (panel açıkken) | `reportNew` / reports / info / push kapalı | Panelde görünür, telefon her raporda çalmasın |
| Acil rapor (çocuk güvenliği, tehdit, kendine zarar, doxxing) | Diğer raporlarla aynı e-posta | `reportUrgent` / reports / **critical** / push açık | Dakikalar önemli; sessiz saatleri atlar |
| Aynı hesap hakkında 3+ açık rapor | Yok | `reportHot` / reports / warning / push açık | Toplu şikayet = olası taciz dalgası |
| İtiraz (ban appeal) | Sadece panel listesi | `appealNew` / moderation / info / push açık | Kullanıcı yanıt bekliyor |
| Filtreye takılan içerik | `flagged_message` admin odası | `flaggedContent` / moderation / info / push kapalı | Hacimli, gelen kutusu yeterli |
| Yeni geri bildirim / kullanıcı yanıtı | `feedback:new` / `feedback:user_reply` (panel açıkken) | `feedbackNew`, `feedbackReply` / feedback / info / push kapalı | Panel kapalıyken de görünsün |
| İstemci hata patlaması (10 dk'da 60+) | `error:new` (panel açıkken) | `errorSpike` / errors / warning / push açık | Bir sürüm bozulmuş olabilir |
| Tek hata grubunda patlama (10 dk'da 25+) | Yok | `errorIssueSpike` / errors / warning / push kapalı | Gelen kutusu yeterli |
| Çözülmüş hatanın geri gelmesi | Yok (yalnızca listede "regresyon") | `errorRegression` / errors / warning / push açık | Düzeltme tutmamış |
| DB devre kesici açıldı / düzeldi | Yalnızca sunucu logu | `dbBreakerOpen` (**critical**), `dbBreakerRecovered` / system | 29 Kasım ve 4-5 Aralık DB olaylarında kimse anında bilmedi |
| Arka plan işi başarısız (shop2 toplu işleri) | Yok | `jobFailed` / system / warning / push açık | Sessiz kalan yarım işler |
| Bakım başladı / bitti | `maintenance:state` (kullanıcılara) | `maintenanceStarted`, `maintenanceEnded` / maintenance / info | Planlanan pencere gerçekten başladı mı |
| Node anahtarı uyarısı | iPhone push `admin-nodes` (yalnız sahip) | `nodesAlert` / nodes / critical / sahip (eski push kalır, adminNotify push'u tekrar göndermez) | Panel gelen kutusuna da düşsün |
| Performans gerilemesi | Push `admin-perf` + `admin:perf-alert` | `perfRegression` / perf / warning (eski push kalır) | Aynı |
| Rate limit fırtınası (10 dk'da 300+ red) | Yok | `rateLimitStorm` / security / warning / push açık | Saldırı ya da istemci döngüsü |
| Step-up hataları (bir yöneticide 15 dk'da 3+) | Yok | `stepUpFailures` / security / warning / push açık | Yönetici hesabına saldırı |
| Admin token uyarısı | Socket + e-posta (yalnız sahip) | `tokenAlert` / adminToken / critical / sahip | Sızmış token şüphesi |
| Erişim yasağı vuruş patlaması (10 dk'da 40+) | Yok | `accessBanSpike` / accessBans / warning / push kapalı | Yasaklı kişi tekrar deniyor |
| Antibot uyarısı | iPhone push `admin-antibot` + e-posta | `antibotAlert` / suspicious / warning (eski push kalır) | Gelen kutusu |
| Şüpheli kayıt (tek kullanımlık e-posta, aynı IP / tarayıcı) | Ekip e-postası (`notifyTeamNewSignup`) | `signupSuspicious` / signupStats / warning / push kapalı | Panelde iz kalsın |
| Kayıt patlaması (saatte 60+) | Yok | `signupSurge` / signupStats / info / push açık | Kampanya ya da bot dalgası |
| Büyük DesCoin hediyesi (tek seferde 5.000+) | `admin:audit` | `economyBigGrant` / economy / warning / push açık | Ekonomiyi bozacak tek işlem |
| Mağaza (shop2) yayına alma | `admin:audit` | `shop2SetLive` / shop / info / push kapalı | Gelen kutusu |
| Descall+ ödeme hatası / iade / webhook hatası | Yalnızca log | `premiumPaymentFailed` (info, push kapalı), `premiumRefund` (warning), `premiumWebhookFailed` (warning) / premium | Para hareketi |
| İşlem kaydı anomalisi (İşlem kaydı konsolunun varsayılan kuralları, canlı) | İşlem kaydı konsolunda "Olağan dışı" (yalnız panel açıkken) | `auditAnomaly` / audit / **critical** / push açık | Ele geçirilmiş yönetici hesabı |
| Yetki değişti / yönetici yapıldın | `admin:permissions` | `staffChanged`, `staffAdded` / overview / yalnızca hedef kişi | Kişi neyin değiştiğini bilsin |
| Test bildirimi | Yok | `test` / overview / yalnızca isteyen | Ayar kartından deneme |

## Başka branch'lere ya da migration'a bağlı olanlar

Bunların kancası hazır. `OPTIONAL_SOURCES` modül yoksa sessizce atlanır. Modül gelince `onAdminAlert(fn)` ile bağlanır, ek kod gerekmez:

- **opsJobs** (`lib/opsJobs.js`, iş kayıt defteri) → `jobFailed`. Bugün yalnızca shop2 toplu işleri bağlı.
- **queueSla** (kuyruk SLA'ları) → `queueOverdue` (reports, warning).
- **kvkkRequests** (KVKK talepleri) → `kvkkRequest` (people, warning).
- **voiceQuality** (ses kalitesi toplamları) → `voiceQualityDrop` (system, warning, push kapalı).
- **auditChain** (işlem kaydı hash zinciri) → `auditChainBroken` (audit, critical).

Hiç veri kaynağı olmayanlar (şimdilik yok):

- sunucu raporları için ayrı bir varlık,
- gerçek zamanlı kumarhane anomalisi (Oyunlar / Kredi yalnızca istek üzerine hesaplıyor),
- App Store / sürüm olayları.

## Migration

- Dosya: `supabase/migrations/20261206e_admin_notify_prefs.sql` (eklemeli; **uygulanmadı**). İki tablo ekler:
  - `admin_notify_prefs`: kişi + olay başına push / panel, sessiz saatler ve saat dilimi.
  - `admin_notify_inbox`: gelen kutusu.
- Güvenlik: RLS açık, `anon` / `authenticated` yetkisi yok, yalnızca service role.
- Migration uygulanmadan önce:
  - tercihler varsayılan değerlerle çalışır;
  - Bildirimler kartı salt okunurdur (PUT 503 `NOT_READY`);
  - gelen kutusu yalnızca bellekte tutulur (sunucu yeniden başlayınca silinir, panelde not gösterilir).

## iOS

- Yönetici push'u tip `admin-notify` ile gider:
  - thread `admin-notify`, collapse id `admin-notify-<kind>`;
  - data `{ type, kind, severity, tab }`;
  - metin cihaz dilinde, `push.admn.*` anahtarlarıyla, 7 dilde.
- Critical push'lar:
  - `interruption-level: time-sensitive` taşır;
  - Rahatsız Etme filtresini atlar.
- Açık iş: time-sensitive'in odak modlarını gerçekten delmesi için App ID'ye `com.apple.developer.usernotifications.time-sensitive` yetkisi eklenmeli. Eklenmezse iOS bildirimi `active` gibi gösterir; teslim yine olur.
- Bildirime dokunma: `lib/nativePush.js` → `descall:notification-click` → `App.jsx` (`isAdminPushType` / `tabForNotification`) → Yönetici Paneli ilgili bölümde açılır.

## Testler

- `node backend/lib/adminNotify/rules.selftest.cjs`
- `node backend/test/adminNotify.integration.test.cjs`
- `node src/components/admin/notify/adminNotifyModel.selftest.mjs`
