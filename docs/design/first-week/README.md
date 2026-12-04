# İlk hafta: yeni üyeler nerede kopuyor (3 taslak)

Tarih: 4 Aralık 2026. Veri: üretim veritabanı, yalnızca okuma sorguları, yalnızca toplam sayılar (kişisel veri yok).

## 1. Huni

Kohort: 4 Kasım ile 27 Kasım arasında açılan **582 hesap** (bugünden 7 ile 30 gün önce). Bu hesapların neredeyse hepsi "Başla panosu" (28 Kasım) yayına girmeden önce kayıt oldu. Her adım ilk 7 gün içinde sayıldı; gün 1 = kayıt günü (İstanbul takvimi).

| Adım | Hesap | Oran | Nasıl ölçüldü |
|---|---:|---:|---|
| Kayıt oldu | 582 | 100 % | `users.created_at` |
| E-postasını doğruladı | 260 | 45 % | `email_confirmed_at`. Google / Apple: 245 / 255. Şifreyle kayıt: **15 / 322 (5 %)** |
| Arkadaşlık isteği gönderdi veya aldı | 410 | 70 % | `friendships` (bekleyen dahil) |
| Arkadaş ekledi (kabul edilmiş) | 369 | 63 % | `friendships.status = accepted`; 359'u ilk 24 saatte, ortanca süre kayıttan **2 dakika** sonra |
| İlk DM'i gönderdi | 286 | 49 % | `dm_messages`; DM, grup veya sunucuda herhangi bir mesaj: 352 (60 %) |
| Bir sunucuya katıldı | 217 | 37 % | `server_members.joined_at` (sonradan ayrılanlar sayılmaz, gerçek oran biraz daha yüksek) |
| Sese girdi | 349 | 60 % | Tamamlanmış DM araması, grup araması veya sunucu sesi (`dm_calls`, `group_call_participants`, `descoin_ledger.voice_activity`) |
| Ertesi gün geri geldi (gün 2) | 242 | 42 % | `user_active_days` |
| **2.-7. günlerde geri geldi** | **280** | **48 %** | `user_active_days` |
| 8.-14. günlerde aktif (D7 haftası) | 111 | 19 % | `user_active_days` |
| 8. günden sonra herhangi bir gün aktif | 115 | 20 % | `user_active_days` |

Not: brifteki "582 kişiden 83'ü" başka bir tanımla sayılmış olmalı. Bizim sayımız `user_active_days` tablosundan, 8. gün ve sonrası en az bir aktif gün. Sonuç aynı: kalıcılık yaklaşık beşte bir.

### Kalanlarla gidenleri ayıran şey (8. gün sonrası aktif olanların oranı)

| Grup | Kalan / toplam | Oran |
|---|---:|---:|
| İlk hafta arkadaş ekleyen | 94 / 369 | 25 % |
| Arkadaş eklemeyen | 21 / 213 | 10 % |
| 1 arkadaş | 58 / 279 | 21 % |
| **2-3 arkadaş** | **34 / 83** | **41 %** |
| Arkadaşı da kalıcı olan (8. gün sonrası aktif) | 69 / 122 | **57 %** |
| Arkadaşı da sessizleşen | 25 / 247 | **10 %** |
| İlk hafta sese giren / girmeyen | 89 / 349 vs 26 / 233 | 25 % / 11 % |
| İlk hafta DM atan / atmayan | 80 / 286 vs 35 / 296 | 28 % / 12 % |
| Sunucuya katılan / katılmayan | 47 / 217 vs 68 / 365 | 22 % / 19 % |
| 2.-7. günde geri gelen / gelmeyen | 101 / 280 vs 14 / 302 | 36 % / **5 %** |
| Hiçbir sosyal adım atmayan (arkadaş, mesaj, sunucu, ses yok) | 5 / 93 | 5 % |

