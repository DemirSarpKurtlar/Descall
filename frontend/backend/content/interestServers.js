"use strict";

/**
 * The official interest servers (owner pick, Dec 2026, docs/design/interest-servers/README.md
 * section 2, first wave). Source of truth for backend/scripts/seedInterestServers.cjs, which
 * creates each server once (owned by the owner account `admin`, like "Descall Topluluk") and
 * writes its row in public.interest_servers. The app never reads this file at runtime: the
 * catalog table holds key -> server_id, tags, order, active and min_age.
 *
 * Server names, channel names and the welcome text are written in Turkish (the community's
 * language, same as Descall Topluluk); text channel names become ASCII slugs through
 * lib/serverTemplates.js cleanTextChannelName ("hoş-geldin" -> "hos-geldin").
 *
 * Game names appear as plain text only. Icons are abstract generated art
 * (lib/interestServers/art.mjs: gradient + shape), never a game's logo or picture.
 * No title of the retired game integration and no game of its publisher is listed here.
 *
 * tags: the answer ids (lib/interestServers/model.js GAMES / TOPICS / purposes) that point
 * at the server; the scoring itself lives in the model, the tags are stored with the
 * catalog row so an admin can see why a server is suggested.
 */

const WELCOME_RULES =
  "1) Saygılı ol, kimseyi aşağılama.\n2) Spam, reklam ve uygunsuz içerik yok.\n3) Kişisel bilgilerini (telefon, adres, şifre) paylaşma.\n4) Sorun görürsen bir yetkiliyi etiketle veya mesajı bildir.\n5) Descall Kullanım Şartları burada da geçerli.";

