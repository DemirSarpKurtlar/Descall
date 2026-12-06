# Descall 4.3.4

## Profil fotoğrafları hemen görünüyor
- Sohbet listesinde, mesajlarda ve gruplarda profil fotoğrafından önce baş harfler görünüyordu. Üç neden vardı:
  - Aynı fotoğraf farklı yerlerde farklı adresle geliyordu; profil her güncellendiğinde adres değişiyordu, bu yüzden her seferinde yeniden indiriliyordu. Artık her fotoğrafın tek bir adresi var.
  - Liste satırları her açıldığında fotoğraf önbellekte olsa bile bir kare baş harf gösteriyordu. Artık daha önce görünen fotoğraf ilk karede çiziliyor.
  - Küçük fotoğraflar ekrana gelmeleri beklenerek yükleniyordu. Artık hemen yükleniyor; uzun sunucu üye listesi bilerek eskisi gibi kalıyor.
- Grup fotoğrafları da artık küçük AVIF kopyasından yükleniyor (asıl dosya 1 MB'a yakın olabiliyordu), bu yüzden daha hızlı geliyor.
- Yeni yüklenen profil ve grup fotoğrafları cihazda bir yıl saklanıyor; uygulamayı her açışta yeniden sorulmuyor.
  - Nerede: tüm platformlar (Windows, web, iPhone, Android).
  - Nasıl denenir: uygulamayı aç, DM listesine ve bir gruba bak, sohbetler arasında geçiş yap. Beklenen: fotoğraflar baş harf göstermeden görünüyor.

## App Store "Yenilikler" metni
- iPhone sürüm notları artık App Store'daki son sürümden (4.3.0) bu yana gelen her şeyi düzenli bir liste olarak anlatıyor: 4.3.1, 4.3.2, 4.3.3 ve 4.3.4. Bu kural kalıcı hale getirildi.

## Notlar
- Veritabanı değişikliği yok.
- 4.3.3'teki ses düzeltmeleri bu sürümde de var.
- iPhone sürümü TestFlight'a yüklendikten sonra App Store incelemesine gönderilecek.
