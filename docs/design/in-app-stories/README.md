# Uygulama içi hikâyeler: 3 taslak

Tarih: 15 Aralık 2026. Yalnızca taslak; uygulama koduna dokunulmadı. Hepsi tek sayfada: `drafts.html` (A / B / C bölümleri; her bölümün görüntüleyici ekranında (Ekran 2) iPhone canlı: sağa / sola dokununca sonraki / önceki hikâye, basılı tutunca durur, ilerleme çubuğu akar). Görseller: `draft-a.png`, `draft-b.png`, `draft-c.png` (her taslağın tamamı, 2x) ve ekran ekran `draft-<a|b|c>-<rings|viewer|types|composer|viewers|settings>.png`. Yeniden üretmek için: `node render.cjs` (Playwright + Chrome; `node render.cjs b` yalnızca B). İkonlar `gen-icons.cjs` ile `@phosphor-icons/react` tanımlarından `icons.js`'e çıkarıldı.

Her taslakta altı ekran, masaüstü koyu + masaüstü açık + iPhone (393 x 852) koyu:
1. **Halkalar yerinde:** masaüstü ana sütun (DM satırları görülmemiş / görülmüş halka), DM sohbet başlığı, profil kartı, sunucu üye listesi (yalnız arkadaşlar halkalı), kendi kullanıcı panelin (hikâye yok = +), telefonda Sohbetler, Arkadaşlar, DM başlığı, profil; halka ölçüleri ve durumları (görülmedi, görüldü, kendi yok / var, yükleniyor) koyu ve açık.
2. **Görüntüleyici:** parçalı ilerleme, yazar + "3 sa", duraklat, ses (video), kapat, "Yanıtla..." ve Phosphor ikonlu hızlı tepkiler (emoji yok); kendi hikâyende Görenler sayısı, Sil, daha fazla.
3. **İçerik türleri:** fotoğraf (yazı etiketiyle), video (sessiz başlar, süre), yazı hikâyesi, seri kartı, rozet kartı, şu an · şarkı ve şu an · oyun (etkinlik verisinden, logo yok, genel nota / kumanda ikonu).
4. **Oluşturma:** tür seçimi (Fotoğraf / Video, Yazı, Seri kartı, Rozet kartı, Şu an), düzenleme, her zaman görünen "Sadece arkadaşların görür · 24 saat" satırı, Paylaş, yükleme / işleme durumu.
5. **Görenler ve boş durum:** Görenler listesi (zaman, tepki ikonu, DM'e git), boş durum, "Hepsini gördün", yanıt gönderildi.
6. **Sessize alma ve gizlilik:** DM satırına sağ tık / uzun basma "Hikâyelerini sessize al" (Geri al), görüntüleyicide •••, Ayarlar › Gizlilik › Hikâyeler (kitle sabit: Sadece arkadaşlar (Önerilen), kilitli; Hikâyemi gizle, Yanıtlar ve tepkiler, Sessize aldıkların, bildirimler; "Başkaları ne görüyor": arkadaş görür, sunucu üyesi ve diğerleri göremez).

Ortak kurallar: hikâyeyi yalnızca kabul edilmiş arkadaşlar görür, 24 saat sonra silinir. Halkalı avatara dokunmak görüntüleyiciyi açar; sağ tık / uzun basma her yerde normal profil menüsünü açmaya devam eder. Yanıt DM'e hikâyeden alıntıyla düşer. Seri ve rozet kartı uygulamanın kendi çizimleri (StreakIcons alev basamakları, specialBadgeArt İlk 100), Descall işareti `public/brand/descall-mark.svg`. Örnek kişiler (Ayşe, Mert, Zeynep, Can, Elif, Burak, Selin, Emre, Kaan, Deniz = sen) çizilmiş yer tutucu avatarlar; foto / video soyut çizimler. Emoji ve üçüncü taraf logosu yok, yazı Inter, metin kontrastı en az 4.5:1.

## A · Cam halka
- **Fikir:** bugünkü Descall cam görünümüne en yakın. Hikâyeler yeni bir yer açmaz; avatarın etrafındaki ince halka tek giriş noktası. Görüntüleyici uygulamanın üstünde ortalanmış büyük bir cam kart, arkada uygulama bulanık, yanlarda önceki / sonraki kişilerin bulanık kartları. Oluşturma, cam bir pencerede sekmelerle; Görenler kartın yanında açılan cam panel.
- **Renkler:** logo mavisi #587AF5 ile mor #8B5CFF arası halka (#7C9BFF başlangıç), görülen ince gri, kontroller buzlu cam kapsüller.
- **Hareket:** yeni hikâye gelince halka bir kez çizilerek dolar; açarken avatar karta büyür (kritik sönümlü yay, ~0.35 sn), kapanınca geri küçülür; kişiler arası geçiş yatay kayma; yüklenirken halka kesikli döner. Reduce Motion = kısa geçiş.
- **Artı:** uygulamanın diline bire bir uyar, yeni alan ya da sekme açmaz; halka her yerde tek kuralla çalışır; masaüstünde arkada sohbet görünür, bağlam kaybolmaz.
- **Eksi:** şerit olmadığı için hikâyeler daha az fark edilir, keşif halkaya bağlı; ince halka 24 px avatarlarda zor seçilir.

## B · Tam ekran
- **Fikir:** Instagram'a en yakın, cesur. DM listesinin ve telefonda Sohbetler'in üstünde bir Hikâyeler şeridi (ilk balon "Hikâyen +"), kalın ve hafif parlayan halka. Görüntüleyici tüm pencereyi kaplar; arka plan hikâyenin kendi renginden dev bir bulanıklık, kontroller sade beyaz ikonlar. Oluşturma kamerayla açılır: tam ekran düzenleyici, sağda dikey araç çubuğu, altta mod şeridi. Görenler hikâyenin altından yukarı açılan sayfa.
- **Renkler:** buz mavisi #2FC1FF, logo mavisi #587AF5, mor #9B5CFF ve pembe #FF4FA3 geçişli halka, siyah sahne (#08090d).
- **Hareket:** şeritteki balon basınca hafif içe çöker, hikâye balondan büyüyerek açılır; kişiler arası geçiş küp dönüşü yerine yatay kaydırma (daha sakin); yanıt alanına dokununca hikâye durur ve büyük hızlı tepkiler belirir.
- **Artı:** en tanıdık model, kullanıcı ne yapacağını hemen bilir; şerit hikâyeleri öne çıkarır, paylaşımı ve izlenmeyi en çok artırır; tam ekran foto ve videoya en çok yer verir.
- **Eksi:** şerit masaüstünde DM listesinden bir satır, telefonda ~100 pt yer alır; daha gürültülü, Descall'ın sakin cam dilinden uzaklaşır, parlak halka uzun listede yorabilir.

## C · Hikâye rafı
- **Fikir:** hikâyeler kendi yerinde dursun. Parçalı halka (her hikâye bir yay) kaç hikâye kaldığını gösterir. Telefonda Sohbetler'in üstünde küçük önizleme kartlarından bir raf; masaüstünde sol sütunda bir Hikâyeler satırı ve ana alanda bir sayfa: solda kişiler, ortada kart, sağda yazar, açıklama, tepki ve yanıt. Görüntüleyici örtü değil, sohbetler hep bir tık uzakta. Oluşturma üç adım: Tür, Düzenle, Paylaş; türler canlı önizlemeli büyük kartlar.
- **Renkler:** #6E8BFF > #587AF5 > #7C5CFF mavi-mor yaylar, görülen yaylar gri, sakin koyu zemin, seri ve rozette sıcak vurgu #ffbe73.
- **Hareket:** izlenen hikâyenin yayı görüldü olunca griye döner; raftaki kart açılınca sayfadaki karta akar (paylaşılan öğe geçişi); yüklenen hikâye rafta yüzdeli bir kart olarak bekler, bitince halka dolar.
- **Artı:** kaç hikâye kaldığı halkadan okunur; raf kartları ne paylaşıldığını önceden gösterir; masaüstünde hikâye ile sohbet yan yana, örtü yok; yanıt ve tepkiler için geniş, sakin bir sütun.
- **Eksi:** yeni bir sayfa ve raf = daha çok tasarım ve kod, telefonda Sohbetler biraz aşağı iner; parçalı halka 6+ hikâyede incelir, küçük boyda tek halkaya düşmeli.
