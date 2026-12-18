# Yeni rozetler: isim listesi (onay bekliyor)

Tarih: 18 Aralık 2026. Durum: isimler ONAYLANDI (18 Ara 17:04, Demir: Hacker Saati yerine Gece Kuşu, diğerleri aynı). Taslaklar: a-otomatik-30.png, b-elle-30.png, c-gizli-rozetler.png, d-nerede-gorunur.png.

## Mevcut sistem (kısa)
- Katalog: `special_badges` tablosu, canlıda 41 rozet (no 1–41). Seviyeler: tekil, efsanevi, epik, nadir.
- Veriliş: `promo` (kodla), `admin_only` (sadece elle), `auto` (sunucu kuralı). Kurallar kodda: `frontend/backend/lib/autoBadges/rules.js`; aç/kapa anahtarı `auto_badge_rules` tablosunda (varsayılan KAPALI).
- Canlıda 9 otomatik kural var (29 Ekim, Yılbaşı '27, 1. Yıl, İlk Arama, Her Gün, Dost, İlk 100, 1000 Saat, Gece Vardiyası) ve **hepsi şu an kapalı**. İlk Selam ve Seri 100/500/1000 kendi kodlarıyla otomatik veriliyor.
- Görsel: her rozet = seviye rengine göre çerçeve + ortada glif (`frontend/src/components/badges/specialBadgeArt.jsx`). Ayarlar > Rozetler, profil kartı, isim yanı, kutlama ekranı.
- Mevcut isimler (tekrar edilmedi): #001, Kurucu, Admin Onaylı, OG, Efsane, Sonsuz, Kazanan, İlk 100, Alfa, v1, Bug Hunter, Partner, Yapımcı, Finalist, Turnuva, Moderatör, Ekip, Kayıp Kod, 1000 Saat, Sezon 1, Beta, Tester, Öneri, Destekçi, Katkıcı, Dost, Yılbaşı '27, 29 Ekim, Gece Vardiyası, Sessiz Dinleyici, 404, Glitch, 1. Yıl, Her Gün, İlk Arama, Facebook, KK22, İlk Selam, Seri 100, Seri 500, Seri 1000.

## A) 30 otomatik rozet

| # | İsim | Nasıl kazanılır | Veri kaynağı | Seviye önerisi |
|---|------|-----------------|--------------|----------------|
| 1 | Çene Düşük | Toplam 1.000 mesaj (DM + grup + sunucu) | dm_messages, group_messages, server_messages | nadir |
| 2 | Klavye Canavarı | Toplam 10.000 mesaj | aynı | epik |
| 3 | Sesli Notçu | 25 sesli mesaj gönder | dm_messages media_type=voice | nadir |
| 4 | Dürtme Ustası | 50 kez dürt | dm_messages media_type=poke | nadir |
| 5 | Emoji Yağmuru | 500 tepki bırak | reactions | nadir |
| 6 | Kamuoyu | 5 anket aç | polls.creator_id | nadir |
| 7 | Mikrofon Isındı | Toplam 10 saat sesli sohbet | dm_calls, group_call_participants, Descoin ses dakikaları | nadir |
| 8 | Maratoncu | Tek seferde 5 saat kesintisiz arama | dm_calls süre, grup koltukları | epik |
| 9 | Ekran Yıldızı | Toplam 10 saat ekran paylaşımı | screen_share_sessions | nadir |
| 10 | Kalabalık Masa | 5+ kişilik grup aramasına katıl | group_calls participant_count | nadir |
| 11 | Sabah Kuşu | 06:00–07:00 (İstanbul) arası sesli sohbette ol | aramalar + ses dakikaları (Gece Vardiyası gibi) | nadir |
| 12 | Sosyal Kelebek | 25 arkadaş | friendships | nadir |
| 13 | Mahallenin Muhtarı | 100 arkadaş | friendships | epik |
| 14 | Çete Lideri | 3 grup kur | groups.created_by | nadir |
| 15 | Kale Sahibi | Kurduğun sunucu 25 üyeye ulaşsın | servers.owner_id + server_members | epik |
| 16 | Gezgin | 10 sunucuya üye ol | server_members | nadir |
| 17 | Kıvılcım | Bir arkadaşınla 7 günlük seri | shared_streaks.best | nadir |
| 18 | Kapı Açan | 3 arkadaşını davet et (ödül onaylı) | referral_rewards (Dost=10'un küçük kardeşi) | nadir |
| 19 | Stil İkonu | Aynı anda 5 mağaza ürünü kuşan | users.equipped_* | nadir |
| 20 | Koleksiyoncu | 25 mağaza ürününe sahip ol | user_inventory | epik |
| 21 | Hediye Paketi | 3 hediye gönder | shop2_gifts.from_user | nadir |
| 22 | Kasa Dolu | Toplam 10.000 Descoin kazan (harcasan da sayılır) | descoin_ledger artı kayıtlar | epik |
| 23 | Popüler | Profilin 100 farklı kişi tarafından görüntülensin | profile_views | epik |
| 24 | Hikâyeci | 10 hikâye paylaş | stories | nadir |
| 25 | Gündem | Bir hikâyen 50 kişiye ulaşsın | story_views | epik |
| 26 | Müdavim | 30 farklı gün aktif ol | user_active_days | nadir |
| 27 | Görev Avcısı | 50 günlük görev tamamla | daily_tasks.done_at | nadir |
| 28 | Kalkan | Passkey ya da 2 adımlı doğrulamayı aç | passkey_credentials, users.totp_enabled_at | nadir |
| 29 | 🥚 Gece Kuşu | GİZLİ: gece tam 03:33'te (İstanbul) sesli sohbette ol | aramalar + ses dakikaları | epik |
| 30 | 🥚 Gizli Geçit | GİZLİ: uygulamada Konami kodunu yaz (↑↑↓↓←→←→BA); telefonda Descall logosuna art arda 7 kez dokun | YENİ: küçük istemci tetiği + sunucu ucu | efsanevi |

Easter egg'ler rozet kasasında kazanılana kadar "???" ve "Gizli rozet" diye görünür, koşulu yazmaz.

## B) 30 sadece senin verebildiğin rozet (otomatik alınamaz, kodla da çıkmaz: grant_mode = admin_only)

| # | İsim | Anlamı | Seviye önerisi |
|---|------|--------|----------------|
| 1 | Altın Kalp | Toplulukta herkese yardım eden | efsanevi |
| 2 | Yılın Oyuncusu | Yılın en öne çıkan kullanıcısı (yılda 1 kişi) | tekil |
| 3 | Ayın Yıldızı | O ayın öne çıkan kullanıcısı | epik |
| 4 | Bilgi Küpü | Descall bilgi yarışmasını kazanan | epik |
| 5 | Fan Art | Descall için çizim / fan art yapan | nadir |
| 6 | Yayıncı | Yayınında Descall'ı kullanan / tanıtan | epik |
| 7 | Kampüs Elçisi | Okulunda Descall'ı tanıtan | epik |
| 8 | Rehber | Yeni gelenlere gönüllü yardım eden | nadir |
| 9 | Bekçi | Spam / dolandırıcılık yakalayıp bildiren | nadir |
| 10 | TestFlight Pilotu | iOS TestFlight sürümlerini test eden | nadir |
| 11 | Dev Kanalı | Masaüstü Dev sürümünü kullanıp geri bildirim veren | nadir |
| 12 | Meme Lordu | En iyi caps / meme sahibi | nadir |
| 13 | Sunucu Mimarı | En güzel tasarlanmış sunucunun sahibi | epik |
| 14 | Topluluk Lideri | Büyük bir topluluk sunucusunu yöneten | epik |
| 15 | E-Spor | Descall e-spor takımının oyuncusu | epik |
| 16 | Kaptan | E-spor takım kaptanı | efsanevi |
| 17 | Hackathon | Descall hackathon'una katılan | epik |
| 18 | Kahraman | Zor bir anda birine gerçekten yardım eden | efsanevi |
| 19 | Sponsor | Bir Descall etkinliğine sponsor olan | epik |
| 20 | Basın | Descall hakkında haber / içerik yazan | epik |
| 21 | Şakacı | 1 Nisan etkinliğinin yıldızı | nadir |
| 22 | Hazine Avcısı | Gizli hazine avı etkinliğini çözen | epik |
| 23 | DJ | Sesli kanalda müzik etkinliği yapan | nadir |
| 24 | Sahne | Canlı etkinlikte sahneye çıkan | nadir |
| 25 | VIP | Özel davetli | efsanevi |
| 26 | Kanka | Kurucunun kankası | efsanevi |
| 27 | Araştırmacı | Kullanıcı görüşmesi / anketine katılan | nadir |
| 28 | Rozet Tasarımcısı | Tasarladığı rozet uygulamaya giren | efsanevi |
| 29 | Müzisyen | Descall için ses / müzik yapan | epik |
| 30 | Ayın Sunucusu | O ayın en iyi sunucusunun sahibi | epik |

## Yeni takip / veritabanı ihtiyacı (onaydan sonra, canlı DB'ye dokunmadan önce ayrıca sorulacak)
1. **Canlı DB:** 60 yeni satır `special_badges` (no 42–101) + 30 satır `auto_badge_rules` (hepsi KAPALI başlar). Tek migration, sadece ekleme.
2. **Gizli Geçit:** yeni küçük istemci tetiği (klavye + logoya 7 dokunuş) ve bir sunucu ucu (hız sınırlı). Tablo gerekmez.
3. **Gece Kuşu:** ses kalp atışında 03:33 kontrolü (hook) + geçmiş aramalardan tarama. Tablo gerekmez.
4. **Sunucu sesli kanalları:** `server_voice_sessions` tablosu canlıda boş (0 satır). Ses süresi için Descoin ses dakikaları (`descoin_ledger` voice_activity) kullanılacak; Mikrofon Isındı ve Sabah Kuşu buna dayanıyor.
5. **Ağır sayımlar** (toplam mesaj, Kasa Dolu): günde bir toplu tarama yeterli, yeni sayaç sütunu gerekmez. İleride yavaşlarsa sayaç eklenir.
6. **Gizli rozet görünümü:** easter egg'lerin kasada "???" görünmesi için küçük bir işaret (kodda liste ya da `special_badges.hidden` sütunu).
7. Not: mevcut 9 otomatik kural canlıda kapalı; yeni 30 kural da açılana kadar kimseye rozet vermez.
