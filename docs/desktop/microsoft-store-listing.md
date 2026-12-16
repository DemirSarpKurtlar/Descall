# Microsoft Store listing (Descall, Store ID 9P0RB0CH834V)

Copy into Partner Center > Descall > Submission > Store listings (Türkçe, English (United States)).
Adapted from `appstore/metadata.json` for the Windows app (no iPhone-only lines). Screenshots:
`/mnt/project-files/descall-report/microsoft-store/ekran-goruntuleri/` (1440 x 900, desktop app).

## Türkçe (tr-TR)

**Açıklama**

Descall; arkadaşlarınla, ekibinle ve topluluklarınla mesajlaşıp konuşabileceğin bir sohbet ve arama uygulamasıdır. Birebir mesajlardan kalabalık grup aramalarına ve sunuculara kadar tüm konuşmaların tek yerde.

MESAJLAŞMA
• Arkadaşlarınla birebir özel mesajlar ve grup sohbetleri
• Fotoğraf, video, dosya, GIF ve emoji paylaşımı
• Sesli mesaj kaydedip gönderme
• Mesajlara emojiyle tepki verme, yanıtlama, düzenleme ve sabitleme
• Yeni mesajlar ve aramalar için bildirimler

SESLİ VE GÖRÜNTÜLÜ ARAMA
• Arkadaşlarınla birebir sesli ve görüntülü aramalar
• Grup sohbetlerinde tüm ekibinle sesli veya görüntülü grup araması
• Ekran paylaşımı
• Bas-konuş ve mikrofon, kulaklık, kamera ayarları

SUNUCULAR VE TOPLULUKLAR
• Kendi sunucunu kur; metin kanalları ve sesli odalar oluştur
• Kanalları kategorilerle düzenle, rollerle yetki ver
• Sunucu sahipleri için üyeyi atma, yasaklama, susturma ve mesaj silme araçları
• Herkese açık sunucuları keşfet veya davet bağlantısıyla katıl

ARKADAŞLAR VE PROFİL
• Arkadaş ekle; kimin çevrimiçi olduğunu gör
• Profil fotoğrafı, banner, hakkımda yazısı ve durum mesajıyla profilini kendine göre düzenle

WINDOWS UYGULAMASI
• Sistem tepsisinde çalışır, istersen Windows ile birlikte başlar
• Güncellemeler Microsoft Store üzerinden kendiliğinden gelir

GÜVENLİK VE KONTROL
• Kullanıcıları engelle; uygunsuz mesajları ve kullanıcıları uygulama içinden bildir
• Aramalar hiçbir zaman kaydedilmez
• İki adımlı doğrulama, etkin oturumları görme ve uzaktan kapatma
• Hesabını istediğin zaman Ayarlar'dan silebilirsin

Descall 13 yaş ve üzeri kullanıcılar içindir.

**Kısa açıklama**: Arkadaşlarınla mesajlaş, sesli ve görüntülü aramaya geç, sesli odaları olan kendi sunucunu kur.

**Ürün özellikleri** (her satır ayrı kutu)
- Birebir mesajlar ve grup sohbetleri
- Sesli ve görüntülü birebir ve grup aramaları
- Ekran paylaşımı
- Metin kanalları ve sesli odaları olan sunucular
- Roller ve moderasyon araçları
- Bas-konuş
- Sistem tepsisinde çalışma

**Arama terimleri** (en fazla 7): sohbet, sesli arama, görüntülü arama, sunucu, ekran paylaşımı, arkadaş, topluluk

## English (en-US)

**Description**

Descall is a chat and calling app for talking with your friends, your squad and your communities. From one-on-one messages to busy group calls and servers, all your conversations live in one place.

MESSAGING
• Private one-on-one messages and group chats with friends
• Share photos, videos, files, GIFs and emoji
• Record and send voice messages
• React with emoji, reply to, edit and pin messages
• Notifications for new messages and calls

VOICE AND VIDEO CALLS
• One-on-one voice and video calls with friends
• Group voice or video calls with your whole crew in a group chat
• Screen sharing
• Push to talk, plus microphone, headset and camera settings

SERVERS AND COMMUNITIES
• Create your own server with text channels and voice rooms
• Organize channels into categories and manage permissions with roles
• Kick, ban, timeout and message-deletion tools for server owners
• Discover public servers or join with an invite link

FRIENDS AND PROFILE
• Add friends and see who is online
• Make your profile yours with a photo, banner, bio and status

WINDOWS APP
• Runs in the system tray and, if you like, starts with Windows
• Updates arrive automatically through the Microsoft Store

SAFETY AND CONTROL
• Block users; report objectionable messages and users from inside the app
• Calls are never recorded
• Two-step verification, plus a list of active sessions you can sign out remotely
• Delete your account at any time from Settings

Descall is intended for users aged 13 and over.

**Short description**: Message your friends, jump into voice and video calls and build your own server with voice rooms.

**Product features**
- One-on-one messages and group chats
- One-on-one and group voice and video calls
- Screen sharing
- Servers with text channels and voice rooms
- Roles and moderation tools
- Push to talk
- Runs in the system tray

**Search terms**: chat, voice chat, video call, servers, screen share, friends, community

## Properties

- Category: Social. Privacy policy: https://descall.com/privacy. Website: https://descall.com.
  Support contact: https://descall.com/contact.
- Pricing: Free, all markets.

## Submission options > restricted capabilities (runFullTrust justification)

EN: Descall is a Win32 desktop app (Tauri 2 / WebView2) packaged with the desktop bridge. It
needs full trust to run its desktop features: the system tray, global push-to-talk and other
user-chosen keyboard shortcuts, screen and window capture for screen sharing (a helper process
in the package), and Windows toast notifications with inline reply.

## Notes for certification

Sign-in is required. Give the testers a working Descall test account here (username +
password) so they can open chats, servers and calls. The app updates only through the Store.
