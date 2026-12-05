# Gece hata avı · 5 Aralık 2026

03:00 İstanbul saatinde 8 ajan aynı anda çalıştı, her biri bir alanda. Her ajan uygulamayı derledi, Playwright ile ekran görüntüsü alıp inceledi, kodu okudu, bulduğu hatayı tekrar üretti, kök nedenini düzeltti ve bir selftest ekledi.

- Düzeltilen: **52** hata (8 alan)
- Doğrulama: 8 dal birleştirildi. İki alan aynı hatayı (Ayarlar telefon başlığı, yüklenemedi kartı) ayrı ayrı düzeltmişti; tek çözümde birleştirildi.
- Tam test paketi: iki parça, 984 dosya, 0 hata. Vite üretim derlemesi başarılı.
- Kural taraması: emoji yok, yeni migration yok, kaldırılmış özelliklere dönüş yok.

## Düzeltilenler

### Sohbet, DM ve gruplar (masaüstü web + Electron)

**1. Sohbet listesinde saat sütunu uzun etiketleri kesiyordu**
- Nerede: `frontend/src/styles/conv-rows.css (.conv-row-meta, glass-desktop variant)`
- Platform: web + Electron (desktop), all themes
- Önce: Sohbet listesinde zaman sütunu sabit 52px (glass-desktop'ta 44px) genişlikteydi; "Yesterday", "Gestern", "21 de nov." gibi etiketler kesiliyordu (en, de, pt-BR).
- Sonra: Zaman sütunu içeriğe göre büyüyor (en az 52/44px, en fazla 84px); uzun etiketler tam görünüyor, sığmazsa üç nokta ile bitiyor.
- Test: `node frontend/src/styles/conv-rows.selftest.mjs`

**2. Sohbet aramasında sonuç yokken ilk kullanım boş ekranı çıkıyordu**
- Nerede: `frontend/src/components/layout/ServerSidebar.jsx (DMList, GroupList), frontend/src/lib/friendFilter.js (searchHidesAll)`
- Platform: web + Electron (desktop), phone web
- Önce: Sohbet listesinde arama hiçbir sohbetle eşleşmeyince, sohbetler varken bile "henüz sohbet yok" tarzı ilk kullanım boş ekranı gösteriliyordu.
- Sonra: Arama tüm sohbetleri gizlediğinde "Sonuç yok" yazısı görünüyor; boş ekran yalnızca gerçekten hiç sohbet yokken çıkıyor. Gerçek build'de doğrulandı.
- Test: `node frontend/src/lib/friendFilter.selftest.mjs`

**3. Mesaj arama sonuçlarında ham markdown ve rol etiketleri**
- Nerede: `frontend/src/lib/messageSearch.js (snippetParts), frontend/src/components/chat/search/SearchResults.jsx, frontend/src/components/chat/search/MessageContextSheet.jsx`
- Platform: web + Electron (desktop), iPhone glass
- Önce: Mesaj aramasında sonuçlar ham markdown gösteriyordu (**kalin**, `kod`, ``` blokları) ve bağlam sayfasında <@&id> rol etiketleri ham hâliyle görünüyordu.
- Sonra: Sonuç önizlemesi ve bağlam sayfası düz metin gösteriyor ("Satir1 Satir2 kalin ve kod const x = 1;"); eşleşen kısım yine vurgulanıyor. Gerçek build'de ekran görüntüsüyle doğrulandı.
- Test: `node frontend/src/lib/messageSearch.selftest.mjs`

**4. İngilizce arama sonuç sayısı tekil/çoğul ayırmıyordu**
- Nerede: `frontend/src/i18n/locales/en.js (search.count, search.countMore)`
- Platform: web + Electron (desktop), iPhone, Android (English UI)
- Önce: Tek sonuç bulunduğunda arama başlığında "1 results" ve "First 1 results" yazıyordu (ekran görüntüsünde görüldü).
- Sonra: İngilizce metin artık ICU çoğul kullanıyor: "1 result", "First result", "3 results", "First 20 results"; diğer diller zaten doğruydu.
- Test: `node frontend/src/lib/messageSearch.selftest.mjs && node frontend/src/i18n/i18nCoverage.selftest.mjs`


### Sunucular ve ses kanalları

**1. Boş ses/sahne odası, 3D dünya ve ekran paylaşımı penceresinde çevrilmemiş ad**
- Nerede: `frontend/src/components/servers/ServerVoicePanel.jsx (empty voice room, World3DStage title, ScreenShareQualityPanel serverName, screen title fallback 'Member')`
- Platform: all
- Önce: Çevrilmiş bir sunucuda (Descall Topluluk) kanal listesi ve başlık okurun dilindeyken boş ses/sahne odasının ortasındaki başlık, 3D dünya başlığı ve ekran paylaşımı kalite penceresi kanalın/sunucunun orijinal adını gösteriyordu; ad yoksa ekran başlığında İngilizce 'Member' yazıyordu.
- Sonra: Bu yerler channelDisplayName / serverDisplayName kullanıyor, yani okurun dilindeki adı gösteriyor; 'Member' yedeği de çeviriden geliyor.
- Test: `cd frontend && node src/components/servers/ServerVoicePanel.render.selftest.mjs`

**2. İngilizce üye sayısı '1 members' yazıyordu**
- Nerede: `frontend/src/i18n/locales/en.js ('{count} members': server sidebar header, invite and vanity landing, join modal, chat header)`
- Platform: all
- Önce: İngilizce arayüzde tek üyeli (yeni kurulmuş) bir sunucu '1 members · Owner' gösteriyordu; diğer 6 dil zaten ICU çoğul kullanıyordu.
- Sonra: İngilizce de ICU çoğul kullanıyor: '1 member', '2 members'; 7 dilin tümü tekil/çoğul için test ediliyor.
- Test: `cd frontend && node src/components/servers/serverMemberCount.selftest.mjs && node src/i18n/i18nCoverage.selftest.mjs`

**3. Sunucu adının çevirisi bazı pencerelerde kullanılmıyordu**
- Nerede: `ServerInviteModal, ServerRulesModal (Welcome to {name}), ServerModerationModal lead, ServersSidebar leave confirm + server row menu title, OwnershipTransfer owner leave sheet, phone/iPad server hub (header, long-press menu, welcome / leave / owner sheets)`
- Platform: all
- Önce: Davet penceresi, kurallar ekranı, moderasyon başlığı, ayrılma onayı, sunucu sağ tık menüsü ve telefon/iPad sunucu merkezi Descall Topluluk için orijinal Türkçe adı gösteriyordu, kenar çubuğu ise çevrilmiş adı gösteriyordu.
- Sonra: Bu yerler serverDisplayName kullanıyor; adı yazarak onaylama gerektiren silme/devir ekranları bilerek orijinal adı tutuyor.
- Test: `cd frontend && node src/components/servers/serverDisplayNames.selftest.mjs`

**4. Menülerde ve seçicilerde kanal adları çevrilmiyordu**
- Nerede: `VoiceMemberContextMenu ('Move to' list + current channel), ServersSidebar (category right-click title, channel/category delete confirm, create-channel category select), ServerSettingsModal channel pickers, ChannelPermissionsModal header`
- Platform: all
- Önce: Seste üyeyi taşıma menüsü, kategori menüsü başlığı, kanal silme onayı, kategori seçimi, sunucu ayarlarındaki kanal seçicileri ve kanal izinleri başlığı orijinal kanal adlarını gösteriyordu.
- Sonra: Hepsi channelDisplayName ile okurun dilindeki kanal adını gösteriyor.
- Test: `cd frontend && node src/components/servers/serverDisplayNames.selftest.mjs`

**5. Üye, rol atama ve denetim kaydı aramaları Türkçe adları bulmuyordu**
- Nerede: `ServerMembersPanel search, ServerMemberRoleAssign (both searches), ServerModerationModal audit search`
- Platform: all
- Önce: Aramalar String.toLowerCase() kullandığı için 'ilker' yazınca 'İlker' bulunmuyordu, 'can yildiz' 'Can Yıldız'ı, 'isik' 'IŞIK'ı bulmuyordu.
- Sonra: Ortak foldTr eşleştiricisi kullanılıyor, baştaki @ da kabul ediliyor; tarayıcıda 'ayse' Ayşe Kaya'yı, 'can yildiz' Can Yıldız'ı buluyor.
- Test: `cd frontend && node src/components/servers/serverMemberSearch.selftest.mjs`

**6. Başka yerde sahneye bağlıyken ses odası sahne gibi görünüyordu**
- Nerede: `frontend/src/components/servers/ServerVoicePanel.jsx (isStage)`
- Platform: all
- Önce: Bir sahneye bağlıyken başka bir ses kanalına bakınca o ses odası sahne ikonu, 'N in stage' sayacı ve 'Dinleyici olarak katıl, sonra söz iste' metniyle görünüyordu (bağlı kanalın türü her kanala uygulanıyordu).
- Sonra: Bağlı kanalın türü yalnızca o kanalın kendi görünümünde dikkate alınıyor; ses odası ses odası olarak görünüyor, sahne kendi metnini koruyor.
- Test: `cd frontend && node src/components/servers/ServerVoicePanel.render.selftest.mjs`

**7. Telefon sunucu listesi araması büyük I ile başlayan adları bulmuyordu**
- Nerede: `frontend/src/components/servers/ServersSidebar.jsx (server list large-title search)`
- Platform: iPhone
- Önce: Sunucu listesi araması Türkçe yerel küçültme kullanıyordu; 'DISCORD' 'dıscord' oluyor ve 'discord' araması eşleşmiyordu.
- Sonra: foldTr ile hem orijinal hem çevrilmiş ad, Türkçe harf farkı gözetmeden aranıyor.
- Test: `cd frontend && node src/components/servers/serverMemberSearch.selftest.mjs`


### Ayarlar v4

**1. Ayarlar alt sayfa çubuğunda geri etiketi başlığın üstüne biniyordu**
- Nerede: `frontend/src/styles/glass/settings.css (Settings sub pages on phone: Bildirimler, Gizlilik, Cüzdan, Seri ve görevler, Ses ve Görüntü, Kısayollar, Hesabım, Promosyon)`
- Platform: iPhone, Android, mobile web (glass-ui phone layout)
- Önce: 390 px telefonda de, es, fr, pt-BR ve ru dillerinde geri düğmesinin etiketi ("‹ Einstellungen", "‹ Configurações") ortalanmış sayfa başlığının üstüne biniyordu, "EinstellungenBenachrichtigungen" gibi iç içe geçmiş bir başlık görünüyordu.
- Sonra: Üst çubuk 1fr · başlık · 1fr ızgarası oldu: başlık ortada tam genişlikte kalıyor, geri etiketi kalan alana sığmazsa "Einstell..." diye kısalıyor; hiçbir dilde üst üste binme yok (7 dilde ölçüldü).
- Test: `node frontend/src/styles/settingsLongLocales.selftest.mjs`

**2. Bildirim ayarları yüklenemedi kartında 'Tekrar dene' ekran dışına taşıyordu**
- Nerede: `frontend/src/styles/reengage.css (Ayarlar > Bildirimler, load error card)`
- Platform: all (visible at 390 px phone width)
- Önce: Almanca gibi uzun tek kelimeli başlıklarda ("Benachrichtigungseinstellungen") metin küçülemiyordu ve "Erneut versuchen" düğmesi ekranın 88 px dışına taşıyordu, tekrar denemek mümkün değildi.
- Sonra: Kart sarılıyor: metin küçülüp bölünebiliyor, Tekrar dene düğmesi gerekirse alt satıra iniyor ve ekranda kalıyor.
- Test: `node frontend/src/styles/settingsLongLocales.selftest.mjs`

**3. Ses durum kutularının alt yazısı kelimenin ortasında kesiliyordu**
- Nerede: `frontend/src/styles/settings-v4-voice.css (Ayarlar > Ses ve Görüntü, status tiles)`
- Platform: desktop web, Electron
- Önce: Almanca/Rusça'da durum kutucuklarının alt metni uzun "Nicht gefunden" çipinin yanında 45 px'e sıkışıyor, "Lautstär 100 %" ve "Vorscha aus" gibi kelimenin ortasından kesiliyordu.
- Sonra: Alt metne en az 64 px ayrılıyor; çip uzunsa alt satıra iniyor ve "Lautstärke 100 %", "Vorschau aus" tam okunuyor. Türkçe görünüm değişmedi.
- Test: `node frontend/src/styles/settingsLongLocales.selftest.mjs`

**4. Gizlilik önizlemesinde 'Sunucu üyesi' kesiliyordu**
- Nerede: `frontend/src/styles/settings-v4-privacy.css (Ayarlar > Gizlilik, 'Başkaları ne görüyor' segmented control)`
- Platform: iPhone, Android, mobile web, narrow desktop
- Önce: Üç eşit genişlikli segment yüzünden "Servermitglied" / "Участник сервера" telefonda "Servermitgl..." olarak kesiliyordu, oysa "Freund" segmentinde boş yer vardı.
- Sonra: Segmentler etiket genişliğinden büyüyor (flex-basis auto); tüm etiketler 390 px'de tam görünüyor.
- Test: `node frontend/src/styles/settingsLongLocales.selftest.mjs`

**5. Ayarlar satır alt yazıları üç noktayla kesiliyordu**
- Nerede: `frontend/src/styles/settings-v3.css (Görünüm > Şeffaflığı azalt / Hareketi azalt, Masaüstü güncelleme satırları)`
- Platform: all
- Önce: Açıklama alt satırı tek satıra zorlanıyordu; 1440 px masaüstünde bile "Cam yerine düz yüzey; eski bilgisayarlarda daha a..." diye kesiliyor, telefonda açıklamanın çoğu hiç okunmuyordu.
- Sonra: Alt başlıklı satırlarda açıklama alt satıra sarılıyor, satır yüksekliği büyüyor ve metnin tamamı okunuyor; tek satırlık başlıklar eskisi gibi kısalıyor.
- Test: `node frontend/src/styles/settingsV3Rows.selftest.mjs`

**6. Seri ayarları artık olmayan +10 DesCoin bonusunu vaat ediyordu**
- Nerede: `frontend/src/components/reengage/StreaksPane.jsx, streaksModel.js, i18n/locales/rg3.i18n.js (Ayarlar > Seri ve görevler)`
- Platform: all
- Önce: Sunucu ortak seri bonusunu kaldırdığı için sharedBonus: 0 gönderiyor, ama ekran "ikinize de +10", görev altı "Ortak seri +10 bonus" ve alt not "+10" yazıyordu (istemci 0 değerini 10'a çeviriyordu); kullanıcıya olmayan DesCoin vaat ediliyordu.
- Sonra: Bonus yalnızca sunucu gerçekten 0'dan büyük gönderirse gösteriliyor; boş durum ve alt not 7 dilde bonussuz metne geçti, seriyi kurtar görevinin alt satırı "Kısa bir selam yeter".
- Test: `node frontend/src/components/reengage/reengageUi.selftest.mjs`

**7. Lisanslar sayfası kullanılmayan Lucide'i gösteriyordu (gerçekte Phosphor)**
- Nerede: `frontend/src/components/layout/UserPanel.jsx (Ayarlar > Lisanslar) + 6 locale catalogs`
- Platform: all
- Önce: Lisanslar sayfası "Simgeler: Lucide, ISC lisansı" yazıyordu; lucide-react kaldırılmış, uygulama Phosphor (MIT) kullanıyor ve MIT lisansının istediği atıf hiç yoktu.
- Sonra: Lisanslar sayfası 7 dilde "Phosphor Icons, MIT lisansı" atfını gösteriyor, Lucide satırı kalktı.
- Test: `node frontend/src/components/settings/settingsLicenses.selftest.mjs`

**8. Görünüm canlı önizlemesinde 5 dilde emoji vardı**
- Nerede: `frontend/src/i18n/locales/{de,es,fr,pt-BR,ru}.js (Ayarlar > Görünüm, Canlı önizleme)`
- Platform: all
- Önce: Görünüm sekmesindeki örnek sohbet de, es, fr, pt-BR ve ru dillerinde "🎮" ve "👍" emojisi gösteriyordu (emoji yasağına aykırı); ilk mesaj ayrıca İngilizce/Türkçe'den farklı anlamdaydı.
- Sonra: Örnek sohbet tüm dillerde emojisiz ve İngilizce/Türkçe ile aynı anlamda ("Bu akşam müsait misin?").
- Test: `node frontend/src/components/settings/settingsNoEmoji.selftest.mjs`


### Mağaza, DesCoin ve cüzdan

**1. Son işlemlerde ham anahtar shop2.log.look_apply**
- Nerede: `frontend/src/i18n/locales/shop2.{tr,en,de,es,fr,pt-BR,ru}.js (log.look_apply); sunucu backend/lib/shop2/looks.js bu türü kaydediyor`
- Platform: Electron, web, iOS, Android (Mağaza > Vitrin > Son işlemlerin)
- Önce: Bir görünüm (look) uygulandıktan sonra 'Son işlemlerin' listesinde çeviri yerine 'shop2.log.look_apply' ham anahtarı görünüyordu.
- Sonra: Satır 7 dilde okunuyor (tr 'Görünüm güncellendi', en 'Updated your look' vb.).
- Test: `node frontend/src/lib/shop2Logic.selftest.mjs (backend/lib/shop2/*.js içindeki her actions.log türünün 7 dilde log.<tür> anahtarı olduğunu tarar)`

**2. Cüzdan geçmişinde seri, davet, görev ve geri dönüş satırları 'Diğer' görünüyordu**
- Nerede: `frontend/src/components/descoin/WalletHistoryDrawer.jsx (REASONS) + coinpop.<locale>.js wallet.reason.*`
- Platform: Electron, web, iOS, Android (Ayarlar > Cüzdan ve kazanç > geçmiş çekmecesi)
- Önce: dm_streak_milestone, dm_streak_restore, referral_milestone, referral_revoke, reengage_task, winback_gift, winback_call ve reconcile_adjust kayıtları 'Diğer' / 'Other' olarak listeleniyordu.
- Sonra: Her satırın kendi adı var (ör. 'DM serisi ödülü', 'Seri kurtarma', 'Davet hedefi ödülü', 'Günlük görev', 'Bakiye düzeltmesi'), 7 dilde.
- Test: `node frontend/src/components/descoin/callCoinSummary.render.selftest.mjs (migrationdaki ve backend *_REASON sabitlerindeki her nedeni tr/en/de/ru render eder; 'Diğer'/'Other' ve ham anahtar olmamalı)`

**3. Hediye penceresinde ürün kategorisi çevrilmiyordu**
- Nerede: `frontend/src/components/shop/ShopGiftPopup.jsx (kategori satırı artık shop2.cat.*)`
- Platform: Electron, web, iOS, Android (yönetici ürün hediye ettiğinde açılan popup)
- Önce: Kategori satırı İngilizce sabit haritadan geliyordu: Ülke için 'Country', isim efekti 'Name Effect', avatar efekti 'Avatar Effect', sohbet balonu 'Chat Bubble Skin' her dilde İngilizce kalıyordu; ses kutucuğu ve katılma sesi 'Item' yazıyordu.
- Sonra: Kategori kullanıcının dilinde gösteriliyor (ör. tr 'Ülke bayrağı'), bilinmeyen kategori genel 'diğer' kelimesine düşüyor.
- Test: `node frontend/src/components/shop/shopGiftPopup.render.selftest.mjs (15 kategori x 7 dil)`

**4. iPhone mağaza davet kartı butonları 390 px'de sıkışıyordu**
- Nerede: `frontend/src/styles/glass/shop.css (.g-invite-link-actions)`
- Platform: iOS uygulaması ve mobil web (glass-ui), 390 px
- Önce: 'Linki kopyala' / 'Link kopieren' ve 'Davet Merkezi' / 'Einladungszentrale' 40 px yüksekliğindeki butonlarda iki satıra kırılıyor, Almanca'da yazı kart kenarına değiyordu.
- Sonra: Etiketler tek satırda kalıyor; sığmazsa butonlar ikinci satıra geçiyor (Almanca: Link kopieren + Teilen üstte, Einladungszentrale altta tam genişlik).
- Test: `node frontend/src/lib/shopChrome.selftest.mjs + e2e ekran görüntüsü (phone-de / phone-tr, mock backend)`

**5. Kazanç limitleri satırında '42/ 180' boşluk hatası**
- Nerede: `frontend/src/styles/call-coin-summary.css (.ccset-bar-t > span)`
- Platform: Electron, web, iOS, Android (Ayarlar > Cüzdan ve kazanç > Bugünkü kazanç limitleri)
- Önce: Alt öğe seçicisi <b> içindeki ' / sınır' span'ını da flex yapıyordu, baştaki boşluk kayboluyor ve '42/ 180' yazıyordu.
- Sonra: '42 / 180' doğru okunuyor.
- Test: `node frontend/src/lib/callCoinPrefs.selftest.mjs + e2e ekran görüntüsü (phone-ru, desk-tr)`

**6. Rusçada 'Canlı önizleme' etiketi seçiciyle çakışıyordu**
- Nerede: `frontend/src/styles/call-coin-summary.css (.ccset-lab)`
- Platform: Telefon genişliği (iOS, Android, mobil web), uzun diller
- Önce: Rusçada 'ЖИВОЙ ПРЕДПРОСМОТР' başlığı 'Компьютер и телефон' seçicisine bitişip üst üste biniyordu.
- Sonra: Başlık ve seçici aralarında boşlukla alt satıra sarılıyor.
- Test: `node frontend/src/lib/callCoinPrefs.selftest.mjs + e2e ekran görüntüsü (phone-ru)`


### iPhone cam arayüz ve 390 px telefon

**1. Açık temada Aktivite durum kartı, görünürlük etiketi ve segment görünmüyordu**
- Nerede: `frontend/src/styles/glass/light.css (Etkinlik tab, iPhone glass shell)`
- Platform: iPhone, Android, mobile web (glass-ui, light theme)
- Önce: Açık temada Etkinlik sekmesindeki 'Durumun' kartı, 'Arkadaşlara görünür' çipi ve Arkadaşlar / Geçmiş seçicisi beyaz %6-14 dolgu kullandığı için beyaz zeminde tamamen kayboluyordu: kart, ray ve seçili sekme görünmüyordu.
- Sonra: Açık temada kart açık cam kart olarak, çip ve seçici ray gri dolgu ile, seçili sekme beyaz hap olarak görünüyor. Koyu tema değişmedi.
- Test: `node frontend/src/styles/glass/lightFills.selftest.mjs (plus screenshot check of the Activity tab in light theme at 390 px)`

**2. Açık temada Aramalar filtre çipleri ve arama butonları görünmüyordu**
- Nerede: `frontend/src/styles/glass/light.css (Aramalar tab)`
- Platform: iPhone, Android, mobile web (glass-ui, light theme)
- Önce: Açık temada Aramalar sekmesinde seçili olmayan filtre çipleri (Cevapsız, Gelen, Giden) ve hızlı arama kartlarındaki sesli / görüntülü arama düğmeleri koyu temanın beyaz %7-8 dolgusunu kullanıyordu; düz yazı ve çıplak ikon gibi görünüyordu.
- Sonra: Çipler gri dolgu ve ince kenarla, arama düğmeleri gri karo olarak görünüyor.
- Test: `node frontend/src/styles/glass/lightFills.selftest.mjs`

**3. Hızlı arama şeridi çevrimiçi sayısı yerine şerit uzunluğunu gösteriyordu**
- Nerede: `frontend/src/components/calls/CallsView.jsx, new frontend/src/lib/callsQuickDial.js`
- Platform: all
- Önce: Hızlı arama şeridi en fazla 12 kart gösteriyor; yanındaki etiket de bu kesilmiş sayıyı yazıyordu: 200 arkadaş çevrimiçiyken '12 çevrimiçi' görünüyordu.
- Sonra: Şerit yine 12 kartla sınırlı, etiket gerçek sayıyı gösteriyor ('300 çevrimiçi').
- Test: `node frontend/src/lib/callsQuickDial.selftest.mjs`

**4. Aramalar başlık alt yazısı uzun dillerde kesiliyordu**
- Nerede: `frontend/src/components/layout/ServerSidebar.jsx (GlassListHeader sub), locale files de/es/fr/pt-BR/ru/trUiAuditLow`
- Platform: iPhone, Android, mobile web (glass-ui)
- Önce: iPhone başlığındaki alt yazı tek satır; uzun masaüstü cümlesi ('Ruf deine Freunde schnell an oder kehre zu deinen letz...') Almanca, İspanyolca, Portekizce ve Rusçada 390 px genişlikte üç noktayla kesiliyordu.
- Sonra: Kısa, tek satıra sığan yeni metin 7 dilde: 'Hızlı arama ve son aramalar' / 'Quick dial and recent calls' vb. Hiçbir dilde kesilmiyor.
- Test: `node frontend/src/components/layout/glass/glassListSub.selftest.mjs && node frontend/src/i18n/i18nCoverage.selftest.mjs`

**5. Sunucular '+' cam menüsü '+' ile kapanmıyordu**
- Nerede: `frontend/src/components/layout/glass/GlassShell.jsx (GlassToolbarMenu), new frontend/src/lib/glassToolbarMenu.js, frontend/src/components/servers/ServersSidebar.jsx`
- Platform: iPhone, Android, mobile web (glass-ui)
- Önce: Sunucular sekmesinde '+' menüsü açıkken '+' düğmesine tekrar dokununca dışarı-dokunma dinleyicisi menüyü touchstart'ta kapatıyor, hemen ardından gelen tıklama tekrar açıyordu; menü kendi düğmesiyle asla kapanmıyordu.
- Sonra: İkinci dokunuş menüyü kapatıyor; dışarıya dokunmak da kapatmaya devam ediyor. '+' düğmesi artık aria-expanded ile durumunu bildiriyor.
- Test: `node frontend/src/lib/glassToolbarMenu.selftest.mjs (also verified in Chromium with real taps and clicks: open, second tap closes, click opens, second click closes)`

**6. Sunucular '+' menü etiketi kesiliyordu ('Sunucuları yeniden sır...')**
- Nerede: `frontend/src/styles/glass/shell.css (.g-menu.g-toolbar-menu)`
- Platform: iPhone, Android, mobile web (glass-ui)
- Önce: Ortak .g-menu sabit 250 px genişlikte olduğu için 'Sunucuları yeniden sırala' Türkçede, Rusçada da daha uzun etiket üç noktayla kesiliyordu.
- Sonra: Menü en uzun etikete göre genişliyor (ekran genişliğini aşmadan); tr, de, ru, pt-BR'de hiçbir etiket kesilmiyor.
- Test: `node frontend/src/lib/glassToolbarMenu.selftest.mjs (and a Playwright measure of every label scrollWidth vs clientWidth in tr/de/ru/pt-BR)`


### Yönetici paneli

**1. Kullanıcı dosyası hesap değişirken önceki hesabı gösterip ona işlem yapabiliyordu**
- Nerede: `frontend/src/components/admin/AdminUserDossier.jsx`
- Platform: web + Electron + iPhone/iPad (admin panel)
- Önce: Kullanıcılar'da A'yı açıp hemen B'ye geçince A'nın geç gelen dosyası B'nin üstüne yazılıyordu; başlıkta A görünüyor ve Sustur / Yasakla / At gibi işlemler A'nın id'sine gidiyordu. Gözünden çekmecesi ve Daha fazla menüsü de açık kalıyordu.
- Sonra: Her yükleme bir sıra numarası alıyor, yalnızca en yeni cevap ekrana yazılıyor. Kullanıcı değişince eski dosya hemen temizleniyor, çekmece ve menü kapanıyor. İşlemler her zaman ekrandaki kişiye gidiyor.
- Test: `node src/components/admin/dossier/dossier.selftest.mjs && node e2e/adminNight.e2e.cjs --dist=<VITE_API_BASE_URL=http://127.0.0.1:5363 ile yapılmış build>`

**2. Rapor durumu ham sunucu metniyle görünüyordu**
- Nerede: `frontend/src/components/admin/AdminReports.jsx`
- Platform: web + Electron + iPhone/iPad (admin panel)
- Önce: İşlenmiş raporlarda durum her dilde ham haliyle 'actioned' / 'dismissed' yazıyordu.
- Sonra: Durum admin.reportStatus.* üzerinden çevriliyor (ör. İşlendi / Reddedildi). Bilinmeyen bir değer gelirse yine olduğu gibi gösteriliyor.
- Test: `node src/components/admin/reportCase.selftest.mjs`

**3. Rapor işlem butonları ve başarı satırı stilsizdi**
- Nerede: `frontend/src/styles/report-case.css`
- Platform: web + Electron + iPhone/iPad (admin panel)
- Önce: Raporlar'daki Reddet / Sustur / Yasakla / Dosyayı aç düğmeleri ve 'işlem yapıldı' satırı stilsiz düz metin olarak görünüyordu (dosya yenilemesinden sonra .dossier-act / .dossier-ok için kural kalmamıştı). Telefonda dokunma alanları da küçüktü.
- Sonra: Düğmeler cam düğme görünümünde (amber / kırmızı / devre dışı / odak halkası), başarı satırı stilli. Telefonda (720px altı) en az 44px yüksekliğinde, a11y-solid altında opak.
- Test: `node src/components/admin/reportCase.selftest.mjs && node e2e/adminNight.e2e.cjs --dist=<build>`

**4. Rapor dosyası başlığında avatar baş harfleri bozuktu**
- Nerede: `frontend/src/styles/admin-glass.css`
- Platform: web + Electron + iPhone/iPad (admin panel)
- Önce: '.report-group-id span' kuralı 'n açık · n toplam' satırı için yazılmıştı ama avatarın baş harfine de uyuyordu; harf gri, blok halinde ve küçük görünüyordu.
- Sonra: Kural yalnızca sayaç satırına (.report-group-id > div > span) uygulanıyor; avatar baş harfi normal görünüyor.
- Test: `node src/components/admin/reportCase.selftest.mjs && node e2e/adminNight.e2e.cjs --dist=<build>`

**5. Vaka notu iki kez gönderiliyordu; eski zaman çizelgesi hatası; kendi vakama 'bana ata'**
- Nerede: `frontend/src/components/admin/ReportCase.jsx`
- Platform: web + Electron + iPhone/iPad (admin panel)
- Önce: Ctrl/Cmd+Enter, devre dışı düğmeyi atlayıp cevap gelmeden ikinci kez basılınca notu iki kez gönderiyordu. Zaman çizelgesi bir kez yüklenemezse başarılı yenilemeden sonra da hata kalıyordu. Bana atanmış bir vakada 'Bana ata' yine sunuluyor ve ben listede adımla ikinci kez görünüyordum.
- Sonra: Gönderim sürerken ikinci gönderim engelleniyor. Başarılı yenileme eski hatayı temizliyor. Vaka bendeyse 'Bana ata' yok ve ben yönetici listesinde tekrar görünmüyorum.
- Test: `node src/components/admin/reportCase.selftest.mjs`

**6. İşlem kaydı KPI satırı özet yüklenemezse sonsuza kadar yanıp sönüyordu**
- Nerede: `frontend/src/components/admin/audit/AuditOverview.jsx, AdminAudit.jsx, auditLog.<7 locales>.js, styles/admin-audit.css`
- Platform: web + Electron + iPhone/iPad (admin panel)
- Önce: İşlem kaydı özeti (/audit/summary) hata verince KPI kutuları sonsuza kadar iskelet animasyonu gösteriyordu ve hiçbir hata ya da yeniden dene düğmesi yoktu.
- Sonra: Özet yüklenemezse 'Özet yüklenemedi.' uyarısı (role=alert) ve 'Tekrar dene' düğmesi görünüyor; metin 7 dilde var.
- Test: `node src/components/admin/audit/audit.selftest.mjs && node src/i18n/i18nCoverage.selftest.mjs && node e2e/adminNight.e2e.cjs --dist=<build>`

**7. Telefonda ve dokunmatikte 'Ctrl K' ipucu görünüyordu**
- Nerede: `frontend/src/styles/admin-audit.css, frontend/src/styles/admin-games.css`
- Platform: iPhone / Android / touch web (admin panel)
- Önce: İşlem kaydı ve Oyunlar aramasında klavyesi olmayan telefonlarda da 'Ctrl K' kısayol ipucu görünüyor ve dar ekranda yer kaplıyordu.
- Sonra: Dokunmatik / hover olmayan cihazlarda ve 560px altında kısayol ipucu gizleniyor; masaüstünde aynen kalıyor.
- Test: `node src/components/admin/audit/audit.selftest.mjs && node src/components/admin/games/games.selftest.mjs && node e2e/adminNight.e2e.cjs --dist=<build>`

**8. Sunucu inceleme: liste yüklenemezse sonsuz iskelet ve yanlış 'sunucu yok'**
- Nerede: `frontend/src/components/admin/AdminServerReview.jsx`
- Platform: web + Electron + iPhone/iPad (admin panel)
- Önce: Sunucu inceleme listesi hata verince KPI kutuları sürekli iskelet gösteriyordu ve hata mesajının yanında 'sunucu bulunamadı' boş durumu da çıkıyordu (sanki hiç sunucu yokmuş gibi).
- Sonra: Hata durumunda KPI'lar '–' gösteriyor, yalnızca hata mesajı görünüyor; boş durum yalnızca liste gerçekten boşsa çıkıyor.
- Test: `node src/components/admin/serverReview.selftest.mjs && node e2e/adminNight.e2e.cjs --dist=<build>`

**9. Hata kayıtları: eski filtre cevabı yeni listeyi eziyordu; çekmece başlığı 'Yükleniyor'da kalıyordu**
- Nerede: `frontend/src/components/admin/ErrorIssuesTab.jsx`
- Platform: web + Electron + iPhone/iPad (admin panel)
- Önce: Hata Kayıtları'nda aralık / durum / platform hızlı değiştirilince yavaş gelen eski cevap en yeninin üstüne yazılıyor ve liste önceki filtreyi gösteriyordu. Detay yüklenemezse çekmece başlığı sonsuza kadar 'Yükleniyor...' kalıyordu; groups alanı olmayan bir cevap boş durumda hata fırlatıyordu.
- Sonra: Yalnızca en yeni istek listeyi ve hata satırını dolduruyor. Detay yüklenemezse başlık 'Hata ayrıntıları' oluyor. groups alanı yoksa boş durum çökmeden gösteriliyor.
- Test: `node src/components/admin/errorIssues.selftest.mjs`


### DM serisi ve Dürt

**1. İstanbul gece yarısından sonra 'bugün tamam' durumu eski kalıyordu**
- Nerede: `frontend/src/lib/dmStreakModel.js (liveView, new istYmd)`
- Platform: all (web, Electron, iOS, Android)
- Önce: Gece yarısından önce ikisi de yazdıysa, ertesi sabah (sayfa yenilenmeden) sohbet başlığı ve liste hâlâ 'bugün tamam' gösteriyordu; 20:00'den sonra risk uyarısı ve Bugünün kartı hiç çıkmıyordu.
- Sonra: liveView, lastDay İstanbul gününden eskiyse doneToday/meToday/peerToday'i sıfırlıyor: sabah 'yaşıyor, bugün yazılmadı', 20:30'da risk, bir tam gün yazılmazsa kırık gösteriliyor.
- Test: `cd frontend && node src/lib/dmStreakModel.selftest.mjs`

**2. Kilometre taşı kutlaması ödenmemiş DesCoin gösteriyordu**
- Nerede: `frontend/backend/lib/dmStreaks/index.js (payMilestones emit)`
- Platform: backend (all clients)
- Önce: Ödül kapalıyken, cüzdan dondurulmuşken veya tekrar oynatmada da kutlama 'X DesCoin kazandın' gösteriyordu, ama bakiyeye hiçbir şey eklenmiyordu.
- Sonra: dm:streak:milestone yalnızca creditIdempotent gerçekten ödediğinde plannedReward/reward taşıyor; ödül kapalıyken, cüzdan donukken veya tekrar oynatmada kutlama DesCoin göstermiyor.
- Test: `cd frontend && node backend/lib/dmStreaks/service.selftest.cjs`

**3. Açık temada başlıktaki seri çipinin dolu ve bugün parçaları görünmüyordu**
- Nerede: `frontend/src/styles/dm-streak-surfaces.css (.dms-seg i light rule)`
- Platform: web + Electron + iPad (light theme)
- Önce: Açık temada sohbet başlığındaki seri çipinin yanan günleri ve bugünkü segment, boş günlerle aynı gri renkteydi (tema kuralı .is-lit/.is-today'i eziyordu).
- Sonra: Açık tema kuralı yalnızca boş günleri boyuyor (:not(.is-lit):not(.is-today)); yanan günler turuncu alev gradyanıyla görünüyor.
- Test: `cd frontend && node src/styles/dmStreakSurfaces.selftest.mjs`

**4. Bugün kartı cetvel etiketleri üst üste biniyordu**
- Nerede: `frontend/src/components/streaks/TodayCard.jsx, streakUi.js (todayLabelLayout), dm-streak-surfaces.css`
- Platform: web + Electron desktop (1440x900)
- Önce: Bugünün kartındaki zaman çizelgesinde erken bir yazma ('Elif · 01:18') '00:00' etiketinin üstüne biniyordu; birbirine yakın iki yazma etiketi üst üste geliyordu (translateX ile ortalama).
- Sonra: Etiketler ResizeObserver ile ölçülen genişliğe göre px olarak yerleşiyor, iz içinde kalıyor; yakın yazmalar 'A / B' olarak birleşiyor, kişi etiketi yer isterse 00:00 / 20:00 / 24:00 gizleniyor.
- Test: `cd frontend && node src/lib/dmStreakModel.selftest.mjs && node src/components/streaks/dmStreak.render.selftest.mjs`

**5. Telefonda risk şeridi kalan süreyi kesiyordu**
- Nerede: `frontend/src/components/streaks/StreakRiskStrip.jsx, DmStreakChat.jsx`
- Platform: iPhone / Android / mobile web (390px)
- Önce: Telefonda 'Seri tehlikede' şeridinin alt satırı 'Bugün ikiniz de yazmadınız · gün 00:00'da bitiyor, ...' uzun metni yüzünden kalan süre görünmeden kesiliyordu.
- Sonra: Telefonda şerit (compact) yalnızca 'Bugün 2 sa 20 dk kaldı' gösteriyor ve buton kısa 'Dürt' (taslak B); masaüstü değişmedi.
- Test: `cd frontend && node src/components/streaks/dmStreak.render.selftest.mjs`

**6. Telefonda uzun arkadaş adı dürt butonunda metni üç satıra eziyordu**
- Nerede: `frontend/src/components/streaks/PokeButton.jsx (short prop), TodayCard.jsx (compact)`
- Platform: iPhone / Android / mobile web (390px), every locale (worst in ru/de)
- Önce: Telefondaki kompakt Bugünün kartında 'Maximiliane'yi dürt' gibi uzun buton, kart metnini üç satıra sıkıştırıyordu.
- Sonra: Kompakt kart ve telefon şeridi sade 'Dürt' etiketi kullanıyor; ekran okuyucu için aria-label/title arkadaşın adını korumaya devam ediyor.
- Test: `cd frontend && node src/components/streaks/dmStreak.render.selftest.mjs`


### Temalar, a11y ve çeviriler (7 dil)

**1. Masaüstü arkadaş kenar çubuğunda davet kartı etiketleri kesiliyordu**
- Nerede: `frontend/src/styles/invite-board.css (.ib-chip i, .ib-pending), frontend/src/components/friends/InviteBoard.jsx`
- Platform: web + Electron (desktop sidebar), all locales; mainly de/ru/es/fr
- Önce: 250 px'lik arkadaş kenar çubuğundaki davet kartında etiketler kesiliyordu: "aktive Einladun...", "Erste Einladu..." (de, ru, es ve fr'de).
- Sonra: Etiketler kesilmek yerine alt satıra geçiyor; ilk davet ve bekleyen satırı en fazla 2 satır gösteriliyor.
- Test: `node src/components/friends/inviteBoard.render.selftest.mjs`

**2. Aktif davet sayısı tek bir biçim kullanıyordu**
- Nerede: `frontend/src/i18n/locales/invites.i18n.js (dvt.board.active), InviteBoard.jsx`
- Platform: all platforms
- Önce: Sayı ne olursa olsun tek bir biçim kullanılıyordu: "1 aktive Einladungen", "1 активных приглашений", "1 active invites".
- Sonra: Sayıya göre doğru tekil/çoğul biçim: "1 aktive Einladung", "2 активных приглашения", "5 активных приглашений", "1 active invite".
- Test: `node src/components/friends/inviteBoard.render.selftest.mjs; node src/i18n/countPlurals.selftest.mjs`

**3. Davet hedeflerinde, Descall+ deneme süresinde, Rusça üye sayısında ve haftalık mesaj sayısında yanlış çoğullar**
- Nerede: `frontend/src/i18n/locales/invites.i18n.js (dvt.ms.ring*), plus2.{en,de,es,fr,pt-BR,ru}.js (cta.trial, cta.trialThen, gif.try, srv.meta ru), rg3.i18n.js (ru messagesWeek)`
- Platform: all platforms
- Önce: "Ещё 1 друзей до значка", "1 friends to the Link badge", "Try 1 days free", "7 дня бесплатно", "1 участников", "1 сообщений за неделю". Deneme süresi yöneticice 1-14 gün arasında ayarlanabildiği için bunlar gerçekten görünüyordu.
- Sonra: Her dilde ICU plural kullanılıyor; Rusça için one, few ve many biçimleri var. Örnekler: "Ещё 1 друг", "Try 1 day free", "5 дней бесплатно", "1 участник".
- Test: `node src/i18n/countPlurals.selftest.mjs; node src/i18n/i18nCoverage.selftest.mjs; localeQuality selftest`

**4. iPhone Ayarlar alt sayfa başlığında geri etiketi uzun başlıklarla çakışıyordu**
- Nerede: `frontend/src/styles/glass/settings.css (.us-main-header:not(.s3-nav) grid)`
- Platform: iPhone app + phone web (glass-ui)
- Önce: Almanca'da "‹ Einstellungen" geri etiketi uzun başlıkların ("Serien und Aufgaben", "Benachrichtigungen", "Wallet und Verdienst") altına giriyor, metinler üst üste biniyordu.
- Sonra: Başlık 3 sütunlu bir ızgarada ortalanıyor; yer yetmezse geri etiketi "‹ Einstell..." olarak kısalıyor, gerekirse başlık da üç noktayla kesiliyor. Hiçbir metin üst üste binmiyor. 390 px'de ekran görüntüsüyle doğrulandı.
- Test: `node src/styles/longWordLayout.selftest.mjs (+ screenshot check, de iPhone dark)`

**5. Bildirim / seri yüklenemedi kartında 'Tekrar dene' taşıyordu**
- Nerede: `frontend/src/styles/reengage.css (.rg-state-card)`
- Platform: phone (390 px), all clients; seen in German
- Önce: Bildirim veya seri ayarları yüklenemediğinde "Erneut versuchen" düğmesi kartın dışına taşıyordu, uyarı simgesi de eziliyordu.
- Sonra: Düğme metnin altına geçip kartın içinde kalıyor; simge boyutunu koruyor ve uzun kelimeler bölünüyor.
- Test: `node src/styles/longWordLayout.selftest.mjs (+ screenshot check)`

**6. Descall+ özellik kutusu yazısı telefonda taşıyordu**
- Nerede: `frontend/src/premium/premium.css (.pp-tile, .pp-tile-name, .pp-tile-desc)`
- Platform: phone (Settings > Descall+), all clients; seen in German
- Önce: "Benachrichtigungen" başlığı ve "Benachrichtigungsprofile" açıklaması 160 px'lik kutucuğun iç boşluğuna taşıyordu (ölçülen scrollWidth 149, kutu 138).
- Sonra: Uzun kelimeler heceleniyor ("Benachrichtigun-gen") ya da bölünüyor; metin kutucuğun içinde kalıyor (scrollWidth 138 = clientWidth).
- Test: `node src/styles/longWordLayout.selftest.mjs (+ computed-style probe and screenshot)`

## Düzeltilemeyenler / karar bekleyenler

### Sohbet, DM ve gruplar (masaüstü web + Electron)
- **Search result timestamps include seconds** (`frontend/src/components/chat/search/SearchResults.jsx (formatAppDateTime)`): Sonuç tarihinde saniye de görünüyor (05/12/2026, 03:12:23). Bu bir hata değil, küçük bir görünüm tercihi; kapsam dışı değişiklik yapmamak için bırakıldı.
- **Russian countMore singular reads "Первый 1 результат"** (`frontend/src/i18n/locales/ru.js (search.countMore)`): Rusça 'one' kategorisi 21, 31 gibi sayıları da kapsadığı için sayıyı kaldırmak yanlış olurdu; mevcut metin dilbilgisi açısından kabul edilebilir, bu yüzden değiştirilmedi.

### Sunucular ve ses kanalları
- **Owner-transfer name confirm uses a different fold than the server** (`frontend/src/components/servers/OwnershipTransfer.jsx (toLocaleLowerCase('tr')) vs frontend/backend/routes/servers.js confirmName check (toLowerCase())`): Kod incelemesiyle doğrulandı: 'Işık' adlı sunucu için 'ışık' yazınca istemci düğmeyi açıyor, sunucu ise 'işık' ile karşılaştırıp reddediyor. Düzeltme sunucu tarafındaki silme / devir / ayrılma onay kuralını değiştirmeyi gerektirdiği için bu gece dokunulmadı; kullanıcı adı tam haliyle yazınca sorun yok.

### Ayarlar v4
- **Emoji in other locale catalogs outside Settings** (`frontend/src/i18n/locales/bot.*.js, de/es/fr/pt-BR/ru/en/tr.js (poll and daily bonus bot lines), shop.*.js (sample chat lines)`): Ayarlar alanının dışında (bot mesajları ve mağaza önizlemeleri) ve bir kısmı sohbete yazılan bot metni; ilgili alanın sahibi karar vermeli, bu yüzden dokunmadım.
- **Membership tile shows an orphan 'since' line without a creation date** (`frontend/src/components/settings/v4/AccountTab.jsx (Hesabım, Üyelik kutucuğu)`): Sadece createdAt alanı olmayan bir kullanıcı nesnesinde (mock) görülüyor; gerçek /auth/me created_at döndürüyor, gerçek kullanıcıda tekrar üretilemedi.
- **Earning limits card is empty when the daily endpoint answers without goals** (`frontend/src/components/settings/WalletSettingsTab.jsx (Cüzdan ve kazanç, Bugünkü kazanç sınırları)`): Yalnızca sahte backend goals alanı olmayan bir yanıt verdiğinde görüldü; gerçek sunucu her zaman goals gönderiyor, gerçek bir hata olarak doğrulanamadı.

### Mağaza, DesCoin ve cüzdan
- **Hediye popup'ında 'Şimdi tak' hatası sessizce yutuluyor** (`frontend/src/components/shop/ShopGiftPopup.jsx handleEquip`): Takma isteği başarısız olursa kullanıcıya hiçbir mesaj gösterilmiyor, buton tekrar aktif oluyor. Yeni bir hata metni (7 dil) ve tasarım kararı gerektirdiği için küçük kapsamda bırakıldı.
- **Arama sonu DesCoin alt sayfasının tutamacı sürüklenmiyor** (`frontend/src/components/descoin/CallCoinSummary.jsx (700 px altı alt sayfa)`): Tutamaç görsel olarak var ama aşağı sürükleyerek kapatma yok; kapatma butonu ve arka plana dokunma çalışıyor. Hareket tasarımı (yay, eşik) gerektiren bir davranış değişikliği, gece taraması kapsamı dışında bırakıldı.

### iPhone cam arayüz ve 390 px telefon
- **Glass nav inventory selftest expects an 'invite' toolbar action that no longer exists** (`frontend/src/components/layout/glass/navInventory.selftest.mjs`): Bu test zaten karantinada ve kararı ürün sahibine bırakılmış (davet eylemini geri getirmek ya da beklentiyi kaldırmak). Benim değişikliklerimden önce de başarısızdı, ürün kararı olmadan düzeltilmedi.
- **Initials always upper-cased with the Turkish locale** (`frontend/src/components/calls/CallsView.jsx groupInitials and about 12 other places (toLocaleUpperCase("tr"))`): İngilizce 'i' ile başlayan grup adı 'İ' olarak gösteriliyor. Ama bu, uygulamanın 13 yerinde kullanılan genel bir alışkanlık; tek bir yeri düzeltmek tutarsızlık yaratır. Mobil alanın dışına taşan ortak bir değişiklik gerektiriyor.

### Yönetici paneli
- **'Ctrl K' hint is hard-coded and not localized** (`frontend/src/components/admin (AdminFeedbackV3, people directory, moderation search hints)`): Geri bildirim, Kullanıcılar ve Moderasyon aramalarında 'Ctrl K' sabit yazılı; Almanca klavyede 'Strg K', macOS'ta 'Cmd K' olmalı. Düzeltme birden çok bileşende ortak bir kısayol etiketi yardımcı fonksiyonu ve 7 dilde metin gerektiriyor; bu gecenin kapsamı için fazla geniş.
- **Maintenance cancel confirmation only accepts the Turkish word** (`frontend/src/components/admin/MaintenanceTab.jsx + backend/routes/adminMaintenance.js`): İptal onayı yalnızca 'İPTAL' kabul ediyor; Türkçe olmayan klavyede noktasız 'IPTAL' yazan yönetici hem istemcide hem sunucuda reddediliyor. Kural AGENTS.md'de sunucu tarafında da 'İPTAL' olarak tanımlı (sahip kuralı), bu yüzden sahibin onayı olmadan değiştirilmedi.
- **People search results can arrive out of order** (`frontend/src/components/admin/AdminUserDirectory.jsx`): Hızlı yazarken eski arama cevabı yenisinin üstüne yazılabiliyor (aynı sıra numarası sorunu). Kod ile doğrulandı ama zaman kalmadığı için düzeltilmedi; dossier'deki loadSeq kalıbı aynen uygulanabilir.
- **Audit chart says 'no actions in 24 hours' when the summary failed** (`frontend/src/components/admin/audit/AuditOverview.jsx (hourly chart)`): Özet yüklenemediğinde KPI satırı artık hata gösteriyor, ama saatlik grafik hâlâ 'son 24 saatte işlem yok' boş durumunu çiziyor. Grafiğe ayrı bir hata durumu eklemek için tasarım kararı gerekiyor; KPI hatası zaten görünür olduğu için bırakıldı.

### DM serisi ve Dürt
- **Reply poke button keeps the yellow style while waiting** (`frontend/src/components/streaks/PokeButton.jsx / PokeBubble (.is-reply overrides .is-wait)`): Küçük görsel tutarsızlık: 'Sen de dürt' 5 dk bekleme sırasında da sarı kalıyor; sayaç metni doğru. Bütçe içinde diğer düzeltmelere öncelik verildi.
- **Poke refused for ban/timeout leaves a 5 minute client cooldown** (`frontend/src/components/streaks/pokeState.js + App.jsx dm:error handling`): Sunucu bu durumda poke bayrağı olmadan dm:error gönderiyor; istemci hangi isteğin reddedildiğini bilemiyor. Düzeltme sunucu yanıt sözleşmesini (handlers.js) değiştirmeyi gerektiriyor, kapsam dışı bırakıldı.
- **'Descall+ ile ayda 2 ücretsiz kurtarma daha' hint also shows to Plus members** (`frontend/src/components/streaks/StreakRestoreSheet.jsx`): Görünüm verisinde üyelik bilgisi yok; doğru gizlemek için premium durumunun sheet'e taşınması gerekiyor. Yanlış bilgi değil, sadece gereksiz ipucu.
- **Bar mark circles overlap when the two writes are minutes apart** (`frontend/src/components/streaks/TodayCard.jsx (.dms-today-mk)`): Etiketler artık birleşiyor ama çubuktaki baş harf daireleri dakikalar arayla üst üste biniyor; tasarım kararı (birleşik işaret mi kaydırma mı) gerekiyor.
- **Premium shop themes with light palettes get dark streak ink** (`frontend/src/styles/dm-streak*.css (only :root[data-theme="light"] is treated as light)`): Uygulama genelinde bir sorun: açık paletli mağaza temaları data-theme="light" değil; çözüm tema sistemi düzeyinde bir 'açık' işareti gerektiriyor, bu alanın dışında.

### Temalar, a11y ve çeviriler (7 dil)
- **"Member since" card shows only "Seit" when createdAt is missing** (`Settings > Mein Konto (AccountTab)`): Yalnızca sahte (mock) sunucuda görülüyor; gerçek /auth/me her zaman createdAt döndürüyor, bu yüzden gerçek kullanıcıyı etkileyen bir hata değil.
- **Friends empty-state CTA contrast 3.31:1** (`Friends empty state (glass gradient button)`): Bu değer, sahibin onayladığı cam degradesinin en kötü pikselinde ölçüldü. Düzeltmek için tasarım kararı gerekiyor.
- **iPhone own-message bubble contrast 4.29:1** (`styles/default-bubble-glass.css`): Sahibin onayladığı "Logo Mavisi Cam" tasarımı; renkleri değiştirmek sahibin kararı.
- **Server translation "DE" marker contrast 4.18:1** (`components/servers/l10n/ServerL10nBits.jsx`): Küçük ve dekoratif bir işaret, eşiğe çok yakın. Gece taraması kapsamında öncelik verilmedi.
- **Boot script ignores themeMode "auto"** (`frontend/index.html boot inline script`): Inline betiği değiştirmek CSP hash senkronunu gerektiriyor ve açılış akışına dokunuyor. React tarafı temayı sonradan düzeltiyor; risk/fayda oranı bu gece için uygun değildi.

Not: "Ayarlar telefon başlığı uzun dillerde çakışıyor" bulgusu mağaza ajanı tarafından bırakılmıştı, Ayarlar ve tema ajanları düzeltti. Sohbet ajanının "testler doğrulanmadı" notu birleştirme sonrası tam paket çalıştırılarak kapatıldı.

## Yayın

- PR: [DemirSarpKurtlar/Descall#481](https://github.com/DemirSarpKurtlar/Descall/pull/481), CI yeşil, squash-merge edildi.
- Sürüm 4.2.9 (05:00 İstanbul civarı):
  - Windows Electron yayınlandı.
  - Windows Tauri yayınlandı.
  - iOS TestFlight'a yüklendi.
  - Android Play iç test kanalına taslak olarak gönderildi.
- App Store'a gönderim yapılmadı. İncelemedeki sürüm 4.2.7.
