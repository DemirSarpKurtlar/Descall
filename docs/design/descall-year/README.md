# Descall Yılın 2026: üç taslak

Spotify Wrapped benzeri yıl özeti. Her taslakta: iPhone çerçevesinde oynayan akış (otomatik oynar; sağa dokun = sonraki kare, sola dokun = önceki, basılı tut = durdur), tüm karelerin son hâli, masaüstü giriş noktası (1440 x 900), telefonda kilit ekranı bildirimi, Sohbetler'deki "Yılın" halkası, paylaşım sayfası, arkadaşın gördüğü hikâye ve 1080 x 1920 paylaşım kartı. Sayfadaki "Hareketi azalt" kutusu (ya da sistemdeki Hareketi Azalt) kareleri sabit gösterir, geçiş yalnızca opaklık olur.

Dosyalar: `draft-a|b|c.html` (tek dosya, ağ yok, kareler oynuyor), `draft-a|b|c.webp` (tam sayfa önizleme), `draft-a|b|c-card.webp` (paylaşım kartının son hâli).

## A · Gece Işıkları (12 kare)
- Descall'ın gece laciverti ve #587AF6 üstüne her kareye ayrı renk dünyası: aurora lekeleri, yıldızlar, cam kartlar, sayılar sayarak gelir, kelimeler maskeden kayar.
- Akış klasik Wrapped sırası: giriş, yılın ilk mesajı (saat 23:58'den 00:03'e döner), ses dakikası, aylık mesaj grafiği, en yakın üç kişi, seri, 24 saatlik kadran, tepki, sunucular, rozet / DesCoin / hikâye, kişilik, özet.
- Artı: uygulamanın bugünkü cam diliyle en uyumlu olan, en "Descall" görünen taslak; geliştirmesi en az riskli.
- Eksi: en tanıdık yapı; Wrapped'i bilen biri için en az sürpriz içeren taslak.

## B · Poster (12 kare)
- Düz, cesur renkler (krem, limon, pembe, turuncu, lila), dev kalın harfler, çıkartmalar, yıldız patlamaları, kayan bantlar; geçiş daire şeklinde silinme.
- İki tahmin karesi var ("Sence kaç dakika konuştun?", "Hangi saatte en çok buradaydın?"): kişi seçer, cevap sonraki karede çıkar. Kart bir poster gibi.
- Artı: en eğlenceli ve en paylaşılası taslak; tahmin kareleri izleyeni oyunun içine sokar, Wrapped'in enerjisine en yakın olan.
- Eksi: Descall'ın sakin cam dilinden en uzak olan; renkler tema seçiminden bağımsız, tahmin karelerinin metinleri her istatistik için ayrıca yazılmalı.

## C · Frekans (11 kare, 4 bölüm)
- Siyah zemin üstünde ışıyan ince çizgilerle veri sanatı: osiloskop dalgası, radar saati, mesaj noktaları, 365 noktalık seri yılı, arkadaş yörüngeleri, sunucu ağı. Her bölüm (Ses, Sohbet, İnsanlar, Sen) büyük bir numarayla açılır, üst çubuk bölümlere ayrılır.
- Sonda kişinin 12 ay x 24 saat etkinliğinden çizilen kendine özel "ses izi" çıkar; kart da hikâye halkası da bu izden yapılır.
- Artı: en özgün taslak; ses izi her hesapta farklı, kopyalanamaz ve paylaşmak için güçlü bir neden.
- Eksi: en çok mühendislik isteyen (canvas çizimleri, kart videosu); ince yazılar küçük ekranda daha az iri, havası neşeli değil "havalı".

## Teknik not

