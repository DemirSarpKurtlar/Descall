# Sunucu etkinlikleri ve hatırlatmalar (3 taslak)

Tarih: 12 Aralık 2026. Yetkili bir üye sunucuda etkinlik planlar (başlık, açıklama, başlangıç / bitiş, yer: ses kanalı, sahne ya da "başka bir yer" yazısı, isteğe bağlı kapak, her hafta tekrar). Üyeler yaklaşan etkinlikleri görür, "İlgileniyorum" der, 15 dakika önce ve başladığında hatırlatma alır; etkinlik sürerken "Şimdi canlı" ve ses kanalına katıl düğmesi görünür.

Bu klasörde yalnızca taslak var; uygulama kodu değişmedi. Üç taslak da aynı altı yüzeyi gösteriyor: sunucuda giriş noktası, etkinlik listesi, etkinlik ayrıntısı, oluşturma formu, hatırlatma görünümü, "Şimdi canlı" durumu. Her biri masaüstü koyu, masaüstü açık ve iPhone çerçeveleriyle.

Örnek veri: sunucu "Gece Kuşları", saat Cumartesi 12 Aralık 20:45. Sahne'de "Cumartesi Sohbeti" canlı (her hafta), 21:00'de Oyun Odası'nda "Okey Gecesi" (15 dakika kaldı), Pazar "Kitap Kulübü" (başka bir yer: Moda Sahili), Cuma "Film Gecesi" (her hafta). Oyunlar puanla, ödülsüz.

## Taslak A · Kanal listesinde "Etkinlikler" satırı

En tanıdık düzen. Kanal listesinin en üstünde sabit bir Etkinlikler satırı ve sayaç (kırmızı nokta = canlı). Canlı etkinlik bu satırın altında küçük bir kartla ve kanal listesinde "CANLI" etiketiyle görünür; başlamak üzere olan ses kanalında saat çipi.

- Liste: ortada cam pencere, sekmeler Yaklaşan / İlgilendiklerim / Geçmiş, satır başına tek ana düğme (canlıda "Sahneye katıl", diğerlerinde "İlgileniyorum").
- Ayrıntı: kapaklı pencere; zaman, yer, düzenleyen, ilgilenenler (önce arkadaşlar), bağlantı kopyala, menü (düzenle, iptal et).
- Oluşturma: 3 adım (Yer, Ayrıntılar, Önizleme). Telefonda yer adımı tek ekranda: ses kanalı seçilince kanal listesi aynı kartta açılır.
- Hatırlatma: masaüstü bildirim kartı ("Kanala git" / "Etkinliği aç"), iPhone kilit ekranında eylemli push.

## Taslak B · Ajanda paneli

Etkinlikler sohbetin yanında açılan, üye listesi gibi yerleşen bir ajanda panelinde yaşar. Üstte hafta şeridi (noktalar = etkinlik, kırmızı = canlı), altında güne göre gruplanmış liste.

- Giriş: sunucu adının altında "Bugün 2 etkinlik · Sırada 21:00 Okey Gecesi" çipi, sohbet başlığında takvim düğmesi + sayaç; ses kanalı satırı sıradaki ya da canlı etkinliğin adını alt satırda yazar.
- Ayrıntı: satırın içinde açılır (kapak, açıklama, ilgilenenler, düğmeler); telefonda yarım sayfa.
- Oluşturma: aynı panelde tek sayfa, dört grup (Ne, Ne zaman, Nerede, paylaş), hızlı tarih ve süre çipleri, üstte canlı önizleme kartı. "#duyurular'da paylaş" açıksa kanala "İlgileniyorum" düğmeli etkinlik kartı düşer.
- Canlı: sohbetin üstünde ince şerit, telefonda besteleyicinin üstünde kapsül.
- Hatırlatma: uygulama içinde cam kart (masaüstü sağ üst, telefonda üst afiş), uygulama kapalıyken push.

## Taslak C · Afiş duvarı ve canlı sahne

Etkinlikler sunucunun kendi sayfası. Kapak görseli işin merkezinde.

- Giriş: sunucu simgesinde canlı halka ve rozet, kanal listesinin başında sabit "Etkinlikler" sayfası (kırmızı sayaç = canlı, mavi = yaklaşan); telefonda sunucu kapağının altında yatay afiş şeridi, canlı olan hep ilk sırada.
- Liste: sayfanın başında sahne gibi canlı başlık (konuşanlar, dinleyiciler, "Söz iste", "Sahneye katıl"), altında filtreler ve afiş kartları, "Geçen hafta" (kaç kişi katıldı).
- Ayrıntı: tam genişlik kapak, geri sayım, kişisel hatırlatma anahtarları (15 dk önce / başladığında), tekrarlanan etkinlikte sıradaki tarihler (tek haftayı atlama), takvime ekle.
- Oluşturma: 4 adımlı sihirbaz (Tür ve yer, Zaman, Ayrıntılar ve kapak, Önizleme), sol adım rayında seçimlerin özeti; hazır kapaklar yükleme gerektirmez. Telefonda zaman adımı ay görünümü; tekrar açıkken sonraki haftalar halkalı.
- Hatırlatma: kapaklı, geri sayım halkalı masaüstü kartı; iPhone'da kapaklı push ve 15 dakika kala başlayan Live Activity geri sayımı (başlayınca "Canlı · Katıl").