**Kimle arkadaş oluyorlar:** ilk hafta eklenen arkadaşın **92 %'si (341 / 369) kendisi de son 3 gün içinde kayıt olmuş biri.** Yeni üyeler çoğunlukla ikili geliyor: biri diğerine "Descall'a geç" diyor, ikisi aynı akşam kaydoluyor, 2 dakika içinde birbirini ekliyor, sese giriyor. Resmi hesap veya otomatik arkadaşlık yok; en çok yeni arkadaşı olan hesap bile 9 kişiyle.

### Platform

| Kayıt platformu | Hesap | 2.-7. gün geri gelen | 8. gün sonrası aktif |
|---|---:|---:|---:|
| Windows uygulaması | 169 | 135 (80 %) | 57 (34 %) |
| Masaüstü web | 274 | 111 (41 %) | 48 (18 %) |
| Mobil web | 83 | 16 (19 %) | 6 (7 %) |
| iPhone uygulaması | 46 | 12 (26 %) | 2 (4 %) |
| Diğer (iPad, bilinmeyen) | 10 | 6 | 2 |

Davetle gelen (136) ve kendiliğinden gelen (446) arasında fark küçük: 21 % ve 19 %.

### Geri çağırma kanalı

- Telefon push jetonu olan hesap: **82 / 582 (14 %)**. Web push aboneliği: **0**.
- E-posta gönderilebilir hesap: 547 / 582 (94 %).
- Geri kazanma motoru (`lib/reengage/`, Growth 3B) kodda hazır ama hiç mesaj göndermedi: `lifecycle_messages` = 0 satır, `reengage_settings` boş (mod kapalı).

### Başla panosu sonrası ilk işaretler (28 Kasım - 2 Aralık, 169 kayıt, D7 için henüz erken)

- Topluluk sunucusuna otomatik katılan: 148 (88 %), sonra ayrılan 20.
- İlgi alanı seçen: **8 (5 %)**. İlk selamı gönderen: 49 (29 %).
- Ertesi gün geri gelen: 45 % (önceki 3,5 hafta: 41 %). Küçük bir iyileşme; topluluk sunucusuna girmek tek başına yetmiyor.

## 2. En büyük 3 kopma noktası

1. **Kayıt günü ve bir daha yok.** 582 kişiden 302'si (52 %) 2.-7. günlerde hiç geri gelmiyor ve bu grubun sadece 14'ü (5 %) sonradan dönüyor. Bu kişilere hiçbir şey ulaşmıyor: geri çağırma motoru kapalı, push yalnızca 14 % kişide var, web push hiç yok. 2.-7. günde geri gelen biri ise 36 % ihtimalle kalıyor. En büyük kaldıraç burada.
2. **İkili çöküşü.** Arkadaş ekleyenlerin 92 %'si yanında getirdiği tek kişiyle bağlı. O arkadaş sessizleşirse kalma oranı 10 %, kalırsa 57 %. Tek arkadaş 21 %, 2-3 arkadaş 41 %. İkiliyi üç ya da dört kişilik bir çevreye büyütmek oranı ikiye katlıyor.
3. **Yalnız gelenler.** 213 kişi (37 %) ilk hafta hiç arkadaş eklemiyor ve sadece 10 %'u kalıyor; 93 kişi hiçbir sosyal adım atmıyor. Arkadaşlık ya ilk 24 saatte oluyor ya hiç olmuyor (369'un 359'u ilk gün). Bir sunucuya katılmak neredeyse fark yaratmıyor (22 % vs 19 %): üye olmak yetmiyor, biriyle tanışmak gerekiyor.

Ek gözlem: web ve telefondan gelenler Windows uygulamasından gelenlerin yarısı kadar kalıyor. Şifreyle kayıt olanların 95 %'i e-postasını doğrulamıyor, ama e-posta adresleri kayıtlı olduğu için e-posta yine de en geniş geri çağırma kanalı.

## 3. Taslaklar

Üçü de bugünkü "Başla panosu"nun üstüne kurulur (`lib/onboarding/model.js` adımları ve ödülleri, `StartDashboard.jsx`, `PhoneStart.jsx`, `FriendsCard.jsx`, `JoinedBanner.jsx`, topluluk sunucusu ve Rehber). Ödüller bugünkü 160 DesCoin toplamını aşmaz.

