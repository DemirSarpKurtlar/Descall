# İlgi alanına göre resmi sunucular ve "Deneyimini kişiselleştir" (3 taslak)

Tarih: 12 Aralık 2026. Durum: tasarım taslağı, kod değişikliği yok.

Sahibin isteği: daha fazla resmi sunucu açalım, yeni kayıt olan kişi ilgilendiği oyunlara ve konulara göre bu sunucular arasından seçsin; Discord'un "deneyimini kişiselleştir" ekranı gibi kısa sorular soralım, bir yardım sunucusu da seçilebilsin.

## 1. Neden şimdi, neye dikkat

İlk hafta analizinden (`docs/design/first-week/README.md`) üç bulgu bu tasarımı biçimlendiriyor:

- **Bir sunucuya üye olmak tek başına yetmiyor.** Sunucuya katılan / katılmayan yeni üyelerde kalma oranı 22 % / 19 %. Kalmayı belirleyen şey biriyle tanışmak ve sese girmek (2-3 arkadaş: 41 %, sese giren: 25 %). Bu yüzden önerilen her sunucu "boş bir oda" değil, **canlı** olmalı: kartlarda kaç kişinin çevrimiçi ve seste olduğu yazar, sıralama da üye sayısına değil mevcut Canlılık sırasına (`lib/onboarding/model.js`: son saatin mesajları, yeni gelene cevap süresi, ses) göre yapılır. Az kişinin oynadığı bir oyun için ayrı sunucu açmıyoruz; oyunlar türe göre toplanıyor.
- **Bugünkü ilgi alanı seçimi neredeyse hiç kullanılmıyor** (Başla panosunda 169 kişiden 8'i, 5 %). Soru panoda isteğe bağlı bir kart olarak duruyor. Burada sorular kayıttan hemen sonra, tam ekranda ve 30 saniyede bitecek kadar kısa; yine de her ekranda "Şimdilik geç" var.
- **Topluluk sunucusuna otomatik katılım işe yarıyor ama yetmiyor** (88 % katılıyor, ertesi gün dönüş 41 % → 45 %). Topluluk ana sunucu olarak kalır; yeni sunucular onun yanına gelir.

## 2. Önerilen resmi sunucular

Hepsi Descall ekibinin hesabında, "Resmi" rozetli, Topluluk gibi her dilde gösterilir (`server_content_l10n`). Her sunucunun ilk kanalı `#hoş-geldin` (kendini tanıt), her oyun sunucusunda bir `#takım-ara` kanalı ve en az bir ses odası var: amaç tanışmak ve sese girmek.

| Sunucu | Kimin için | Metin kanalları | Ses odaları | Dalga |
|---|---|---|---|---|
| **Descall Topluluk** (mevcut) | Herkes: duyurular, etkinlikler, genel sohbet | mevcut kanallar | mevcut | var |
| **Descall Yardım** | Descall'da yeni olan, takılan, hata bulan | #başlarken, #sık-sorulanlar, #yardım-iste, #hata-bildir, #öneriler | Canlı destek | 1 |
| **Descall Tanışma** | Yeni insanlarla tanışmak isteyen | #kendini-tanıt, #genel-sohbet, #günün-sorusu, #şehrinden-biri | Kafe, Gece sohbeti | 1 |
| **Descall Nişancı** | FPS ve battle royale: Counter-Strike 2, Apex Legends, Rainbow Six Siege, Fortnite, PUBG: Battlegrounds, Call of Duty | #cs2, #apex, #r6-siege, #battle-royale, #takım-ara, #klipler | Rekabet 1, Rekabet 2, Bekleme | 1 |
| **Descall Minecraft** | Minecraft (Java ve Bedrock) | #survival, #yapılar, #redstone, #mod-ve-paketler, #birlikte-oyna | Blok odası 1, Blok odası 2 | 1 |
| **Descall Mobil Oyun** | PUBG Mobile, Brawl Stars, Clash Royale, Clash of Clans | #pubg-mobile, #brawl-stars, #clash, #klan-ara, #ekran-görüntüleri | Mobil lobi | 1 |
| **Descall Müzik** | Dinleyen, çalan, üreten | #ne-dinliyorsun, #çalma-listeleri, #kendi-müziğin, #prodüksiyon | Birlikte dinle, Karaoke sahnesi | 1 |
| **Descall Yazılım** | Kod öğrenen ve yazan | #başlangıç-soruları, #web, #oyun-geliştirme, #proje-vitrini, #iş-ve-staj | Birlikte kodla | 1 |
| **Descall Anime** | Anime, manga, webtoon, çizim | #sezonun-animeleri, #manga-webtoon, #öneriler, #fan-çizimleri, #spoiler | Birlikte izle | 1 |
| **Descall Ders** | YKS, LGS, KPSS, üniversite | #yks, #lgs, #üniversite, #soru-sor, #pomodoro | Sessiz çalışma 1-3, Kamera açık | 1 |
| **Descall Spor** | Futbol, basketbol, EA SPORTS FC, eFootball, Rocket League, fitness | #futbol, #basketbol, #fc-ve-efootball, #maç-günü, #fitness | Maç tribünü | 2 |
| **Descall Strateji** | MOBA ve strateji: Dota 2, Mobile Legends, Age of Empires, Civilization | #dota-2, #mobile-legends, #strateji-oyunları, #taktik-tahtası, #takım-ara | Strateji odası | 2 |
| **Descall Açık Dünya** | Roblox, GTA Online, Euro Truck Simulator 2, Rust | #roblox, #gta-online, #ets2-konvoy, #rust, #rp-hikayeleri | Konvoy telsizi, Lobi | 2 |

- **1. dalga** (9 yeni sunucu) açılışta; **2. dalga** (3 sunucu), 1. dalgadaki oyun sunucularında takım arama ve ses gerçekten dönmeye başlayınca. O zamana kadar bu oyunlar Topluluk'un `#oyun` kanalına ve Nişancı / Mobil sunucularına yönlenir.
- Film ve dizi için ayrı sunucu yok: Topluluk'taki `#film-dizi-anime` kanalı öne çıkarılır.
- Oyun adları yalnızca metin olarak geçer. Sunucu ve oyun görselleri soyut, üretilmiş çizimlerdir (degrade + şekil); hiçbir oyunun logosu veya görseli kullanılmaz.

## 3. Soru akışı

Kayıttan (ve sosyal kayıttaki `SocialSignupStep`ten) hemen sonra, Başla panosundan önce. En fazla 4 soru, sonra öneriler.

1. **"Descall'u en çok ne için kullanacaksın?"** (en fazla 3)
   Arkadaşlarımla konuşmak · Oyun oynamak ve takım bulmak · Yeni insanlarla tanışmak · İlgi alanlarımın topluluklarına katılmak · Ders çalışmak
2. **"Hangi oyunları oynuyorsun?"** (istediği kadar; yalnızca 1. soruda Oyun seçildiyse sorulur)
   Türe göre karolar / çipler: Nişancı (Counter-Strike 2, Apex Legends, Rainbow Six Siege, Fortnite, PUBG: Battlegrounds, Call of Duty) · Sandbox ve açık dünya (Minecraft, Roblox, GTA Online, Euro Truck Simulator 2, Rust) · Mobil (PUBG Mobile, Brawl Stars, Clash Royale, Clash of Clans) · MOBA ve strateji (Dota 2, Mobile Legends, Age of Empires IV) · Spor ve yarış (EA SPORTS FC, eFootball, Rocket League). Arama, "Listede yok, yaz" ve "Oyun oynamıyorum".
3. **"Başka neler ilgini çekiyor?"** (isteğe bağlı)
   Müzik · Yazılım ve teknoloji · Anime ve manga · Çizim ve tasarım · Spor · Ders ve sınavlar · Film ve dizi · Sohbet ve tanışma
4. **"Başlarken yardım ister misin?"**
   "Evet, Yardım sunucusunu ekle" (yeni hesaplarda işaretli gelir) · "Gerek yok, biliyorum". Taslak C'de bu ayrı bir soru değil, destedeki bir kart.

Sonra **öneriler**: her sunucu adı, "Resmi" rozeti, **neden önerildiği** ("Counter-Strike 2 ve Apex Legends seçtin"), çevrimiçi ve seste olan sayısı ve bir aç / kapa anahtarıyla. Bir tık ile katılınır; bitince "Hazırsın" ekranı ve Başla panosu (İlk gün planı).

## 4. Cevaplar → öneriler

Saf bir kural fonksiyonu (sunucu tarafı, `lib/onboarding/` altında, istemci yalnızca sonucu gösterir):

| Cevap | Puan |
|---|---|
| Oyun karosu (ör. Counter-Strike 2) | o oyunun sunucusuna +3 (Counter-Strike 2 → Nişancı, Minecraft → Minecraft, Brawl Stars → Mobil Oyun ...) |
| Yalnızca tür ("Listede yok" + tür) | o türün sunucusuna +2 |
| 1. soru "Oyun" | oyun karosu seçilmiş sunuculara +1 |
| 1. soru "Yeni insanlar" veya konu "Sohbet ve tanışma" | Tanışma +3 |
| 1. soru "Ders çalışmak" veya konu "Ders ve sınavlar" | Ders +3 |
| Konu çipi (Müzik, Yazılım, Anime / Çizim, Spor) | ilgili sunucuya +3 |
| 1. soru "Topluluklar" (konu seçilmediyse) | en canlı 2 konu sunucusuna +1 |
| 4. soru "Evet" | Yardım her zaman açık gelir (puandan bağımsız) |

- **Topluluk** her zaman listede ve açık (bugünkü `autoJoin`).
- Puanı 3 ve üstü olanlardan **en fazla 4 tanesi açık** gelir; eşitlikte Canlılık sırası kazanır. Kalanlar "Bunlar da ilgini çekebilir" altında kapalı durur. Toplam açık: en fazla 4 + Topluluk + Yardım = 6.
- 4'ten fazla sunucuya katılan yeni üyede, sonradan açtığı sunucular yalnızca @bahsetmede bildirim gönderir (bildirim yağmuru olmasın; Ayarlar'dan değişir).
- Hiçbir şey seçmeyen veya geçen kişi: yalnızca Topluluk (bugünkü davranış) + Yardım önerisi, Başla panosunda "Sana uygun sunucular" kartı 5 gün boyunca durur.
- Katılım mevcut yoldan: `insertJoinMembership`, `rejectJoinRate`, 200 sunucu sınırı, ban kontrolü. Her sunucuda ilk açılan kanal `#hoş-geldin`.
- 13-17 yaş: Tanışma sunucusu önerilmez (aşağıdaki sorulara bakın), diğerleri aynı.