## Gereken veri

Önerilen göç: `supabase/migrations/20261212a_server_events.sql` (yazılmadı). Hizmet rolü yalnız, RLS açık, politika yok (diğer sunucu tablolarıyla aynı).

- `server_events`: `id`, `server_id` (servers, cascade), `creator_id`, `title` (1-100), `description` (0-1000), `location_kind` (`voice` | `stage` | `external`), `channel_id` (voice / stage için zorunlu; aynı sunucunun ses ya da sahne kanalı olmalı), `location_text` (external için, en fazla 100), `cover_path` (yüklenen kapak) ya da `cover_preset` (C'nin hazır kapakları), `starts_at`, `ends_at` (boş olabilir), `tz` (oluşturanın IANA saat dilimi, tekrar için), `repeat` (`none` | `weekly`), `repeat_until` (boş = bitiş yok), `status` (`scheduled` | `live` | `ended` | `cancelled`), `started_at`, `ended_at`, `announce_message_id` (B: #duyurular kartı), `created_at`, `updated_at`.
- `server_event_interest`: `event_id`, `user_id`, `created_at`, `notify_before` (varsayılan açık), `notify_start` (varsayılan açık), `skip_occurrence` (C: bu haftayı atla). Birincil anahtar `(event_id, user_id)`. Tekrarlayan etkinlikte ilgi seriye bağlı, sonraki haftaya taşınır.
- `server_event_reminders`: `event_id`, `occurrence_start`, `kind` (`pre15` | `start` | `changed` | `cancelled`), `claimed_at`, `sent`. Benzersiz `(event_id, occurrence_start, kind)`: her hatırlatma bir kez gider.
- Kapak: `media` kovasında `server-events/<serverId>/<eventId>.webp` (PNG / JPG / WebP, en fazla 4 MB, sharp ile 1200x480 WebP'ye çevrilir). `lib/serverDeletion.js` klasörü siler, etkinlik iptalinde dosya da silinir.
- Sayaç: `/servers/my` cevabına `eventsBadge: { live, upcoming }` (görebildiğin, önümüzdeki 7 gün), sunucu başına 60 sn önbellek; ilgilenen sayısı liste sorgusunda tek `count` ile, önbellekli. Veritabanını her birkaç saniyede okuyan döngü yok (Aralık DB kuralı).
- Tekrar: bir oturum bitince sonraki tarih `tz` içinde aynı gün ve saat olarak hesaplanır (yaz saati geçişine dayanıklı); satır çoğaltılmaz.

Uç noktalar (öneri): `GET /servers/:id/events?scope=upcoming|interested|past`, `POST /servers/:id/events`, `PATCH|DELETE /servers/:id/events/:eventId` (DELETE = iptal), `POST .../:eventId/start`, `POST .../:eventId/end`, `PUT|DELETE .../:eventId/interest`, `POST .../:eventId/cover`, `GET .../:eventId/ics` (B ve C'deki "Takvime ekle"). Soket: `server:event:created|updated|cancelled|live|ended` yalnızca görebilenlere, `server:event:reminder` kişinin `user:<id>` odasına. Her yeni rota `backend/test/serverCrossScope.integration.test.cjs`'e bir vaka ister.

## Yetki

`backend/lib/serverPermissions.js` içinde iki bit zaten var ama hiçbir rota kullanmıyor: `MANAGE_EVENTS` (1 << 33) ve `CREATE_EVENTS` (1 << 44). Sunucu şablonlarında "Moderatör" ve "Event Host" rollerinde açık. Öneri bunları kullanmak, `MANAGE_CHANNELS`'ı değil: kanal düzenleme ile etkinlik düzenleme ayrı işler, etkinlik sorumlusuna kanal silme yetkisi verilmemeli.

- Oluşturma: `CREATE_EVENTS` ya da `MANAGE_EVENTS`. Yer ses / sahne kanalıysa oluşturan o kanalı görebilmeli ve bağlanabilmeli (VIEW_CHANNEL + CONNECT); kanal `server_id = :id` ile yüklenir, başka sunucunun kanalı 404.
- Kendi etkinliğini düzenleme, iptal, erken başlatma, bitirme: `CREATE_EVENTS` (oluşturan). Herkesinkini: `MANAGE_EVENTS`. Sahip / ADMINISTRATOR her şeyi.
- Görme: sunucu üyeleri. Ses / sahne kanalına bağlı etkinliği yalnızca o kanalı GÖREBİLEN görür (gizli kanal = listede yok, ayrıntı 404, soket yalnızca görebilenlere: `emitChannelToViewers`). "Başka bir yer" etkinliklerini tüm üyeler görür.
- İlgilenme: etkinliği görebilen her üye. Zaman aşımındaki üye ilgilenebilir ama katılamaz (ses yasağı sürer).
- Rol düzenleyicide iki satır: "Etkinlik oluştur" ve "Etkinlikleri yönet". `@everyone` varsayılanında yok, sahip isterse açar.
- Sunucu menüsü (`src/lib/serverContextMenu.js` `serverMenuCaps`): `events: can("CREATE_EVENTS") || can("MANAGE_EVENTS")`; davet satırının altına herkes için "Etkinlikler", yetkiliye "Etkinlik oluştur". Masaüstü sunucu başlığı menüsü ve iPhone / iPad uzun basma aynı modeli kullanır.
- Denetim: `server_audit_logs` kodları `EVENT_CREATE`, `EVENT_UPDATE`, `EVENT_CANCEL`, `EVENT_START`, `EVENT_END`.
- Sınırlar: sunucu başına en fazla 50 yaklaşan etkinlik, kişi başına 10 dakikada 30 yazma, sunucu başına günde 20 oluşturma.

## Hatırlatma kuralları

Örnek: ilk gün planının akşam hatırlatması (`lib/onboarding/firstWeekNotify.js`): lider düğümde dakikalık tarayıcı, göndermeden önce satırı sahiplenir, böylece bir kez gider.

1. Kime: yalnızca "İlgileniyorum" diyenlere (oluşturan kendiliğinden ilgilenir). Diğer üyeler sayaç ve listede görür, push almaz.
2. Ne zaman: başlangıçtan 15 dakika önce ("15 dakika sonra") ve başladığında ("başladı"). Başlangıca 15 dakikadan az kala oluşturulan etkinlikte ilk hatırlatma atlanır.
3. Bir kez: lider düğümdeki tarayıcı `server_event_reminders` satırını `ON CONFLICT DO NOTHING` ile sahiplenir, sonra gönderir. Veritabanı kesicisi açıkken (`dbBreaker`) atlar. Bir sonraki hatırlatma zamanına kadar uyur, boşta veritabanını okumaz.
4. Geç kalan gitmez: zamanı 5 dakikadan (15 dk hatırlatması) ya da 10 dakikadan (başladı) fazla geçmişse gönderilmez; "başladı" yalnızca etkinlik hâlâ canlıyken.
5. Değişiklik: başlangıç saati değişirse gönderilmemiş hatırlatmalar yeni saate göre yeniden kurulur ve ilgilenenlere bir kez "saat değişti" gider. İptal edilince bir kez "iptal edildi".
6. Kanallar: uygulama açıksa soket `server:event:reminder` (masaüstü kart, telefonda üst afiş); değilse push (APNs, FCM, web push). Kişi zaten etkinliğin ses kanalındaysa "başladı" gitmez.
7. Sessize alma: sunucu sessizdeyse ya da bildirim seviyesi "Hiçbiri" ise push yok, yalnızca uygulama içi rozet. "Yalnızca bahsetmeler" seviyesi hatırlatmayı alır (ilgilenmek açık bir istektir). C'de kişi iki anahtarı ayrı kapatabilir; "Bu kez sustur" yalnızca o haftayı susturur.
8. Önizleme kapalıysa (`users.push_preview`) push metni "Etkinlik hatırlatması" olur, başlık görünmez.
9. Dil: sunucu metinleri `backend/i18n/serverEvents.js`, istemci `sev.*`, 7 dil. Saat okuyanın saat diliminde.

"Şimdi canlı" kuralı: ses / sahne etkinliği başlangıç saatinde canlı olur; bitiş saatinde, bitiş yoksa kanal başlangıçtan sonra 15 dakika boş kalınca (en fazla 12 saat) ya da düzenleyen "Etkinliği bitir" deyince biter. "Başka bir yer" etkinliği başlangıç ile bitiş arasında (bitiş yoksa 2 saat) canlıdır ve katıl düğmesi yerine adresi gösterir.

## Arayüz notları

- Tüm pencere, sayfa ve menüler `OverlayPortal` ile `document.body`'ye; yeni yüzeyler `frost.css` listelerine, perdeler `overlay.css` listesine. Azaltılmış saydamlıkta (`a11y-solid`, `gd-lite`) opak.
- Simgeler Phosphor: CalendarBlank, CalendarPlus, CalendarCheck, Broadcast (sahne), SpeakerHigh, MapPin, Star, Repeat, BellRinging, BellSlash. Emoji yok.
- Canlı rengi kırmızı-pembe (#FF4F6E) yalnızca "canlı" anlamında kullanılır; marka mavisi #587AF6 yaklaşan ve seçili için.
- Hareket: liste girişleri `listMotion`, canlı nokta animasyonu yalnızca görünürken ve `app-idle` / `app-backgrounded` altında durur.
- Kanal webhook'u ya da dış akış yok (sahip kuralı); etkinlikler yalnızca sunucu içinden oluşturulur.

## Dosyalar

`draft-a.html`, `draft-b.html`, `draft-c.html` tek başına açılır (dış kaynak yok, simgeler ve kapak çizimleri satır içi SVG). `drafts.html` üçünü yan yana gösterir. PNG'ler Playwright Chromium ile, deviceScaleFactor 2, tam sayfa. Logo `frontend/public/brand/descall-mark.svg`.