### Taslak A · İlk gün planı ve ekibini kur (`draft-a.html`, `draft-a.png`)

**Ne değişir:** Başla panosu sırasız bir kart yığını olmaktan çıkıp 5 adımlı, sıralı bir "İlk gün planı"na dönüşür ve tek bir sonraki adımı öne çıkarır: arkadaşını ekle, ilk mesaj, **ekibine üçüncü kişiyi kat**, bu akşam için ses saati seç, Windows uygulamasını indir. Davet bağlantısıyla gelen kişi hem davet edenin hem de onun ilk arkadaşının arkadaşı olur (bugünkü `referrals/autoFriend.js` tek kişiyle bağlıyor). Sağda "Mert'in tanıdıkları" (arkadaşının arkadaşları ve ortak sunucuları) ve tek tıkla "Akşam ekibi" grubu.

**Hedeflediği kopma:** 2 (ikiliyi üçlüye büyütmek) ve 3 (yalnız gelene davet bağlantısı ve ilk adım). Platform açığına da Windows adımıyla dokunur.

**İzlenecek sayı:** ilk 7 günde 2+ arkadaşı olan yeni hesap oranı (bugün 90 / 582 = 15 %).

**Küçük ek özellikler:**
1. Canlı davet durumu: "Bağlantın 2 kez açıldı, biri şu an kayıt oluyor", katılınca anında bildirim.
2. Arkadaşının tanıdıkları: ilk arkadaşın arkadaşları ve aynı sunucudakiler, "Ekle" tek dokunuş.
3. Akşam planı: saat seçilince iki kişiye de 15 dk önce hatırlatma ve "Sese çağır" düğmesi.
4. Üç kişilik grup kısayolu: ikili + boş koltuklarla "Akşam ekibi" grubu, grup davet bağlantısı hazır.
5. Telefona QR ile geçiş ve Windows indirme adımı (bildirimler ve tek tıkla ses için).

**Efor:** orta. Arkadaşının arkadaşları sorgusu, çift taraflı otomatik arkadaşlık, plan hatırlatması yeni; gerisi bugünkü onboarding ve davet merkezi.

### Taslak B · Canlı karşılama ve tanışma masası (`draft-b.html`, `draft-b.png`)

**Ne değişir:** Topluluk sunucusuna otomatik katılım (bugün 88 %) pasif bir üyelikten çıkar. Her saat başı (akşamları) 15 dakikalık bir "Yeni gelenler masası" ses odası açılır, bir Rehber gönüllüsü yönetir; yeni gelen "Masaya otur" ya da "Sessizce dinle" ile katılır. `#hoş-geldin` kanalında yeni geleni Rehber ve üyeler adıyla karşılar, hazır cevap çipleri ilk mesajı kolaylaştırır. Sağda "Seninle ortak noktası olanlar": ortak ilgi alanı, aynı gün katılmış olmak, aynı odada olmak; "Selam ver" tek dokunuşla DM açar. İlgi alanı seçimi (bugün 5 %) panodan çıkıp kayıt akışında tek ekrana taşınır.

**Hedeflediği kopma:** 3 (yalnız gelenler) ve kısmen 1 (akşam etkinlikleri geri gelmek için bir neden).

**İzlenecek sayı:** ilk 24 saatte, kendisiyle birlikte gelmemiş biriyle arkadaş olan yeni hesap oranı; masaya oturan yeni hesap oranı.

**Küçük ek özellikler:**
1. "Sessizce dinle": mikrofonu kapalı katılım, utangaç kullanıcılar için.
2. Rehber vardiyası ve rozeti: gönüllü üyeler saat seçer, karşıladıkları kişi sayısı rozetlerinde görünür.
3. "Aynı gün katıldınız" etiketi ve aynı günün yeni gelenleri için ortak bir oda.
4. Bu akşamın etkinlik listesi, zil ile hatırlatma ("11 kişi gelecek").
5. Masa küçük kalır: 6 kişiyi geçince ikinci masa açılır, böylece herkes konuşabilir.

