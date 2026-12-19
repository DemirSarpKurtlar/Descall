# Aramayı devret (bilgisayar ve telefon arasında kesintisiz geçiş)

Her taslak tek bir HTML sayfası; masaüstü (1440x900) ve iPhone (393x852) kareleri yan yana. Her sayfada aynı beş şey var: ikinci cihazdaki "Bu aramayı burada sürdür" sorusu, birinci cihazın arama ekranındaki düğme, geçiş anı ve boşluksuz olduğunu gösteren zaman çizelgesi, iPhone kilit ekranı veya bildirim girişi, bırakan cihazın son hali.

## Taslak A · Telefona aktar (`draft-a.html`)
Arama ekranının alt çubuğunda bir "Cihaz değiştir" düğmesi var. Ona basınca cihaz listesi açılıyor, oradan iPhone seçiliyor. Telefon bunu gelen arama gibi tam ekran soruyor (Vazgeç / Burada sürdür), kilitliyse kilit ekranına bildirim düşüyor. Bilgisayarda sohbetin üstünde "iPhone'da aramadasın · Buraya geri al" şeridi kalıyor.
- Artı: Akış çok açık, "itme" yönü tek, kazayla geçiş olmuyor. Gelen arama alışkanlığına benzediği için öğrenmesi kolay.
- Eksi: Her geçiş için iki cihazda birer dokunuş gerekiyor. Telefondan bilgisayara geçiş ikinci sırada kalıyor ("Aramayı taşı" sayfası).

## Taslak B · Her cihazda arama kapsülü (`draft-b.html`)
Arama nerede sürerse sürsün, hesabın diğer cihazlarında küçük bir kapsül görünüyor. Kapsül bu cihazlarda üç yerde çıkıyor:
- Bilgisayarda: sol alt panel ve "Bu bilgisayarda" çipi.
- iPhone'da: üstte kapsül ve Dynamic Island.
- Kilit ekranında: Canlı Etkinlik.
Tek dokunuş ("Buraya al" / "Telefona al") aramayı o cihaza çekiyor. Bırakan cihazda birkaç saniye "Geri al" çıkıyor.
- Artı: En hızlısı, tek dokunuş, iki yönde de aynı. Kilit ekranından bile alınabiliyor.
- Eksi: Kapsül her cihazda yer kaplıyor. Canlı Etkinlik için yeni iOS işi gerekiyor (ActivityKit). Yanlış cihazdan çekme olasılığına karşı "Geri al" şart.

## Taslak C · Akıllı geçiş ve ikili mod (`draft-c.html`)
Geçişi tetikleyen durumlar şunlar: bilgisayar kilitlenince ya da uyuyunca, AirPods telefona bağlanınca. Bunlarda 5 saniyelik bir öneri çıkıyor ("Telefona geçiliyor · Vazgeç"). Ayrıca "ikili mod" var: ses telefona geçiyor ama ekran paylaşımı bilgisayarda devam ediyor. Bilgisayara dönünce "Sen yokken arama telefona geçti" özet kartı çıkıyor. Ayarlarda bir "Aramayı devretme" sayfası kuralları yönetiyor.
- Artı: Çoğu zaman hiç dokunmadan doğru cihazda olursun. Ekran paylaşırken masadan kalkmak gibi gerçek bir derde çözüm getiriyor.
- Eksi: En karmaşık taslak, otomatik kararlar yanlış anda tetiklenirse can sıkar (ayar ve 5 sn vazgeç bu yüzden şart). İkili mod iki cihazı aynı aramada ayrı rollerle tutmayı gerektiriyor.

## Teknik not
**Var olanlar:**
- DM aramalarının sinyali `useCall.js` içinde: `call:offer` / `call:answer` / `call:ice-candidate`.
- Çalma durumu sunucuda tutuluyor (`callRingFanout.js`, cihazlar arası `call:ring-ended`). ICE yeniden başlatma `callConnectionMachine` ile yapılıyor.
- Grup aramasında koltuk, katılan sokete ait (`call.holders`). Bekleme süresi `GROUP_CALL_SEAT_GRACE_MS` (`socket/groupCallLifecycle.js`). `group:call:resume` / `resumed` ile koltuk korunarak geri dönülüyor.
- Sunucu sesinde koltuk bekleme süresi `SEAT_RECONNECT_GRACE_MS` (45 sn) ve yeniden katılmada `rejoin: true` var (`backend/socket/serverVoiceHandlers.js`).
- iOS'ta `DescallCallManager` ve `DescallCallKitPlugin`. Kilitliyken yerel cevap için `DescallNativeCall.swift`, yerel Socket.IO istemcisi `DescallSignalSocket.swift`, ayrıca VoIP push var.
- Masaüstünde ses meşgul bildirimi ve "Aramaya dön" yuvası (`lib/callReturnSlot.js`).

**Gereken backend işi:**
- Aramada "kimin hangi soketi tutuyor" bilgisi kişi düzeyinden cihaz düzeyine inmeli. Yeni bir `call:handoff` olayı gerekli:
  1. İstek gelir, sunucu hedef cihazın soketini doğrular.
  2. Yeni cihaz karşı tarafla yeni bir eş bağlantı kurar.
  3. Bağlantı kurulunca eski cihaz bırakılır.
- Bu süre boyunca karşı tarafta arama bitmemeli ve "katıldı / ayrıldı" sesi çalmamalı. Grup ve sunucu sesindeki koltuk bekleme ve `rejoin` mantığı DM için de genelleştirilmeli.
- Hesabın açık aramasını diğer cihazlara yayınlamak gerekiyor (kapsül, Taslak B). Uygulama kapalıyken iPhone'a VoIP push ya da uyarı push gerekiyor (`call-handoff` türü).
- Taslak C'nin ikili modu, aynı kişinin aramada iki cihazla bulunmasını gerektiriyor: biri ses, öteki ekran paylaşımı. Bu, ekran paylaşımını ayrı bir yayıncı gibi tutmak demek (iOS ekran yayını için var olan `<userId>:screen` eşlik kimliği örnek alınabilir).

**Gereken istemci işi:**
- Mikrofon ve oynatmanın boşluksuz devri: yeni cihazın sesi gelince eskisi kapanır, iki sesin üst üste binmesi önlenir. Ses düzeyi ve susturma durumu da yeni cihaza taşınır.
- iOS'ta devralınan arama CallKit'e "giden ve bağlı arama" olarak bildirilir. Kilit ekranından alma yerel cevap yolunu (`DescallNativeCall`) kullanır.
- Canlı Etkinlik (Taslak B) için ActivityKit hedefi yeni yazılmalı.
- Masaüstünde (Electron / Tauri) bilgisayar kilitlenme ve uyku sinyalleri zaten var (güncelleme ertelemede kullanılıyor), Taslak C'nin tetikleyicileri bunlara bağlanabilir.
- 7 dilde metin.
