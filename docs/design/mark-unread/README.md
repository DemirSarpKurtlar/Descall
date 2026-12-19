# Okunmadı olarak işaretle · taslaklar

Her taslakta masaüstü (1440x900) ve iPhone (393x852) yan yana. HTML'ler tek dosya, ağ bağlantısı yok; PNG'ler aynı sayfanın 2x ekran görüntüsü.

## Taslak A · Çizgi taşınır (`draft-a.html`)
En sade hali: mesajda hover "…" / sağ tık / iPhone uzun basma "Buradan itibaren okunmadı" der, kırmızı "Yeni mesajlar" çizgisi o mesajın üstüne taşınır, listede rozet sayısı geri gelir (rail rozeti dahil). Sohbet satırında sağ tık "Okunmadı olarak işaretle", iPhone'da satırı sağa kaydırma. Alt + tık kısayolu.
Artı: Discord / Slack ile aynı alışkanlık, yeni ekran yok, en az iş. Eksi: sadece "sonra bakarım" hatırlatıcısı olarak işe yarar, zamanlanmış bir hatırlatma yok.

## Taslak B · Sonra hatırlat (`draft-b.html`)
Okunmadı yapınca istersen zaman seçersin (20 dk, 1 saat, bu akşam, yarın sabah): sohbet listede "Sonra bakılacak" bölümüne çıkar, mesajda "Buradan okumaya devam et · 22:00" yer imi durur, zamanı gelince bildirim gelir. Hatırlatmasız okunmadılar mavi nokta ile ayrılır. iPhone'da sola kaydırma "Okunmadı / Hatırlat".
Artı: işaretin neden konduğunu da çözer, gerçek bir yapılacaklar akışı. Eksi: zamanlayıcı ve bildirim gerektiği için en çok sunucu işi; liste bir bölüm kazanıyor, biraz daha kalabalık.

## Taslak C · Okunmamışlar sekmesi (`draft-c.html`)
Liste başında Tümü / Okunmamış / Bahsetmeler sekmeleri; çoklu seçimle birden fazla sohbet aynı anda okundu / okunmadı / sessize alınır. Sohbette okunmamış aralık solda kırmızı çizgi ve "OKUNMADI" etiketiyle görünür; sağ tıkta "Buradan itibaren okunmadı (U)" ve "Buraya kadar okundu". iPhone'da düzenle modu ve alt eylem çubuğu, boş durum ekranı.
Artı: çok sohbeti olanlar için en güçlü düzen, klavyeyle hızlı. Eksi: liste ekranında en büyük değişiklik; tek bir mesajı işaretlemek isteyen için fazla araç.

## Teknik not
- Var olan: DM'ler `dm_messages.read_at` (karşı tarafın "Görüldü" bilgisi), gruplar `group_read_state.last_read_at`, sunucu kanalları `server_channel_reads` (`last_read_message_id`, `unread_count`); `backend/lib/readReceipts.js`; istemcide "ilk okunmamışa atla" `frontend/src/lib/unreadJump.js`.
- DM'de `read_at` geri alınmamalı: karşı taraftaki "Görüldü" kaybolur ve gizlilik ayarı bozulur. Bunun yerine kişiye özel ayrı bir işaret gerekir (örn. konuşma başına `manual_unread_from` mesaj id + zaman); rozet ve çizgi `max(okunan, işaret)` kuralıyla hesaplanır. Gruplarda ve kanallarda kendi `last_read_at` / `last_read_message_id` satırı geri alınabilir.
- Cihazlar arası: işaret sunucuda tutulur ve kullanıcının diğer soketlerine `conversation:unread` benzeri bir olayla gider; sohbeti açıp sona kaydırmak işareti kaldırır.
- B için hatırlatma: `scheduledMessages.js` gibi bir sonraki zamana kadar uyuyan, `opsJobs` ile kayıtlı, lider düğümde çalışan bir süpürücü; push metni gizlilik (önizleme kapalı) kuralına uyar. C için: sekme sayıları istemcide hesaplanır, çoklu seçim toplu bir uç nokta ister; "U" ve Alt + tık kısayolları `frontend/src/lib/shortcuts.js` çakışma listelerine (RESERVED / BROWSER_KEYS) eklenir.
