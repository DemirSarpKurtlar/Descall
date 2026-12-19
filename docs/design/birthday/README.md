# Doğum günü — taslaklar

Her taslak tek sayfada masaüstü (1440x900) ve iPhone (393x852) ekranlarını yan yana gösterir. Görseller: `draft-a.webp`, `draft-b.webp`, `draft-c.webp`.

## A · Sessiz hatırlatma
Arkadaşın doğum günü sohbet sütununda tek satır ve küçük bir pasta rozetiyle görünür. Sohbette altın renkli bir "bugün" çizgisi ve hazır kutlama önerileri çıkar, bir de bildirim gelir. Ayarlar › Gizlilik'te "Arkadaşlar / Kimse" seçimi, yılın gösterilip gösterilmeyeceği ve canlı bir önizleme var.
- Artısı: en az yer kaplayan ve en az yorucu taslak, mevcut ekranlara kolay oturur.
- Eksisi: kutlama hissi zayıf, mağaza hediyesi geri planda kalır.

## B · Kutlama kartı
Sütunda "Doğum günleri" bölümü açılır. DM'de konfetili, balonlu büyük bir kart ve 3 mağaza hediyesi çıkar, gönderilen kutlama da sohbette kart olarak kalır. Doğum günü olan kişi o gün altın halkalı, "DOĞUM GÜNÜ" şeritli bir profil ve gelen kutlamaların listesini görür. Gizlilik seçimi ilk açılışta iPhone'da bir sayfa olarak sorulur.
- Artısı: en duygusal taslak, hediye yolu (DesCoin) en görünür olanı.
- Eksisi: en çok yer kaplayan taslak. Animasyon ve Reduce Motion için ek iş gerekir.

## C · Takvim ve dilek duvarı
Arkadaşlar sayfasına "Doğum günleri" sekmesi eklenir: aylık takvim, yaklaşan doğum günleri ve kişi başına zil. Profil penceresinde kavisli bir doğum günü şeridi ve arkadaşların kısa dileklerini bıraktığı bir duvar var.
- Artısı: önceden planlamaya izin verir ve dilekler herkesin önünde toplanır.
- Eksisi: yeni bir sekme ve yeni bir içerik türü (dilek duvarı) demek. Moderasyon ve süre dolumu da tasarlanmalı.

## Teknik not
- Var olanlar: `users.birth_date` zaten var (`backend/lib/ageGate.js`). Hediye için Market 2.0 hediye akışı (`GiftComposer`, `requestShop2Focus({ kind: "gift" })`) var. Rozetler için `backend/lib/specialBadges.js` ve `backend/lib/autoBadges/` (kurallar + 10 dakikalık süpürücü) var. Hatırlatma işi `dmStreaks/notify.js` ve `healthWatch` gibi lider-tek süpürücü kalıbıyla yazılabilir. Bildirim kutusu ve push yolları hazır.
- Yeni iş:
  - `users` tablosuna iki sütun: `birthday_visibility` (friends | none, varsayılan friends) ve `birthday_show_year` (varsayılan false). Gün ve ay, arkadaşlara giden profile yalnızca izin varsa eklenir. Yıl hiçbir zaman açık olarak gönderilmez.
  - İstanbul saatine göre gün başında bir hatırlatma süpürücüsü (kişi başı günde 1 bildirim).
  - Doğum günü olan kişiye o gün süren bir görünüm: halka ve rozet sunucu tarafından günlük bayrakla gelmeli, kalıcı bir rozet olmamalı.
  - C için `birthday_wishes` tablosu gerekir (yalnızca arkadaşlar yazabilir, 7 gün sonra silinir, medya güvenliği ve şikâyet yolu olmalı).
  - B'deki kart DM'de normal bir mesaj tipi olarak saklanmalı (anket ve kart gibi, istemci metni değil).