## 5. Geç seçeneği

Her ekranda "Şimdilik geç". Geçen kişi hiçbir şey kaybetmez: Topluluk'a yine katılır, Başla panosu açılır, sorular Ayarlar › Gizlilik › İlgi alanların'da ve panodaki kartta bekler. Bir kez geçen kişiye tekrar tam ekran sorulmaz.

## 6. Gizlilik

Ekranda, 4. soruda ve bitişte görünen metin: **"Cevapların yalnızca sana sunucu önermek için kullanılır. Profilinde görünmez, sunuculara veya başka kişilere gösterilmez, reklam için kullanılmaz. Ayarlar › Gizlilik › İlgi alanların'dan değiştirebilir ya da silebilirsin."**

- Cevaplar `user_onboarding` satırında (mevcut `interests` alanı genişler: amaç, oyun, konu, yardım kimlikleri). Kimse okumaz; yönetici panelinde kişi bazında gösterilmez, yalnızca toplam sayılar (ör. "bu hafta 120 kişi Minecraft seçti") ve dönüşüm.
- KVKK veri dışa aktarmasına (`lib/dataExport.js`) girer; silinince öneriler de sıfırlanır.
- Sunucu sahipleri ve diğer üyeler kişinin hangi cevaplarla geldiğini görmez; sunucuda "Minecraft seçtin" gibi bir iz kalmaz.