**Efor:** orta-yüksek, ve işin bir kısmı insan: Rehber gönüllüleri ve akşam saatlerinde canlı bir oda gerekir. Ürün tarafı bugünkü `onboarding/live.js` canlılık sıralamasını ve Rehber botunu kullanır.

### Taslak C · Arkadaşların burada: geri dönüş döngüsü (`draft-c.html`, `draft-c.png`)

**Ne değişir:** Hazır ama kapalı geri kazanma motoru yeni üyeler için açılır ve tek bir kurala bağlanır: **yalnızca gerçek bir arkadaş sinyali varsa** haber ver. 2. ve 3. gün akşamı "Mert ve Ece seste, Katıl" bildirimi; push yoksa e-posta. Uygulamaya dönünce ana sayfada "Tekrar hoş geldin" kartı: şu an çevrimiçi arkadaşlar, açık ses odası tek tıkla "Katıl", "Sen yokken" özeti (mesajlar, kabul edilen istekler, dünkü ses süresi, bu akşamın planı). İkili seri ("Mert ile 3 gün") ve bir süredir gelmeyen arkadaşa "Dürt": bildirimi sistem değil arkadaş gönderir. Push izni ilk iyi aramadan sonra, bağlamıyla istenir ("Mert sese girince haber verelim mi?").

**Hedeflediği kopma:** 1 (kayıt günü ve bir daha yok) ve 2 (ikilinin ikisini birden geri getirmek: biri dönünce diğeri "Dürt"le çağırır).

**İzlenecek sayı:** 2.-7. günde geri gelme oranı (bugün 48 %), bildirim alan ve almayan (holdout) gruplar arasındaki fark.

**Küçük ek özellikler:**
1. "Arkadaşını dürt": günde bir kez, arkadaşın adıyla giden push veya e-posta.
2. İkili seri: `shared_streaks` tablosu hazır; bitmeden önceki akşam tek hatırlatma.
3. Bildirim kuralları: günde en fazla bir, gece 00:00-08:00 sessiz, yalnızca arkadaş seste veya sana yazmışken; 10 % holdout ile ölçüm (`lifecycle_messages.holdout`).
4. Kilit ekranından "Katıl" ve "Ben de geliyorum" tek dokunuşla cevap.
5. Pazar 18:00 haftalık e-posta özeti (arkadaşlarından haberler), tek tıkla kapatılabilir.

**Efor:** en düşük. Motor, kampanyalar, winback önerileri ve seri tablosu zaten var; yeni olan yeni üye kuralı, dönüş kartı ve "Dürt". Önce kuru çalıştırma (`dry_run`), sonra canlı.

## 4. Karşılaştırma

| | A · İlk gün planı | B · Canlı karşılama | C · Geri dönüş döngüsü |
|---|---|---|---|
| Ana kopma | 2 ve 3 | 3 | 1 ve 2 |
| Strateji | Çevreyi büyüt (ikiliden üçlüye) | Yabancılarla tanıştır | Geri çağır |
| Kime en çok yarar | Arkadaşıyla gelen 63 % | Yalnız gelen 37 % | Kayıt günü kaybolan 52 % |
| Efor | Orta | Orta-yüksek, gönüllü gerekir | Düşük, motor hazır |
| Risk | Davet baskısı rahatsız edebilir | Akşam odası boş kalırsa ters teper | Fazla bildirim, spam algısı |

Üçü birbirini dışlamıyor; sahip birini seçtikten sonra diğerlerinden küçük parçalar eklenebilir.

## 5. Dosyalar

- `index.html`: üç taslağın listesi.
- `draft-a.html`, `draft-b.html`, `draft-c.html`: tek dosyalık statik maketler (satır içi CSS, dış istek yok), telefon ve masaüstü yan yana.
- `draft-a.png`, `draft-b.png`, `draft-c.png`: 2x çıktılar.
- `build/`: maketleri ve PNG'leri yeniden üretir (`node docs/design/first-week/build/build.cjs A B C`, Playwright gerekir).

Maketlerdeki kişi adları ve içerikler uydurmadır.
