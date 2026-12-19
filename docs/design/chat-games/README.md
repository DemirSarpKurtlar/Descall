# Sohbet içi mini oyunlar · taslaklar

XOX, Dört Bağla, kelime oyunu (kelime zinciri / adam asmaca) ve hızlı bilgi yarışması. Her taslakta masaüstü (1440x900) ve iPhone (393x852) yan yana. HTML'ler tek dosya, ağ bağlantısı yok; PNG'ler aynı sayfanın 2x ekran görüntüsü. Üç taslakta da sadece puan var: para, DesCoin, kredi ya da bahis yok.

## Taslak A · Sohbet kartı (`draft-a.html`)
Oyun mesajın içinde canlı bir kart: tahta yerinde güncellenir, üstte "Sıra sende", altta süre çubuğu ve ikiniz arasındaki seri; bitince kart altın "Kazandın" ve Rövanş ile sohbette kalır. `/oyun` komutu ya da + menüsü › Oyun başlat; DM başlığında kupa çipi (skor tablosu). Grupta kelime zinciri de aynı kart.
Artı: en tanıdık ve en hızlı başlangıç, ayrı ekran yok. Eksi: büyük tahtalar (Dört Bağla) sohbet akışında yer kaplar ve yeni mesajlarla yukarı kayar.

## Taslak B · Oyun masası paneli (`draft-b.html`)
Oyun sohbetin yanında oynanır: sağa yapışan "Oyun masası" paneli (Oyun / Skor / Geçmiş sekmeleri, büyük tahta, sıra şeridi ve geri sayım, 3 el / 5 el maç, hamleleri izle). Sohbette sadece "masa açıldı / el bitti" satırları kalır. iPhone'da masa yarım sayfa açılır. Sunucu kanalında masa herkese açık: izleyiciler ve sıradaki maç.
Artı: sohbet ve oyun birbirini bozmaz, en iyi oyun deneyimi, izleyici ve turnuva hissi. Eksi: en çok arayüz işi; panel masaüstünde sohbet alanını daraltır.

## Taslak C · Hamle mesajları ve topluluk yarışması (`draft-c.html`)
Acelesiz, sıralı oyun: her hamle sohbete mini tahtalı küçük bir mesaj olarak düşer ("Mert A2'ye O koydu · sıra sende"), karşı taraf 24 saat içinde istediği zaman oynar. Sunucu kanalında canlı bilgi yarışması (`/quiz coğrafya 5`), sonuç kürsüsü ve kanal başına haftalık sıralama; iPhone'da DM'de adam asmaca (Türkçe 29 harflik klavye).
Artı: herkes aynı anda çevrimiçi olmak zorunda değil, topluluk sunucularını canlandırır. Eksi: hızlı "şimdi bir el atalım" isteğine yavaş gelir; sıralama ve yarışma için en çok sunucu işi.

## Teknik not
- Var olan: `frontend/backend/lib/world3d/games/` içinde sunucu yetkili, deterministik saf motorlar (okey, blackjack, tavla, satranç) ve `tables.js` `TableManager` (oda, koltuk, zamanlayıcı, yeniden bağlanma süresi). XOX, Dört Bağla, kelime zinciri, adam asmaca ve bilgi yarışması aynı sözleşmeyle yeni motorlar olarak yazılır (rastgelelik ve zaman `ctx` üzerinden, görünümler beyaz listeli; adam asmacada kelime, bilgi yarışmasında doğru cevap süre bitene kadar istemciye gitmez).
- `frontend/backend/socket/gameHandlers.js` bugün kumarhane kredileri ile çalışıyor (`casinoArgs`, `casinoAccess`, yaş kapısı); bu oyunlar oraya bağlanmamalı. Ayrı bir `chatGames` soket alanı ve puan tablosu (yeni migration, örn. ikili skor + kanal başına haftalık puan) gerekir; DesCoin defterine (`descoin`) asla dokunulmaz.
- Başlatma: slash komut sistemi var (`frontend/backend/lib/slashCommands.js`, `dmSlashCommands.js`, istemci `frontend/src/lib/slashCommands.js`, `SlashCommandEmbed`); `/oyun`, `/xox @kişi`, `/quiz` buraya eklenir. Oyun kartı / hamle mesajı yeni bir mesaj türü (DM, grup, sunucu) ve önizleme metni ister ("XOX · sıra sende").
- Kurallar: sunucu kapsamı (kanal ve rol id'leri `server_id` ile yüklenir, VIEW_CHANNEL olmayan oyunu da görmez), zaman aşımındaki üye oynayamaz, davet / hamle hız sınırları, sessize alınmış sohbette bildirim yok. C'deki haftalık sıfırlama İstanbul saatiyle, uyuyan bir süpürücü olarak (`opsJobs`) çalışır.
