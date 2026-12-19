# Doğrudan ses linki (descall.com/v/<kod>)

Bir ses kanalına doğrudan götüren link: nereden kopyalandığı (kanal menüsü), linki açan kişinin gördüğü kart (giriş yapmamış / üye değil; kanal izinlerine saygılı) ve katılma anı.

## Taslak A · Davet kartı (`draft-a.html`, `draft-a.webp`)
Ses kanalına sağ tıklayınca "Ses bağlantısını kopyala" çıkıyor. Yan menüde geçerlilik, kullanım sayısı ve "sessiz başlat" seçiliyor. iPhone'da kanala uzun basınca aynı satır paylaşım sayfasını açıyor. Linki açan kişi, sunucu davetine benzeyen bir kart görüyor: kanal, şu an seste kimler var, kim konuşuyor, mikrofon denemesi. Tek tıkla hem sunucuya hem sese giriyor. Giriş yapmış ve üye olan kişi kartı görmeden doğrudan sese giriyor.
- Artı: Sunucu davetiyle aynı alışkanlık ve aynı güvenlik kuralları. Kart, seste kimin olduğunu göstererek karar vermeyi kolaylaştırıyor.
- Eksi: Bağlantıyı almak iki tık (menü ve yan menü). Kart herkese açık olduğu için seste kim var bilgisi dışarı çıkıyor (yalnızca adlar, ayarla kapatılabilir).

## Taslak B · Lobi ve kapı (`draft-b.html`, `draft-b.webp`)
Ses odasının başlığındaki "Bağlantı paylaş", QR kodlu bir pencere açıyor. Pencerede kimin doğrudan girebileceği seçiliyor: Herkes / Kapıyı çalsın / Üyeler. Süre ve kişi sınırı da var. "Kapıyı çalsın" seçilirse linki açan kişi bir lobide bekliyor (kendi önizlemesi, mikrofon göstergesi, seste kim var). İçeridekilere "Selin kapıda · İçeri al / Reddet" kartı gidiyor; biri karar verince kart herkesten kalkıyor.
- Artı: En güvenli seçenek. Tanımadığın biri linki bulsa bile kapıda kalıyor. QR ile telefondan anında katılım mümkün (masa başı, etkinlik).
- Eksi: Bir adım daha var; içeriden birinin onaylaması gerekiyor. En çok yeni işi bu taslak getiriyor: lobi sayfası, kapı olayları, zaman aşımları.

## Taslak C · Sohbette canlı kart (`draft-c.html`, `draft-c.webp`)
Ses kanalının üzerine gelince yanında küçük bir link düğmesi çıkıyor; tek tıkla kopyalanıyor. Link kanal başına bir tane ve kalıcı. Sohbete (DM, grup, kanal) yapıştırılınca canlı bir karta dönüşüyor: kim seste, kim konuşuyor, "Sese katıl". Üye ve giriş yapmış kişi tıklayınca ara sayfa yok: üstte 3 saniyelik "bağlanıyorsun" geri sayımı (Vazgeç) çıkıyor, sonra kişi doğrudan seste. Üye değilse iPhone'da tek bir alt sayfa açılıyor: "Sunucuya katıl ve sese gir".
- Artı: En hızlı yol: tek tık kopyala, tek tık katıl. Kart sohbette kalıyor ve kimin seste olduğu her an görünüyor.
- Eksi: Kalıcı linkte süre ve kişi sınırı yok; sızarsa bir yöneticinin sıfırlaması gerekiyor. Canlı kart için mesaj başına abonelik gerekiyor (çok kartlı sohbette yük).

## Teknik not
- **Repoda olanlar:**
  - Sunucu davetleri: `server_invites`, `/servers/join/<kod>`, `publicInviteUrl`.
  - Herkese açık önizleme `GET /servers/invites/:code` (isteğe bağlı oturum, IP başına sınır).
  - `ServerInviteLanding` ve giriş / kayıt sonrası kodu saklama: `descall:pendingServerInvite`, `save/take/peek/clearPendingLanding`.
  - Katılım kuralları: `insertJoinMembership`, ban yeniden kontrolü, `rejectJoinRate`, kural ekranı (`rules_pending`).
  - Ses kanalı izinleri: VIEW + CONNECT, `resolveChannelPermissions`; kanal doluysa ses sınırı.
  - Derin linkler: `deepLinks.js`, `descall://`, universal link ve AASA. Cloudflare Pages yönlendirmesi `public/_worker.js`.
  - Katılma anı için `useServerVoice` join ve kanal açma (`inviteLandingChannel`).
- **Backend:**
  - Davet satırına `channel_id` (ve B için `entry_mode` herkes / kapı / üyeler) eklenir.
  - `/v/:code` için önizleme: kanal adı, seste olanların yalnızca adı / avatarı, kanal görünür değilse ya da izin yoksa neden kodu.
  - Katılırken önce sunucu üyeliği, sonra kanal VIEW + CONNECT kontrolü yapılır. Link izinleri aşmaz: yetkisi olmayan kişi sunucuya katılır ama kanala giremez ve nedenini görür.
  - B için kapı olayları (`voice:knock`, karar, 2 dk zaman aşımı) yalnızca kanalı görebilen ve taşıma yetkisi olanlara gider.
  - C için kanal başına kalıcı kod ve "sıfırla", ayrıca mesajdaki linkin sunucuda canlı karta çözülmesi (seste kim var bilgisi yalnızca kanalı görebilenlere).
- **İstemci:**
  - `deepLinks.js` / `serverInviteRoute.js` içine `/v/<kod>` yolu ve `_worker.js` + `vercel.json` + `server.js` SPA yolu eklenir. AASA'ya yeni bileşen girer.
  - Kart / lobi bileşenleri, kopyalama menü satırı (`serverContextMenu.js` modeli) ve geri sayım kapsülü.
  - Mikrofon testi yalnızca kullanıcı dokununca başlar (`micStartup.selftest.mjs` kuralı).