/** @type {Array<object>} */
const INTEREST_SERVERS = [
  {
    key: "help",
    name: "Descall Yardım",
    description: "Descall'da yeni misin, bir yerde takıldın ya da hata mı buldun? Burada sor, ekip ve gönüllüler cevaplasın.",
    order: 10,
    wave: 1,
    minAge: null,
    directoryCategory: "other",
    tags: ["help"],
    art: { hue: 168, shape: "rings" },
    welcome:
      "Descall Yardım'a hoş geldin! Takıldığın her şeyi #yardım-iste kanalında sorabilirsin; ekip ve gönüllüler genelde birkaç dakikada cevaplıyor. Bir hata bulduysan #hata-bildir, aklında bir fikir varsa #öneriler kanalı seni bekliyor. Canlı destek odasına da girebilirsin.",
    categories: [
      {
        name: "Başla",
        channels: [
          { name: "hoş-geldin", type: "text", topic: "Kendini tanıt, ne öğrenmek istediğini yaz.", welcome: true, readOnly: false },
          { name: "başlarken", type: "text", topic: "Descall'u adım adım öğren: arkadaş ekleme, sunucular, sesli sohbet.", readOnly: true },
          { name: "sık-sorulanlar", type: "text", topic: "En çok sorulan sorular ve cevapları.", readOnly: true },
        ],
      },
      {
        name: "Destek",
        channels: [
          { name: "yardım-iste", type: "text", topic: "Sorunu yaz: hangi cihaz, ne yaptın, ne oldu.", slowmodeSeconds: 10 },
          { name: "hata-bildir", type: "text", topic: "Bulduğun hatayı adım adım anlat, ekran görüntüsü ekle.", slowmodeSeconds: 10 },
          { name: "öneriler", type: "text", topic: "Descall'da görmek istediklerin." },
          { name: "Canlı destek", type: "voice" },
        ],
      },
    ],
  },
  {
    key: "meet",
    name: "Descall Tanışma",
    description: "Yeni insanlarla tanışmak isteyenlerin sunucusu: kendini tanıt, günün sorusuna cevap ver, kafede sohbete katıl.",
    order: 20,
    wave: 1,
    // Owner rule (Dec 2026): never shown to accounts under 18 or with no known birth date.
    minAge: 18,
    directoryCategory: "chat-friends",
    tags: ["purpose:people", "topic:chat"],
    art: { hue: 330, shape: "bubbles" },
    welcome:
      "Descall Tanışma'ya hoş geldin! #kendini-tanıt kanalında birkaç cümleyle kendinden bahset, #günün-sorusu kanalında her gün yeni bir soru var. Sesli sohbet için Kafe her zaman açık. Herkese saygılı ol; rahatsız olduğun bir şey olursa bir yetkiliyi etiketle.",
    categories: [
      {
        name: "Tanış",
        channels: [
          { name: "hoş-geldin", type: "text", topic: "Sunucunun kuralları ve nasıl tanışılır.", welcome: true, readOnly: true },
          { name: "kendini-tanıt", type: "text", topic: "Adın, nerelisin, nelerden hoşlanırsın?", slowmodeSeconds: 30 },
          { name: "genel-sohbet", type: "text", topic: "Her şey hakkında." },
          { name: "günün-sorusu", type: "text", topic: "Her gün yeni bir soru." },
          { name: "şehrinden-biri", type: "text", topic: "Aynı şehirden insanlarla tanış." },
        ],
      },
      {
        name: "Ses",
        channels: [
          { name: "Kafe", type: "voice" },
          { name: "Gece sohbeti", type: "voice" },
        ],
      },
    ],
  },
  {
    key: "shooter",
    name: "Descall Nişancı",
    description: "FPS ve battle royale oyuncuları: Counter-Strike 2, Apex Legends, Rainbow Six Siege, Fortnite, PUBG: Battlegrounds, Call of Duty. Takım arkadaşı ara, klip paylaş, sese gir.",
    order: 30,
    wave: 1,
    minAge: null,
    directoryCategory: "gaming-fps",
    tags: ["game:cs2", "game:apex", "game:r6", "game:fortnite", "game:pubg", "game:cod", "genre:shooter"],
    art: { hue: 6, shape: "target" },
    welcome:
      "Descall Nişancı'ya hoş geldin! Oyununun kanalına gir, takım arıyorsan #takım-ara kanalına oyun, rütbe ve mikrofon durumunu yaz. En iyi anlarını #klipler kanalında paylaş, Rekabet odalarında sese gir.",
    categories: [
      {
        name: "Başla",
        channels: [
          { name: "hoş-geldin", type: "text", topic: "Kurallar ve kendini tanıt.", welcome: true },
          { name: "takım-ara", type: "text", topic: "Oyun · rütbe · bölge · mikrofon var/yok.", slowmodeSeconds: 15 },
        ],
      },
      {
        name: "Oyunlar",
        channels: [
          { name: "cs2", type: "text", topic: "Counter-Strike 2 sohbeti." },
          { name: "apex", type: "text", topic: "Apex Legends sohbeti." },
          { name: "r6-siege", type: "text", topic: "Rainbow Six Siege sohbeti." },
          { name: "battle-royale", type: "text", topic: "Fortnite, PUBG: Battlegrounds, Call of Duty ve diğerleri." },
          { name: "klipler", type: "text", topic: "En iyi anların.", slowmodeSeconds: 5 },
        ],
      },
      {
        name: "Ses",
        channels: [
          { name: "Rekabet 1", type: "voice" },
          { name: "Rekabet 2", type: "voice" },
          { name: "Bekleme", type: "voice" },
        ],
      },
    ],
  },
  {
    key: "minecraft",
    name: "Descall Minecraft",
    description: "Minecraft (Java ve Bedrock) oyuncuları: survival, yapılar, redstone, modlar. Birlikte oynayacak birini bul.",
    order: 40,
    wave: 1,
    minAge: null,
    directoryCategory: "gaming-minecraft",
    tags: ["game:minecraft", "genre:sandbox"],
    art: { hue: 118, shape: "blocks" },
    welcome:
      "Descall Minecraft'a hoş geldin! Java mı Bedrock mu oynuyorsun, #hoş-geldin kanalında yaz. Yapılarını #yapılar kanalında göster, birlikte oynamak için #birlikte-oyna kanalına sunucu ve sürüm bilgisini bırak.",
    categories: [
      {
        name: "Başla",
        channels: [
          { name: "hoş-geldin", type: "text", topic: "Kendini tanıt: Java mı Bedrock mu?", welcome: true },
          { name: "birlikte-oyna", type: "text", topic: "Sürüm · mod · sunucu · ne zaman.", slowmodeSeconds: 15 },
        ],
      },
      {
        name: "Minecraft",
        channels: [
          { name: "survival", type: "text", topic: "Survival maceraları." },
          { name: "yapılar", type: "text", topic: "Yapılarını paylaş." },
          { name: "redstone", type: "text", topic: "Devreler ve makineler." },
          { name: "mod-ve-paketler", type: "text", topic: "Modlar, doku paketleri, shader'lar." },
        ],
      },
      {
        name: "Ses",
        channels: [
          { name: "Blok odası 1", type: "voice" },
          { name: "Blok odası 2", type: "voice" },
        ],
      },
    ],
  },
  {
    key: "mobile",
    name: "Descall Mobil Oyun",
    description: "Telefonda oynayanlar: PUBG Mobile, Brawl Stars, Clash Royale, Clash of Clans. Klan ve takım arkadaşı bul.",
    order: 50,
    wave: 1,
    minAge: null,
    directoryCategory: "gaming-other",
    tags: ["game:pubgm", "game:brawl", "game:clashroyale", "game:coc", "genre:mobile"],
    art: { hue: 38, shape: "phone" },
    welcome:
      "Descall Mobil Oyun'a hoş geldin! Oyununun kanalına gir, klan arıyorsan #klan-ara kanalına klan adını ve seviyeni yaz. Mobil lobi odasında birlikte oynayacak birini bulabilirsin.",
    categories: [
      {
        name: "Başla",
        channels: [
          { name: "hoş-geldin", type: "text", topic: "Hangi oyunları oynuyorsun?", welcome: true },
          { name: "takım-ara", type: "text", topic: "Oyun · seviye · ne zaman.", slowmodeSeconds: 15 },
          { name: "klan-ara", type: "text", topic: "Klan adı · seviye · kural.", slowmodeSeconds: 15 },
        ],
      },
      {
        name: "Oyunlar",
        channels: [
          { name: "pubg-mobile", type: "text", topic: "PUBG Mobile sohbeti." },
          { name: "brawl-stars", type: "text", topic: "Brawl Stars sohbeti." },
          { name: "clash", type: "text", topic: "Clash Royale ve Clash of Clans." },
          { name: "ekran-görüntüleri", type: "text", topic: "En iyi anların.", slowmodeSeconds: 5 },
        ],
      },
      { name: "Ses", channels: [{ name: "Mobil lobi", type: "voice" }] },
    ],
  },
  {
    key: "music",
    name: "Descall Müzik",
    description: "Dinleyen, çalan, üreten herkes: ne dinlediğini paylaş, kendi müziğini göster, birlikte dinle.",
    order: 60,
    wave: 1,
    minAge: null,
    directoryCategory: "music",
    tags: ["topic:music"],
    art: { hue: 268, shape: "wave" },
    welcome:
      "Descall Müzik'e hoş geldin! #ne-dinliyorsun kanalında şu an çalanı paylaş, kendi şarkılarını #kendi-müziğin kanalına bırak. Birlikte dinle odasında aynı şarkıyı dinleyip sohbet edebilirsin.",
    categories: [
      {
        name: "Başla",
        channels: [{ name: "hoş-geldin", type: "text", topic: "En sevdiğin üç şarkı?", welcome: true }],
      },
      {
        name: "Müzik",
        channels: [
          { name: "ne-dinliyorsun", type: "text", topic: "Şu an ne çalıyor?" },
          { name: "çalma-listeleri", type: "text", topic: "Listelerini paylaş." },
          { name: "kendi-müziğin", type: "text", topic: "Kendi şarkıların, kapakların.", slowmodeSeconds: 30 },
          { name: "prodüksiyon", type: "text", topic: "DAW, ekipman, miks." },
        ],
      },
      {
        name: "Ses",
        channels: [
          { name: "Birlikte dinle", type: "voice" },
          { name: "Karaoke sahnesi", type: "voice" },
        ],
      },
    ],
  },
  {
    key: "code",
    name: "Descall Yazılım",
    description: "Kod öğrenen ve yazanlar: başlangıç soruları, web, oyun geliştirme, projeler, iş ve staj.",
    order: 70,
    wave: 1,
    minAge: null,
    directoryCategory: "tech",
    tags: ["topic:tech"],
    art: { hue: 205, shape: "brackets" },
    welcome:
      "Descall Yazılım'a hoş geldin! Yeni başlıyorsan #başlangıç-soruları kanalında sormaktan çekinme. Projeni #proje-vitrini kanalında göster, Birlikte kodla odasında başkalarıyla çalış.",
    categories: [
      {
        name: "Başla",
        channels: [{ name: "hoş-geldin", type: "text", topic: "Hangi dilleri kullanıyorsun?", welcome: true }],
      },
      {
        name: "Yazılım",
        channels: [
          { name: "başlangıç-soruları", type: "text", topic: "Hiçbir soru küçük değil." },
          { name: "web", type: "text", topic: "Ön yüz, arka yüz, her şey." },
          { name: "oyun-geliştirme", type: "text", topic: "Motorlar, oyun fikirleri, prototipler." },
          { name: "proje-vitrini", type: "text", topic: "Yaptığın şeyi göster.", slowmodeSeconds: 30 },
          { name: "iş-ve-staj", type: "text", topic: "İlanlar ve tavsiyeler." },
        ],
      },
      { name: "Ses", channels: [{ name: "Birlikte kodla", type: "voice" }] },
    ],
  },
  {
    key: "anime",
    name: "Descall Anime",
    description: "Anime, manga, webtoon ve çizim: sezonun animeleri, öneriler, fan çizimleri, birlikte izle.",
    order: 80,
    wave: 1,
    minAge: null,
    directoryCategory: "anime",
    tags: ["topic:anime", "topic:art"],
    art: { hue: 300, shape: "stars" },
    welcome:
      "Descall Anime'ye hoş geldin! Bu sezon ne izliyorsun, #sezonun-animeleri kanalında yaz. Çizimlerini #fan-çizimleri kanalına bırak; spoiler vereceksen #spoiler kanalını kullan.",
    categories: [
      {
        name: "Başla",
        channels: [{ name: "hoş-geldin", type: "text", topic: "En sevdiğin anime?", welcome: true }],
      },
      {
        name: "Anime ve manga",
        channels: [
          { name: "sezonun-animeleri", type: "text", topic: "Bu sezon ne izliyorsun?" },
          { name: "manga-webtoon", type: "text", topic: "Okuduğun seriler." },
          { name: "öneriler", type: "text", topic: "Ne izlesem, ne okusam?" },
          { name: "fan-çizimleri", type: "text", topic: "Kendi çizimlerin.", slowmodeSeconds: 30 },
          { name: "spoiler", type: "text", topic: "Spoiler serbest, dikkat." },
        ],
      },
      { name: "Ses", channels: [{ name: "Birlikte izle", type: "voice" }] },
    ],
  },
  {
    key: "study",
    name: "Descall Ders",
    description: "YKS, LGS, KPSS ve üniversite: soru sor, pomodoro ile çalış, sessiz çalışma odalarında birlikte odaklan.",
    order: 90,
    wave: 1,
    minAge: null,
    directoryCategory: "study",
    tags: ["purpose:study", "topic:study"],
    art: { hue: 48, shape: "book" },
    welcome:
      "Descall Ders'e hoş geldin! Hangi sınava hazırlandığını #hoş-geldin kanalında yaz. Takıldığın soruyu #soru-sor kanalına fotoğrafıyla bırak; Sessiz çalışma odalarında birlikte odaklanabilirsin.",
    categories: [
      {
        name: "Başla",
        channels: [{ name: "hoş-geldin", type: "text", topic: "Hangi sınava hazırlanıyorsun?", welcome: true }],
      },
      {
        name: "Dersler",
        channels: [
          { name: "yks", type: "text", topic: "TYT ve AYT." },
          { name: "lgs", type: "text", topic: "LGS hazırlığı." },
          { name: "üniversite", type: "text", topic: "Bölümler, vizeler, finaller." },
          { name: "soru-sor", type: "text", topic: "Sorunun fotoğrafını ekle.", slowmodeSeconds: 15 },
          { name: "pomodoro", type: "text", topic: "25 dakika çalış, 5 dakika dinlen." },
        ],
      },
      {
        name: "Çalışma odaları",
        channels: [
          { name: "Sessiz çalışma 1", type: "voice" },
          { name: "Sessiz çalışma 2", type: "voice" },
          { name: "Sessiz çalışma 3", type: "voice" },
          { name: "Kamera açık", type: "voice" },
        ],
      },
    ],
  },
];

module.exports = { INTEREST_SERVERS, WELCOME_RULES };
