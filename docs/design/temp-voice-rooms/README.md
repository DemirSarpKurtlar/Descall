# Geçici sesli odalar (katıl, oda oluştur)

Her taslak tek bir HTML sayfası; masaüstü (1440x900) ve iPhone (393x852) kareleri yan yana. Her sayfada aynı dört adım var: yönetici kurulumu, odalar açıkken kanal listesi, oda sahibinin kontrolleri (ad değiştir, sınır, kilit, at, sahipliği devret) ve boşalan odanın kapanması.

## Taslak A · Kanalın altında açılan odalar (`draft-a.html`)
"Oda oluştur" kanalına giren kişinin odası hemen o kanalın altında, ağaç gibi girintili açılır. Sahip, oda başlığındaki taç düğmesinden bir açılır pencere ile odasını yönetir. Sahip çıkınca oda sıradaki kişiye kendiliğinden geçer, boşalan oda bir solma ile anında kapanır.
- Artı: Discord'a en yakın taslak, yeni bir şey öğrenmek gerekmiyor, listede yer kaplamıyor, yapması en kolayı.
- Eksi: Oda sayısı artınca liste uzuyor, kimin hangi odada olduğu bir bakışta okunmuyor. Oda yanlışlıkla boşalırsa geri gelmiyor.

## Taslak B · Oda lobisi (`draft-b.html`)
Odalar ayrı bir "Oda lobisi" panosunda kartlar olarak duruyor: ad, etiketler (oyun, sohbet, ders), dolu ve boş yer sayısı. "Kendi odanı kur" formu var, kilitli odaya "Kapıyı çal" ile istek gidiyor, sahip sağdaki "Odanı yönet" panelinde istekleri kabul ediyor. Boşalan oda 1 dakika açık kalıyor, geri sayım halkası ve "Katıl, açık tut" düğmesi var.
- Artı: Kalabalık sunucularda oda bulmak çok kolay, kapı çalma kilitli odaları kibar yapıyor, boşalma süresi yanlış kapanmayı engelliyor.
- Eksi: Yeni bir ekran ve yeni bir alışkanlık demek, en çok iş isteyen taslak bu (lobi, istekler, etiketler). Az odalı küçük sunucularda fazla gelebilir.

## Taslak C · Listede yerinde, kontroller ses panelinde (`draft-c.html`)
Kurulum "Kanal oluştur" penceresinde üçüncü tür olarak geliyor: "Oda oluşturucu", ad şablonu `{ad} · {oyun}`. Odalar kategorinin içinde, kum saati işaretli hoparlörle sıradan kanallar gibi duruyor. Senin odanın solunda renkli bir çizgi ve "SENİN" etiketi var, altta kesikli bir "Oda aç" satırı bulunuyor. Sahip kontrolleri sol alttaki ses panelinde çipler olarak, ayrıca sağ tık (iPhone'da uzun bas) menüsünde. Boşalan oda 10 saniye "Geri aç" ile geri getirilebiliyor. Çıkarken "Sahipliği kime bırakalım" diye soruluyor.
- Artı: Kontroller zaten bakılan yerde (ses paneli), oyuna göre otomatik ad güzel duruyor, geri alma ve devretme sorusu kazayla oda kaybını önlüyor.
- Eksi: Ses paneli kalabalıklaşıyor, sağ tık menüsünü keşfetmek gerekiyor. Oyun adı için etkinlik verisine bağımlı (gizlilik ayarı kapalıysa sadece ad yazıyor).

## Teknik not
**Var olanlar:**
- `server_channels.user_limit` sütunu (20261115 göçü).
- Ses koltukları `backend/socket/serverVoiceHandlers.js` içinde:
  - `server:voice:join` ve `server:voice:leave`, ayrıca offer / answer / ice aktarımı.
  - `removeFromVoice` (kişiyi odadan çıkarma).
  - `endServerVoiceChannel` (kanal silinince sesi bitirme; `routes/servers.js` kanal silmede bunu çağırıyor).
  - Soket başına koltuk bekleme süresi `SEAT_RECONNECT_GRACE_MS` (45 sn). Kopan bağlantı koltuğu hemen bırakmıyor, bu yüzden "oda boşaldı" kararı bu süreyi beklemeli.
- İzin modeli:
  - Kanal üzerine yazma kuralları.
  - `assertChannelManageable`, `emitChannelToViewers`.
  - Sunucu kapsam kuralı: her id `server_id = :id` ile yüklenir.
  - `acquireCapLock` (sayı sınırlarının yeniden kontrolü).

**Gereken backend işi:**
- `server_channels` için iki yeni alan. Biri tür ya da işaret: `voice_creator` (oluşturucu kanal). Öteki geçici oda alanları: `parent_creator_id`, `owner_id`, `temp` ve `empty_since`.
- Oluşturucu ayarları: ad şablonu, varsayılan sınır, kategori, en fazla oda sayısı, boşta bekleme süresi.
- Oluşturucuya katılınca sunucu tarafında üç adım gerekli: odayı oluştur, kişiyi oraya taşı (`move`), oda sayısını `acquireCapLock` ile sınırla.
- Sahip işlemleri için yeni olaylar: ad değiştir, sınır, kilit, at (`removeFromVoice`), devret. Sahip, bu odada kanal yönetimi yetkisi almış gibi sayılır. Yetkiler `assertHierarchy` ile korunur.
- Boşalma kontrolü koltuk bekleme süresinden sonra yapılır, ardından oda silinir ve `endServerVoiceChannel` çağrılır. Taslak B'nin 1 dakikalık ve C'nin 10 saniyelik süresi bunun üstüne bir lider zamanlayıcısı (opsJobs) ister, düğüm çökse bile kalan odalar süpürülmeli.
- Denetim kaydı: `TEMP_ROOM_*`. Ayrıca `serverCrossScope` testine yeni durumlar eklenmeli.
- Taslak B'nin kapı çalma özelliği ayrı bir istek, kabul ve red akışı ister.

**Gereken istemci işi:**
- Kanal listesinde geçici oda satırı ve sahip işareti.
- Sahip kontrolleri (açılır pencere, panel ya da ses paneli çipleri).
- Kurulum sekmesi ya da kanal türü.
- iPhone sayfası ve uzun bas menüsü.
- `srvmenu` ve `smv2` modeline sahip satırları.
- 7 dilde metin.
