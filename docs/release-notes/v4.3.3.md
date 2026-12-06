# Descall 4.3.3

Ses kalitesi güncellemesi. Gerçek kullanım verisinde iki büyük sorun bulundu ve düzeltildi: konuşurken sesin yanlışlıkla kesilmesi ve bazı kişilerin birbirini hiç duyamaması.

## Konuşurken ses artık kesilmiyor
- Gürültü engelleyiciyi izleyen güvenlik kontrolü, klavye tıklamalarını ve sessiz oda gürültüsünü "yutulmuş konuşma" sanıyordu. Bu yüzden gürültü engelleme açık oturumların yaklaşık %40'ında arama ortasında mikrofon değiştiriliyor, karşı taraf sesi saniyelerce kesik duyuyordu. Kontrol artık bütün ölçüm aralığına bakıyor ve tek bir tıklamaya kanmıyor.
- Gürültü engelleyici bir sebeple dursa, ses kesilmeden bir alt seviyeye geçiliyor (GTCRN, sonra RNNoise, sonra temel filtre). Ham mikrofona geçmek gerekirse geçiş boşluksuz.
  - Nerede: Windows uygulaması (Electron ve Rust), web, Android. iPhone kendi ses işlemesini kullanır.
  - Nasıl denenir: sesli kanalda konuşmadan klavyede yaz, sonra normal konuş. Beklenen: karşı taraf seni hiç kesilmeden duyuyor, tıklamalar gitmiyor.

## Bazı kişileri duyamama sorunu düzeltildi
- Grup aramasına sonradan katılan kişi, içerideki birinin bağlantı adaylarını kaçırıyordu; ağ arkasındaki bağlantılar 15 saniye sessiz kalıyordu. Artık hepsi alınıyor.
- Grup araması sinyalleri her seferinde veritabanına soruluyordu; veritabanı yavaşladığında sinyaller düşüyordu. Artık aramadaki yer üyelik kanıtı sayılıyor; gruptan çıkarılan kişi yine anında reddediliyor.
- İki kişi aynı anda bağlantı kurmaya çalışınca bir taraf cevap alamıyordu (sunucu sesi ve grup araması). Düzeltildi.
- Yönetici Paneli > Ses kalitesi ve Hata Kayıtları'ndaki bağlantı hatası sebepleri artık doğru yazıyor.
  - Nerede: tüm platformlar (grup araması ve sunucu ses kanalları).
  - Nasıl denenir: 3-4 kişiyle sesli kanala gir, biri çıkıp tekrar girsin. Beklenen: herkes herkesi birkaç saniye içinde duyuyor.

## Ekran paylaşımı sesi ve ses ayarı
- Bir arkadaşının ekran paylaşımındaki ses (dizi, oyun, müzik) konuşma gibi tek kanallı ve düşük kalitede gönderiliyordu. Artık stereo ve yüksek kalitede. Paylaşım sırasında senin mikrofon ayarların da artık karışmıyor.
- Masaüstünde bir kişinin sesini %100'ün üstüne çıkarmak hiçbir şey değiştirmiyordu. Artık %200'e kadar gerçekten yükseliyor.
  - Nerede: Windows uygulaması, web.
  - Nasıl denenir: arkadaşın sesli bir video paylaşsın. Beklenen: ses net ve stereo. Bir kişiye sağ tıklayıp sesini %150 yap. Beklenen: daha yüksek duyuluyor.

## Notlar
- Veritabanı değişikliği yok.
- iPhone sürümü TestFlight'a yüklenecek; App Store incelemesine 4.3.0 onaylandıktan sonra gönderilecek.
