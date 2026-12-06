# Rust (Tauri) uygulaması: ikinci tarama raporu (22 Kasım 2026)

Sürüm: masaüstü 4.1.1

## Özet

- 10 ajan ikinci kez bütün masaüstü uygulamasını taradı ve ilk turda kaçan 65'ten fazla sorunu düzeltti.
- En önemlileri:
  - bas-konuş tuşu bazı durumlarda mikrofonu açık bırakıyordu (bütün platformlarda);
  - Windows açılışında başlayan uygulama, güncellemeden ya da "Yeniden başlat"tan sonra gizli geri geliyordu;
  - görev çubuğunda iki Descall düğmesi çıkıyordu;
  - tepsideyken gelen mesajlar okundu sayılıyordu;
  - açılırken ikinci kez tıklamak işe yaramıyordu;
  - gizli bilgiler (oturum anahtarları, imzalı adresler) log dosyasına ve hata raporlarına yazılıyordu.
- Ajanların aynı soruna getirdiği farklı çözümler tek çözümde birleştirildi:
  - güncelleme sonrası açılış,
  - açılırken ikinci tıklama,
  - pencereyi öne getirme.
- Birleştirmede ayrıca bir sorun bulundu ve düzeltildi: Snap düzenleri için eklenen kontrol, uygulama tepsideyken de her saniye çalışıyordu.
- Rust kodunun tamamı Windows için derlendi; hata ve uyarı yok. Platformdan bağımsız Rust testlerinin (372) hepsi geçiyor.
- Web testleri (767 dosya; önceden bekletmeye alınmış 7 dosya dışında hepsi), masaüstü testleri ve Tauri benzetim testleri geçiyor. Web derlemesi sorunsuz.
- Gerçek Windows'ta denenmedi. Aşağıdaki "Senin denemen gerekenler" bölümü bunun için.
- **6 Aralık 2026:** bütün kararlar "Electron gibi" uygulandı ve açık kalanlar kapatıldı. Ayrıntılar aşağıdaki "Senin kararların" ve "Açık kalanlar" bölümlerinde. Yeni denenecekler en sonda.

## Kritik

- **Bas-konuş, pencere değişince:** tuşa basılıyken Alt+Tab yapınca ya da oyuna tıklayınca mikrofon açık kalıyordu. Düzeltildi, bütün platformlarda.
- **Bas-konuş, bırakma sırası:** kombinasyonda önce Shift ya da Ctrl bırakılınca mikrofon açık kalıyordu. Düzeltildi, bütün platformlarda.

## Yüksek

