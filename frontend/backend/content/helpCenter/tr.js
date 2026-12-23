"use strict";

/** Yardım merkezi starter articles, Turkish (source language). Markdown subset: lib/helpCenter/markdown.js. */

module.exports = {
  "microphone-not-heard": {
    title: "Mikrofonum duyulmuyor",
    summary: "Arkadaşların seni duymuyorsa sorun çoğu zaman yanlış seçilmiş bir cihazda ya da kapalı bir izindedir.",
    keywords: ["mikrofon", "ses gitmiyor", "beni duymuyorlar", "mic", "izin"],
    body: `Arkadaşların seni duymuyorsa sorun çoğu zaman yanlış seçilmiş bir cihazda ya da kapalı bir izindedir. Aşağıdaki adımlar sorunların büyük kısmını birkaç dakikada çözer.

## Önce bunları dene

1. Sesinin kapalı olmadığını kontrol et
   Sol alttaki panelde mikrofon simgesinin üzeri çizili olmamalı. Çiziliyse simgeye bir kez dokun.
2. Doğru mikrofonu seç
   **Ayarlar › Ses ve Görüntü › Cihazlar** bölümünde kullandığın mikrofonu seç, sonra "Cihazları yenile"ye bas.

> Kayıtlı mikrofonun takılı değilse Descall varsayılan mikrofona geçer ve bunu sana kısa bir bildirimle söyler.

## Mikrofonu test et

1. Mikrofon testini başlat
   Aynı sayfada "Testi başlat"a bas. Konuşurken seviye çubuğu hareket ediyorsa Descall sesini alıyor demektir. "Kendini duy" ile sesini kulaklıktan dinleyebilirsin.
2. Giriş hassasiyetini ayarla
   Eşik çizgisi konuşma seviyenin altında kalmalı. Sessiz konuştuğunda seni kaçırıyorlarsa hassasiyeti artır.

Bas-konuş açıksa (yalnızca masaüstü uygulamasında) konuşurken seçtiğin tuşu basılı tutman gerekir.

## Telefonda ve tarayıcıda izin

Telefonda Descall'ın mikrofonu kullanma izni olmalı. İzin kapalıysa sesli bir işlem başlattığında uyarı görürsün.

> [!warn] iPhone'da mikrofon izni kapalıysa uyarıdaki düğme seni doğrudan Ayarlar'a götürür. İzni açtıktan sonra aramaya yeniden katıl.

Tarayıcıda adres çubuğundaki kilit simgesinden mikrofon iznini "İzin ver" yap. Windows'ta **Ayarlar › Gizlilik ve güvenlik › Mikrofon** altında masaüstü uygulamalarının mikrofona erişebildiğini kontrol et.

## Hâlâ duyulmuyorsa

Mikrofonun başka bir uygulamada çalışıyor ama Descall'da çalışmıyorsa bize talep gönder. Talebine cihaz ve sürüm bilgisini otomatik ekleriz.`,
  },

  "cant-hear-others": {
    title: "Arkadaşımın sesi gelmiyor ya da kesiliyor",
    summary: "Birini hiç duymuyorsan ya da sesi kesik kesik geliyorsa önce kendi ayarlarını, sonra bağlantını kontrol et.",
    keywords: ["ses gelmiyor", "duyamıyorum", "kesiliyor", "kopuyor", "hoparlör", "kulaklık"],
    body: `Bir arkadaşını hiç duymuyorsan ya da sesi kesik kesik geliyorsa önce kendi tarafındaki ayarları, sonra bağlantıyı kontrol et.

## Kimseyi duymuyorsan

1. Sağırlaştırmanın kapalı olduğunu kontrol et
   Sol alttaki panelde kulaklık simgesinin üzeri çizili olmamalı.
2. Doğru hoparlörü seç
   **Ayarlar › Ses ve Görüntü › Cihazlar** bölümünden hoparlörünü ya da kulaklığını seç ve "Test sesi çal"a bas. Test sesini duyuyorsan çıkış doğru demektir.
3. Hoparlör ses düzeyine bak
   Aynı sayfadaki hoparlör ses düzeyi çok düşükse yükselt. iPhone'da ses düzeyi telefonun tuşlarıyla ayarlanır.

## Yalnızca bir kişiyi duymuyorsan

Kişinin üzerine sağ tıkla (telefonda basılı tut) ve ses düzeyine bak. Ses düzeyi sıfırdaysa onu sessize almışsın demektir; kaydırıcıyı yukarı çek.

Aynı kişiyi kanaldaki herkes duymuyorsa sorun büyük olasılıkla onun mikrofonundadır. Ona [Mikrofonum duyulmuyor](/tr/articles/microphone-not-heard) yazısını gönder.

## Ses kesiliyorsa

- Descall kısa bağlantı kopmalarında seni otomatik olarak yeniden bağlar ve ses kanalındaki yerini korur.
- Wi-Fi zayıfsa modeme yaklaş ya da kablolu bağlantı dene.
- Büyük indirmeler ve VPN sesi bozabilir; bir süreliğine kapatıp dene.
- Sorun sürüyorsa kanaldan çık ve yeniden katıl.

> Sorun yalnızca belirli bir ağda oluyorsa (okul, iş yeri) o ağ sesli görüşmeleri kısıtlıyor olabilir. Talep gönderirken bunu da yaz.`,
  },

  "screen-share-no-audio": {
    title: "Ekran paylaşımında ses gitmiyor",
    summary: "Ekranını paylaşırken karşı taraf sesi duymuyorsa nedeni çoğu zaman sistemin ya da tarayıcının desteğidir.",
    keywords: ["ekran paylaşımı", "yayın sesi", "sistem sesi", "paylaşım ses"],
    body: `Ekranını paylaşırken izleyenler görüntüyü görüyor ama sesi duymuyorsa nedeni çoğu zaman kullandığın cihazın desteğidir.

## Windows uygulamasında

Descall Windows uygulaması paylaştığın ekranın ya da pencerenin sesini de gönderir. Bunun için **Windows 10 (sürüm 2004 ve sonrası)** ya da **Windows 11** gerekir. Daha eski Windows sürümlerinde paylaşım yalnızca görüntüyle yapılır ve Descall bunu bir kez bildirir.

Descall'ın kendi arama sesi paylaşıma karışmaz; izleyenler kendi seslerini senin yayınında duymaz.

## Tarayıcıda

1. Paylaşımı başlat
   Paylaşım penceresinde bir sekme, pencere ya da tüm ekranı seç.
2. Ses paylaşımını aç
   Tarayıcının seçim penceresindeki ses paylaşımı kutusunu işaretle. Tarayıcılar sesi en iyi sekme paylaşımında gönderir; pencere ya da ekran paylaşımında ses seçeneği her sistemde yoktur.

## Telefonda

iPhone'da özel aramalarda ve grup aramalarında ekran paylaşımı kullanılamaz. Paylaşımı bilgisayardan başlatırsan izleyenler sesi duyabilir.

> [!warn] Paylaştığın sekme ya da uygulama sessizdeyse izleyenler de ses duymaz. Paylaştığın içeriğin kendi ses düzeyini kontrol et.

Bunların hepsi doğruysa ve ses yine gitmiyorsa paylaşımı durdurup yeniden başlat. Sorun sürerse bize talep gönder.`,
  },

  "two-step-verification": {
    title: "İki adımlı doğrulamayı açma",
    summary: "Şifrene ek olarak telefonundaki bir doğrulama uygulamasının kodunu isteyerek hesabını koru.",
    keywords: ["2fa", "iki adımlı", "doğrulama uygulaması", "authenticator", "kurtarma kodu", "güvenlik"],
    body: `İki adımlı doğrulama açıkken giriş yaparken şifrene ek olarak bir kod istenir. Biri şifreni öğrense bile kod olmadan hesabına giremez.

## Doğrulama uygulamasıyla aç

1. Güvenlik sayfasını aç
   **Ayarlar › Güvenlik** bölümünde "Doğrulama uygulaması" satırındaki "Kur"a bas.
2. Karekodu okut
   Telefonundaki doğrulama uygulamasını aç, yeni hesap ekle ve ekrandaki karekodu okut. Okutamıyorsan elle girilecek anahtarı kopyalayabilirsin.
3. Kodu gir
   Uygulamada "Descall" altında görünen 6 haneli kodu yaz. Kod her 30 saniyede bir değişir.
4. Kurtarma kodlarını sakla
   Sana 10 kurtarma kodu gösterilir. Her kod bir kez kullanılır ve bir daha gösterilmez; güvenli bir yere kaydet.

> Uygulaman yoksa Google Authenticator, Microsoft Authenticator veya 1Password gibi ücretsiz bir doğrulama uygulaması kullanabilirsin.

## Giriş yaparken

Şifreni girdikten sonra uygulamadaki kodu yazman istenir. "Bu cihazı hatırla" seçeneği o cihazda 30 gün boyunca ikinci adımı atlar.

> [!warn] Telefonunu kaybedersen kod yerine kurtarma kodlarından birini kullan. Kodların azaldığında aynı sayfadan yenilerini oluşturabilirsin.

Doğrulama uygulaması yerine e-posta koduyla da iki adımlı doğrulama kullanabilirsin; ikisi birden açıksa uygulama kodu istenir.`,
  },

  "forgot-password": {
    title: "Şifremi unuttum",
    summary: "Giriş ekranındaki \"Şifremi unuttum\" ile e-postana gelen kodla yeni bir şifre belirle.",
    keywords: ["şifre", "sifre", "şifre sıfırlama", "giriş yapamıyorum", "parola"],
    body: `Şifreni hatırlamıyorsan hesabına kayıtlı e-posta adresine gelen bir kodla yeni şifre belirleyebilirsin.

## Şifreni sıfırla

1. Giriş ekranını aç
   "Şifremi unuttum"a bas.
2. Hesabını yaz
   Kullanıcı adını ya da hesabındaki e-posta adresini gir.
3. Kodu gir
   E-postana gelen 6 haneli kodu yaz. Kod birkaç dakika geçerlidir; e-posta gelmediyse gereksiz klasörünü kontrol et.
4. Yeni şifreni belirle
   Yeni şifreni iki kez yaz ve kaydet. Artık yeni şifrenle giriş yapabilirsin.

> Yeni bir kod istemeden önce bir dakika beklemen gerekir. Kodu art arda birkaç kez yanlış girersen sıfırlama bir süreliğine kilitlenir.

## Google ya da Apple ile giriş yapıyorsan

Hesabını Google ya da Apple ile açtıysan şifren olmayabilir. Aynı düğmeyle giriş yapmaya devam edebilir ya da "Şifremi unuttum" ile hesabına bir şifre ekleyebilirsin.

## Hesabında e-posta yoksa

E-posta adresi olmayan eski hesaplarda kod gönderilemez. Bu durumda giriş yapmadan da açabildiğin bir destek talebiyle bize yaz; hesabın sana ait olduğunu doğrulamak için birkaç soru sorarız.`,
  },

  "profile-photo-and-banner": {
    title: "Profil fotoğrafı ve banner değiştirme",
    summary: "Profil fotoğrafını ve bannerını bilgisayarından, telefonundan ya da bir GIF seçerek değiştir.",
    keywords: ["profil fotoğrafı", "avatar", "pp", "banner", "kapak", "gif"],
    body: `Profil fotoğrafın ve bannerın profil kartında, mesajlarında ve üye listelerinde görünür.

## Fotoğrafı ya da bannerı değiştir

1. Profil ayarlarını aç
   **Ayarlar › Profil** bölümünde profil fotoğrafına ya da bannera bas.
2. Kaynağı seç
   Bilgisayardan bir dosya seçebilir, telefonunla karekodu okutup telefonundaki bir fotoğrafı kullanabilir ya da GIF sekmesinden hareketli bir görsel seçebilirsin. iPhone'da fotoğraf arşivinden seçebilir ya da kamerayla çekebilirsin.
3. Kırp
   Görseli sürükleyerek konumla, yakınlaştır ve gerekirse döndür. Önizlemede profil kartının nasıl görüneceğini görürsün.
4. Kaydet
   Son önizlemeyi kontrol et ve kaydet.

> Banner geniş bir alandır (3:1). Önemli kısmı görselin ortasına yerleştir.

## İpuçları

- PNG, JPG, WebP ve GIF dosyaları kullanılabilir.
- Mağazadan bir banner taktıysan, kendi bannerını yüklediğinde mağaza bannerı çıkarılır.
- Değişiklik arkadaşlarında hemen görünür; eski görsel bir süre önbellekte kalabilir.`,
  },

  "server-invite-link": {
    title: "Sunucu davet bağlantısı oluşturma",
    summary: "Arkadaşlarının sunucuna katılması için süreli ya da sınırsız bir davet bağlantısı oluştur.",
    keywords: ["davet", "davet linki", "sunucuya katıl", "invite", "bağlantı"],
    body: `Davet bağlantısıyla arkadaşların tek dokunuşla sunucuna katılabilir. Bağlantı oluşturmak için sunucuda davet oluşturma izninin olması gerekir.

## Bağlantı oluştur

1. Davet penceresini aç
   Sunucu adına bas ve "İnsanları davet et"i seç.
2. Ayarları seç
   Bağlantının ne kadar süre geçerli olacağını ve en fazla kaç kez kullanılabileceğini seç. İstersen geçici üyelik verebilirsin.
3. Bağlantıyı paylaş
   "Davet oluştur"a bas, sonra bağlantıyı kopyala ya da paylaş.

Bağlantı \`descall.com/servers/join/...\` şeklindedir. Hesabı olmayan biri bağlantıyı açarsa önce kayıt olur, sonra doğrudan sunucuna katılır.

## Davetleri yönet

Aynı pencerede etkin davetlerin, kaç kez kullanıldıkları ve ne zaman sona erecekleri listelenir.

> [!warn] Sunucudan yasaklanan biri davet bağlantısıyla geri dönemez. Herkese açık bir yerde paylaştığın bağlantıya süre ya da kullanım sınırı koymanı öneririz.`,
  },

  "roles-and-permissions": {
    title: "Rol ve izinler",
    summary: "Rollerle sunucunda kimin ne yapabileceğini belirle; kanal izinleriyle tek tek kanalları özelleştir.",
    keywords: ["rol", "izin", "yetki", "moderatör", "kanal izni", "kategori"],
    body: `Roller sunucundaki üyelerin neler yapabileceğini belirler. Her üyenin birden fazla rolü olabilir.

## Rol oluştur

1. Sunucu ayarlarını aç
   Sunucu adına bas ve sunucu ayarlarında Roller bölümüne gir.
2. Yeni rol ekle
   Rolün adını ve rengini seç.
3. İzinleri seç
   Mesaj silme, üye atma, kanal yönetme gibi izinleri aç ya da kapat.
4. Rolü ver
   Üye listesinde bir üyeye sağ tıkla (telefonda basılı tut) ve rolü ekle.

> Yalnızca kendi rolünden aşağıdaki rolleri ve üyeleri yönetebilirsin. Yönetici izni olan bir rol her şeyi yapabilir; bu izni dikkatle ver.

## Kanal izinleri

Bir kanalın ayarlarındaki izinler bölümünde belirli roller ya da üyeler için o kanala özel izinler koyabilirsin; örneğin bir kanalı yalnızca bir role görünür yapabilirsin.

- Bir kanalın kendi izinleri yoksa bağlı olduğu kategorinin izinlerini kullanır.
- Bir kanalı ilk kez değiştirdiğinde kategorinin izinleri o kanala kopyalanır, sonra yalnızca o kanal değişir.
- Bir üyenin birden fazla rolü varsa, rollerden birinin verdiği izin diğerinin kapatmasından önce gelir.

Kanalı göremeyen biri o kanalın mesajlarını ve sesli sohbetini de göremez.`,
  },

  "cancel-descall-plus": {
    title: "Descall+ aboneliğimi nasıl iptal ederim?",
    summary: "Yenilemeyi kapat; üyeliğin dönem sonuna kadar sürer. App Store ya da Google Play aboneliği mağazadan iptal edilir.",
    keywords: ["descall+", "abonelik", "abonelik iptali", "iptal", "yenileme", "plus"],
    body: `Descall+ aboneliğini istediğin zaman iptal edebilirsin. İptal yenilemeyi kapatır; üyeliğin ödediğin dönemin sonuna kadar sürer.

## Descall'dan iptal et

1. Üyelik sayfasını aç
   Descall+ sayfasında "Üyelik ve takviyeler"e gir.
2. İptal et
   "İptal et"e bas ve bir sebep seç. İptal etmeden önce takviye verdiğin sunucuların nasıl etkileneceğini görürsün.
3. Onayla
   "Evet, iptal et"e bas. Sayfada üyeliğin bitiş tarihi görünür.

Fikrini değiştirirsen bitiş tarihinden önce aynı sayfadan "Yenilemeyi aç"a basabilirsin.

## App Store ya da Google Play'den aldıysan

Uygulama mağazasından alınan abonelikler mağazada yönetilir. "App Store'da iptal et" düğmesi seni doğrudan abonelik sayfasına götürür. Google Play'de **Play Store › Ödemeler ve abonelikler** bölümünü kullan.

> Üyeliğin bittiğinde sunuculara verdiğin takviyeler birkaç gün sonra çekilir ve sunucu sahiplerine önceden haber verilir.

Üyeliğini Descall ekibi verdiyse iptal etmen gerekmez; süresi dolunca kendiliğinden biter.`,
  },

  "earn-descoin": {
    title: "DesCoin nasıl kazanılır?",
    summary: "Günlük ödül, sesli sohbet, ekran paylaşımı ve mesajlaşma ile DesCoin kazan; mağazada harca.",
    keywords: ["descoin", "coin", "jeton", "kazanma", "günlük ödül", "mağaza"],
    body: `DesCoin, Descall mağazasında banner, avatar efekti ve kart rengi gibi kozmetikler almak için kullandığın puandır. Gerçek parayla değiştirilemez.

## Kazanma yolları

- **Günlük ödül:** her gün ödülünü al. Üst üste gelen günler seriyi büyütür ve ödülü artırır.
- **Sesli sohbet:** bir arkadaşınla ya da sunucu ses kanalında konuşurken DesCoin kazanırsın. Mikrofonun açık olmalı ve kanalda en az bir kişi daha bulunmalı.
- **Ekran paylaşımı:** paylaşım yaparken de kazanırsın.
- **Mesajlaşma:** saatte en fazla 30, günde en fazla 60 DesCoin. En az iki harf ya da rakam içeren mesajlar sayılır; aynı metni tekrar göndermek ve 15 saniyeden sık mesajlar kazandırmaz.
- **Seriler ve görevler:** arkadaşlarınla mesaj serisi tutturmak ve ilk gün planındaki adımlar da ödül verir.

> Etkinlikten kazanılan DesCoin için günlük bir üst sınır vardır. Sınıra ulaştığında kısa bir bildirim görürsün; ertesi gün sıfırlanır.

## Bakiyeni takip et

**Ayarlar › Cüzdan ve kazanç** bölümünde bugün ne kadar kazandığını, sınırlara ne kadar kaldığını ve cüzdan geçmişini görebilirsin. Bir aramadan sonra o görüşmede kazandıklarının özeti de gösterilir.`,
  },

  "delete-account": {
    title: "Hesabımı nasıl silerim?",
    summary: "Hesabın hemen kapanır ve 14 gün içinde giriş yapmazsan kalıcı olarak silinir.",
    keywords: ["hesap silme", "hesabı sil", "hesap kapatma", "dondurma", "kvkk"],
    body: `Hesabını sildiğinde hemen kapanır ve 14 gün sonra kalıcı olarak silinir. Bu süre içinde yeniden giriş yaparsan silme işlemi iptal olur.

## Hesabını sil

1. Hesap yönetimini aç
   **Ayarlar › Hesabım › Hesap yönetimi** bölümüne gir.
2. Silmeyi başlat
   "Hesabı sil"i seç.
3. Onayla
   Şifreni gir. Şifren yoksa (Google ya da Apple ile giriyorsan) onay için kullanıcı adını yaz.

Silme başladığında tüm cihazlarda oturumun kapanır.

## 14 gün sonra ne olur?

- Profilin, arkadaşlıkların, ayarların ve yalnızca sana ait veriler silinir.
- Ortak sohbetlere gönderdiğin mesajlar, diğer kişilerin geçmişi bozulmasın diye "Silinmiş kullanıcı" adıyla kalır.
- Descall+ aboneliğin varsa önce iptal etmeni öneririz.

> Silmeden önce verilerinin bir kopyasını almak istersen [Verilerimi nasıl indiririm](/tr/articles/download-my-data) yazısına bak.

## Silmek yerine dondur

Ara vermek istiyorsan aynı bölümdeki "Hesabı dondur" seçeneğini kullan. Profilin gizlenir; yeniden giriş yaptığında her şey kaldığı yerden devam eder.`,
  },

  "download-my-data": {
    title: "Verilerimi nasıl indiririm?",
    summary: "Profilin, gönderdiğin mesajlar ve ayarların tek bir dosyada hazırlanır.",
    keywords: ["veri indirme", "dışa aktarma", "kvkk", "kişisel veri", "export"],
    body: `Descall'da sana ait verilerin bir kopyasını tek bir dosya olarak indirebilirsin. Bu, KVKK kapsamındaki erişim hakkını kullanmanın en hızlı yoludur.

## Dışa aktarma iste

1. Hesap yönetimini aç
   **Ayarlar › Hesabım › Hesap yönetimi** bölümünde "Verilerimi indir"e gir.
2. Kimliğini doğrula
   Güvenliğin için şifreni gir. Şifren yoksa doğrulama uygulamandaki kodu gir.
3. Dosyayı kaydet
   Dosya hazırlanınca indirilir. iPhone'da paylaşım menüsünden Dosyalar'a kaydedebilirsin.

## Dosyada neler var?

- Profil bilgilerin ve ayarların
- Gönderdiğin mesajlar (özel mesajlar, gruplar ve sunucu kanalları)
- Arkadaşlıkların, engellediğin kişiler ve üyeliklerin
- DesCoin hareketlerin, mağaza alımların ve rozetlerin
- Gönderdiğin geri bildirimler ve şikâyetler

Dosya JSON biçimindedir; şifren, doğrulama anahtarların ve oturum belirteçlerin hiçbir zaman dosyaya eklenmez.

> Günde en fazla 3 dışa aktarma isteyebilirsin. Başka bir KVKK talebin varsa (düzeltme, itiraz gibi) bize bir destek talebi gönder.`,
  },

  "block-and-report": {
    title: "Birini engelleme ve şikâyet etme",
    summary: "Seni rahatsız eden birini engelle; kurallara aykırı davranışları ekibimize bildir.",
    keywords: ["engelle", "şikayet", "şikâyet", "bildir", "taciz", "spam", "rapor"],
    body: `Seni rahatsız eden birini engelleyebilir, kurallara aykırı davranışları Descall ekibine bildirebilirsin.

## Engelle

1. Profili aç
   Kişinin adına ya da profil fotoğrafına bas.
2. Engelle
   Menüden "Engelle"yi seç ve onayla.

Engellediğin kişi sana özel mesaj ve arkadaşlık isteği gönderemez. Engelini **Ayarlar › Güvenlik › Engellenen kullanıcılar** bölümünden kaldırabilirsin.

## Şikâyet et

1. Şikâyet penceresini aç
   Kişinin profilindeki menüden "Şikayet et"i seç.
2. Sebep seç
   Taciz, nefret söylemi, tehdit, spam, dolandırıcılık, taklit, uygunsuz içerik ya da kişisel bilgi paylaşımı gibi bir sebep seç ve kısaca ne olduğunu yaz.
3. Gönder
   Şikâyetin ekibimize ulaşır. Şikâyet ettiğin kişi kimin bildirdiğini görmez.

> [!warn] Acil bir tehlike varsa önce yerel acil durum hatlarını ara. Descall şikâyetleri acil yardımın yerini tutmaz.

Sunucularda sunucu yöneticileri de üyeleri susturabilir, atabilir ya da yasaklayabilir.`,
  },

  "windows-app-smartscreen": {
    title: "Windows uygulamasını indirme ve SmartScreen uyarısı",
    summary: "Kurulum dosyasını descall.com'dan indir; SmartScreen ilk seferde onay isteyebilir.",
    keywords: ["windows", "indir", "kurulum", "smartscreen", "masaüstü uygulaması", "exe"],
    body: `Descall'ın Windows uygulaması tarayıcıya göre daha kararlı ses, bas-konuş ve ses paylaşımlı ekran paylaşımı sunar. Kendini otomatik olarak günceller.

## İndir ve kur

1. Kurulum dosyasını indir
   descall.com/download sayfasına git ve Windows için indir'e bas.
2. Dosyayı çalıştır
   İndirilenler klasöründeki kurulum dosyasını aç.
3. Giriş yap
   Kurulum bitince Descall açılır; hesabınla giriş yap.

## SmartScreen uyarısı görürsen

Descall bağımsız bir uygulama olduğu için Windows SmartScreen kurulum dosyasını ilk seferde onaylamanı isteyebilir. Uyarıda "Ek bilgi"ye, sonra "Yine de çalıştır"a bas.

> [!warn] Kurulum dosyasını yalnızca descall.com'dan indir. Başka sitelerden ya da mesajla gönderilen dosyaları çalıştırma.

## Diğer cihazlar

- iPhone ve iPad uygulamasını App Store'dan alabilirsin. Android uygulaması yakında; o zamana kadar telefonunun tarayıcısında descall.com/app adresini aç.
- macOS ve Linux için masaüstü uygulaması yok; o bilgisayarlarda Descall'ı tarayıcıdan kullan.`,
  },

  "notifications-not-arriving": {
    title: "Bildirimler gelmiyor",
    summary: "Cihaz izinlerini, Descall bildirim ayarlarını ve sohbet bazında sessize alma seçeneklerini kontrol et.",
    keywords: ["bildirim", "bildirim gelmiyor", "push", "sessiz", "uyarı"],
    body: `Mesaj ya da arama bildirimleri gelmiyorsa nedeni çoğu zaman bir izin ya da sessize alınmış bir sohbettir.

## Cihaz izinleri

1. Bildirim iznini kontrol et
   iPhone'da **Ayarlar › Bildirimler › Descall**, Android'de uygulama bilgisindeki bildirimler bölümünden izni aç. Tarayıcıda adres çubuğundaki kilit simgesinden bildirimlere izin ver.
2. Odak ve Rahatsız Etme modlarını kontrol et
   Telefonundaki ya da bilgisayarındaki odak modu bildirimleri susturuyor olabilir.

## Descall ayarları

- **Ayarlar › Bildirimler** bölümünde bahsetme bildirimlerinin açık olduğunu kontrol et.
- Tek bir sohbet sessiz kalıyorsa sohbetin menüsünden Bildirimler'i aç ve "Tüm mesajlar" ya da "Yalnızca @bahsetmeler"i seç. Sessize alma süresi varsa "Sesi aç"a bas.
- Bir sunucuyu sessize aldıysan o sunucunun kanallarından yalnızca senden bahsedildiğinde bildirim gelir.
- Windows uygulamasında görev çubuğundaki Descall simgesine sağ tıklayıp bildirimleri ertelediysen ertelemeyi kapat.

> "Mesaj önizlemesi" kapalıysa bildirim gelir ama mesaj metni görünmez; bu bir hata değildir.

## Hâlâ gelmiyorsa

Descall'dan çıkış yapıp yeniden giriş yap. Giriş yaptığında cihazın bildirimler için yeniden kaydedilir.`,
  },
};