## 7. Uygulamada nereye oturur (taslak, onaydan sonra)

- **Akış:** Kayıt → (sosyal kayıtta Kullanım şartları + doğum tarihi) → Kişiselleştir → Öneriler → Başla panosu. Uygulama ilk açılışta, `onboarding` durumunda `personalize: "pending"` görürse ekranı gösterir; web, Windows (Electron / Tauri), iPhone (Liquid Glass), Android aynı ekran.
- **Resmi sunucu kataloğu:** yeni tablo (sunucu kimliği, kısa ad, etiketler: oyun / konu kimlikleri, dalga, sıra, açık mı). Yönetici Paneli'nde sahip tarafından yönetilir; her değişiklik işlem kaydına.
- **API taslağı:** `GET /onboarding/personalize` (katalog + canlı sayılar + kişinin cevapları), `PUT /onboarding/personalize` (cevaplar), `POST /onboarding/personalize/join {serverIds}` (yalnızca katalogdaki sunucular, sunucu tarafında yeniden kontrol).
- **Dil:** sunucu adları, açıklamalar, kanal adları her dilde (`server_content_l10n`, Topluluk'taki gibi); soru metinleri yeni bir `persona.*` dil dosyasında, 7 dil.
- **Ödül:** DesCoin yok; İlk gün planının 160 toplamı değişmez.

## 8. Taslaklar

Üçü de masaüstü koyu, masaüstü açık ve iPhone (koyu) çerçeveleriyle, akışın her adımı.

### Taslak A · Adım adım sorular (`draft-a.html`, `draft-a.png`)
Discord'a en yakın olanı. Tam ekran, ekran başına tek soru, üstte ilerleme çubuğu, altta Geri / Devam. Amaç kartları → oyun karoları (tür sekmeleri + arama) → konu kartları (her kart hangi sunucuya gideceğini yazar) → Yardım sorusu ve gizlilik notu → öneri listesi (neden + anahtar + sağda seçili sunucunun önizlemesi) → "Hazırsın" (sunucular sol rail'e düşer, İlk gün planına geçiş).
Artısı: en tanıdık, en anlaşılır; her soru tek başına ölçülebilir. Eksisi: en uzun (6 ekran).

