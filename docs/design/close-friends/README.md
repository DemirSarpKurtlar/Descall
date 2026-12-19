# Yakın arkadaşlar listesi — taslaklar

Her taslak tek sayfada masaüstü (1440x900) ve iPhone (393x852) ekranlarını yan yana gösterir. Görseller: `draft-a.webp`, `draft-b.webp`, `draft-c.webp`.

## A · Instagram gibi
Hikâye halkası yerinde kalır: yakın arkadaşa paylaşılan hikâye yeşil halkayla, herkese açık olan gökkuşağıyla, görülen gri halkayla gösterilir. Hikâye oluştururken "Herkes / Yakın arkadaşlar" kartlarından biri seçilir, iPhone'da iki ayrı buton var. Liste tek bir pencereden yönetilir, hover kartı ve sağ tık menüsünde de "Yakın arkadaşlara ekle/çıkar" bulunur.
- Artısı: kullanıcının zaten bildiği bir kalıp. En az yeni ekran gerektiren taslak.
- Eksisi: yalnızca hikâyeyi kapsar, aktivite görünürlüğüne genişletmek ayrı bir iş.

## B · Çevreler
Arkadaşlar › Yakın arkadaşlar sayfasında sürükle-bırak bir pano var. Yanında "Kim neyi görür" tablosu bulunur: hikâye, aktivite ve durum için Arkadaşlar / Yakın arkadaşlar / Kimse seçilir. Hikâye oluştururken iki büyük kitle kartı çıkar. Profilde "Yakınlara ekle" butonu ve yıldız rozeti var.
- Artısı: gizlilik tek yerden ve açıkça yönetilir, aktivite de aynı modele girer.
- Eksisi: en çok ayar ekranı olan taslak. Tablo ve Gizlilik sekmesi önizlemesinin hep aynı kuralı göstermesi gerekir.

## C · Yakın çevre alanı
Sohbet sütununda sabitlenmiş yeşil bir şerit var. Ayrıca yakın arkadaşların hikâye, ses, oyun ve müzik durumlarını karolarla gösteren bir "Yakın arkadaşların" alanı bulunur. Hikâye oluştururken "Yalnızca yakın arkadaşlar" anahtarı ve sağdan açılan bir çekmece çıkar (9/50 kapasite, sıralama, yıldız). iPhone'da bu çekmece alttan açılan bir sayfa olur.
- Artısı: listeyi her gün kullanılan bir alana çevirir ve en "sosyal" hissi veren taslak budur.
- Eksisi: yeni bir ana alan demek. Canlı durumlar için ek socket akışı gerekir.

## Teknik not
- Var olanlar: uygulama içi hikâyeler (`backend/lib/stories/`, `routes/stories.js`, istemcide `src/lib/stories/`, `StoryRing`) var; görünürlük kontrolü sunucuda yapılıyor (görünmeyen hikâye 404 döner). Tek gizlilik kural modülü `backend/lib/privacyRules.mjs` (`previewFor()`) hem sunucuda hem Gizlilik sekmesi önizlemesinde kullanılıyor. Arkadaşlıklar `friendships` tablosunda tutuluyor. AGENTS.md'ye göre bugün "yakın arkadaş" diye bir kavram yok.
- Yeni iş:
  - `close_friends (owner_id, friend_id, created_at)` tablosu (yalnızca kabul edilmiş arkadaşlar, en fazla 50 kişi). Listeye eklenen kişiye bildirim gönderilmez.
  - Hikâye satırına `audience` (all | close) alanı. Feed, `user/:id` ve socket `story:new` hedefleri buna göre süzülmeli.
  - Halka için yeni bir durum: `useStoryRing` için "close-unseen".
  - B ve C seçilirse `privacyRules.mjs` dosyasına "close" katmanı eklenmeli. Böylece önizleme ile sunucu yine aynı kuralı kullanır.
  - Arkadaşlıktan çıkma ve engelleme kişiyi listeden otomatik siler.
  - KVKK dışa aktarımına bu liste de eklenmeli.
