# Bildirim baloncukları (toast) yeniden tasarımı, Aralık 2026

Sahibin isteği: uygulamadaki her küçük açılır bildirim (toast) yeniden tasarlansın. Bugünkü örnek: sağ üstte koyu bir hap, yeşil onay simgesi, "Sunucu ID'si kopyalandı" ve bir x düğmesi.

Bu klasör yalnızca taslak içerir; uygulama koduna dokunulmadı.

| Dosya | İçerik |
| --- | --- |
| `drafts.html` / `drafts.png` | Üç taslak yan yana, her biri için tek satırlık fikir |
| `draft-a.html` / `draft-a.png` | A · Cam kart |
| `draft-b.html` / `draft-b.png` | B · Ada kapsülü |
| `draft-c.html` / `draft-c.png` | C · Köşe defteri |

Her taslak sayfası şunları gösterir: masaüstü koyu tema (pencere içinde gerçek konumu + 9 durumluk ızgara), masaüstü açık tema (aynısı), iPhone çerçevesi (koyu liste, koyu sohbet, açık), hareket notları (kare kare giriş / çıkış, süreler, "Hareketi azalt", erişilebilirlik). Durumlar: başarılı ("Sunucu ID'si kopyalandı"), hata ("Mesaj gönderilemedi"), bilgi, uyarı, eylemli ("Mesaj silindi · Geri al"), uzun iki satırlık metin, arkadaş çevrimiçi, ilerleme (güncelleme indiriliyor), 3 bildirimlik yığın.

Ortak kurallar (üç taslakta da): emoji yok (simgeler Phosphor çizgisinde satır içi SVG), tüm metin Türkçe ve sade, hareket yalnızca `transform` / `opacity`, "Hareketi azalt" açıkken kısa bir solma, Şeffaflığı azalt / `gd-lite` / `a11y-solid` altında opak zemin, hata `role="alert"`, diğerleri `role="status"`. Önerilen süreler: başarılı ve bilgi 3 sn, uyarı 5 sn, hata ve Geri al 7 sn, ilerleme bitene kadar; fare üzerindeyken, odak içerideyken ya da pencere arka plandayken süre durur.

## Taslaklar

- **A · Cam kart.** Arkadaş çevrimiçi kartının camı (`presence-toast.css`) her bildirimin tek malzemesi olur: sağ üstte, başlık düğmelerinin altında; türü renkli ikon kutusu söyler, altta ince bir süre çizgisi kısalır; en fazla 3 kart, gerisi "+2 bildirim daha". Bugüne en yakın, en az sürprizli yol.
- **B · Ada kapsülü.** Üst ortada, masaüstünde başlık çubuğundan, iPhone'da Dinamik Ada'nın kendisinden uzayan koyu mürekkep kapsül (her temada koyu); tür dolu renkli bir nokta, tek satır, tek eylem; üst üste gelenler desteye katlanır, üzerine gelince liste açılır; ilerleme kapsülün kendisini doldurur.
- **C · Köşe defteri.** Sağ altta, yazma kutusunun üstünde başlıklı kartlar (tür + zaman, düz cümle, gerçek düğmeler); süre soldaki renkli şeridin boşalmasıyla gösterilir; biriken eski bildirimler tek satıra katlanır, "Hepsini temizle" var; iPhone'da altta, başparmağa yakın.

## Bugün nasıl çiziliyor (envanter)

### 1. Ortak toast sistemi: `frontend/src/context/ToastContext.jsx`

`useToast().toast(message, type, meta)`; uygulama genelinde bileşenlerin büyük kısmı bunu kullanır (kabaca 120 `"error"`, 72 `"success"`, 12 `"info"`, 1 `"warning"`, 2 `"presence"` çağrısı).

- Yığın: `.toast-stack` sağ üstte (`styles/ui-polish.css`; glass-desktop'ta başlık çubuğu + 88 px aşağıda, Electron'da `titlebar.css` başlık çubuğunun altında, yerel uygulamada `native-app.css` güvenli alanın altında), z-index 100500.
- Kart: `.toast-item.toast-<type>`; simge (`CheckCircle2`, `XCircle`, `Info`, `AlertTriangle`), metin, x. Görünüm: `ui-polish.css` (renkli karışımlı zemin), `glass-desktop/surfaces.css` (ağır cam), `glass-desktop/light.css`, `frost.css` listeleri.
- Hareket: framer-motion, alttan 16 px + scale .96 ile giriş (yay `SPRINGS.default`), sağa 40 px ile çıkış (200 ms), kalanlar `layout`.
- Süre: varsayılan 4 sn (presence 4,5 sn), `meta.duration` ile değişir, 0 = kalıcı.

Türler:

| Tür | Nerede / örnek |
| --- | --- |
| `success` | "Sunucu ID'si kopyalandı", "Bağlantı kopyalandı", "Davet kopyalandı", kayıtlar, satın almalar |
| `error` | gönderme, yükleme, kaydetme, izin hataları; sunucu hata metni `serverMessage` ile çevrilir |
| `info` | davet merkezi bildirimleri, durum değişiklikleri |
| `warning` | tek kullanım (ör. mikrofon / ses uyarıları) |
| `presence` | arkadaş çevrimiçi; ayrı yığın `.presence-toasts` (`styles/presence-toast.css`), avatar + durum noktası + "Çevrimiçi", tıklayınca DM, x ile kapanır |
| Eylemli (`meta.actionLabel` + `meta.onOpen`) | `.toast-action` mavi düğme: "İzin ver" (mikrofon), "Geri al" (yönetici davet işlemleri, 9 sn), davet merkezi "Davetler" |
| Tıklanabilir (`meta.onOpen`, etiket yok) | geri bildirim yanıtı: kartın kendisi açar |
| Özel simge (`meta.icon`) | çağıran kendi simgesini verir |

### 2. iPhone yerel kapsül: `lib/nativeToast.js` + `ios/App/App/DescallToastPlugin.swift` (`DescallToastCapsule.swift`, `DescallToastLogic.swift`)

Arkadaş çevrimiçi bildirimi iPhone uygulamasında Dinamik Ada'nın altında yerel Liquid Glass kapsüldür ("X çevrimiçi", "Mesaj" eylemi, çift dokunuş DM açar, 3 sn). Eklenti yoksa web kartı yedektir.

### 3. Masaüstü güncelleme kartı: `components/ElectronUpdateToast.jsx` + `styles/update-toast.css` (`.eut-card`)

İndiriliyor / kuruluyor: üst ortada, tıklanmaz, alt kenarda marka renginde 3 px ilerleme çizgisi. Hazır: sağ altta hap ("Şimdi yükle"). Malzeme presence kartıyla aynı.

### 4. Kendi küçük toast'unu çizen yerler (ortak sisteme bağlı değil)

| Yer | Sınıf | Not |
| --- | --- | --- |
| Rozet işlemleri (`components/badges/BadgeToast.jsx`) | `.bp-toast` (`special-badges.css`) | alt ortada hap, rozet simgesi, "Geri al" ya da marka eylemi, hata tonu |
| Medya görüntüleyici (`chat/MessageMediaLightbox.jsx`) | `.mv-toast` (`messages.css`) | "Görsel kopyalandı" gibi, alt orta |
| Paylaşım sayfası (`share/SharePage.jsx`, `shareSheet.css`) | `.shs-toast` | üst orta, 2,6 sn |
| Arama sonu DesCoin (`descoin/CallCoinSummaryHost.jsx`) | kendi toast'u | özet kapatılınca "Geri al" eylemli bildirim, 6 sn |
| Yeni mağaza (`shop2/Shop2Market.jsx`) | `.s2-toasts` / `.s2-toast` | ton (info / ok / err), "Geri al", x; telefon varyantı |
| Başla panosu / ilk hafta (`onboarding/parts.jsx`) | `.onb-toasts` | DesCoin, rozet, bilgi, hata |
| Sunucu herkese açık sayfa (`servers/publicPage/PublicPageDesk.jsx`) | kendi toast'u | açıldı / geri alındı, "Geri al" |
| Duyurular (`announcements/AnnouncementLive.jsx`) | `.ann-toast` | öncelikli canlı duyuru kartı (daha büyük, toast'tan çok banner) |
| Yeniden etkileşim merkezi (`reengage/NotifyCenter.jsx`) | `.rg-toast` | panel içi bildirim satırı |
| Yönetici paneli bölümleri | `.as2-toast`, `.atk-toast`, `.alg-toast`, `.sc-toast`, `.sdk-toast`, `.slx-toast`, `.fb3-toast`, `.apf-toast` | her biri alt ortada kendi opak hapı; çoğunda ok / uyarı / hata tonu, bazılarında "Geri al" ve süre çubuğu (`.as2-toast-bar`) |

Kapsam dışı: işletim sistemi bildirimleri (Electron `notificationCard.cjs`, web push, APNs), "Rozet kazandın" kutlama penceresi, gelen arama kartları; bunlar toast değil.

### Taslağın kapsadığı türler

Başarılı, hata, bilgi, uyarı, eylemli (Geri al / Tekrar dene / İzin ver), tıklanabilir, arkadaş çevrimiçi, ilerleme (güncelleme), uzun iki satırlık metin, yığın. Seçilen taslak hayata geçerken yukarıdaki yerel toast'ların (rozet, mağaza, DesCoin, yönetici bölümleri) da aynı bileşene taşınması önerilir; böylece uygulamada tek bir bildirim dili kalır.
