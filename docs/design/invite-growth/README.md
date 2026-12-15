# Arkadaşını davet et: ölçüm ve 3 taslak (Aralık 2026)

Neden: kayıtlar 16 Kasım - 5 Aralık dalgasındaki günde 30-50'den 10-25'e indi. Google
tıklamalarının %58'i "descall" adını arayan kişiler, yani büyüme ağızdan ağıza geliyor.
Amaç: bir arkadaşı çağırmayı her yerde açık, kolay ve ödüllü yapmak.

Dosyalar: `drafts.html` (üç taslak yan yana), `draft-a.html`, `draft-b.html`,
`draft-c.html`, ekran görüntüleri `draft-<x>-desktop.png` (1440 x 900, koyu) ve
`draft-<x>-iphone.png` (390 x 844, koyu), B için ek `draft-b-moments.png`.
Ekran görüntülerini yeniden üretmek: `node docs/design/invite-growth/shots.cjs`
(önceden kurulu Playwright, deviceScaleFactor 2).

## 1. Bugün nasıl çalışıyor (koddan ölçüm)

### Davet nasıl sayılıyor
- Kaynak: `frontend/backend/lib/referrals/engine.js` + `rules.js` + `model.js`, tablo
  `referral_rewards`. Davet linki `descall.com/r/<kullanıcı>` (`?k=wa|ig|tt|qr|link|other`
  kanal etiketi). İlk gün planındaki ekip linki `descall.com/d/<handle>-<kod>` de aynı
  arkadaş-davet kaydından geçer (`FriendInviteLanding`, `?ref=`), yani o da sayılır.
- Kayıt anında (`routes/auth.js` `applyFriendInvite`): `users.referred_by` yazılır, davet eden
  ile yeni kişi hemen arkadaş olur, `recordSignup` bir satır açar (durum `pending`).
- Ödül ancak arkadaş gerçekten aktif olunca açılır: ilk mesaj (DM veya sunucu) VE kayıttan
  en az 24 saat sonra tekrar gelmek. 72 saat içinde olmazsa satır `expired` olur, ödül yok.
- Ödemeler `descoin.creditIdempotent` ile, tekrar ödenemez anahtarlarla:
  - Davet eden: **100 DesCoin** (`referral_invite`).
  - Davet edilen: **50 DesCoin** (`referral_welcome`) + **"Davetli"** rozeti.
  - Basamaklar (aktif arkadaş sayısı): **3 = 250 DesCoin + "Bağlantı" rozeti**,
    **10 = 750 DesCoin + "Köprü" avatar çerçevesi**, **25 = 2000 DesCoin + "Halka" afişi +
    "Halka" ad parıltısı**. Bu kozmetikler mağazada satılmaz, sadece davetle gelir.
  - **"Dost" özel rozeti** (`lib/autoBadges`, 10 ödenmiş davet): otomatik rozet kuralları
    yönetici panelinden tek tek açılır; kapalıysa verilmez.
- Kötüye kullanım: aynı cihaz / davet edenin cihazı / ilk mesaj 10 sn içinde = incelemeye
  alınır (hold), geçici e-posta = ödül yok (deny), aynı ağ ve "sadece davet edenle konuşuyor"
  = uyarı. Bir saatte olağan dışı kayıt artışı = toplu bekletme. Aylık en fazla **20 ödemeli
  davet** (sonrası davet edene 0, arkadaşa yine 50). Hesabı **7 günden yeni** olan davet
  eden DesCoin almaz (arkadaşı alır). Yönetici bekletir / açar / geri alır (10 dk geri al).
- Kural değerleri sürümlü (`referral_rules`) ve yönetici panelinden değişir: ödül miktarları,
  aylık sınır ve **en fazla 5 basamak** (sayı + DesCoin). Yeni basamak eklemek kod istemez,
  ama yeni bir kozmetik (rozet / çerçeve) eklemek katalog işi ister.

### Uygulamada davet linki bugün nerede
| Yer | Ne var | Not |
| --- | --- | --- |
| Masaüstü yeni gezinme (Tauri, tablet): Arkadaşlar sayfası | Sağ kolonda "Kazanç panosu" (`InviteBoard`: aktif davet, kazanılan, sıradaki basamak, link) | Ana sütunda ve rayda davet yok; Arkadaşlar'a girmeyen görmez |
| Klasik masaüstü / web | Arkadaşlar bölümünün içinde kompakt kart | Bölüm kapalıysa görünmez |
| iPhone / Android (cam) | Arkadaşlar listesinin en üstünde kart | En görünür yer bu |
| Ayarlar > Kişiselleştirme > "Davet et" | Davet Merkezi'ni açar (huni, QR, WhatsApp / Instagram / TikTok, "Dürt") | Listenin en sonunda, 7. satır |
| Mağaza | Link satırı | Sadece link |
| "+" Yeni oluştur penceresi | Davet linki kartı | Ödül yazmıyor |
| Profil > Profili paylaş | Aynı link | Ödül yazmıyor |
| Başla panosu (ilk 5 gün) | Ekip linki `/d/` + paylaşım | 5 gün sonra kaybolur |
| Seri / rozet hikâyesi (4.5.7) | Hikâye kartında QR + `descall.com/r/<kullanıcı>` | Sadece seri basamağı veya rozet anında |
| Sunucu menüsü "Davet et" | Sunucu davet kodu | Ödül yok, kimin getirdiği kaydedilmiyor |

