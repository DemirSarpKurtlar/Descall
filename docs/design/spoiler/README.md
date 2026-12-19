# Spoiler etiketi · taslaklar

Her taslakta masaüstü (1440x900) ve iPhone (393x852) yan yana. HTML'ler tek dosya, ağ bağlantısı yok; PNG'ler aynı sayfanın 2x ekran görüntüsü.

## Taslak A · Buzlu cam (`draft-a.html`)
Discord'a en yakın yol: `||metin||` cümlenin içindeki parçayı buzlu camla örter, tıklayınca açılır; resimler bulanık ve üstünde "SPOILER" çipi. Biçim çubuğunda "Spoiler" düğmesi (Ctrl Shift S), yazarken sağ tık "Spoiler olarak işaretle", iPhone'da metin seçme menüsünde "Spoiler".
Artı: herkes tanıyor, cümlenin sadece bir kısmı gizlenebilir, en az iş. Eksi: neyin gizlendiği hakkında hiçbir ipucu yok; uzun metinde buzlu bloklar kalabalık görünebilir.

## Taslak B · Parçacık perde (`draft-b.html`)
Telegram tarzı: gizli kısım hareketli toz parçacıklarıyla kaplı, açılırken dokunulan noktadan halka şeklinde silinir; "Açtın · tekrar gizle" ile geri kapanır. Tüm mesaj ya da `||parça||` gizlenebilir; videolarda da perde var. Ek tepsisinde resim başına Spoiler anahtarı, kompozitörde "Tüm mesaj spoiler olarak gidecek" çipi.
Artı: en "canlı" ve eğlenceli his, medya için çok net. Eksi: animasyon pil ve performans maliyeti (Reduce Motion ve boşta durdurma gerekir), en çok istemci işi.

## Taslak C · Konulu uyarı kartı (`draft-c.html`)
Spoiler bir başlıkla gelir: "Spoiler · Arcane 2. sezon finali" çizgili bir kart, Göster / Gizle ile akordeon gibi açılır. Kompozitörde "Spoiler ekle" bloğu (Konu + metin), resimler "önizleme yok" kartı. Moderatörler başkasının mesajını "Moderatör gizledi" kartına çevirebilir; kanal ayarı "Spoiler kanalı" her mesajı varsayılan olarak gizler.
Artı: okuyan neyi açtığını bilir, topluluk sunucularında en kullanışlısı, moderasyon dahil. Eksi: cümle içinde küçük parça gizlemek için ağır; yazarken bir adım daha var.

## Teknik not
- Ayrıştırma: `frontend/src/lib/messageMarkdown.js` (kalın, kod, kaçış) `||...||` için genişletilir; kod bloğu içinde ve `\|` kaçışında çalışmamalı. Çeviri yer tutucu modeli (`backend/lib/messageTranslate/model.js`) spoiler parçalarını da yer tutucu yapmalı, yoksa çeviri gizli metni açık gösterir.
- Bildirim ve önizleme: push metni, DM listesi önizlemesi (`backend/lib/dmMessages.js` `formatDmPreview`), iPhone / Watch önizlemesi ve `backend/lib/pushPreview.js` gizli kısmı "Spoiler" yazısıyla değiştirmeli; asla açık metin göndermemeli. Arama (`backend/lib/messageSearch.js`) gizli metni bulabilir ama sonuçta gizli göstermeli.
- Resim: mesaj ekine `spoiler: true` bayrağı (DM, grup, sunucu mesajı); bulanık önizleme istemcide CSS ile yapılır, ayrı dosya gerekmez. Açılma durumu oturum başına ve sadece o cihazda (sunucuya yazılmaz).
- C için: kart başlığı (konu) ayrı alan, mesaj içeriğinde saklanır; "Moderatör gizledi" MANAGE_MESSAGES ister ve sunucu denetim kaydına (`server_audit_logs`, örn. `MESSAGE_SPOILER`) yazılır; "Spoiler kanalı" kanal ayarı. B için: parçacıklar tek canvas ya da CSS katmanı, `html.app-idle` / Reduce Motion altında durur (boşta CPU kuralı).
