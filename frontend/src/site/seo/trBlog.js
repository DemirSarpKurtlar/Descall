/**
 * Turkish versions of the English blog posts. Same slugs under /tr/blog/*,
 * hreflang-paired with /blog/*. Each body follows its English post section by section
 * (seo/blogBodies.js) in the informal "sen" form; keep them in step. Five posts were merged into stronger pages in
 * Nov 2026 (seo/mergedPages.js); their /tr/blog URLs 301 to the Turkish hubs. On 20 Dec 2026
 * the Turkish best-discord-alternatives-2026 and discord-competitors posts were merged into
 * /tr/discord-alternatifleri (their unique sections live there, seo/trLandings.js); the
 * English posts have no Turkish twin since.
 */

import { TR_GUIDE_BODIES, TR_GUIDE_FAQ } from "./trGuideBodies.js";

export { TR_BLOG_META as TR_BLOG_POSTS } from "./trMeta.js";

export const TR_BLOG_BODIES = {
  ...TR_GUIDE_BODIES,
  "leave-nitro-keep-voice-chat": {
    sections: [
      {
        h: "Gruplar neden Nitro’ya para ödemeye başlıyor?",
        p: "Çoğu arkadaş grubu oturup abone olmaya karar vermez. Biri bir ayrıcalık için Nitro alır, bir başkası ona uyar ve bir yıl sonra birkaç kişi, ücretsiz sahip olabilecekleri bir sesli sohbet için her ay ödeme yapıyordur. Ekstralarını kullanıyorsan Nitro makul bir ürün. Asıl sorulması gereken, grubunun bu ekstraları gerçekten kullanıp kullanmadığı; yoksa esas olarak konuşmak, ekran paylaşmak ve bir sohbeti sürdürmek mi istediğiniz.",
      },
      {
        h: "Grubunun gerçekte neyi kullandığına bak",
        p: "Sunucunu aç ve son bir aya dürüstçe bak. Hangi kanallarda mesaj vardı, kimler sese katıldı, ne sıklıkla biri ekran paylaştı ve ücretli ayrıcalıkları fark eden oldu mu? Çoğu grup cevabın kısa olduğunu görür: bir grup sohbeti, bir iki ses odası, ara sıra bir yayın ve bolca caps. Ödeme yapanlara da sor; çoğu zaman geçen hafta kullandıkları tek bir ayrıcalığı bile sayamazlar. Bu kısa liste senin gerçek ihtiyacın ve bir alternatifin karşılaması gereken tek şey de o.",
      },
      {
        h: "Descall’da ücretsiz kalanlar",
        p: "Descall her akşam kullandığın parçaları ücretsiz tutuyor. Özel mesajlar, grup sohbetleri, rol ve kanallı sunucular, bire bir ve grup halinde sesli ve görüntülü aramalar, sunucu ses kanalları ve ekran paylaşımı tamamen ücretsiz. Tüm mesaj geçmişinde arama, yanıtlar, tepkiler, anketler, sabitlenmiş mesajlar ve sesli mesajlar da buna dahil. Arama yapmak, ekran paylaşmak ya da sunucu yönetmek için üyelik gerekmiyor. Grup ekran paylaşımı yaklaşık 1080p ve saniyede 30 kare civarında başlıyor; daha hafif ya da daha net bir yayın gerekirse ön ayarlar var ve aramadaki herkes için aynı kurallar geçerli.",
      },
      {
        h: "Kozmetikler nereye oturuyor?",
        p: "Nitro’nun keyfinin bir kısmı daha güzel bir profilse, Descall’da bunun için isteğe bağlı bir mağaza var. Profil afişleri, kart renkleri, isim efektleri, avatar efektleri ve ülke bayrakları seçebilirsin. Bunlar aylık bir abonelikle değil, uygulamayı kullanarak kazandığın DesCoin ile alınıyor. Mağazadaki hiçbir şey aramaların sesini ya da bir sunucuda neler yapabileceğini değiştirmiyor; mağazaya hiç dokunmayan arkadaşların hiçbir şey kaçırmıyor.",
      },
      {
        h: "Descall+ ve Ultra neler ekliyor?",
        p: "Descall’da ayrıca isteğe bağlı iki üyelik var: Descall+ ve Descall Ultra. Çoğu masaüstü uygulaması için olan ek araçlar sunuyorlar: mini mod ve her zaman üstte kalan pencereler, genel sessize alma ve bas-konuş, bildirim geçmişi ve odak modu, gürültü kapısı gibi ses araçları. Ultra bunların üstüne masaüstü widget’ları, bir komut merkezi ve çalışma alanı profilleri ekliyor. Konuşmak, ekran paylaşmak ya da sunucu yönetmek için hiçbirine ihtiyacın yok; grubun bunları tamamen görmezden gelebilir. Üyelikler şimdilik Descall ekibi tarafından ve kodlarla veriliyor; yayımlanmış bir fiyat yok.",
      },
      {
        h: "Birinci hafta: akşam aramasını taşı",
        p: "Her şeyi bir anda taşımaya çalışma. En önemli alışkanlığı seç, genelde bu akşamki sesli aramadır, ve bir hafta boyunca onu Descall’da yap. Hesap açın, birbirinizi arkadaş olarak ekleyin ve insanlar çevrimiçi olunca bir grup araması başlatın. Ekran paylaşımını her zamanki gibi kullan. Yeni alışkanlık oturana kadar kimse kendini dışarıda kalmış hissetmesin diye eski uygulamayı arka planda açık tutabilirsin.",
      },
      {
        h: "İkinci hafta: sunucuyu taşı",
        p: "Arama normal gelmeye başlayınca sunucunu yeniden kur. Bir şablondan başla, kanalları eskisine göre yeniden adlandır, iki üç rol oluştur ve davet kodunu eski grup sohbetinde paylaş. Discord geçmişini içe aktaran bir araç olmadığı için sabitlenmiş bağlantıları ve önemli notları elle taşı. İkinci haftanın sonunda çoğu grup, arama için günlerdir kimsenin Discord’u açmadığını fark ediyor.",
      },
      {
        h: "Dürüst olalım: nelerden vazgeçiyorsun?",
        p: "Descall, Discord’dan daha küçük ve daha yeni. Bot pazarı yok; müzik botuna ya da özel bir moderasyon botuna dayanan bir grup bunları özleyecek. Devasa bir herkese açık sunucu dizini de yok ve eski mesaj geçmişin Discord’da kalıyor. Bunlar grubun için çok önemliyse, onlar için ücretsiz bir Discord hesabı tut ve sadece özel aramaları taşı. Aboneliği bırakmak hiçbir şeyi silmeyi gerektirmiyor.",
      },
      {
        h: "Direnenleri ikna etmek",
        p: "Her grupta bir uygulama daha kurmak istemeyen biri vardır. Ona web bağlantısını, yani descall.com/app adresini gönder; bir dakika içinde tarayıcıdan aramaya katılabilsin. iPhone, iPad veya Android kullanan arkadaşlar mobil uygulamayı sonra kurabilir; uzun oturumlar için de Windows uygulaması var. Grubunda Türkiye’de yaşayan biri varsa: haberlere göre Discord’a Türkiye’den erişim 9 Ekim 2024’te mahkeme kararıyla engellendi (durum değişmiş olabilir; tarihli kaynaklar “Discord açıldı mı?” sayfasında). Descall, o arkadaşının belki de ihtiyaç duyduğu dolambaçlı çözümleri ortadan kaldırıyor.",
      },
      {
        h: "İptali kendi takviminle yap",
        p: "Nitro’yu ilk gün iptal etmene gerek yok. Taşınmayı denerken mevcut dönemin dolmasını bekle. Yenileme tarihi geldiğinde, o ay arama için hâlâ Discord’u açan biri olup olmadığına bak. Yoksa iptal et ve takip ettiğin herkese açık sunucular için ücretsiz hesabını tut. Sesli akşamlarınız aynı kalır ve gruptan kimse artık onlar için para ödemez.",
      },
    ],
  },
};

