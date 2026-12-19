# Bağlantı çubuğu (ses kalitesi göstergesi)

Seste her kişi için ping ve bağlantı kalitesi: sinyal çubukları, üzerine gelince / dokununca ms, kötü bağlantıda kırmızı durum, ping, kayıp, titreme ve doğrudan / aktarmalı (TURN) bilgisini gösteren ayrıntı kartı. Sunucu ses kanalı, grup araması ve DM araması için. Her taslakta masaüstü (1440 x 900) ve iPhone (393 x 852) yan yana duruyor.

## Taslak A · Kutucuk rozeti (`draft-a.html`, `draft-a.webp`)
Her kişinin ad etiketinde dört çubuk var. Zayıf bağlantıda kutucuk ince kırmızı kenar ve "Zayıf bağlantı" etiketi alıyor. Etikete tıklayınca ayrıntı kartı açılıyor: ping, kayıp, titreme, yol ve son 60 saniyenin grafiği. Kanal listesinde de çubuk ve ipucu var. iPhone'da bu kart alt sayfa olarak açılıyor.
- Artı: Discord'a alışık kullanıcı için tanıdık. Bilgi kişinin üstünde duruyor, aramaya gerek yok.
- Eksi: Altı kişide altı çubuk demek; kalabalık odada görüntü gürültülü oluyor. Kameranın üstünde bir etiket daha var.

## Taslak B · Bağlantı paneli (`draft-b.html`, `draft-b.webp`)
Kutucuklar sade kalıyor; sorunlu kişinin adında yalnızca küçük kırmızı bir nokta var. Başlıktaki "Bağlantı" düğmesi sağda bir panel açıyor. Panel herkesi en kötüden iyiye sıralıyor, yolu (Doğrudan / Aktarmalı) gösteriyor ve "sorun kimde" diye yorum yapıyor. "Tablo" sekmesi herkesin herkesle olan pingini matris olarak gösteriyor.
- Artı: En iyi teşhis bu. "Beni duymuyorlar" şikâyetinde sorunun kaynağı tek bakışta görülüyor.
- Eksi: Bilgi bir tık uzakta. Tablo için yeni bir socket olayı ve sunucuda birleştirme gerekiyor. Panel, üye paneliyle aynı yeri paylaşıyor.

## Taslak C · Yalnızca sorun olunca (`draft-c.html`, `draft-c.webp`)
Herkesin bağlantısı iyiyken hiçbir gösterge yok. Biri Orta ya da Zayıf seviyesine düşünce avatarın köşesinde rozet beliriyor ve başlıktaki sağlık hapı renk değiştiriyor. Bir kez kısa bir uyarı çıkıyor. Sorun sendeyse uyarıyı yalnızca sen görüyorsun, yanında "Kamerayı kapat" önerisiyle. Ayrıntı sol alttaki "Ses bağlantısı kuruldu" satırında.
- Artı: En sakin ekran bu. Dikkati yalnızca gerektiğinde çekiyor ve sorun sendeyse işe yarar bir öneri veriyor.
- Eksi: Meraklı biri ms değerini her an göremiyor. Eşik ve bekleme süreleri iyi ayarlanmazsa uyarı rahatsız edebilir.

## Teknik not
- **Repoda olanlar:**
  - `frontend/src/lib/connectionStats.js`:
    - `sampleConnectionStats`, seçili candidate-pair'den `currentRoundTripTime`, paket kaybı, titreme ve bit hızı okuyor.
    - `classifyConnectionQuality` dört seviye veriyor. Eşikler: kayıp > %8 / rtt > 400 / titreme > 60 ise zayıf; > %3 / > 220 / > 30 ise orta; > %1 / > 120 / > 15 ise iyi; daha azı mükemmel.
  - `frontend/src/lib/voiceDiagnostics.js`, seçili çiftin `candidateType` bilgisini okuyor (relay varsa onu öne alıyor). Doğrudan / aktarmalı bilgisi buradan geliyor.
  - DM aramasında `CallOverlay.jsx` / `App.jsx` bağlantı kalitesini zaten kullanıyor.
  - ICE yeniden başlatma (`callConnectionMachine`, `meshLinkWatchdog`), "Yeniden bağlanıyor" durumunun altyapısı.
  - `call:telemetry` ve Yönetici Paneli › Ses kalitesi (`callQuality`).
- **İstemci:** sunucu sesi ve grup araması prod'da mesh çalışıyor, yani her istemci yalnızca kendi bağlantısını biliyor. A ve C için kişi başına `RTCPeerConnection` örneklemesi (2 sn), bir seviye store'u ve gösterge bileşenleri yeter; backend gerekmez. LiveKit modunda ölçüm sunucuya olan bağlantı olur, kişiye göre değil.
- **Backend (yalnızca B'nin "Tablo"su ve "sorun kimde" yorumu için):** her istemci kendi ölçümlerini (ms, kayıp; IP yok) 5 sn'de bir kanala gönderir, sunucu bunları birleştirip yalnızca o kanalı görebilenlere yayar (`emitChannelToViewers` kuralı). B'nin liste görünümü ve A / C tamamen istemcide çalışır.
- Tüm metin i18n'e (7 dil), renkler tema token'larına (`--g-*`, `--gd-*`) bağlanmalı, emoji yok, Reduce Motion'da grafik animasyonu kapalı.