- **Güncelleme sonrası gizli pencere:** Windows açılışında başlayan uygulamada "Şimdi yeniden başlat" ya da sessiz güncelleme pencereyi tepside gizli bırakıyordu. Düzeltildi; pencere bırakıldığı gibi geri geliyor.
- **"Yeniden başlat" sonrası gizli pencere:** Ayarlar'daki "Yeniden başlat" ve çökme sonrası "Yeniden dene" de pencereyi gizli açıyordu. Düzeltildi.
- **Açılırken ikinci tıklama:** uygulama açılırken kısayola ya da görev çubuğuna tekrar tıklamak yok sayılıyordu, pencere hiç gelmiyordu. Düzeltildi.
- **Geç görünen pencere:** soğuk açılışta pencere yaklaşık 3 saniye geç görünüyordu. Artık açılış ekranı çizilir çizilmez görünüyor.
- **Takılan güncelleme denetimi:** bağlantı yanıt vermezse denetim sonsuza kadar bekliyordu. Düzeltildi.
- **İkinci kopya kurulumu:** DescallSetup ile kurulan uygulama güncellenince ayrı bir klasöre ikinci kopya kuruluyordu. Düzeltildi.
- **İki görev çubuğu düğmesi:** otomatik başlatma, güncelleme, bildirim ya da bağlantıyla açılınca sabitlenmiş düğmenin yanında ikinci bir düğme çıkıyordu. Düzeltildi.
- **Tepsideyken okundu bilgisi:** açık kalan DM ya da grup sohbetine tepsideyken gelen mesajlar okundu sayılıyordu (Electron'da da). Düzeltildi.
- **Tepsiden Çık:** yazılmamış taslak kayboluyor, ses kanalında hayalet kalınıyor, kullanım süresi gönderilmiyordu. Düzeltildi.
- **"Açılıp kaybolan" pencereler:** uygulama boştayken ya da arka plandayken açılan mağaza kartları, güncelleme bildirimi ve arama sonu DesCoin görünmez kalıyordu; tıklama arkadaki alana gidiyordu. Düzeltildi.
- **Panodan büyük resim:** 4K ekran görüntüsü yapıştırmak bütün pencereleri donduruyordu. Düzeltildi.
- **Türkçe kullanıcı adı:** adında "İ" gibi harf olan Windows kullanıcılarında Electron'dan geçiş aracı otomatik başlatmayı bozuyor ya da çöküyordu. Düzeltildi.
- **Ctrl+Shift+K çakışması:** komut merkezi ile hızlı başlatıcı aynı kısayolu kullanıyor ve biri sessizce çalışmıyordu; özel kısayollar da yanlışlıkla "başka bir uygulama kullanıyor" diyordu. Artık hangi özelliğin tuttuğu yazıyor (7 dil). Varsayılanlar değişmedi.

## Orta

- **Güncelleme adresi:** `api.descall.com` güncelleme adresi 404 veriyordu. Sunucuya eklendi; sorun olursa GitHub'a düşüyor ve uzaktan durdurulabiliyor.
- **Çıkarken istenmeyen yeniden açılış:** bekleyen güncelleme varken "Çık" denince uygulama kurulup kendiliğinden yeniden açılıyordu. Düzeltildi.
- **Kurulamayan güncelleme:** kart sessizce kayboluyordu. Artık hata kartı çıkıyor (7 dil).
- **İndirme sayfası:** Electron sürümünün sayfasını açıyordu. Düzeltildi.
- **DescallSetup yedek sunucu:** bir indirme sunucusu hata verince diğerine geçmiyordu. Düzeltildi.
- **Tepsideki bellek:** tepsideyken uygulama tam bellek tutuyordu. Artık 30 saniye sonra azaltıyor; arama, çalma ya da paylaşım varken azaltmıyor.
- **Kapalı uygulamada bildirim tıklaması:** yalnızca pencere açılıyordu. Artık o sohbet açılıyor (bildirimde ad ya da mesaj metni taşınmadan).
- **Descall+ ile öne gelme:** bildirim, kısayol ya da tepsi menüsüyle gelen pencerede sayfa kendini hâlâ arka planda sanıyordu; tepsideyken yüklenen sayfa da öndeyim sanıyordu. Düzeltildi.
- **Tepsiden açılan pencere:** odak almıyordu, hemen yazılamıyordu. Düzeltildi.
- **Windows 11 Snap düzenleri:** büyüt düğmesinin üzerinde bekleyince açılan menü eklendi (Electron'da yoktu). Ana pencere, admin, uygulama kilidi ve kayıt istatistiklerinde.
- **Klavye:** Alt+Boşluk Windows pencere menüsünü açıyor; Alt+F4 doğru pencereyi kapatıyor.
- **Mini arama kartı:** farklı ölçekli monitörlerde yanlış yerde çıkıyordu. Düzeltildi.
- **Kamera adı:** yeni kurulumda ilk görüntülü aramadan önce Ayarlar'da kamera adı boş görünüyordu. Düzeltildi.
- **Ekran paylaşımı uyarıları:** Almanca, İspanyolca, Fransızca, Portekizce ve Rusçada İngilizce çıkıyordu. Düzeltildi.
- **Kalite değişince paylaşım bitmesi:** eski paylaşımın geç gelen durdurma isteği yenisini kapatabiliyordu. Düzeltildi.
- **Oturum geri yükleme:** kapanışta kaydedilen pencere düzeni yarışa girip kaybolabiliyordu. Düzeltildi.
- **Hızlı dosya bırakma:** büyük dosyalar sessizce kayboluyordu. Artık "Bazı dosyalar gönderilemedi" yazıyor.
- **Anlık klip:** çok büyük kayıt parçalarında taşma ve sınırsız bellek büyümesi vardı. Düzeltildi.
- **Descall+ büyük veri kaydı:** 100 MB'a kadar veri yazarken arayüz donuyordu. Düzeltildi.
- **HUD:** eylemler sırasız uygulanıyor, HUD kırpık kalıyordu. Düzeltildi.
- **Donma penceresi:** birkaç saniyede bir tekrar çıkıyor, tepsideyken de çıkıyor, rapor yağdırıyor ve arama durumunu sıfırlıyordu. Artık bir kez, 10 saniye sonra ve yalnızca pencere görünürken çıkıyor.
- **"Descall açılamadı" penceresi:** uygulama tepsideyken de çıkıyordu. Düzeltildi.
- **Simge durumunda açılış:** odağı çalıyordu. Düzeltildi.
- **Güvenli depo hatası:** Windows depoyu reddedince oturum kayboluyordu. Düzeltildi.
- **Electron'dan geçiş (açılınca):** ikinci aktarım ve geçiş sırasında çıkış yapınca geri alma sorunları düzeltildi.
- **Başka uygulamaların erişimi:** bilgisayarda başka bir portta çalışan yerel bir sunucu uygulamanın komutlarını çağırabiliyordu. Düzeltildi.
- **Tanınmayan pencereler:** tam yetki alıyordu. Artık hiçbir yetki almıyor.
- **Gizli bilgiler:** oturum anahtarları, imzalı adresler ve API anahtarları log dosyasına, çökme raporuna ve Sentry'ye yazılıyordu. Artık gizleniyor.
- **Resim yükleme:** bildirim kartı, arama kartı ve HUD her adresten resim yükleyebiliyordu (IP adresi sızabilirdi). Artık yalnızca izinli adresler.
- **Resim görüntüleyici:** fare mesajın üzerindeyken açılınca Escape ile kapanmıyordu. Düzeltildi, bütün platformlarda.
- **Snap kontrolü tepside (birleştirmede bulundu):** düğme yeri kontrolü tepsideyken de her saniye çalışıyordu. Artık tepsideyken duruyor.

## Az

- **Hayalet tepsi simgesi:** güncelleme kurulduktan sonra tepside kalıyordu ve son log satırları yazılmıyordu. Düzeltildi.
- **DescallSetup kaldırıcı:** `descall://` kaydını ve başlangıç ayarını bırakıyordu. Düzeltildi.
- **"Denetle" düğmesi:** indirme sürerken "güncel" diyordu. Düzeltildi.
- **Eski kurulum dosyaları:** geçici klasörde birikiyordu. Artık temizleniyor.
- **Görev çubuğu rozeti:** Windows Gezgini yeniden başlayınca kayboluyordu; küçük resim düğmelerinin ipuçları dil değişince güncellenmiyordu. Düzeltildi.
- **Yedek tepsi menüsü:** sıra Electron'daki gibi.
- **Büyüt simgesi:** uygulama kilidi ve kayıt istatistikleri çubuğunda hep aynı simge görünüyordu. Düzeltildi.
- **Açılır ve hesap pencereleri:** büyütülmüş olduklarını bilmiyordu. Düzeltildi.
- **Ekran dışı pencere:** ekran dışında açılan pencere görünür alana alınıyor.
- **Admin penceresi:** en küçük boyutu küçük ekranlardan (1366x768) büyüktü. Düzeltildi.
- **Mini arama kartı:** kapatılınca aynı aramada bir daha gelmiyordu. Düzeltildi.
- **İndirilen dosyalar:** "internetten indirildi" işareti almıyordu; bazı özel Windows adları da engellenmiyordu. Düzeltildi.
- **HUD avatarı:** avatar adresindeki tırnak işaretiyle görünüm bozulabiliyordu. Düzeltildi.
- **`descall://` bağlantısı:** bağlantıya gizli açılış ayarı eklenebiliyordu. Düzeltildi.
- **Telefon bağlantıları:** `tel:` bağlantıları artık dışarıda açılmıyor (web, e-posta açılıyor).
- **Ek pencereler:** açılır, Descall+ ve hesap pencerelerinde bağlantı ve indirme kuralları tek kural oldu.
- **Oturum deposu:** yarıda kalan yazmaya karşı korunuyor.
- **Arka plan uyarısı:** "Arka planda çalışıyor" uyarısı Electron'dan gelen kullanıcılara iki kez gösteriliyordu. Düzeltildi.
- **Test ve CI:** Windows denetimi uyarıları da hata sayıyor; PIN testleri 70 saniyeden 1,6 saniyeye indi; yeni testler CI'a eklendi.

## Senin denemen gerekenler (gerçek Windows)

1. **Bas-konuş:**
   1. Tuşa basılıyken Alt+Tab yap ya da oyuna tıkla. Mikrofon kapanmalı.
   2. Shift+M gibi bir kombinasyonda önce Shift'i bırak. Mikrofon kapanmalı.
2. **Güncelleme ve yeniden başlatma:**
   1. "Windows ile başlat" açıkken bilgisayarı yeniden başlat ve Descall'ı tepsiden aç.
   2. Bir güncelleme gelince "Şimdi yeniden başlat" de. Pencere açık geri gelmeli.
   3. Ayarlar > Masaüstü uygulaması > "Yeniden başlat" ile aynısını dene.
3. **Açılış:**
   1. Normal açılışta açılış ekranı hemen görünmeli.
   2. Windows açılışında pencere görünmemeli, yalnızca tepsi simgesi olmalı.
   3. Açılırken kısayola ikinci kez tıkla. Pencere gelmeli.
4. **Görev çubuğu:** otomatik başlatmadan, güncellemeden ve bildirim tıklamasından sonra yalnızca bir Descall düğmesi olmalı.
5. **Tepsi:**
   1. Tepsideyken birinden açık sohbetine DM iste. Okundu görünmemeli; pencereyi açınca okundu olmalı.
   2. 40 saniye bekle. Görev Yöneticisi'nde bellek düşmeli. Pencereyi açınca normal çalışmalı. Arama sırasında düşmemeli.
   3. Tepsiden aç. Pencere odak almalı, hemen yazabilmelisin.
   4. Mesaj kutusuna bir şey yaz, tepsiden "Çık" de, yeniden aç. Taslak durmalı. Ses kanalındaysan hemen çıkmış görünmelisin.
6. **Bildirim:** Descall kapalıyken Bildirim Merkezi'ndeki bir mesaj bildirimine tıkla. O sohbet açılmalı.
7. **Pencere (Windows 11):**
   1. Büyüt düğmesinin üzerinde bekle. İpucu görünmeli. Snap menüsü artık varsayılan kapalı (aşağıda 4. karar).
   2. Alt+Boşluk ile Windows menüsü açılmalı.
8. **Arama ve paylaşım:**
   1. Farklı ölçekli iki monitörde mini arama kartı doğru köşede çıkmalı.
   2. Yeni kurulumda Ayarlar > Ses ve Görüntü'de kamera adı görünmeli.
   3. Ekran paylaşımı sırasında kaliteyi değiştir. Paylaşım kesilmemeli.
9. **Descall+:**
   1. Ctrl+Shift+K: komut merkezi ve hızlı başlatıcı ikisi de açıksa uyarı görünmeli.
   2. Büyük bir dosyayı hızlı bırakmaya at. Gönderilemezse uyarı çıkmalı.
   3. Widget'ları sürükle.
10. **Arka plandan dönüş:** uygulamayı boşta bırak ya da küçült, sonra mağazayı ve profil menüsünü aç. Görünür olmalılar. (CI'daki yeni ekran taraması bunu Chrome'da da deniyor.)
11. **DescallSetup ile kurulu bilgisayar:** güncellemeden sonra `%LOCALAPPDATA%\Descall` altında ikinci bir kopya olmamalı.
12. **Sorun olursa log:** `%LOCALAPPDATA%\com.descall.app\logs\main.log` dosyasını gönder.

## Senin kararların (6 Aralık 2026: hepsi "Electron gibi")

Kararın: her açık soruda Rust uygulaması bugünkü Electron uygulaması gibi davransın.

- Electron, web, iOS ve Android'in davranışı değişmedi.
- Yalnızca Tauri uygulaması (`desktop/**`) değişti.
- Tek istisna: ortak web kodundaki iki düzen hatası. Bunlar her yerde düzeltildi (aşağıda "Açık kalanlar").

1. **Güncellemeler:**
   - **Kurulum sessiz mi?** Electron gibi: sessiz.
     - Electron `quitAndInstall(true, true)` ile sessiz kuruyor.
     - Tauri zaten sessiz kuruyordu (`tauri.conf.json` `installMode: "quiet"`). Değişiklik yok.
   - **Açılışta güncelleme?** Electron gibi: evet.
     - Electron açılışta en fazla 25 saniye güncelleme arıyor. Bulursa indirmeyi en fazla 10 dakika bekliyor ve kuruyor.
     - Tauri artık aynı iki süreyi kullanıyor (`descall_shell::deferral` `PRELAUNCH_CHECK_TIMEOUT_MS`, `PRELAUNCH_DOWNLOAD_TIMEOUT_MS`, `prelaunch_found`; `commands/updates.rs`). Commit 27e34dab.
   - **Beta kanalı?** Electron gibi: yok. Değişiklik yok.
   - **Uzaktan durdurma?** Electron gibi: yok. Sunucudaki durdurma anahtarı kaldırıldı (`frontend/backend/lib/desktopTauriUpdates.js`). Commit 27e34dab.
   - **DescallSetup ve standart kurulum:**
     - Standart kurulum (NSIS) varsayılan kalıyor.
     - DescallSetup silinmedi. Onunla kurulmuş bilgisayarlar güncellemelerini onun bilgi dosyasından alıyor, kaldırıcıları da o.
     - Bilgi dosyasının adresi artık çalışıyor (aşağıda "Güncelleme bilgileri").
   - **Pencere bir oyunun arkasındayken sessiz güncelleme:** Electron gibi.
     - Pencere odak almadan, küçültülmüş geri gelir; tepsideyse tepside kalır (`descall_shell::launch` `relaunch_mode`).
     - Değişiklik yok.
2. **Kısayollar:**
   - **Ctrl+Shift+K ortak varsayılanı:** Electron gibi: ikisinin de varsayılanı Ctrl+Shift+K. İkisi de açıksa iki panel de uyarıyor (Electron'da da). Değişiklik yok.
   - **Electron'daki özel kısayol mesajı:** Electron'a dokunulmadı.
3. **Bildirimler ve görev çubuğu:**
   - **Odak Yardımı:** Electron gibi: kartlar gösteriliyor. Electron'un kartları da kendi penceresi; Windows Odak Yardımı'na bakmıyor. Değişiklik yok.
   - **Görev çubuğu yanıp sönmesi (grup mesajı, cevapsız arama):** Electron gibi: hiçbir bildirimde yanıp sönmüyor.
     - Electron görev çubuğunu hiç yanıp söndürmüyordu.
     - Tauri'de `descall_shell::notif::flashes_taskbar` artık her türde `false`. Commit 27e34dab.
   - **Sağ tıklama listesi (jump list):** Electron gibi: eklendi.
     - Electron 4.2'deki liste: son DM'ler ve durum görevleri.
     - Çıkış yapılmışsa Windows'un kendi listesi görünüyor.
     - Listeden seçilen iş, uygulama kapalıyken de açıkken de bir kez çalışıyor.
     - Ayarlar > Kısayollar'daki liste bölümü artık masaüstü uygulamasında da görünüyor.
     - Dosyalar: `desktop/app/src-tauri/src/jump_list.rs`, `descall_shell::jump_list`, `desktop/app/shim/electron-api-shim.js`. Commit 0805736b.
   - **Okunmamış rozeti (Descall+ olmadan):** Electron gibi: herkes için açık. Rozet Electron'la aynı pikselleri çiziyor (`descall_shell::taskbar_badge`). Değişiklik yok.
   - **Sessize alınmış sohbetler rozette:** Electron gibi. Sayı iki uygulamada da sayfadan geliyor (`badgeCount`). Değişiklik yok.
   - **Cevapsız arama işareti:** Electron gibi: görev çubuğu yanıp sönmüyor (yukarıda).
4. **Pencere:**
   - **Snap düzenleri:** Electron gibi: varsayılan kapalı. Electron'da bu menü yok.
     - Kod duruyor; yalnızca `snap-layouts-enabled` dosyası varsa açılıyor (`desktop/app/src-tauri/src/snap.rs`, `descall_shell::snap`).
     - Büyüt düğmesinin ipucu yeniden görünüyor.
     - Commit 27e34dab.
   - **Yayın tam ekranı:** Electron gibi: yalnızca pencereyi dolduruyor. Değişiklik yok.
   - **Kalite değişince seçicinin yeniden açılması:** Electron gibi: kalıyor. Değişiklik yok.
5. **Görünüm ve performans:**
   - **"Açılıp kaybolan pencere" düzeltmesi:** başka platformlara açılmadı.
   - **Fare hareketi ve arka plan durumu:** Electron gibi. Değişiklik yok.
     - Fare hareketi yalnızca boşta durumunu kaldırıyor.
     - Tıklama ya da tuş arka plan durumunu da kaldırıyor (ortak kod, `src/lib/appVisibility.js`).
   - **Arka planda yavaşlatma:** Electron gibi: kapalı. Değişiklik yok.
   - **Tepside bellek azaltma (30 saniye):** kalıyor. Bu tek bilinçli istisna: Electron'da yok, sen kalmasını istedin.
     - Admin ve Kayıt İstatistikleri pencereleri de aynı düşük bellek hedefine geçiyor: küçültülünce, gizlenince ya da odak kaybedince, 30 saniye sonra. Odak alınca normale dönüyorlar (`descall_shell::memory_target::wanted_secondary`, `webview.rs` `update_secondary_memory`, `admin.rs`).
     - Admin pencereleri kapanınca gizlenmiyor, tamamen yok ediliyor (`commands/window.rs` `window_close`, Electron'daki gibi).
     - Boşta bekleyen yedek renderer süreci kapatıldı (`main.rs` `--disable-features=...,SpareRendererForSitePerProcess`).
     - Ana pencere tepsideyken düşük bellek hedefine zaten geçiyordu.
     - Kazanç ölçülmedi, tahmin:
       - yedek renderer: onlarca MB;
       - admin penceresi açıkken düşük hedef çalışma kümesini küçültür;
       - admin penceresi kapanınca renderer'ı tamamen gider.
     - Commit c2b88fe8.
   - **Kullanım istatistiği etiketi:** Electron gibi: "electron" kalıyor. Değişiklik yok.
6. **Donma penceresi:** Electron gibi: "Bekle / Yeniden yükle".
   - Düğmeler Electron'daki "yanıt vermiyor" penceresindekilerle aynı (`descall_shell::watchdog`, `desktop/app/src-tauri/src/webview.rs`).
   - Commit 27e34dab.
7. **Electron'dan geçiş, oturum reddedilirse (401/403):** Electron'da karşılığı yok, güvenli seçenek seçildi.
   - Geçiş "çıkış yapılmış" olarak tamamlanıyor; kişi yeniden giriş yapıyor.
   - Geri alma döngüsü yok.
   - Dosyalar: `desktop/app/src-tauri/src/migration.rs`, `desktop/crates/descall-migrate/src/app.rs`. Commit 27e34dab.
8. **Güvenlik:**
   - **Ölçüm betikleri (Google Analytics, Tag Manager, PostHog):** Electron gibi: kalıyor. Değişiklik yok.
   - **Geçiş aracının imzası ve "internetten indirildi" işareti:** olduğu gibi bırakıldı.
     - **Senin işin:** kod imzalama sertifikası almak.
     - Sertifika gelene kadar geçiş aracı imza denetimi olmadan yönetici olarak çalışıyor.
     - İmzasız kurulum dosyaları SmartScreen uyarısı gösteriyor.

## Açık kalanlar (6 Aralık 2026 durumu)

- **Uygulamanın kendi Rust testleri:** burada çalıştırılamadı (Windows yok).
  - Windows için derlendi ve test programı oluşturuldu (`cargo test -p descall-desktop --no-run --target x86_64-pc-windows-gnu`).
  - CI'daki Windows adımı çalıştırıyor.
- **Hatalı sürümü geri alma: yapıldı.** Electron'daki "açılış başarılı" (`boot-ok`) işaretinin karşılığı:
  1. Kendini yeniden başlatan bir kurulumdan önce uygulama kendi dosyalarını (`Descall.exe`, `descall-capture-host.exe`) `update-rollback` klasörüne kopyalıyor ve bir bekçi kopyası başlatıyor.
  2. Yeni sürüm ana sayfası açılınca `boot-ok` dosyasına sürümünü yazıyor.
  3. Kurulumdan sonra 75 saniye içinde bu işaret gelmezse:
     - eski dosyalar geri konuyor;
     - o sürüm bu bilgisayar için engelleniyor (kur / geri al döngüsü yok; daha yeni bir sürüm yine öneriliyor);
     - eski sürüm açılıyor.
  4. Eski sürüm de açılmazsa indirme sayfası açılıyor (Electron'un son adımı).
  - Uygulamadan çıkarken yapılan kurulumda geri alma yok (Electron'da da yok).
  - Dosyalar: `desktop/app/src-tauri/src/update_watch.rs`, `descall_shell::rollback`. Commit b6c7a245.
- **Güncelleme bilgileri: yapıldı.** Sunucu artık GitHub'daki `desktop-vX.Y.Z` sürümüyle tutarlı.
  - `latest.json` kendi `desktop-v<sürüm>` sürümünü göstermiyorsa reddediliyor.
  - `/api/desktop/setup/win-x64/manifest.json` ve `.minisig` artık 404 değil; GitHub'daki `desktop-latest` çiftini veriyor.
  - Electron adresleri değişmedi.
  - Dosyalar: `frontend/backend/lib/desktopSetupManifest.js`, `frontend/backend/routes/desktopSetupManifest.js`, `frontend/backend/lib/desktopTauriUpdates.js`. Commit 27e34dab.
- **Sayfanın kapanış işleri: yapıldı.** Windows kapanırken ya da oturum kapanırken sayfa artık düzgün kapatılıyor: ses kanalından hemen çıkılıyor, taslak kaydediliyor.
  - Sessiz kurulumdan önce de sayfanın kapanış işleri çalışıyor.
  - Dosyalar: `desktop/app/src-tauri/src/power.rs`, `descall_shell::power`. Commit b6c7a245.
- **Uyanma ve kilit açma: yapıldı.** Electron gibi:
  - uyandıktan ve kilit açıldıktan 5 saniye sonra güncelleme denetimi;
  - kilitlenince kurulum kararı (`power.rs`).
  - Commit b6c7a245.
- **Snap ile yapıştırılmış pencere: yapıldı.** Pencere artık normal boyutuyla saklanıyor ve yeniden açılınca normal boyutta açılıyor (Electron gibi; `descall_shell::snap::normal_bounds`, `boot.rs`). Commit 800db9c0.
- **Kurulum arayüzü:** olduğu gibi bırakıldı. Electron'un NSIS kurulumunda da aynı standart başlık çubuğu var.
- **Tek başına admin penceresi: yapıldı.**
  - Çekmeceler ve pencereler artık başlık çubuğunu örtmüyor.
  - Açık bir pencere varken başlık çubuğu da karartılıyor.
  - Değişiklik yalnızca `html.adm-window` için (`frontend/src/styles/admin-shell.css`).
  - Test: `node frontend/src/styles/adminWindowBar.selftest.mjs`. Commit 89d58bfb.
- **Tepki balonu: yapıldı.** Bu bir düzen hatası olduğu için bütün platformlarda düzeltildi.
  - Tepki seçici artık `body` üzerinde açılıyor; sohbet başlığının altında kalmıyor.
  - Üstte yer yoksa mesajın altında açılıyor.
  - Dosyalar: `frontend/src/lib/reactionPickerPlacement.js`, `MessageReactions.jsx`, `MessageList.jsx`.
  - Test: `node frontend/src/lib/reactionPickerPlacement.selftest.mjs`. Commit c2c07c1d.
- **Görev çubuğu rozetinin ekran okuyucu açıklaması:** zaten vardı; "okunmamış" metni rozetle birlikte veriliyor (`taskbar.rs`). Değişiklik yok.
- **Descall+ ana pencere komutları: yapıldı.**
  - Electron'da 5 komut yalnızca ana pencereden kabul ediliyor: `premium:entitlements`, `premium:verify`, `premium:settings:set`, `premium:call-state`, `premium:app-state`. Tauri'de de artık öyle.
  - Bir test bu listeyi Electron'un koduyla karşılaştırıyor (`premium/logic/rules.rs` `CORE_MAIN_ONLY`, `premium/mod.rs`).
  - Commit 7b3baff8.
- **Bildirim kapatma:** zaten pencere başına sınırlı. Yalnızca ana ve admin pencereleri kapatabiliyor, o da yalnızca kendi bildirimlerini. Değişiklik yok.
- **Tauri'nin kendi eklenti komutları: yapıldı.**
  - Her eklenti bir koruyucuyla sarıldı: deep link, kısayol, bildirim, pano, güncelleyici, dış bağlantı.
  - Her komut yetki listesine ve sayfanın adresine göre ikinci kez denetleniyor (`desktop/app/src-tauri/src/plugin_guard.rs`, `descall_shell::ipc_policy::plugin_allowed`).
  - Tauri'nin çekirdek eklentileri (pencere, olay) sarılamıyor; onları yalnızca yetki listesi koruyor.
  - Commit 43b07cdb.
- **Electron HUD avatarı:** bu kod yalnızca Electron'da; kural gereği dokunulmadı.
- **Descall+ köprüsünü doğrudan okuyan dosyalar: yapıldı.**
  - 15 dosya artık ortak `premiumBridge()` yardımcısını kullanıyor.
  - Yeni bir doğrudan okuma eklenirse test hata veriyor (`frontend/src/lib/desktopShell.selftest.mjs`).
  - Commit 3b18e803.
- **CI'da olmayan uzun testler: eklendi.**
  - Yeni CI işi "Desktop (Tauri) page e2e": boşta kalma, bildirim, Snap, Descall+ masaüstü ve ekran taraması.
  - Linux'ta Chrome ile çalışıyor, Windows gerekmiyor. Ekran taraması yaklaşık 6 dakika.
  - Ekran taramasındaki iki eski test hatası düzeltildi:
    - emoji seçici artık sekmeli bir seçici;
    - Davet Merkezi bir sonraki ayar satırını örtüyordu.

## Gerçek Windows'ta denenmesi gereken yeni şeyler

1. **Geri alma:** bilerek açılmayan bir test sürümüyle güncelle.
   - 75 saniye sonra eski sürüm açılmalı.
   - Aynı sürüm bir daha önerilmemeli.
2. **Jump list:** görev çubuğundaki Descall simgesine sağ tıkla.
   - Son DM'ler ve durum görevleri görünmeli.
   - Birine tıkla. Uygulama kapalıyken de çalışmalı.
3. **Uyanma:** bilgisayarı uyut, sonra uyandır. Bekleyen bir güncelleme varsa birkaç saniye içinde denetlenmeli.
4. **Kapanış:** ses kanalındayken Windows'tan çıkış yap. Kanaldan hemen çıkmış görünmelisin.
5. **Snap:**
   1. Pencereyi Win+Sol ile yapıştır, kapat, yeniden aç. Normal boyutunda açılmalı.
   2. Büyüt düğmesinin üzerinde bekle. İpucu görünmeli, Snap menüsü çıkmamalı.
6. **Donma:** donma penceresinde "Bekle" ve "Yeniden yükle" düğmeleri görünmeli.
7. **Bellek:**
   1. Admin panelini aç, küçült, 40 saniye bekle. Görev Yöneticisi'nde bellek düşmeli.
   2. Admin panelini kapat. Ona ait süreç gitmeli.