export const TR_BLOG_FAQ_BY_SLUG = {
  ...TR_GUIDE_FAQ,
  "leave-nitro-keep-voice-chat": [
    { q: "Nitro’yu bırakıp grup sesini koruyabilir miyim?", a: "Evet. Descall’da ses, görüntü ve ekran paylaşımı ücretsiz. Kozmetikler ve Descall+ / Ultra üyelikleri isteğe bağlı; hiçbiri aramaları kilitlemiyor." },
    { q: "Descall’da ücretli abonelik var mı?", a: "Descall+ ve Descall Ultra adında isteğe bağlı iki üyelik var; ek masaüstü ve verimlilik araçları sunuyorlar. Şimdilik Descall ekibi tarafından ve kodlarla veriliyorlar, yayımlanmış bir fiyat yok. Sohbet, ses, görüntü ve ekran paylaşımı için üyelik gerekmez." },
    { q: "Bir arkadaş grubunun taşınması ne kadar sürer?", a: "Çekirdek ekibi davet et, şablondan küçük bir sunucu kur ve abonelik alışkanlığını bırakmadan önce iki hafta boyunca sesli akşamları Descall’da yap." },
    { q: "Eski sohbet geçmişim ne olacak?", a: "Eski platformda olduğu gibi kalır; Descall’a otomatik aktarılmaz." },
  ],
};
