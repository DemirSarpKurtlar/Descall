# Arkadaşlık yıl dönümü — taslaklar

Her taslak tek sayfada masaüstü (1440x900) ve iPhone (393x852) ekranlarını yan yana gösterir. Görseller: `draft-a.webp`, `draft-b.webp`, `draft-c.webp`.

## A · Sohbet içi anı kartı
Yıl dönümü günü DM'de "1 yıl" kartı çıkar: mesaj sayısı, seste geçen saat, en uzun seri, ortak sunucu sayısı ve ilk mesaj. "Kutla" dendiğinde sohbete tek satır düşer. Bildirim gelir, Ayarlar › Bildirimler'de bir anahtar var. Profilde ve hover kartta "... tarihinden beri arkadaşsınız" satırı bulunur.
- Artısı: tek kart ve tek satırla en sade taslak, mevcut sohbet akışına oturur.
- Eksisi: paylaşılabilir bir hikâye kartı yalnızca bir buton olarak kalır.

## B · Hatıra özeti
Kartın yerini, yıllık özet gibi çalışan bir oynatıcı alır. Kaydırmalı sayfalarda kapak, "63 saat" ve aylık grafik, "İlk mesajınız" gösterilir. DM'de "özetiniz hazır" giriş kartı ve kilit ekranı bildirimi var. 9:16 hikâye kartı paylaşım penceresinden çıkar.
- Artısı: en etkileyici taslak ve en çok paylaşılacak olanı.
- Eksisi: en çok veri ve en çok tasarım işi bu taslakta. Sayıların doğru ve gizliliğe uygun olması kritik.

## C · Madalya ve zaman çizelgesi
Profile "Arkadaşlığınız" sekmesi eklenir: 1 ay, 1 yıl, 2 yıl gibi madalyalar ve önemli anların zaman çizelgesi. DM başlığında madalya, sabitlenebilir bir kart ve hover kart var. iPhone'da "Bu hafta yıl dönümleri" kutusu ve madalyalı bir hikâye kartı bulunur.
- Artısı: yıllar boyunca biriken bir koleksiyon olur ve geri dönmek için bir sebep yaratır.
- Eksisi: profile yeni bir sekme ekler. Zaman çizelgesindeki her an için ayrı bir veri kaynağı gerekir.

## Teknik not
- Var olanlar:
  - Arkadaşlığın başlangıç tarihi `friendships.created_at` (istek kabul edildiğinde yazılan satır). Ayrı bir `accepted_at` sütunu yok.
  - Seri bilgisi `shared_streaks` ve `backend/lib/dmStreaks/` içinde.
  - Ses süresi için `callCoinSessions` ve DM / grup arama özetleri (`lib/callSummary.js`) var.
  - Hikâye videosu ve görseli için `src/lib/storyShare.js`, `storyRender.js` ve `storyEncode.js` (5 sn MP4 + PNG) hazır. Uygulama içi hikâye yolu da var.
  - Madalyalar için `backend/lib/specialBadges.js` ve `autoBadges` mevcut.
  - Bildirim süpürücüsü için `dmStreaks/notify.js` kalıbı kullanılabilir.
- Yeni iş:
  - İstanbul gününe göre 1 ay ve tam yılları bulan lider-tek bir süpürücü (her eşik için çift başına bir kez; `friendship_milestones` tablosuyla talep edilir).
  - Sayılar için mesaj içeriğine dokunmayan, yalnızca sayan özet sorguları (DM metaverisi, ses süresi, seri, ortak sunucular) ve önbellek.
  - İlk mesaj yalnızca o iki kişiye ve sunucuda veritabanından okunmalı, istemciden asla alınmamalı.
  - Arkadaşlıktan çıkıp yeniden ekleyen çiftin sayacı sıfırdan başlar.
  - Bildirim ayarı tek bir anahtar olabilir (`users` veya bildirim tercihleri).