### Taslak B · Tek sayfa, canlı öneri (`draft-b.html`, `draft-b.png`)
Bütün sorular tek sayfada çip grupları; sağdaki "Senin sunucuların" paneli her dokunuşta anında güncellenir, yeni gelen sunucu yeşil vurgu ve "Nişancı eklendi" bildirimiyle girer, nedenini etiket olarak taşır. Bir sunucuya tıklayınca kanallar ve sesteki kişiler açılır. iPhone'da panel, alttaki tepsiden açılan bir sayfa. Bitince sol taraf "Seçimlerin" özetine döner.
Artısı: en hızlı (tek ekran), sebep-sonuç ilişkisi en net. Eksisi: ekran kalabalık; telefonda oyun listesi uzun.

### Taslak C · Görsel karolar ve sunucu kartları (`draft-c.html`, `draft-c.png`)
En oyunsu olanı. Amaç büyük afişlerle, ilgi alanları türe göre yatay kayan karo duvarıyla seçilir. Öneriler tek tek kart: neden, kanallar, şu an kimler var; Geç / Önizle / Katıl (telefonda kaydırma, masaüstünde ok tuşları). Yardım sunucusu destede ayrı bir kart. Sonunda katıldıkları bir koleksiyon olarak görünür, geçtiği geri alınabilir.
Artısı: en eğlenceli, her sunucuyu gerçekten tanıtır (karar tek tek verilir). Eksisi: 6 kartı tek tek geçmek uzun sürebilir; "hepsine katıl" kestirmesi gerekebilir.

**Önerim:** A'nın soru ekranları + B'nin canlı "neden" etiketleri ve önizlemesi. A en anlaşılır olanı ve Discord'dan gelenlere tanıdık; öneri ekranında B'deki gibi her sunucunun nedeni ve canlılığı görünür.

## 9. Sahibine sorular

1. **Sunucu listesi:** 1. dalgadaki 9 yeni sunucu doğru mu? Eklenmesini veya çıkarılmasını istediğin bir konu / oyun var mı (ör. Türkiye'de yaygın Metin2, Knight Online, Valheim gibi oyunlar)?
2. **Kim yönetecek?** Her sunucu için gönüllü moderatör mü arayalım, yoksa başta yalnızca Descall ekibi mi? (Boş ve yönetilmeyen sunucu, hiç sunucu olmamasından kötü.)
3. **Topluluk otomatik kalsın mı?** Bugün herkes otomatik katılıyor. Yeni akışta da açık mı gelsin, yoksa diğerleri gibi kişinin seçimine mi kalsın?
4. **Varsayılan kaç sunucu açık gelsin?** Önerim 4 + Topluluk + Yardım (en fazla 6).
5. **13-17 yaş:** Tanışma sunucusu bu yaş grubuna hiç önerilmesin mi, yoksa ayrı bir yaş kuralı mı olsun?
6. **Mevcut üyeler:** Yalnızca yeni hesaplara mı soralım, yoksa mevcut üyelere de bir kez "Sana uygun sunucular" kartı mı gösterelim?
7. **Davetle gelenler:** Arkadaşının davetiyle gelen biri de 4 soruyu görsün mü, yoksa kısa sürüm (yalnızca oyunlar) mü?
8. **Sunucu ikonları:** Bu taslaklardaki soyut çizimler mi kalsın, yoksa her sunucu için ayrı ikon ve banner mı çizdirelim?
9. **Taslak:** A, B, C veya önerdiğim A + B karışımı?

## 10. Dosyalar

- `draft-a.html` / `draft-a.png`, `draft-b.html` / `draft-b.png`, `draft-c.html` / `draft-c.png`: bağımsız HTML (ağ yok), Playwright ile 2x tam sayfa görüntü.
- `drafts.html`: üç taslak yan yana, her biri için tek satır fikir.