### Eksik ya da saklı olanlar
- Davet Merkezi tek bir tam sayfa değil; ana ekranda (masaüstü ana sütun, ray) hiç giriş yok.
- İyi anlarda hiç davet önerisi yok: arama bitince, seri basamağında (sadece hikâye),
  arkadaş listesi boşken (sadece link), ilk sunucuya katılınca.
- "Yeni oluştur" ve profil paylaşımı ödülü söylemiyor; arkadaşın 50 DesCoin + rozet alacağı
  davet eden tarafından neredeyse hiç görülmüyor.
- İlk basamak 3 arkadaşta; 1. arkadaştan sonra 3'e kadar ara hedef yok.
- 7 gün kuralı ve aylık sınır kullanıcıya önceden söylenmiyor (yeni gelen en hevesli kişi ilk
  hafta DesCoin alamadığını sonradan görüyor).
- Sunucu davetleri: `server_members` hangi kodla gelindiğini tutmuyor, `server_invites` sadece
  kod başına toplam kullanım sayıyor. "Kim kaç kişi getirdi" bugün hesaplanamaz.

## 2. Taslaklar

Ortak kurallar: koyu ağır cam, marka `#587af5`, Türkçe metin, Phosphor tarzı çizgi ikonlar,
gerçek Descall işareti (`public/brand/descall-mark.svg`), emoji yok, örnek kişiler Ayşe, Mert,
Zeynep, kendin = Kaan. Sayılar örnek, gerçek kullanıcı verisi değil.

### Taslak A · "Davet merdiveni" (kalıcı kart + basamaklar)
Davet et her zaman görünür: masaüstünde ana sütunda Arkadaşlar'ın altında "Davet et" satırı
(küçük ilerleme 2/3) ve tam sayfa; telefonda Arkadaşlar sekmesinin üstünde kart ve aynı sayfa.
Sayfada iki tarafın ödülü yan yana, link + tek dokunuşla WhatsApp / Instagram / TikTok /
Kopyala / QR, basamak merdiveni (1 - 3 - 5 - 10 - 25) ve davet ettiklerinin durumu (Dürt).
- Ödüller: 1. arkadaş 100, 3 = 250 + Bağlantı, 10 = 750 + Köprü + Dost, 25 = 2000 + Halka:
  hepsi bugün var. **5. basamak (400 DesCoin) = kural ayarı**, kod gerekmez (yönetici panelinde
  basamak eklenir). Dost rozeti, otomatik rozet kuralı açık olmalı.
- Ekstralar:
  1. Kural şeffaflığı: "ilk mesaj + ertesi gün", 7 gün ve aylık 20 sınırı sayfada açıkça yazar.
  2. Hazır mesaj: paylaşırken giden metin önizlenir ve düzenlenir ("Akşam sesteyiz, gel").
  3. Bekleyen arkadaşa "Dürt" (bugün var) satır içinde, geri sayımla.
  4. Basamak geçince kısa kutlama + yeni kozmetiği "Hemen tak" (rozet kutlamasıyla aynı yol).

### Taslak B · "Doğru anda davet" (bağlam içi anlar + hikâye kartı)
Davet, kişinin keyifli olduğu anda gelir: arama bittikten sonra, seri 7. günde, arkadaş
listesi boşken, ilk sunucuya katılınca. Masaüstü ekranında arama sonrası kart (9:16 hikâye
önizlemesi + hazır mesaj + paylaş), telefonda boş arkadaş listesi anı; ek görselde dört an.
- Ödüller bugünkülerle aynı (100 / 50 + Davetli). **"Bu akşam sesteyiz" hikâye şablonu**
  mevcut hikâye motoruna (`lib/storyShare.js`) yeni sahne olarak eklenir: istemci işi, backend
  gerekmez. **İlk sunucu anında sunucu daveti + kişisel davet tek linkte** (`/servers/join/<kod>?ref=`)
  = **yeni, backend gerekir** (katılımda referral kaydı).
- Ekstralar:
  1. Sıklık kuralı: haftada en fazla 1 an, aramada / oyun sırasında asla, "Bir daha gösterme".
  2. Anlar cihazlar arasında bir kez gösterilir (görüldü bilgisi sunucuda).
  3. Arama sonrası kartta o aramadaki kişinin adı geçer, link kimseyi ifşa etmez.
  4. Her an kendi `?k=` etiketiyle ölçülür (hangi an kayıt getiriyor görünür).

### Taslak C · "Sunucunu büyüt" (sunucu / grup büyüme merkezi)
Sunucu menüsündeki "Davet et" bir merkeze açılır: paylaşılabilir sunucu kartı (Instagram
gönderisi / hikâye boyutu, QR, üye sayısı), süresiz link, hedef çubuğu ("200 üyeye 58 kaldı")
ve "Bu hafta en çok arkadaş getirenler" listesi. Telefonda aynı merkez sayfa olarak.
- Ödüller: **sunucuya gelen yeni hesap, getiren kişinin davetine de sayılsın** (100 / 50 +
  Davetli) = **yeni, backend gerekir**. **"Getirenler" listesi** için katılımda kod / getiren
  kaydı (`server_members` yeni sütun) = **yeni, backend gerekir**. **"Getiren" sunucu rolü**
  (haftanın ilk 3'üne otomatik rol) = **yeni, backend gerekir**.
- Ekstralar:
  1. Kart renkleri sunucu afişinden alınır, kanal adları kartta yazar.
  2. Sahip "kart yalnızca davet linkiyle" ayarını açarsa QR süreli koda döner.
  3. Haftalık liste sadece sunucu üyelerine görünür, gizlilik ayarı "listede görünme" verir.
  4. Hedefe ulaşınca sunucuya duyuru kartı (tek seferlik, sahibin onayıyla).
