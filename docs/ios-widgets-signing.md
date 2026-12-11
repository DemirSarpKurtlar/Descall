# iOS widget ve paylaşım eklentisi imzalama (TestFlight)

## Sorun

`ios-testflight.yml` her derlemede iki eklentiyi de göndermeye çalışır:

| Eklenti | Bundle ID | Ne yapar |
|---|---|---|
| DescallWidgets | `com.descall.app.widgets` | Ana ekran / kilit ekranı widget'ları, aramanın Live Activity'si |
| DescallShare | `com.descall.app.share` | "Paylaş > Descall" paylaşım menüsü |

Export adımı bu eklentiler için App Store dağıtım profili bulamazsa log'da şu çıkar:

```
No profiles for 'com.descall.app.widgets' were found
```

Bu durumda iş akışı TestFlight'ı **bloklamaz**: eklentiyi çıkarır, uygulamayı onsuz yükler.
Artık bu sessiz değil: `::warning` uyarıları, çalıştırmanın **Summary** sayfasında
"iOS extensions dropped from this TestFlight build" bölümü ve `ios-export-logs-<numara>`
artifact'i (export log'ları) çıkar. Bu uyarıyı gördüğün sürece test kullanıcılarında
widget'lar / paylaşım menüsü yoktur.

Kök neden: App Store Connect API anahtarı App ID'yi ve App Groups yeteneğini açabiliyor ama
App ID'ye **hangi** App Group'un bağlı olduğunu seçemiyor. Profili Xcode'un bulut imzalaması
oluşturuyor; anahtarın yetkisi yetmezse ya da grup bağlı değilse profil oluşmuyor.

Aşağıdaki iki çözümden **biri** yeterli.

## Çözüm 1: Apple Developer portalında elle (önerilen, 10 dakika)

1. https://developer.apple.com/account adresine gir, **Certificates, Identifiers & Profiles** aç.
2. **Identifiers** listesinde `group.com.descall.app` App Group'unun olduğunu kontrol et
   (yoksa sağ üstteki **+** > **App Groups** ile bu adla oluştur).
3. **Identifiers** > `com.descall.app.widgets` aç:
   - **App Groups** kutusunu işaretle, yanındaki **Configure** düğmesine bas.
   - `group.com.descall.app` grubunu seç, **Continue** > **Save**.
4. Aynısını `com.descall.app.share` için yap.
5. **Profiles** > **+** > **Distribution** altında **App Store Connect** seç:
   - App ID: `com.descall.app.widgets`, sertifika: **Apple Distribution**, ad: `Descall Widgets App Store`.
   - **Generate**. Aynısını `com.descall.app.share` için yap (`Descall Share App Store`).
6. GitHub > Actions > **iOS TestFlight** > **Run workflow** ile yeniden çalıştır.
7. Çalıştırmanın Summary sayfasında "iOS extensions dropped" bölümü **çıkmıyorsa** düzelmiştir.
   Log'da `Shipping DescallWidgets.appex` ve `DescallWidgets: ... matches app` satırlarını gör.

Not: export otomatik (bulut) imzalama kullanıyor. 3-4. adımlar (gruba bağlama) asıl eksik olan
kısım; elle oluşturduğun profil kullanılmazsa bile Xcode artık kendi profilini oluşturabilir.
Hâlâ düşüyorsa Çözüm 2'yi uygula.

## Çözüm 2: Admin rolünde API anahtarı

Bulut imzalama, anahtarın **Admin** rolünde olmasını ister; o zaman profilleri ve grup
bağlantısını kendisi kurar.

1. https://appstoreconnect.apple.com > **Users and Access** > **Integrations** >
   **App Store Connect API** > **Team Keys**.
2. **+** ile yeni anahtar oluştur, **Access: Admin** seç, `.p8` dosyasını indir
   (yalnızca bir kez indirilebilir).
3. GitHub > repo **Settings** > **Secrets and variables** > **Actions** içinde güncelle:
   - `ASC_KEY_P8`: `.p8` dosyasının içeriği (tamamı, BEGIN/END satırları dahil)
   - `ASC_KEY_ID`: yeni anahtarın Key ID'si
   - `ASC_ISSUER_ID`: aynı kalır (sayfanın üstündeki Issuer ID)
4. **iOS TestFlight** iş akışını yeniden çalıştır, 7. adımdaki gibi kontrol et.
5. Eski anahtarı başka bir iş akışı kullanmıyorsa App Store Connect'ten iptal et (Revoke).

## Geçici olarak kapatmak

Uyarıları istemiyorsan ve eklentileri bilerek göndermiyorsan repo değişkenleri
(Settings > Secrets and variables > Actions > Variables):

- `IOS_WIDGETS` = `0` (widget'lar derlenir ama gönderilmez)
- `IOS_SHARE_EXTENSION` = `0` (paylaşım eklentisi gönderilmez)

Bu durumda iş akışı uyarı yerine sadece bilgi notu yazar.