**Bugün veritabanında olanlar (sayım için yeni tablo gerekmez, yıl filtresiyle sorgu yeter):**
- Mesaj sayısı, aylık dağılım, en yoğun gün, en çok etkin saat ve gün, yılın ilk mesajının tarihi ve kime gittiği: `dm_messages`, `group_messages`, `server_messages` (gönderen + `created_at`). Metin hiç okunmaz, yalnızca satır sayılır.
- Ses / arama dakikası: `dm_calls` (`duration_seconds`), `group_call_participants` (`joined_at` / `left_at`), `server_voice_sessions` (`duration_seconds`). `lib/autoBadges/rules.js` (saat1000 kuralı) bu üç tabloyu zaten topluyor; aynı 12 saatlik satır sınırı kullanılmalı. `call_quality_hourly` yalnızca toplam sayı tutar, kişiye göre kullanılamaz.
- En yakın üç arkadaş: DM ve grup aramalarındaki ortak dakikalar + DM mesaj sayısı, yalnızca `friendships` içinde kabul edilmiş arkadaşlar.
- En uzun seri: `shared_streaks` + `dm_streak_users` (`best`, `best_with`, `show_best`).
- En çok kullanılan tepki: `reactions` (yalnızca DM ve grup). Sunucu tepkilerinin nerede tutulduğu doğrulanmadı; ayrı sayım gerekebilir.
- Katılınan sunucular: `server_members` (`joined_at`). En çok vakit geçirilen sunucu: `server_voice_sessions` sunucuya göre toplanır.
- Kazanılan rozetler: `user_special_badges` (verilme tarihi). DesCoin: `descoin_ledger` pozitif satırları (yönetici hediyeleri ve iadeler hariç). Hikâyeler: `stories` (24 saat sonra silindiği için yıl sayısı ayrıca tutulmalı, aşağıya bakın). Etkin günler: `user_active_days`.

**Yeni sayım gerekenler:**
- Yıl özeti tablosu (örneğin `user_year_recap`: kullanıcı, yıl, jsonb sonuç, hazırlanma zamanı, görüldü / paylaşıldı bilgisi); sonuç bir kez hesaplanır, kart ve video bu satırdan çizilir.
- Paylaşılan hikâye sayısı ve en çok izlenen hikâye: hikâyeler silindiği için yıl sayacı (`story_year_counts` gibi) ya da silinmeden önce toplanan sayı.
- "En çok konuşanların %3'ü" gibi yüzdelik dilim, kişilik etiketi kuralları (Gece Kuşu, Sohbet Ustası ...), C taslağındaki 12 x 24 etkinlik ızgarası (mesaj + ses saatlerinden).
- Sunucu tepkileri ve sunucu bazında ses saatleri (henüz ayrı tutulmuyorsa).

**Gizlilik kuralları:**
- Hiçbir karede ve kartta mesaj metni yok; yalnızca sayılar, tarihler, saatler ve adlar.
- Kişiler yalnızca kabul edilmiş arkadaşlardan seçilir; engellenen, silinen, dondurulmuş hesaplar ve arkadaşlıktan çıkanlar listeye girmez. Arkadaş "Yılın'da görünme" seçerse "Bir arkadaşın" diye yazılır.
- Özet yalnızca sahibine görünür; paylaşılmadıkça kimse görmez. Paylaşırken "Arkadaşlarının adlarını göster" ve "Sunucu adlarını göster" ayrı seçilir (sunucu adları varsayılan kapalı; gizli sunucular hiç yazılmaz).
- Arkadaş paylaşılan hikâyede yalnızca kendisini ilgilendiren satırı görür ("Ayşe'nin en iç yörüngesindesin"), başkasının sayılarını değil.
- KVKK: yıl özeti veri dışa aktarmaya eklenir, hesap silinince özet satırı da silinir.

**Ne zaman hesaplanır:**
- Dönem 1 Ocak - 14 Aralık 2026. 15 Aralık'ta lider düğümde tek bir toplu iş başlar: gece saatlerinde, küçük parçalar halinde, veritabanı devre kesicisi açıkken bekleyerek (opsJobs kaydı ile).
- Hazır olan kişiye bildirim, kendi en etkin saatinde gider ("Descall Yılın hazır"); ana sütundaki kart ve Sohbetler'deki "Yılın" halkası 31 Ocak'a kadar kalır.
- Az etkin hesaplar (örneğin 10 günden az etkin gün) özet almaz, boş ya da utandırıcı bir yıl gösterilmez.
