# Günlük çark: üç taslak

Günde bir kez küçük bir hediye: biraz DesCoin, %15 mağaza kuponu, 24 saatlik ücretsiz deneme,
seri koruması ya da nadir bir kozmetik. Gerçek para yok, parayla çevirme yok, kaybedilecek bir
şey yok. Üç taslakta da ödül havuzu ve olasılıklar aynı (15 DesCoin %30, 30 DesCoin %22, kupon
%14, deneme %12, 60 DesCoin %10, seri koruması %8, 150 DesCoin %2, nadir kozmetik %2); fark
mekanikte ve yerleşimde. Her sayfada masaüstü 1440 x 900 ve iPhone 393 x 852 yan yana, çevirme
gerçekten oynuyor ("Çevirmeyi tekrar oynat", "Sesi dene"), altında giriş noktaları, durumlar
(sonuç, yarın gel, Descall+ ikinci hak, geçmiş, olasılıklar) ve ses / dokunuş / adillik notları
var. Emoji yok, ikonlar Phosphor. Sadece taslak; uygulama koduna dokunulmadı.

## Taslak A · Olasılık çarkı (`draft-a.html`)

- Klasik çark, ama dilimlerin büyüklüğü olasılığın kendisi (15 DesCoin çarkın üçte biri, nadir
  ince bir dilim). Mağaza içinde ortada açılan pencere, yanında Olasılıklar / Geçmiş listesi;
  iPhone'da tam ekran sayfa. Giriş: Mağaza'da set vitrininin yanında kart, ana sütunda satır,
  Cüzdan'da günlük ödülün altında.
- Artı: herkesin anında anladığı biçim, adillik gözle görülüyor. Eksi: "çark" kumarı en çok
  çağrıştıran biçim; ışıksız cam, "bahis / jackpot" sözsüz dil ve görünen yüzdeler şart.

## Taslak B · Günün kartı (`draft-b.html`)

- Çark yok: her gün kapalı tek kart, basılı tutunca kalkar ve döner. Mevcut Günlük ödülle
  (40 DesCoin + seri) aynı çekmecede, mağaza solda açık kalır. 7 günlük kart şeridi geçmişi
  kendiliğinden gösterir; 7/7 olursa Pazar sabit +50 DesCoin (şansa bağlı değil).
- Artı: en sakin ve en "ritüel" olan, günlük ödülle birleşince tek alışkanlık; kumar görüntüsü
  en uzak. Eksi: "çark" beklentisini tam karşılamaz, hafta bonusu yeni bir kural ekler.

## Taslak C · Ödül halkası (`draft-c.html`)

- Pencere yok: 8 kartlık halka doğrudan Mağaza ana sayfasında, vitrinin üstünde döner, öne gelen
  kart senin. Ödüller somut: kupon bugünün 4 ürününde geçer (kartlar hemen işaretlenir), deneme
  ve nadir kart bu dönemin setinden gerçek parçalar; her kartın köşesinde olasılığı yazar.
- Artı: mağazanın parçası gibi durur, satın almaya doğal köprü (deneme sonrası "830 · Satın al").
  Eksi: ödülleri her gün vitrine göre üretmek daha çok iş; dönen ürün sırası "kasa açma"ya
  benzememesi için hız ve renkler sakin tutulmalı.

## Teknik not

- Sonuç yalnızca sunucuda belirlenir: `crypto.randomInt` ile (Market 2.0'daki deterministik
  `shop2/rng.js` tohumu değil, tahmin edilemez olmalı), istemci sadece dönen sonucu oynatır.
  Çevirme kaydı (kullanıcı, İstanbul günü, sıra 1 / 2, ödül, olasılık sürümü) bir tabloya
  benzersiz anahtarla yazılır; aynı gün ikinci istek aynı sonucu döner (idempotent).
- Günlük sınır: günde 1, Descall+ ile 2; gün sınırı 00:00 Europe/Istanbul, mevcut günlük ödül
  (`backend/lib/descoin.js` `descoin_last_daily_claim`, `DAILY_CLAIM_BASE` 40 + seri bonusu)
  ile aynı saat. İki hak ayrı kalır.
- DesCoin ödülü ledger'a kendi nedeniyle yazılır (ör. `daily_wheel`, `meta.spinId`,
  `creditIdempotent` anahtarı `wheel:<user>:<gün>:<sıra>`); ledger CHECK listesine ve
  `lib/walletLedgerKinds.js`'e eklenmeli. `daily_claim` gibi `UNCAPPED_REASONS` içine alınması
  ya da 400'lük `GLOBAL_DAILY_CAP`'e sayılması bir karar; taslaklar "sınıra sayılmaz" diyor.
- Kupon ve deneme Market 2.0 tarafında: kupon `backend/lib/shop2` fiyatlandırmasına
  (`pricing.js`) eklenecek kullanıcıya özel, süreli bir indirim (bugünün vitrin kartlarında
  geçerli, ödemede kendiliğinden seçilir); deneme mevcut "Üzerimde dene" önizlemesinin 24 saat
  gerçekten kuşanılan hali. Nadir kozmetik bu dönemin setinden, kullanıcının sahip olmadığı
  bir parça (`user_inventory`, `acquired_via = 'wheel'`); hiçbiri kalmadıysa yerine 150 DesCoin.
- Seri koruması `lib/dmStreaks` tarafında bir günlük "kurtarma hakkı" olarak saklanır.
- Olasılıklar herkese açık bir uç noktadan gelir ve arayüzde hep görünür; yönetici paneli bunları
  değiştirirse yeni olasılık sürümü yazılır. Animasyonlar sonlu, dururken hiçbir şey dönmez
  (boşta CPU kuralı), Hareketi azalt'ta 200 ms'lik geçiş; ses varsayılan kapalı.
