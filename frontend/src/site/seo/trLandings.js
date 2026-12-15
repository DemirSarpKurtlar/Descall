/**
 * Turkish landing pages under /tr/*. Written in Turkish (not machine-swapped
 * EN copy). Only claim what Descall ships today: DMs, groups, servers with
 * roles/channels/templates, voice/video calls, screen share with quality
 * presets, noise suppression, Windows/iPhone and iPad/Android/web, Turkish UI,
 * free core features; optional Descall+ / Ultra memberships (extra desktop and
 * productivity tools, no published prices) and optional DesCoin cosmetics. No E2E claim.
 *
 * Shape: { path, title, description, kicker, h1, lead, updated?, sections:
 * [{ h, p: string[], list?: string[], table?: { head: string[], rows: string[][] } }], faq: [{q,a}],
 * related: [{to,label}] }
 */

import { TR_LANDING_META, DISCORD_TR_STATUS_MONTH } from "./trMeta.js";
import { TR_LANDINGS_NOV13 } from "./trLandingsNov13.js";
import { SYSTEM_REQUIREMENTS } from "./trSystemRequirements.js";

export const TR_LANDING_UPDATED = "2026-10-17";

/**
 * "Discord açıldı mı?" is evergreen: no month in the title. We do not test access from
 * Turkey ourselves and the owner has not confirmed the status, so the page only reports
 * what dated public sources said. Every month: read the latest reliable reports (BTK
 * notice, ministers' statements, national news), then
 *   - set DISCORD_TR_STATUS_MONTH (seo/trMeta.js, the description answers with it too) to
 *     the month of the latest public report the page cites,
 *   - add or update the dated entry in the "Zaman çizelgesi" list (EXTRA sections below),
 *   - move DISCORD_TR_STATUS_CHECKED to the day you reviewed the sources (Article
 *     dateModified, the visible page date and the sitemap lastmod follow).
 * First published 2026-10-17.
 */
export const DISCORD_TR_STATUS_PUBLISHED = "2026-10-17";
export const DISCORD_TR_STATUS_CHECKED = "2026-11-06";
const REVIEWED = "6 Kasım 2026";
/** Month of the latest public report cited on the page (not a live access test). */
const CHECKED = DISCORD_TR_STATUS_MONTH;

const RELATED_CORE = [
  { to: "/tr/discord-alternatifi", label: "Discord alternatifi" },
  { to: "/tr/discord-alternatifleri", label: "Discord alternatifleri karşılaştırması" },
  { to: "/tr/discord-acildi-mi", label: "Discord açıldı mı?" },
  { to: "/tr/turk-sohbet-uygulamasi", label: "Türkiye’de geliştirilen sohbet uygulaması" },
  { to: "/tr/discord-yerine-ne-kullanilir", label: "Discord yerine ne kullanılır?" },
  { to: "/tr/sesli-sohbet-uygulamasi", label: "Sesli sohbet uygulaması" },
  { to: "/tr/oyuncu-sohbet-uygulamasi", label: "Oyuncu sohbet uygulaması" },
  { to: "/tr/compare/discord", label: "Discord mu Descall mı?" },
  { to: "/tr/blog", label: "Türkçe rehberler" },
  { to: "/tr/download", label: "Descall’ı indir" },
];

/** Turkish how-to guides (seo/trGuideBodies.js), linked from the landings they fit. */
const TR_GUIDES = {
  screen: { to: "/tr/blog/screen-share-with-friends", label: "Ekran paylaşımı rehberi" },
  study: { to: "/tr/blog/online-study-group-voice-chat", label: "Online ders çalışma grubu kurmak" },
  mic: { to: "/tr/blog/better-mic-sound-voice-chat", label: "Sesli sohbette mikrofon sesini iyileştirmek" },
  server: { to: "/tr/blog/set-up-a-community-server", label: "Topluluk sunucusu kurmak" },
  privacy: { to: "/tr/blog/private-group-chat-guide", label: "Grup sohbetin ne kadar gizli?" },
  devices: { to: "/tr/blog/descall-on-every-device", label: "Hangi Descall uygulamasını kullanmalı?" },
  // Nov 8 2026 guides (seo/trGuideBodies.js).
  migrate: { to: "/tr/blog/move-discord-community-to-descall", label: "Discord topluluğunu Descall’a taşımak" },
  voice: { to: "/tr/blog/descall-voice-settings-guide", label: "Descall ses ayarları rehberi" },
  team: { to: "/tr/blog/game-team-voice-setup", label: "Oyun takımı için sesli sohbet kurulumu" },
  classes: { to: "/tr/blog/screen-share-online-classes", label: "Online ders ve çalışma grubunda ekran paylaşımı" },
  // Nov 13 2026 landings (seo/trLandingsNov13.js), linked from the money pages they fit.
  program: { to: "/tr/sesli-sohbet-programi", label: "Oyun için sesli sohbet programı" },
  teamspeak: { to: "/tr/teamspeak-alternatifi", label: "TeamSpeak alternatifi" },
  screenProgram: { to: "/tr/ekran-paylasimi-programi", label: "Ekran paylaşımı programı" },
  group: { to: "/tr/ucretsiz-grup-sesli-arama", label: "Ücretsiz grup sesli arama" },
  minecraft: { to: "/tr/minecraft-sesli-sohbet", label: "Minecraft sesli sohbet" },
  cs2: { to: "/tr/cs2-sesli-sohbet", label: "CS2 sesli sohbet" },
  lol: { to: "/tr/lol-sesli-sohbet", label: "League of Legends sesli sohbet" },
  pubg: { to: "/tr/pubg-mobile-sesli-sohbet", label: "PUBG Mobile sesli sohbet" },
};

function related(self, guides = []) {
  return [...guides.map((g) => TR_GUIDES[g]), ...RELATED_CORE.filter((l) => l.to !== self)];
}

/*
 * Answers people search for on the money pages (Nov 13 2026): system requirements, does it
 * work in Türkiye without a VPN, is it safe. Descall's own service only: we never say
 * anything here about access to Discord (that stays on /tr/discord-acildi-mi).
 */
const SECTION_SYSTEM = {
  h: "Sistem gereksinimleri",
  p: ["Descall bugün şu cihazlarda çalışıyor; hepsi aynı ücretsiz hesabı kullanır:"],
  list: SYSTEM_REQUIREMENTS,
};
const SECTION_NO_VPN = {
  h: "Türkiye’de VPN olmadan çalışır mı?",
  p: [
    "Evet. Descall Türkiye’de geliştirilir ve descall.com, Windows uygulaması, App Store’daki iPhone ve iPad uygulaması, Android uygulaması ve tarayıcı sürümü Türkiye’den doğrudan açılır; VPN ya da DNS ayarı gerekmez. Sesli ve görüntülü aramalar, doğrudan bağlantının kurulamadığı katı ev, yurt ya da okul ağlarında aktarma sunucularına geçer, bu yüzden çoğu ağdan bağlanabilirsin.",
  ],
};

/** Short label of a Turkish landing for breadcrumbs and hub lists. */
export function trLandingLabel(page) {
  return page.short || page.h1.split(":")[0].trim();
}

export const TR_LANDINGS = {
  "/tr/discord-alternatifi": {
    path: "/tr/discord-alternatifi",
    kicker: "Türkiye · Discord alternatifi",
    h1: "Discord alternatifi Descall: Türk yapımı, ücretsiz ses, sunucu ve ekran paylaşımı",
    // Breadcrumb / hub-list label.
    short: "Discord alternatifi",
    lead:
      "Türk yapımı, yerli bir Discord alternatifi mi arıyorsun? Descall, arkadaş grupları, klanlar, sınıflar ve küçük topluluklar için Türkiye’de geliştirilen ücretsiz bir sohbet uygulamasıdır; Türkiye’den VPN gerekmeden açılır ve Windows, iPhone, Android ve tarayıcıda çalışır. Sunucularını roller ve kanallarla kurarsın, sesli ve görüntülü konuşursun, ekranını paylaşırsın ve hazır oyun şablonlarıyla sunucunu dakikalar içinde kurarsın. Temel iletişim için abonelik yoktur; arayüz tamamen Türkçedir.",
    sections: [
      {
        h: "Neden bu kadar çok kişi Discord alternatifi arıyor?",
        p: [
          `Türkiye’de Discord’a erişim, 9 Ekim 2024’te verilen mahkeme kararıyla engellendi; ${CHECKED} tarihli haberlere göre engel kaldırılmamıştı (kaynaklar ve tarihler için “Discord açıldı mı?” sayfasına bak). Yıllarca her akşam aynı ses kanalında buluşan arkadaş grupları, okul toplulukları ve oyun klanları bir gecede ortak buluşma yerini kaybetti. Bir kısmı geçici çözümlerle idare etmeye çalıştı, bir kısmı WhatsApp gruplarına dağıldı, birçoğu da düzenli bir alternatif aramaya başladı.`,
          "Engelden bağımsız olarak da Discord’dan uzaklaşmak isteyenler var. Bazıları için en temel özelliklerin etrafındaki abonelik baskısı yorucu; bazıları için yüzlerce botla dolu dev sunucular küçük bir arkadaş grubu için fazla karmaşık. Aranan şey çoğu zaman aynı: herkesin kolayca katılabildiği, sesin net olduğu, düzenli ama sade bir yer.",
          "Descall tam bu ihtiyaç için yapıldı. Discord’u birebir kopyalamaya çalışmıyor; arkadaş gruplarının ve küçük toplulukların gerçekten her gün kullandığı parçaları ücretsiz ve tek bir hesapta topluyor.",
        ],
      },
      {
        h: "Descall’da neler var?",
        p: [
          "Aşağıdaki özelliklerin hepsi bugün uygulamada var ve ücretsiz. Liste bir vaatler listesi değil; giriş yapıp ilk sunucunu kurduğunda göreceğin şeyler:",
        ],
        list: [
          "Sunucular: kategoriler, yazı kanalları, ses kanalları ve sahne (stage) kanalları",
          "Roller ve kanal bazlı izinler: Admin, Moderatör, VIP gibi rolleri kur, kimin hangi kanalı göreceğini belirle",
          "Hazır şablonlar: Oyun, Topluluk, Ders, Arkadaşlar ve Yayın şablonları rolleri ve kanalları önceden kurar",
          "Moderasyon: atma, yasaklama, zaman aşımı, denetim kayıtları, topluluk kuralları ve davet bağlantıları",
          "Özel mesajlar (DM), grup sohbetleri, arkadaş listesi ve çevrimiçi durumu",
          "Sesli ve görüntülü arama: birebir, grupta ve sunucu ses kanallarında",
          "Ekran paylaşımı: kalite ön ayarlarıyla oyun, sunum veya ders paylaşımı",
          "Gürültü azaltma: klavye ve fan sesini bastıran isteğe bağlı mikrofon filtresi",
          "Oyun şablonu: ekip toplama, klip ve scrim kanallarıyla hazır sunucu",
          "Windows masaüstü uygulaması, App Store’da iPhone ve iPad uygulaması, Android uygulaması ve kurulum gerektirmeyen tarayıcı sürümü",
        ],
      },
      {
        h: "Discord’dan geçince neler tanıdık gelir, neler farklıdır?",
        p: [
          "Discord kullandıysan Descall’da yolunu kaybetmezsin. Sol tarafta sunucuların, sunucu içinde kategoriler ve kanallar, sağda üyeler; ses kanalına tıklayınca bağlanırsın, ekran paylaşımı butonuyla yayına geçersin. Rol hiyerarşisi ve kanal izinleri de aynı mantıkla çalışır: bir kanalı yalnızca moderatörlere açabilir, duyuru kanalında yazmayı yetkililerle sınırlayabilirsin.",
          "Farklı olan taraf sadelik ve fiyatlandırma. Descall’da sohbet, sunucu, ses, görüntü ve ekran paylaşımı abonelik arkasında değil. Descall+ ve Descall Ultra adında iki isteğe bağlı üyelik var; çoğu masaüstü uygulamasında çalışan mini mod, genel kısayollar ve ses araçları gibi ek özellikler ekliyorlar ama konuşmak, ekran paylaşmak ya da sunucu kurmak için gerekmiyorlar. Mağazadaki kozmetikler de isteğe bağlı ve uygulamada kazandığın DesCoin ile alınıyor.",
          "Bir de dürüst olalım: Discord’un devasa bot pazarı, on binlerce kişilik herkese açık sunucuları ve yıllar içinde biriken entegrasyonları Descall’da yok. Eğer topluluğun tamamen botlara dayanıyorsa geçiş daha fazla emek ister. Ama çoğu arkadaş grubu ve klan için asıl ihtiyaç ses, sohbet, roller ve düzenli kanallardır; bunlar Descall’da hazır.",
        ],
      },
      {
        h: "Kimler için uygun?",
        p: [
          "Her akşam aynı ses kanalında buluşan 3–15 kişilik arkadaş grupları için Descall rahat bir ev sağlar: bir sunucu kur, birkaç ses kanalı aç, davet bağlantısını gönder, bitti. Oyun klanları ve takımlar için Oyun şablonu rolleri ve kanalları hazırlar.",
          "Okul ve ders grupları için Ders şablonu duyuru, ödev ve çalışma odası kanallarıyla gelir; ekran paylaşımı ile birlikte çalışmak, sunum provası yapmak veya bir konuyu anlatmak kolaylaşır. Yayıncılar ve küçük topluluk kurucuları için Topluluk ve Yayın şablonları duyuru, etkinlik ve sahne kanallarıyla düzenli bir başlangıç sunar.",
        ],
      },
      {
        h: "Beş dakikada geçiş: adım adım",
        p: [
          "1. Hesap aç: Descall’a e‑posta ile ya da Google hesabınla ücretsiz kaydol. İstersen hemen tarayıcıdan kullanmaya başla; kurulum şart değil.",
          "2. Sunucunu kur: boş bir sunucuyla başla ya da Oyun, Arkadaşlar, Topluluk, Ders veya Yayın şablonlarından birini seç. Roller ve kanallar otomatik gelir; isimleri dilediğin gibi değiştir.",
          "3. Arkadaşlarını davet et: davet bağlantısı oluştur ve grup sohbetine at. Bağlantıyı açan kişi sunucuyu önizler ve giriş yaptıktan sonra katılır.",
          "4. İlk sesli akşamı Descall’da yap: alışkanlık sesle taşınır. Bir akşam herkes aynı ses kanalına girdiğinde geçişin en zor kısmı biter.",
          "5. Masaüstü ve mobil: Windows kullananlar masaüstü uygulamasını, telefondan bağlanacaklar App Store’daki iPhone ve iPad uygulamasını ya da Android uygulamasını kurabilir. Aynı hesap her yerde çalışır.",
        ],
      },
      {
        h: "Gizlilik ve güvenlik: neyi söylüyoruz, neyi söylemiyoruz?",
        p: [
          "Web ve API trafiği HTTPS/TLS ile, gerçek zamanlı ses ve görüntü ise WebRTC’nin DTLS/SRTP şifrelemesiyle taşınır. Mesajlar aktarım sırasında şifrelidir ve cihazlarının sohbet geçmişini yükleyebilmesi için sunucuda saklanır; Descall tüm mesaj geçmişi için varsayılan uçtan uca şifreleme iddiasında bulunmaz. Ayrıntılar Güvenlik ve Gizlilik sayfalarında açıkça yazıyor.",
          "Descall, Türkiye’de Demir Sarp Kurtlar tarafından geliştirilen bağımsız bir uygulamadır ve şu an beta aşamasındadır. Bu, hızlı geliştiğimiz ve geri bildirimleri doğrudan dinlediğimiz anlamına geliyor; bir hata görürsen uygulama içinden ya da contact@descall.com adresinden yazabilirsin.",
        ],
      },
      {
        h: "Hangi URL’yi kullanmalıyım?",
        p: [
          "Bu sayfa Descall’ın Türkçe Discord alternatifi sayfasıdır. Eski /discord-alternative-turkey adresi kalıcı olarak buraya yönlendirilir. İngilizce sürüm için Discord alternative sayfasına, alternatiflerin dürüst bir karşılaştırması için Discord alternatifleri sayfasına bakabilirsin.",
        ],
      },
    ],
    faq: [
      {
        q: "Descall ücretsiz mi?",
        a: "Evet. Sohbet, sunucular, sesli ve görüntülü arama ve ekran paylaşımı ücretsizdir. Descall+ ve Descall Ultra üyelikleri isteğe bağlı ek araçlar sunar, kozmetikler de DesCoin ile alınır; ikisi de iletişimi kısıtlamaz.",
      },
      {
        q: "Descall Türkiye’de çalışıyor mu?",
        a: "Evet. Descall Türkiye’de geliştirilir; descall.com, Windows uygulaması, iPhone ve iPad uygulaması, Android uygulaması ve tarayıcı sürümü Türkiye’den VPN gerekmeden kullanılabilir.",
      },
      {
        q: "Discord sunucumu Descall’a taşıyabilir miyim?",
        a: "Mesaj geçmişini otomatik aktaran bir araç yok. Ama şablonlarla rolleri ve kanalları dakikalar içinde yeniden kurabilir, davet bağlantısıyla üyeleri çağırabilirsin.",
      },
      {
        q: "Discord’daki botlar Descall’da var mı?",
        a: "Discord’un bot pazarı Descall’da yok. Moderasyon, roller ve davetler gibi en çok bot gerektiren işler uygulamanın içinde yerleşik olarak bulunur.",
      },
      {
        q: "Telefonda kullanabilir miyim?",
        a: "Evet. App Store’da iPhone ve iPad uygulaması (iOS 15 ve üzeri), Android uygulaması (Android 7.0 ve üzeri) var; masaüstünde Windows uygulaması ve tarayıcı sürümü bulunur. iPhone ve iPad başkalarının ekran paylaşımını izleyebilir, kendi ekranını paylaşmak için bilgisayar gerekir.",
      },
    ],
    related: related("/tr/discord-alternatifi", ["migrate", "program", "teamspeak", "screenProgram", "group", "devices"]),
  },

  "/tr/turk-sohbet-uygulamasi": {
    path: "/tr/turk-sohbet-uygulamasi",
    kicker: "Türkiye’de geliştirildi · Türkçe · Ücretsiz",
    h1: "Türk sohbet uygulaması Descall: Türkiye’de geliştirilen, Türkçe ve ücretsiz",
    // Breadcrumb / hub-list label.
    short: "Türkiye’de geliştirilen sohbet uygulaması",
    lead:
      "Türk sohbet uygulaması, yani Türk yapımı, Türkçe ve Discord benzeri bir sesli sohbet uygulaması mı arıyorsun? Descall’ı Türkiye’de bağımsız bir geliştirici olan Demir Sarp Kurtlar geliştiriyor. Sunucular, roller, sesli ve görüntülü sohbet ve ekran paylaşımı Türkçe bir arayüzde ve ücretsiz olarak sunuluyor; Windows, iPhone ve iPad, Android ve tarayıcıda aynı hesapla çalışıyor.",
    sections: [
      {
        h: "Türkiye’de geliştirilen bir sohbet uygulamasından ne beklenir?",
        p: [
          "Kamuya açık haberlere göre Discord’a Türkiye’den erişim 9 Ekim 2024’te mahkeme kararıyla engellendi; o günden sonra pek çok kişi Türkiye’de geliştirilen, Türkçe bir sohbet uygulaması aramaya başladı. Erişimi kendimiz test etmiyoruz, durum değişmiş olabilir; tarihli kaynakları “Discord açıldı mı?” sayfasında topluyoruz. Bu aramaların arkasında genelde üç beklenti var: Türkiye’den sorunsuz çalışması, Türkçe olması ve sunucu, kanal, ses odası gibi alışık olunan kavramları sunması.",
          "Descall bu üç beklentiye de doğrudan cevap verir. Uygulama Türkiye’de geliştirilir, arayüz baştan sona Türkçe kullanılabilir ve sunucu, kanal, rol, ses odası gibi kavramlar başka sohbet uygulamalarından gelenlere tanıdık gelecek şekilde tasarlanmıştır. Descall bir kopya değil; kendi tasarım dili ve abonelik gerektirmeyen yaklaşımıyla ayrı bir üründür ve Discord Inc. ile bağlantılı değildir.",
        ],
      },
      {
        h: "Yerli olmak pratikte ne sağlar?",
        p: [
          "Türkçe destek: Bir sorun yaşadığında Türkçe yazabilirsin; geri bildirimler doğrudan geliştiriciye ulaşır. Uygulama içi metinler, yardım sayfaları ve bu web sitesinin Türkçe bölümü Türkçe konuşan kullanıcılar düşünülerek yazıldı, çeviri kokan metinler yerine doğal bir dil hedeflendi.",
          "Yerel ihtiyaçlara odak: Türkiye’deki oyuncu grupları, okul toplulukları ve arkadaş çevreleri nasıl iletişim kuruyorsa ürün ona göre şekilleniyor. Örneğin hazır Ders şablonu, sınav dönemlerinde çalışma odası açmak isteyen öğrenciler için; Oyun şablonu ise akşam takım kuran klanlar için hazırlandı.",
          "Şeffaflık: Descall’ın sahibi ve geliştiricisi açıkça belli: Demir Sarp Kurtlar. Şirket bilgisi, iletişim adresi ve sahiplik bilgisi “Descall’ın sahibi kim?” sayfasında yazıyor. Bir uygulamaya sohbetlerini emanet ederken kimin arkasında durduğunu bilmek önemli.",
        ],
      },
      {
        h: "Descall’ın özellikleri",
        p: ["Descall’da bugün kullanabileceğin özellikler:"],
        list: [
          "Sunucular, kategoriler, yazı, ses ve sahne kanalları",
          "Rol hiyerarşisi ve kanal bazlı izin ayarları",
          "Oyun, Topluluk, Ders, Arkadaşlar ve Yayın şablonları",
          "Davet bağlantıları, atma, yasaklama, zaman aşımı ve denetim kayıtları",
          "Özel mesajlar, grup sohbetleri, arkadaş listesi ve çevrimiçi durumu",
          "Birebir ve grup halinde sesli/görüntülü arama",
          "Kalite ön ayarlı ekran paylaşımı",
          "İsteğe bağlı gürültü azaltma",
          "Windows, iPhone ve iPad (App Store), Android ve tarayıcı; tek hesap",
          "Yedi dilde arayüz: Türkçe, İngilizce, Almanca, İspanyolca, Fransızca, Portekizce (Brezilya) ve Rusça",
        ],
      },
      {
        h: "Discord ile karşılaştırınca",
        p: [
          "Discord dünya çapında yüz milyonlarca kullanıcıya hizmet veren, yıllar içinde dev bir bot ve entegrasyon ekosistemi kurmuş bir platform. Descall bununla ekosistem büyüklüğünde yarışmıyor; arkadaş grupları, klanlar ve küçük‑orta ölçekli topluluklar için gerekenleri sade ve ücretsiz biçimde sunmaya odaklanıyor.",
          "Temel fark fiyatlandırma ve sadelikte. Descall’da ses kalitesi, ekran paylaşımı veya sunucu özellikleri bir aboneliğin arkasında değil. Ayrıntılı bir tablo için Discord mu Descall mı karşılaştırma sayfasına göz atabilirsin.",
        ],
      },
      {
        h: "Topluluğunu Descall’a nasıl taşırsın?",
        p: [
          "Önce küçük başla: en aktif 5–10 kişiyle bir sunucu kur ve bir akşam sesli buluşmayı Descall’da yap. İnsanlar bir kez aynı ses kanalında buluştuğunda geri kalanı kendiliğinden gelir.",
          "Şablon seç: Oyun ya da Topluluk şablonu rolleri ve kanalları önceden kurar. Kanal isimlerini eski sunucundakilere benzetmek, üyelerin yolunu bulmasını kolaylaştırır.",
          "Davet bağlantısını sabitle: WhatsApp veya Telegram grubunda davet bağlantısını paylaş. Bağlantıyı açan kişi sunucuyu önizler, giriş yaptıktan sonra katılır.",
          "Yetkilileri belirle: moderatör rolünü güvendiğin birkaç kişiye ver, kuralları bir kanala yaz. Descall’da topluluk kuralları ve denetim kayıtları yerleşik olarak var.",
          "Kanal eşleştirmesinden davet bağlantısının ayarlarına kadar her adımı “Discord topluluğunu Descall’a taşımak” rehberinde ayrıntılı anlattık.",
        ],
      },
      {
        h: "Beta aşaması hakkında",
        p: [
          "Descall şu an beta aşamasında. Bu, uygulamanın düzenli olarak güncellendiği, yeni özelliklerin sık geldiği ve zaman zaman hatalarla karşılaşabileceğin anlamına geliyor. Bir sorun gördüğünde uygulama içi geri bildirimle ya da contact@descall.com adresinden bildirebilirsin; yerli bir ekip olmanın avantajı, geri bildirimin hızlıca ürüne yansıyabilmesi.",
        ],
      },
    ],
    faq: [
      {
        q: "Türkiye’de geliştirilen bir sohbet uygulaması var mı?",
        a: "Evet. Descall Türkiye’de geliştirilen, Türkçe arayüzlü ve sunucular, roller ve ses kanalları sunan ücretsiz bir sohbet uygulamasıdır. Discord’a alternatif olarak kullanılabilir, ama Discord Inc. ile bağlantılı değildir.",
      },
      {
        q: "Descall’ı kim geliştiriyor?",
        a: "Descall’ı Türkiye’de Demir Sarp Kurtlar geliştiriyor. Kendisi Descall’ın kurucusu, sahibi ve CEO’sudur.",
      },
      {
        q: "Descall Discord’un kopyası mı?",
        a: "Hayır. Sunucu, kanal ve rol gibi kavramlar tanıdık gelir, ama Descall kendi tasarımı ve abonelik gerektirmeyen yapısıyla ayrı bir üründür. Discord Inc. ile bir bağlantısı yoktur.",
      },
      {
        q: "Türkçe destek alabilir miyim?",
        a: "Evet. Uygulama içi geri bildirimden veya contact@descall.com adresinden Türkçe yazabilirsin.",
      },
      {
        q: "Türkiye’de arkadaşlarla sesli sohbet için hangi uygulamayı kullanabilirim?",
        a: "Descall’ı kullanabilirsin: Türkiye’de geliştirilen, Türkçe arayüzlü ve ücretsiz bir uygulama. Sunucularda her an açık ses kanalları, DM’de ve grup sohbetinde sesli ve görüntülü arama ve ekran paylaşımı var; Türkiye’den doğrudan açılır.",
      },
      {
        q: "Descall iPhone’da çalışır mı?",
        a: "Evet. Descall’ın App Store’da iPhone ve iPad uygulaması var: mesajlar, sesli ve görüntülü aramalar ve sunucu ses kanalları. Başkalarının ekran paylaşımını izleyebilirsin, ama kendi ekranını paylaşmak için bir bilgisayar gerekir.",
      },
      {
        q: "Topluluğumu Discord’dan nasıl taşırım?",
        a: "Discord’daki mesaj geçmişini taşıyan bir araç yok; sunucuyu Descall’da yeniden kurarsın. Bir şablonla başla, rolleri ve kanalları eşleştir, davet bağlantısını sabitle ve önce en aktif üyelerle bir ses akşamı yap. Adımları taşıma rehberimizde anlattık.",
      },
    ],
    related: related("/tr/turk-sohbet-uygulamasi", ["migrate", "group", "program", "devices", "privacy"]),
  },

  "/tr/discord-yerine-ne-kullanilir": {
    path: "/tr/discord-yerine-ne-kullanilir",
    kicker: "Rehber · 2026",
    h1: "Discord yerine ne kullanılır? İhtiyacına göre doğru uygulama",
    lead:
      "Discord yerine kullanılacak “en iyi” tek bir uygulama yok; doğru cevap grubunun Discord’u ne için kullandığına bağlı. Bu rehberde önce ihtiyacını netleştiriyoruz, sonra her senaryo için hangi tür uygulamanın işe yaradığını dürüstçe anlatıyoruz. Descall’ın nerede iyi olduğunu da, nerede olmadığını da söylüyoruz.",
    sections: [
      {
        h: "Önce şunu sor: Discord’u ne için kullanıyordunuz?",
        p: [
          "Discord aslında birkaç farklı uygulamanın bir araya gelmiş hali: sesli sohbet odası, grup mesajlaşma, topluluk forumu, ekran paylaşımı aracı ve bot platformu. Çoğu grup bunların sadece ikisini üçünü düzenli kullanır. Yeni bir uygulama seçmeden önce son bir ayda gerçekten ne yaptığınızı düşün:",
        ],
        list: [
          "Her akşam ses kanalında oyun oynarken konuşmak mı?",
          "Arkadaşlarla gün boyu mesajlaşmak, fotoğraf ve link paylaşmak mı?",
          "Kurallı, rollü, onlarca kişilik bir topluluğu yönetmek mi?",
          "Ders çalışırken veya birlikte iş yaparken ekran paylaşmak mı?",
          "Botlarla otomasyon, müzik, seviye sistemi gibi ekstralar mı?",
        ],
      },
      {
        h: "Senaryo 1: Arkadaş grubuyla akşam sesli sohbet",
        p: [
          "En yaygın kullanım bu. Burada önemli olan sesin net olması, herkesin tek tıkla aynı odaya girebilmesi ve gerektiğinde ekran paylaşabilmek. WhatsApp veya Telegram grup aramaları kısa konuşmalar için iş görür ama saatlerce açık kalan, girilip çıkılan kalıcı bir “oda” hissi vermez.",
          "Descall bu senaryo için tasarlandı: bir sunucu kur, birkaç ses kanalı aç, arkadaşların istedikleri zaman girip çıksın. Sesli ve görüntülü arama, kalite ön ayarlı ekran paylaşımı ve isteğe bağlı gürültü azaltma ücretsiz. Windows’ta masaüstü uygulaması, telefonda iPhone ve Android uygulamaları, kurulum istemeyenler için tarayıcı sürümü var.",
        ],
      },
      {
        h: "Senaryo 2: Oyun klanı veya takım",
        p: [
          "Klanlar için ses kanallarının yanında düzen önemlidir: duyuru kanalı, yetkili odası, roller, maç ya da etkinlik planlama. Bunlar çoğu zaman ayrı botlar gerektirir.",
          "Descall’da Oyun şablonu rolleri ve kanalları hazır kurar; ekip toplama kanalı, klip alanı ve scrim ses odaları ayrı bir bot gerekmeden gelir. Sohbetten sesli kanala geçiş aynı hesapla, aynı uygulamada olur. Sadece ses odası isteyen ve kendi sunucusunu barındırmak isteyen teknik gruplar için TeamSpeak veya Mumble gibi klasik sesli sohbet yazılımları da hâlâ seçenek; ancak mesajlaşma, roller ve ekran paylaşımı tarafında daha sınırlıdırlar.",
        ],
      },
      {
        h: "Senaryo 3: Okul, ders ve çalışma grupları",
        p: [
          "Öğrenci grupları için duyuru, ödev paylaşımı, soru‑cevap ve birlikte çalışma odası gerekir. Ekran paylaşımı burada çok değerlidir: bir soruyu birlikte çözmek, sunum provası yapmak veya bir konuyu anlatmak için.",
          "Descall’ın Ders şablonu bu ihtiyaca göre kanallarla gelir. Resmi bir kurum ortamı (not verme, ödev teslimi, sınav) gerekiyorsa okulun kullandığı eğitim platformları daha uygundur; ama öğrencilerin kendi aralarında buluştuğu yer için Descall gibi bir sohbet uygulaması daha rahattır.",
        ],
      },
      {
        h: "Senaryo 4: Sadece mesajlaşma",
        p: [
          "Eğer grubunuz Discord’u neredeyse sadece yazışmak için kullanıyorduysa, zaten telefonunuzda olan WhatsApp veya Telegram yeterli olabilir. Bu uygulamalar mesajlaşmada çok güçlüdür; zayıf oldukları yer kalıcı ses odaları, rol ve kanal yapısı ve ekran paylaşımıdır.",
          "Yazışmanın yanında ara sıra sesli buluşma da yapıyorsanız, mesajlaşma ve ses odasını tek uygulamada toplamak dağınıklığı azaltır. Descall’da DM’ler, grup sohbetleri ve sunucu kanalları aynı yerde.",
        ],
      },
      {
        h: "Senaryo 5: İş ve profesyonel ekipler",
        p: [
          "İş ekipleri için Slack, Microsoft Teams veya Google Meet gibi araçlar; takvim, dosya yönetimi ve kurumsal hesap entegrasyonları sayesinde daha uygundur. Descall bir iş aracı değil; arkadaşlar, oyuncular ve topluluklar için bir sohbet uygulaması. Bunu açıkça söylemek, yanlış araçla vakit kaybetmeni önler.",
        ],
      },
      {
        h: "Karar tablosu",
        p: ["Kısaca hangi ihtiyaç için ne düşünmelisin:"],
        list: [
          "Akşam sesli sohbet + ekran paylaşımı → Descall",
          "Klan, roller, ses → Descall",
          "Öğrenci çalışma grubu → Descall (resmi ders için okulun platformu)",
          "Sadece mesajlaşma → WhatsApp veya Telegram",
          "Kendi sunucunda sadece ses → TeamSpeak veya Mumble",
          "İş ekibi → Slack, Teams veya Meet",
          "Dev bot ekosistemi ve on binlerce kişilik herkese açık topluluk → Descall’ın şu an hedeflemediği bir alan",
        ],
      },
      {
        h: "Geçişi kolaylaştıracak üç ipucu",
        p: [
          "Herkesi aynı gün taşımaya çalışma. Önce en aktif birkaç kişiyle başla, bir akşam sesli buluşmayı yeni uygulamada yap. Alışkanlık sesle taşınır.",
          "Kanal yapısını basit tut. Eski sunucudaki 40 kanalı birebir kopyalamak yerine gerçekten kullanılan 5–6 kanalla başla; şablonlar bu konuda iyi bir başlangıç noktası.",
          "Davet bağlantısını görünür bir yere koy: grup sohbetinin açıklamasına veya sabitlenmiş mesaja. Yeni gelenler bağlantıdan sunucuyu önizleyip katılabilir.",
        ],
      },
    ],
    faq: [
      {
        q: "Discord yerine en çok ne kullanılıyor?",
        a: "İhtiyaca göre değişir: sadece yazışanlar WhatsApp veya Telegram’a, ses odası ve sunucu isteyenler Descall gibi Discord tarzı uygulamalara, iş ekipleri Slack veya Teams’e yöneliyor.",
      },
      {
        q: "Discord yerine ücretsiz bir uygulama var mı?",
        a: "Evet. Descall’da sohbet, sunucular, sesli/görüntülü arama ve ekran paylaşımı ücretsizdir; isteğe bağlı kozmetikler dışında ödeme yoktur.",
      },
      {
        q: "WhatsApp Discord’un yerini tutar mı?",
        a: "Mesajlaşma için evet, ama kalıcı ses odaları, roller, kanallar ve kalite ön ayarlı ekran paylaşımı gibi Discord’a özgü yapıları sunmaz.",
      },
      {
        q: "Discord’dan mesaj geçmişimi taşıyabilir miyim?",
        a: "Discord’dan başka bir uygulamaya mesaj geçmişini otomatik aktaran resmi bir yol yok. Sunucu yapısını şablonlarla yeniden kurmak en pratik yöntem.",
      },
    ],
    related: related("/tr/discord-yerine-ne-kullanilir", ["teamspeak", "group", "study", "classes", "server"]),
  },

  "/tr/sesli-sohbet-uygulamasi": {
    path: "/tr/sesli-sohbet-uygulamasi",
    kicker: "Sesli sohbet · Ücretsiz",
    h1: "Sesli sohbet uygulaması: arkadaşlarınla ücretsiz, her akşam aynı odada",
    lead:
      "Descall, arkadaş grupları ve topluluklar için ücretsiz bir sesli sohbet uygulamasıdır. Telefon araması gibi tek seferlik değil, istediğin zaman girip çıkabildiğin kalıcı ses odaları sunar. Sesli ve görüntülü arama, ekran paylaşımı ve gürültü azaltma ücretsizdir; Windows, iPhone ve iPad, Android ve tarayıcıdan aynı hesapla bağlanırsın. Türkiye’de geliştirilir, Türkçedir ve Türkiye’den VPN gerekmeden açılır.",
    sections: [
      {
        h: "Sesli sohbet uygulamasından ne beklemeli?",
        p: [
          "İyi bir sesli sohbet uygulaması birkaç basit şeyi iyi yapmalı: ses net ve gecikmesiz olmalı, odaya girmek tek tık sürmeli, kimin konuştuğu belli olmalı ve gerektiğinde ekran paylaşılabilmeli. Bunun yanında arka plan gürültüsünü azaltmak, mikrofon ve hoparlör seçimini kolayca yapabilmek ve farklı cihazlardan bağlanabilmek de önemli.",
          "Grup aramaları sunan mesajlaşma uygulamaları kısa konuşmalar için iş görür; ama saatlerce açık kalan, arkadaşların gelip gittiği bir “oda” hissini vermez. Descall’daki ses kanalları bu boşluğu doldurur: sunucunda bir ses kanalı açarsın, o kanal hep oradadır, kim müsaitse girer.",
        ],
      },
      {
        h: "Descall’da sesli sohbet nasıl çalışır?",
        p: [
          "Üç farklı şekilde sesli konuşabilirsin. Birebir aramada bir arkadaşının DM’inden doğrudan sesli veya görüntülü arama başlatırsın. Grup aramasında bir grup sohbetindeki herkesle aynı anda konuşursun. Sunucu ses kanallarında ise kalıcı odalar açarsın; “Oyun”, “Sohbet”, “Ders” gibi kanallara üyeler istedikleri zaman bağlanır.",
          "Ses ve görüntü WebRTC teknolojisiyle taşınır ve DTLS/SRTP ile şifrelenir. Bağlantı zor ağlarda bile kurulabilsin diye TURN sunucuları kullanılır. Ses kanalında kimin konuştuğu görsel olarak gösterilir; kendini susturabilir, sağırlaştırabilir veya kamerayı açıp kapatabilirsin.",
        ],
      },
      {
        h: "Özellikler",
        p: ["Descall sesli sohbet tarafında bugün şunları sunar:"],
        list: [
          "Kalıcı sunucu ses kanalları ve sahne (stage) kanalları",
          "Birebir ve grup sesli/görüntülü arama",
          "Kalite ön ayarlı ekran paylaşımı",
          "İsteğe bağlı gürültü azaltma (klavye, fan, arka plan sesi)",
          "Konuşan kişi göstergesi, susturma ve sağırlaştırma",
          "Rol bazlı kanal izinleri: belirli ses odalarını sadece belirli rollere aç",
          "Windows masaüstü uygulaması, iPhone ve iPad uygulaması, Android uygulaması ve tarayıcı sürümü",
          "Hepsi ücretsiz; abonelik gerekmez",
        ],
      },
      {
        h: "Ses kalitesini artırmak için pratik ipuçları",
        p: [
          "Masaüstü uygulamasını kullan: Windows’ta masaüstü uygulaması, tarayıcı sekmesi kapanması veya tarayıcının arka planda sesi kısması gibi sorunları ortadan kaldırır.",
          "Kulaklık kullan: hoparlörden gelen sesin mikrofona geri girmesi (yankı) sesli sohbetteki en yaygın sorundur. Kulaklık bunu tamamen çözer.",
          "Gürültü azaltmayı aç: mekanik klavye, bilgisayar fanı veya sokak sesi varsa gürültü azaltma filtresi bunları büyük ölçüde bastırır.",
          "Doğru mikrofonu seç: birden fazla ses cihazın varsa ayarlardan hangi mikrofonun ve çıkışın kullanıldığını kontrol et.",
          "Ağ bağlantısı: Wi‑Fi zayıfsa kablolu bağlantı veya modeme yakın olmak gecikmeyi ve kopmaları azaltır.",
        ],
      },
      {
        h: "Kimler kullanıyor?",
        p: [
          "Oyun oynarken konuşmak isteyen arkadaş grupları, ders çalışırken aynı odada olmak isteyen öğrenciler, her akşam sohbet eden uzak mesafedeki arkadaşlar ve küçük topluluklar Descall’ın ses kanallarını kullanıyor. Ortak nokta, “birini aramak” yerine “odaya girmek” rahatlığı.",
          "Ekran paylaşımı ise sesli sohbeti bir adım öteye taşır: birlikte bir video izlemek, oyunda bir taktiği göstermek, bir soruyu birlikte çözmek veya bir sunumu prova etmek için ses kanalındayken ekranını paylaşabilirsin.",
        ],
      },
      {
        h: "Sesli sohbet uygulaması olarak Descall güvenli mi?",
        p: [
          "Sesli ve görüntülü aramalar WebRTC ile taşınır ve aktarım sırasında DTLS/SRTP ile şifrelenir; web ve uygulama trafiği HTTPS/TLS kullanır. Descall varsayılan uçtan uca şifreleme iddiasında bulunmaz; ne yaptığımızı ve ne yapmadığımızı Güvenlik sayfasında açıkça yazıyoruz. Hesabını iki adımlı doğrulamayla koruyabilirsin; Descall hesapları 13 yaş ve üzeri içindir.",
          "Kanal izinleriyle bir ses odasını yalnızca seçtiğin rollere açabilir, davet bağlantılarının ne zaman sona ereceğini ve kaç kez kullanılabileceğini seçerek sunucuna kimin katılacağını kontrol edebilirsin.",
        ],
      },
      SECTION_NO_VPN,
      SECTION_SYSTEM,
      {
        h: "Hemen başla",
        p: [
          "Ücretsiz hesap aç, bir sunucu oluştur ve davet bağlantısını arkadaşlarına gönder. Kurulum istemeyenler tarayıcıdan, Windows kullananlar masaüstü uygulamasından, telefondan bağlanmak isteyenler iPhone ve iPad ya da Android uygulamasından katılabilir. İlk ses kanalına girmen bir dakikadan kısa sürer.",
        ],
      },
    ],
    faq: [
      {
        q: "Descall’da sesli sohbet ücretsiz mi?",
        a: "Evet. Birebir ve grup aramaları, sunucu ses kanalları, görüntülü arama ve ekran paylaşımı ücretsizdir.",
      },
      {
        q: "Bir ses kanalına kaç kişi girebilir?",
        a: "Grup sohbetleri ve grup aramaları seninle birlikte en fazla 15 kişiliktir. Daha kalabalık gruplar için sunucu ses kanalları var; Descall arkadaş grupları ve küçük‑orta topluluklar için optimize edilmiştir.",
      },
      {
        q: "Gürültü azaltma var mı?",
        a: "Evet. Ses ayarlarından isteğe bağlı gürültü azaltma filtresini açarak klavye, fan ve arka plan seslerini bastırabilirsin.",
      },
      {
        q: "Telefondan sesli sohbete katılabilir miyim?",
        a: "Evet. App Store’daki iPhone ve iPad uygulamasıyla, Android uygulamasıyla ya da telefon tarayıcısından ses kanallarına katılabilirsin. Telefon uygulamaları arka plana alındığında ses bağlantısını sürdürür.",
      },
    ],
    related: related("/tr/sesli-sohbet-uygulamasi", ["group", "program", "screenProgram", "voice", "mic", "devices"]),
  },

  "/tr/oyuncu-sohbet-uygulamasi": {
    path: "/tr/oyuncu-sohbet-uygulamasi",
    kicker: "Oyuncular · Klanlar · Ekipler",
    h1: "Oyuncular için sohbet uygulaması: klan sunucusu, ses ve ekran paylaşımı tek yerde",
    lead:
      "Descall oyuncular için tasarlanmış ücretsiz bir sohbet uygulamasıdır. Klanın için rolleri ve kanalları hazır bir sunucu kurarsın, oyun oynarken ses kanalında konuşursun, ekranını paylaşırsın. Bot kurmana ya da abonelik almana gerek yok.",
    sections: [
      {
        h: "Oyuncuların bir sohbet uygulamasından beklentisi",
        p: [
          "Oyun oynarken iletişim, oyunun kendisi kadar önemli. Net ve düşük gecikmeli ses, oyunu yormayan hafif bir uygulama, tek tıkla girilen ses kanalları ve gerektiğinde ekran paylaşımı temel beklentiler. Klan ve takımlar için buna roller, duyuru ve yetkili kanalları eklenir. Bir de herkesin ortak derdi var: eksik oyuncu bulmak.",
          "Çoğu oyuncu bu ihtiyaçları birkaç uygulama ve bot arasında bölüştürür: ses için bir uygulama, düzen için botlar. Descall bunları tek bir uygulamada toplamayı hedefler.",
        ],
      },
      {
        h: "Klan sunucusunu dakikalar içinde kur",
        p: [
          "Descall’ın Oyun şablonu, bir klan sunucusunun ihtiyaç duyduğu yapıyı hazır getirir: duyuru kanalı, genel sohbet, ses odaları, yetkili odası ve Admin, Moderatör, Üye gibi roller. Kanal bazlı izinlerle yetkili odasını sadece yöneticilere, duyuru kanalında yazmayı sadece liderlere açabilirsin.",
          "Davet bağlantısı oluşturup klan üyelerine gönderdiğinde, bağlantıyı açan kişi sunucuyu önizler ve giriş yaptıktan sonra katılır. Moderasyon tarafında atma, yasaklama, zaman aşımı ve denetim kayıtları yerleşik olarak bulunur; bunlar için bot kurman gerekmez.",
        ],
      },
      {
        h: "Oyun içi sesli sohbet",
        p: [
          "Ses kanalları kalıcıdır: “Rekabetçi”, “Rahat oyun”, “AFK” gibi odalar aç, üyeler istedikleri zaman girsin. Konuşan kişi göstergesi kimin konuştuğunu gösterir, susturma ve sağırlaştırma tek tıktır. İsteğe bağlı gürültü azaltma, mekanik klavye ve fan sesini bastırarak takım arkadaşlarının seni net duymasını sağlar.",
          "Windows’ta masaüstü uygulaması, tarayıcı sekmelerinin arka planda yavaşlatılması gibi sorunları ortadan kaldırır ve oyun oynarken arka planda sessizce çalışır. Ses ve görüntü WebRTC ile taşınır, zor ağlarda bağlantı için TURN sunucuları kullanılır.",
        ],
      },
      {
        h: "Ekran paylaşımı: taktik, tekrar izleme, birlikte izleme",
        p: [
          "Kalite ön ayarlı ekran paylaşımıyla oyun ekranını takım arkadaşlarına gösterebilirsin. Bir maçın tekrarını birlikte izleyip hataları konuşmak, yeni bir oyunu arkadaşına göstermek veya strateji anlatmak için idealdir. Akıcılık ya da netlik önceliğine göre ön ayar seçebilirsin.",
        ],
      },
      {
        h: "Oyun şablonu: hazır klan sunucusu",
        p: [
          "Oyun şablonu tek tıkla ekip toplama kanalı, oyun sohbetleri, klip alanı, yetkili odası ve dereceli ses lobileri olan bir sunucu kurar. Rolleri ve izinleri sonradan istediğin gibi düzenleyebilirsin.",
          "Bu yaklaşım, düzen için bot komutlarını öğrenmek ve oyunculara ayrı bir uygulamadan ulaşmak zorunda kalmamak demek. Sohbetten sese giden yol kısaldıkça daha çok oyun, daha az bekleme olur.",
        ],
      },
      {
        h: "Özellik listesi",
        p: ["Oyuncular için Descall’da bugün bulunan özellikler:"],
        list: [
          "Oyun şablonuyla hazır klan sunucusu",
          "Roller, kanal izinleri, yetkili odaları",
          "Kalıcı ses kanalları ve sahne kanalları",
          "Sesli/görüntülü arama ve kalite ön ayarlı ekran paylaşımı",
          "İsteğe bağlı gürültü azaltma",
          "Atma, yasaklama, zaman aşımı ve denetim kayıtları",
          "Windows, iPhone ve iPad, Android ve tarayıcı",
          "Ücretsiz; kozmetikler isteğe bağlı (DesCoin)",
        ],
      },
      {
        h: "Dürüst not: Descall neyi yapmıyor?",
        p: [
          "Discord’un devasa bot pazarı (müzik botları, seviye sistemleri, karmaşık otomasyonlar) Descall’da yok. On binlerce kişilik herkese açık oyun toplulukları için Discord’un ekosistemi hâlâ daha geniş. Descall arkadaş grupları, klanlar ve küçük‑orta topluluklar için en iyi sonucu verir. Ayrıca Descall bir oyun içi overlay veya oyun mağazası değil; oyun dışındaki iletişimi kolaylaştıran bir sohbet uygulamasıdır.",
        ],
      },
    ],
    faq: [
      {
        q: "Oyun oynarken Descall performansı etkiler mi?",
        a: "Descall hafif olacak şekilde tasarlanmıştır. Windows masaüstü uygulaması arka planda çalışırken oyuna minimum yük bindirmeyi hedefler.",
      },
      {
        q: "Klan düzeni için bot gerekiyor mu?",
        a: "Hayır. Roller, kanal izinleri, moderasyon ve hazır oyun şablonu uygulamanın içinde yerleşik olarak bulunur; bot kurmana gerek yoktur.",
      },
      {
        q: "Klan sunucusu kurmak ücretli mi?",
        a: "Hayır. Sunucu kurmak, rol ve kanal oluşturmak, ses kanallarını kullanmak ücretsizdir.",
      },
      {
        q: "Takım arkadaşlarım telefondan katılabilir mi?",
        a: "Evet. iPhone ve iPad uygulaması, Android uygulaması ya da telefon tarayıcısındaki tarayıcı sürümüyle katılabilirler.",
      },
    ],
    related: related("/tr/oyuncu-sohbet-uygulamasi", ["program", "minecraft", "cs2", "lol", "pubg", "team", "screen"]),
  },

  "/tr/discord-acildi-mi": {
    path: "/tr/discord-acildi-mi",
    kicker: "Erişim durumu · kaynaklı özet",
    h1: "Discord açıldı mı? Türkiye’de Discord erişim durumu",
    published: DISCORD_TR_STATUS_PUBLISHED,
    updated: DISCORD_TR_STATUS_CHECKED,
    updatedLabel: `Sayfa güncellemesi: ${REVIEWED} · Aktarılan en son haberler: ${CHECKED}`,
    lead: `Kısa cevap: ${CHECKED} tarihli haberlere göre hayır. Discord’a Türkiye’den erişim 9 Ekim 2024’te bir mahkeme kararıyla engellendi ve bu haberlerde engelin kaldırıldığına dair resmi bir karar yer almıyordu. Erişimi kendimiz test etmiyoruz; bu sayfa yalnızca kamuya açık, tarihli kaynakların ne söylediğini özetliyor. Durum o tarihten sonra değişmiş olabilir.`,
    sections: [
      {
        h: "Son haberler ne diyor?",
        p: [
          `${CHECKED} tarihli haberler, Discord’a Türkiye’deki internet servis sağlayıcıları üzerinden erişimin hâlâ kapalı olduğunu ve engelin kaldırıldığına dair resmi bir duyuru bulunmadığını bildiriyordu. Haziran 2026’da ise Ulaştırma ve Altyapı Bakanı Abdulkadir Uraloğlu’nun, Discord’un istenen kriterleri karşıladığını ve platformun yakında yeniden erişime açılabileceğini söylediği haberler çıkmıştı. Bu açıklamalardan sonra yayımlanan haberlerde erişimin açıldığına dair bir bilgi yer almıyordu.`,
          "Sosyal medyada zaman zaman “Discord açıldı” iddiaları dolaşıyor. Bu iddialar çoğu zaman kısa süreli bağlantı farklılıklarından ya da farklı ağlardan yapılan denemelerden kaynaklanıyor. Kesin bilgi için BTK’nın internet sitesindeki site sorgulama aracına ve resmi açıklamalara bakmak en doğrusu.",
        ],
      },
      {
        h: "Engel ne zaman ve nasıl başladı?",
        p: [
          "Discord’a erişim 9 Ekim 2024’te engellendi. O gün yayımlanan haberlere göre Bilgi Teknolojileri ve İletişim Kurumu (BTK), Ankara 1. Sulh Ceza Hâkimliği’nin 9 Ekim 2024 tarihli ve 2024/12907 D. İş sayılı kararını uyguladı. Karar, Ankara Cumhuriyet Başsavcılığının talebiyle ve 5651 sayılı Kanun’un 8. maddesi kapsamında, platformda çocukların cinsel istismarı ve müstehcenlik suçlarının işlendiğine dair yeterli şüphe bulunduğu gerekçesiyle verildi.",
          "Engelden önceki günlerde platformdaki bazı içerikler kamuoyunda tartışılmış, Adalet Bakanı da konuyla ilgili açıklama yapmıştı. Karar sonrasında Discord’un web sitesi ile masaüstü ve mobil uygulamaları Türkiye’den normal şekilde açılmaz hale geldi.",
        ],
      },
      {
        h: "Bu süreçte ne değişti?",
        p: [
          "Engel, Türkiye’deki çok sayıda Discord kullanıcısını etkiledi: oyun klanları, okul toplulukları, yazılım ve tasarım toplulukları, yayıncılar ve en çok da her akşam sesli sohbette buluşan arkadaş grupları. Bir kısmı geçici çözümlerle Discord’u kullanmaya devam etmeye çalıştı, bir kısmı mesajlaşma uygulamalarına dağıldı, birçok topluluk da yeni bir ortak alan aradı.",
          "Bu dönemde Türkiye’den erişilebilen, Discord’a benzer yapıda (sunucular, ses kanalları, roller) uygulamalara ilgi arttı. Descall da bu ihtiyaca Türkçe ve ücretsiz bir seçenek olarak cevap veriyor.",
        ],
      },
      {
        h: "VPN veya DNS değiştirmek hakkında",
        p: [
          "Bazı kullanıcılar engelli sitelere VPN veya DNS ayarlarıyla erişmeye çalışıyor. Bu yöntemlerin bağlantı kalitesi, güvenilirlik ve hukuki açıdan kendi riskleri var; ücretsiz VPN hizmetleri ayrıca kişisel veri açısından sorunlu olabiliyor. Bu konuda bir yönlendirme yapmıyoruz; herkesin kendi durumunu ve geçerli mevzuatı değerlendirmesi gerekiyor.",
          "Ayrıca dolaylı yollarla bağlanmak sesli sohbette gecikmeyi artırabilir; arkadaş grubundaki herkesin aynı yöntemi kurabilmesi de çoğu zaman zor. Bu yüzden birçok grup, doğrudan erişilebilen bir alternatife geçmeyi daha pratik buluyor.",
        ],
      },
      {
        h: "Arkadaşlarınla iletişimde kalmak için seçenekler",
        p: [
          "Sadece mesajlaşma yeterliyse WhatsApp veya Telegram grupları iş görür. Kalıcı ses odaları, roller ve kanallarla düzenli bir sunucu, ve ekran paylaşımı istiyorsan Descall gibi Discord tarzı bir uygulama daha uygun olur.",
          "Descall Türkiye’de geliştirilir, Türkiye’den doğrudan erişilebilir ve şunları ücretsiz sunar: sunucular, roller ve kanal izinleri, hazır şablonlar, sesli ve görüntülü arama, kalite ön ayarlı ekran paylaşımı, gürültü azaltma, hazır oyun şablonları. Windows, iPhone ve iPad, Android ve tarayıcıdan kullanılabilir.",
        ],
      },
      {
        h: "Discord tekrar açılırsa ne olacak?",
        p: [
          "Erişim engeli kaldırılırsa Discord hesapların ve sunucuların büyük ihtimalle olduğu gibi duruyor olacak. Descall’a geçmek, Discord hesabını silmek anlamına gelmez; birçok grup ikisini birlikte kullanabilir. Descall’da kurduğun sunucu, roller ve arkadaş listen de her durumda seninle kalır.",
          "Bu sayfadaki kaynakları her ay yeniden gözden geçiriyoruz. Başlığın altındaki tarihler, sayfanın en son ne zaman güncellendiğini ve aktarılan en yeni haberlerin hangi aya ait olduğunu gösterir. Bunlar kendi yaptığımız bir erişim testinin tarihi değildir.",
        ],
      },
    ],
    faq: [
      {
        q: "Discord açıldı mı?",
        a: `${CHECKED} tarihli haberlere göre hayır. Discord’a Türkiye’den erişim 9 Ekim 2024’te mahkeme kararıyla engellendi ve bu haberlerde engelin kaldırıldığına dair resmi bir karar yer almıyordu. Erişimi kendimiz test etmiyoruz.`,
      },
      {
        q: "Discord neden kapatıldı?",
        a: "Haberlere göre BTK, Ankara 1. Sulh Ceza Hâkimliği’nin 9 Ekim 2024 tarihli kararını uyguladı. Karar, 5651 sayılı Kanun’un 8. maddesi kapsamında çocukların cinsel istismarı ve müstehcenlik suçlarına dair yeterli şüphe gerekçesiyle verildi.",
      },
      {
        q: "Discord ne zaman açılacak?",
        a: "Açıklanmış kesin bir tarih yok. Haziran 2026’da Bakan Uraloğlu’nun platformun yakında açılabileceğini söylediği haberler çıktı, ancak sonraki haberlerde erişimin açıldığına dair bir bilgi yer almıyordu.",
      },
      {
        q: "Discord yerine ne kullanabilirim?",
        a: "Mesajlaşma için WhatsApp veya Telegram; sunucu, ses kanalı ve ekran paylaşımı için Türkiye’de geliştirilen ücretsiz Descall kullanılabilir.",
      },
    ],
    related: related("/tr/discord-acildi-mi", ["devices"]),
  },

  "/tr/discord-alternatifleri": {
    path: "/tr/discord-alternatifleri",
    kicker: "Karşılaştırma · 2026",
    h1: "Discord alternatifleri: 2026 için dürüst karşılaştırma",
    lead:
      "Discord alternatifleri listelerinin çoğu aynı uygulamaları sıralayıp hepsine “harika” der. Bu sayfada farklı bir şey yapıyoruz: her uygulamanın gerçekten neyde iyi olduğunu ve neyde zayıf kaldığını yazıyoruz. Descall’ı biz geliştiriyoruz; bu yüzden onun sınırlarını da açıkça söylüyoruz.",
    sections: [
      {
        h: "Nasıl değerlendirdik?",
        p: [
          "Her uygulamayı Discord’un en çok kullanılan beş işine göre değerlendirdik: kalıcı ses odaları, grup mesajlaşma, sunucu/kanal/rol yapısı, ekran paylaşımı ve hazır sunucu şablonları. Bunlara fiyat, Türkçe arayüz, Türkiye’den erişim ve platform desteğini (Windows, iPhone, Android, tarayıcı) ekledik. Özellik bilgileri, uygulamaların genel ve uzun süredir bilinen yeteneklerine dayanıyor; fiyat ve özellik ayrıntıları zamanla değişebilir, karar vermeden önce resmi sitelerini kontrol etmeni öneririz.",
        ],
      },
      {
        h: "Descall",
        p: [
          "Güçlü yanları: Discord’a en yakın yapı. Sunucular, kategoriler, yazı/ses/sahne kanalları, rol hiyerarşisi ve kanal izinleri, hazır şablonlar, davet bağlantıları ve yerleşik moderasyon var. Sesli/görüntülü arama, kalite ön ayarlı ekran paylaşımı, gürültü azaltma ve hazır oyun şablonları ücretsiz. Türkiye’de geliştiriliyor, Türkçe arayüzü var, Türkiye’den doğrudan erişiliyor. Windows, iPhone ve iPad, Android ve tarayıcıda çalışıyor.",
          "Zayıf yanları: Discord’un bot pazarı ve entegrasyon ekosistemi yok. Beta aşamasında olduğu için zaman zaman hatalarla karşılaşılabilir. Çok büyük, herkese açık topluluklar için tasarlanmadı; arkadaş grupları, klanlar ve küçük‑orta topluluklar için en iyi sonucu verir. Tüm mesaj geçmişi için varsayılan uçtan uca şifreleme iddiası yok.",
          "Kimin için: Discord’daki sunucu + ses + ekran paylaşımı alışkanlığını korumak isteyen arkadaş grupları, oyun klanları ve öğrenci toplulukları.",
        ],
      },
      {
        h: "TeamSpeak",
        p: [
          "Güçlü yanları: Oyuncular arasında uzun yıllardır bilinen, ses odaklı bir uygulama. Ses kalitesi ve düşük gecikme konusunda iyi bir üne sahip; kendi sunucunu barındırma seçeneği teknik gruplara kontrol sağlıyor.",
          "Zayıf yanları: Discord tarzı zengin mesajlaşma, kolay davet ve modern topluluk özellikleri açısından daha sınırlı. Sunucu kurulumu ve yönetimi yeni başlayanlar için karmaşık olabilir; arayüzü Discord’a alışkın kullanıcılara eski gelebilir.",
          "Kimin için: Ağırlıklı olarak sesle iletişim kuran, teknik bilgisi olan ve sunucusunu kendisi yönetmek isteyen oyun grupları.",
        ],
      },
      {
        h: "Mumble",
        p: [
          "Güçlü yanları: Açık kaynaklı, ücretsiz ve düşük gecikmeli bir sesli sohbet yazılımı. Kendi sunucunu kurabilirsin; hafif ve verimli.",
          "Zayıf yanları: Arayüz sade ama eski; mesajlaşma, ekran paylaşımı ve topluluk yönetimi Discord’a kıyasla çok sınırlı. Kurulum teknik bilgi gerektirir.",
          "Kimin için: Sadece ses isteyen, açık kaynak tercih eden ve sunucu yönetmekten çekinmeyen kullanıcılar.",
        ],
      },
      {
        h: "Telegram",
        p: [
          "Güçlü yanları: Mesajlaşmada çok güçlü; büyük gruplar, kanallar, botlar ve dosya paylaşımı. Türkiye’de yaygın kullanılıyor; telefon ve masaüstünde iyi çalışıyor. Grup sesli sohbetleri de var.",
          "Zayıf yanları: Discord’daki gibi tek bir topluluk içinde çok sayıda kalıcı ses kanalı, rol bazlı kanal izinleri ve sunucu yapısı yok. Hazır oyun sunucusu şablonları da sunmuyor.",
          "Kimin için: Ağırlıklı olarak yazışan, duyuru kanalı veya büyük sohbet grubu isteyen topluluklar.",
        ],
      },
      {
        h: "WhatsApp",
        p: [
          "Güçlü yanları: Neredeyse herkesin telefonunda zaten var; kurulum ve davet derdi yok. Mesajlaşma ve kısa grup aramaları için pratik.",
          "Zayıf yanları: Kalıcı ses odaları, kanallar, roller ve topluluk yönetimi açısından Discord’un yerini tutmaz. Masaüstünde oyun oynarken uzun süreli sesli sohbet için tasarlanmamıştır.",
          "Kimin için: Küçük arkadaş grupları için günlük mesajlaşma; sesli oyun akşamları için ise genelde yetersiz.",
        ],
      },
      {
        h: "Slack",
        p: [
          "Güçlü yanları: Kanallar, konu başlıkları (thread), entegrasyonlar ve aramada çok güçlü. İş ekipleri için endüstri standardı araçlardan biri.",
          "Zayıf yanları: İş odaklı; ücretsiz planı mesaj geçmişi ve bazı özellikler açısından sınırlı. Oyun, arkadaş grubu ve kalıcı ses odası kültürüne uygun değil.",
          "Kimin için: Profesyonel ekipler ve iş toplulukları.",
        ],
      },
      {
        h: "Element (Matrix)",
        p: [
          "Güçlü yanları: Açık ve merkeziyetsiz Matrix protokolünü kullanır; kendi sunucunu barındırabilirsin ve uçtan uca şifrelemeye önem verir. Gizlilik odaklı topluluklar için iyi bir seçenek.",
          "Zayıf yanları: Kurulum ve kavramlar (sunucular arası federasyon gibi) yeni kullanıcılar için karmaşık olabilir. Sesli sohbet ve oyuncu odaklı özellikler Discord kadar akıcı değil.",
          "Kimin için: Gizliliği ve kendi altyapısını yönetmeyi ön planda tutan teknik topluluklar.",
        ],
      },
      {
        h: "Özet karşılaştırma",
        p: ["Hangi ihtiyaç için hangisi daha uygun:"],
        list: [
          "Discord’a en yakın deneyim (sunucu + ses + roller + ekran paylaşımı) → Descall",
          "Oyun klanı ve ekip → Descall",
          "Sadece ses, kendi sunucun → TeamSpeak veya Mumble",
          "Yoğun mesajlaşma, duyuru kanalı → Telegram",
          "Herkesin zaten kullandığı basit grup sohbeti → WhatsApp",
          "İş ekibi → Slack",
          "Gizlilik ve kendi altyapın → Element (Matrix)",
        ],
      },
      {
        h: "Seçmeden önce bir hafta dene",
        p: [
          "En iyi Discord alternatifi, grubunun hatırlatma yapmadan kendiliğinden kullandığı uygulamadır. Bir veya iki adayı seç, gerçek arkadaşlarınla bir hafta boyunca akşam buluşmalarını orada yap. Hangisinde herkes kendiliğinden toplanıyorsa cevap odur.",
          "Descall’ı denemek için hesap açmak ücretsiz ve bir dakika sürer; tarayıcıdan kurulum olmadan başlayabilirsin.",
        ],
      },
    ],
    faq: [
      {
        q: "En iyi Discord alternatifi hangisi?",
        a: "İhtiyaca bağlı. Sunucu, ses kanalı, roller ve ekran paylaşımı istiyorsan Descall Discord’a en yakın deneyimi sunar; sadece ses için TeamSpeak/Mumble, mesajlaşma için Telegram/WhatsApp, iş için Slack daha uygundur.",
      },
      {
        q: "Türkçe Discord alternatifi var mı?",
        a: "Evet. Descall Türkiye’de geliştirilir ve Türkçe arayüzle kullanılabilir.",
      },
      {
        q: "Ücretsiz Discord alternatifleri hangileri?",
        a: "Descall’da sohbet, sunucular, ses ve ekran paylaşımı ücretsizdir. Mumble açık kaynak ve ücretsizdir; Telegram ve WhatsApp da ücretsiz kullanılabilir.",
      },
      {
        q: "Bu karşılaştırma tarafsız mı?",
        a: "Descall’ı biz geliştiriyoruz; bu yüzden tamamen tarafsız olduğumuzu iddia etmiyoruz. Bunun yerine her uygulamanın, Descall dahil, zayıf yanlarını da açıkça yazdık.",
      },
    ],
    related: related("/tr/discord-alternatifleri", ["teamspeak", "program", "privacy", "devices"]),
  },
};

/* Extra depth per page (merged below). Kept separate for readability. */
const EXTRA = {
  "/tr/discord-alternatifi": {
    sections: [
      {
        h: "Bir Discord alternatifinde nelere dikkat etmelisin?",
        p: [
          "Erişim: Uygulamanın Türkiye’den ek bir ayar yapmadan, doğrudan açılması gerekir. Grubundaki herkesin aynı karmaşık kurulumu yapmasını beklemek, geçişin başarısız olmasının en büyük sebeplerinden biri.",
          "Ses kalitesi ve kararlılık: Discord alışkanlığının merkezinde ses kanalları var. Ses kopuyorsa ya da yankı yapıyorsa diğer özelliklerin pek önemi kalmaz. Descall sesi WebRTC ile taşır, zor ağlarda bağlantı için TURN sunucuları kullanır ve isteğe bağlı gürültü azaltma sunar.",
          "Düzen: Roller, kanal izinleri ve kategoriler, büyüyen bir grubun dağılmasını önler. Sadece tek bir grup sohbeti sunan uygulamalar beş kişilik bir ekip için yeterli olabilir, ama yirmi kişilik bir klan için kısa sürede kaosa dönüşür.",
          "Fiyat: Temel iletişimin ücretli bir aboneliğe bağlanmaması, herkesin eşit şartlarda katılabilmesi demek. Descall’da sohbet, ses, görüntü ve ekran paylaşımı ücretsizdir.",
          "Platformlar: Grubunda Windows, iPhone, Android ve sadece tarayıcı kullanan kişiler olabilir. Tek hesapla her yerden bağlanabilmek, kimsenin dışarıda kalmamasını sağlar.",
        ],
      },
      {
        h: "Sık yapılan geçiş hataları",
        p: [
          "Her şeyi bir günde taşımaya çalışmak: Elli kanallı bir sunucuyu ve tüm bot ayarlarını birebir kopyalamaya çalışmak yorucu ve gereksiz. Önce gerçekten kullanılan kanalları kur, gerisi ihtiyaç oldukça gelsin.",
          "Davet bağlantısını kaybetmek: Davet bağlantısını tek bir mesajla paylaşıp unutmak, yeni gelenlerin yolu bulamamasına neden olur. Bağlantıyı grup sohbetinin açıklamasına veya sabitlenmiş mesaja koy.",
          "Yetkili belirlememek: Sunucuyu kuran kişi her şeyi tek başına yönetmeye çalışırsa kısa sürede yorulur. Moderatör rolünü güvendiğin birkaç kişiye ver; Descall’da roller ve izinler bunun için var.",
        ],
      },
      SECTION_NO_VPN,
      SECTION_SYSTEM,
      {
        h: "Oyuncular, TeamSpeak’ten gelenler ve ekran paylaşanlar için",
        p: [
          "Discord’u en çok oyun akşamları için kullanıyorduysanız, oyun için sesli sohbet programı sayfası Windows uygulamasını, bas-konuşu ve gürültü bastırmayı oyuncu gözüyle anlatıyor; Minecraft, CS2, League of Legends ve PUBG Mobile için de ayrı kurulum önerileri var. Klanın eskiden TeamSpeak kullanıyorduysa TeamSpeak alternatifi sayfasında kavramların Descall’daki karşılıklarını bulursun.",
          "Sadece arkadaşlarınla konuşup ekran paylaşmak istiyorsan ücretsiz grup sesli arama ve ekran paylaşımı programı sayfaları, grup araması ile ses kanalı arasındaki farkı ve kalite ayarlarını adım adım anlatıyor. Bağlantılar sayfanın sonundaki ilgili sayfalar listesinde.",
        ],
      },
    ],
    faq: [
      {
        q: "Descall’ı kullanmak için VPN gerekir mi?",
        a: "Hayır. Descall Türkiye’de geliştirilir ve web sitesi, Windows, iPhone, iPad ve Android uygulamaları Türkiye’den doğrudan açılır.",
      },
      {
        q: "Descall güvenli mi?",
        a: "Trafik HTTPS/TLS ile, sesli ve görüntülü aramalar DTLS/SRTP ile aktarım sırasında şifrelenir; hesabını iki adımlı doğrulamayla koruyabilirsin. Mesajlar cihazlar arasında eşitlenmek için sunucuda saklanır ve varsayılan uçtan uca şifreleme iddiası yoktur.",
      },
      {
        q: "Descall’da Türkçe arayüz var mı?",
        a: "Evet. Descall’ın arayüzü Türkçe kullanılabilir; bu web sitesinin Türkçe bölümü de Türkçe konuşan kullanıcılar için hazırlandı.",
      },
      {
        q: "Hesap açmak için telefon numarası gerekiyor mu?",
        a: "Hayır. E‑posta adresinle ya da Google hesabınla ücretsiz hesap açabilirsin.",
      },
    ],
  },
  "/tr/turk-sohbet-uygulamasi": {
    sections: [
      {
        h: "Gündelik kullanımda Descall",
        p: [
          "Akşam saatlerinde arkadaşlarınla sunucundaki “Sohbet” ses kanalına girersin; kimin konuştuğunu görürsün, biri oyundaki bir anı göstermek istediğinde ekranını paylaşır. Gün içinde DM’lerden yazışır, grup sohbetinde link ve görsel paylaşırsın. Hafta sonu klan maçı varsa duyuru kanalından herkese haber verirsin.",
          "Okul döneminde aynı sunucuda bir “Ders” kategorisi açıp çalışma odası kurabilir, sınav öncesi birlikte soru çözerken ekran paylaşabilirsin. Bunların hepsi tek uygulamada ve tek hesapla olur; Windows’ta masaüstü uygulaması, telefonda iPhone ya da Android uygulaması veya herhangi bir bilgisayarda tarayıcı sürümüyle.",
        ],
      },
      {
        h: "Neden yerli bir alternatif önemli?",
        p: [
          "Bir iletişim uygulamasını seçerken sadece özellik listesine değil, uygulamanın kimin tarafından, hangi önceliklerle geliştirildiğine de bakmak gerekir. Descall’ın geliştiricisi Türkiye’de yaşıyor; Türkiye’deki kullanıcıların alışkanlıklarını, saat dilimini, dilini ve gündemini biliyor.",
          "Bu, örneğin Türkçe metinlerin çeviri kokmadan yazılması, geri bildirimlerin Türkçe değerlendirilmesi ve Türkiye’deki oyuncu ve öğrenci topluluklarının ihtiyaçlarının ürün yol haritasında öncelik bulması anlamına geliyor. Descall’ın gizlilik politikası ve hizmet şartları da Türkçe olarak yayımlanır.",
        ],
      },
      {
        h: "Gizlilik ve güvenlik",
        p: [
          "Web ve API trafiği HTTPS/TLS ile, sesli ve görüntülü aramalar WebRTC’nin DTLS/SRTP şifrelemesiyle taşınır. Mesajlar cihazlarının sohbet geçmişini yükleyebilmesi için sunucuda saklanır; Descall tüm mesajlar için varsayılan uçtan uca şifreleme iddiasında bulunmaz. Hangi verilerin neden tutulduğu, ne kadar saklandığı ve nasıl silinebileceği Gizlilik sayfasında Türkçe olarak açıklanır. Hesabını iki adımlı doğrulamayla koruyabilirsin; Descall hesapları 13 yaş ve üzeri içindir.",
        ],
      },
      SECTION_NO_VPN,
      SECTION_SYSTEM,
    ],
    faq: [
      {
        q: "Türk sohbet uygulaması Descall’ı kullanmak için VPN gerekir mi?",
        a: "Hayır. Descall Türkiye’de geliştirilir; web sitesi, Windows, iPhone, iPad ve Android uygulamaları Türkiye’den doğrudan açılır.",
      },
      {
        q: "Descall ücretsiz mi?",
        a: "Evet. Sohbet, sunucular, sesli ve görüntülü arama ve ekran paylaşımı ücretsizdir. Descall+ ve Descall Ultra, ek masaüstü araçları sunan isteğe bağlı üyeliklerdir; mağazadaki kozmetikler ise uygulamada kazanılan DesCoin ile alınır.",
      },
      {
        q: "Descall hangi cihazlarda çalışıyor?",
        a: "Windows masaüstü uygulaması (Windows 10 ve 11, 64 bit), App Store’da iPhone ve iPad uygulaması (iOS 15 ve üzeri), Android uygulaması (Android 7.0 ve üzeri) ve kurulum gerektirmeyen tarayıcı sürümü var. Aynı hesapla hepsinden bağlanabilirsin.",
      },
    ],
  },
  "/tr/discord-yerine-ne-kullanilir": {
    sections: [
      {
        h: "Senaryo 6: Yayıncılar ve içerik üreticileri",
        p: [
          "Yayıncılar topluluklarıyla yayın dışında da iletişimde kalmak ister: duyurular, etkinlik planlama, izleyicilerle sesli sohbet ve sadece belirli izleyicilerin görebildiği özel kanallar. Discord bu konuda yaygın bir tercih olsa da, Ekim 2024’te haberlere yansıyan erişim engeli birçok yayıncıyı yeni bir alan aramaya itti (güncel durum ve tarihli kaynaklar için “Discord açıldı mı?” sayfasına bak).",
          "Descall’ın Yayın şablonu duyuru, sohbet, etkinlik ve sahne kanallarıyla gelir. Sahne kanalları, bir kişinin konuşup diğerlerinin dinlediği soru‑cevap veya sohbet etkinlikleri için uygundur. Roller ile destekçilere veya moderatörlere özel kanallar açabilirsin. Ancak Discord’daki gibi yayın platformlarıyla otomatik abonelik entegrasyonları veya özel botlar Descall’da yok; bunu bilerek karar vermek önemli.",
        ],
      },
      {
        h: "Bir uygulamayı denerken nelere bakmalı?",
        p: [
          "İlk gün: Hesap açmak ve ilk odaya girmek ne kadar sürdü? Arkadaşların davet bağlantısıyla kolayca katılabildi mi? Kurulum isteyen bir uygulama mı, tarayıcıdan da açılıyor mu?",
          "İlk hafta: Ses kalitesi her akşam tutarlı mıydı? Kopma, yankı veya gecikme oldu mu? Ekran paylaşımı akıcı mıydı? Telefondan bağlananlar sorun yaşadı mı?",
          "İlk ay: Grup hatırlatma yapmadan kendiliğinden yeni uygulamada mı toplanıyor? Eski uygulamaya geri dönme isteği var mı? Bu son soru, hangi uygulamanın gerçekten işe yaradığını en net gösteren ölçüttür.",
        ],
      },
    ],
    faq: [
      {
        q: "Discord yerine oyuncular ne kullanıyor?",
        a: "Sadece ses isteyenler TeamSpeak veya Mumble’ı, sunucu, roller ve ekran paylaşımını bir arada isteyenler Descall gibi Discord tarzı uygulamaları tercih ediyor.",
      },
      {
        q: "Discord yerine ne kullanılır, okul grupları için?",
        a: "Öğrencilerin kendi aralarında buluşması için Descall’ın Ders şablonu kullanışlıdır; resmi ödev ve not süreçleri için okulun eğitim platformu daha uygundur.",
      },
    ],
  },
  "/tr/sesli-sohbet-uygulamasi": {
    sections: [
      {
        h: "Sesli sohbet uygulamalarını karşılaştırırken",
        p: [
          "Mesajlaşma uygulamalarındaki grup aramaları: Kolay ve herkesin telefonunda var; ancak arama bittiğinde oda da kaybolur. Her seferinde birinin araması, diğerlerinin cevap vermesi gerekir. Uzun oyun akşamları için yorucu olabilir.",
          "Toplantı uygulamaları: Ekran paylaşımı ve görüntü konusunda güçlüdür; ama toplantı bağlantısı, takvim ve süre sınırı gibi iş odaklı yapılar arkadaş sohbeti için fazla resmi kalır.",
          "Klasik ses yazılımları: Ses kalitesi iyi olabilir, ancak çoğu zaman sunucu kurulumu gerektirir ve mesajlaşma, roller, ekran paylaşımı gibi özellikler sınırlıdır.",
          "Discord tarzı uygulamalar: Kalıcı ses odaları, mesajlaşma, roller ve ekran paylaşımını bir araya getirir. Descall bu gruptadır ve temel özelliklerin tamamı ücretsizdir.",
        ],
      },
      {
        h: "Ses kanallarını düzenlemek için öneriler",
        p: [
          "Amaca göre kanal aç: “Genel sohbet”, “Oyun”, “Ders/Çalışma” ve “AFK” gibi kanallar, kimin ne yaptığını herkesin görmesini sağlar. Ders çalışan biriyle oyun oynayan bir grup aynı odada birbirini rahatsız etmez.",
          "İzinleri kullan: Yetkili toplantıları için bir ses kanalını sadece moderatör rolüne açabilirsin. Etkinlik günlerinde sahne kanalıyla bir kişinin konuşup diğerlerinin dinlediği düzen kurabilirsin.",
          "Kategorilerle grupla: Ses ve yazı kanallarını kategoriler altında toplamak, sunucu büyüdükçe karmaşayı önler. Hazır şablonlar bu düzeni senin yerine kurar.",
        ],
      },
    ],
    faq: [
      {
        q: "Sesli sohbet için hangi uygulama daha iyi?",
        a: "Kısa aramalar için mesajlaşma uygulamaları yeterli; kalıcı ses odaları, ekran paylaşımı ve topluluk düzeni istiyorsan Descall gibi Discord tarzı bir uygulama daha uygundur.",
      },
      {
        q: "Sesli sohbet sırasında ekran paylaşabilir miyim?",
        a: "Evet. Birebir aramada, grup aramasında veya sunucu ses kanalında ekranını kalite ön ayarlarıyla paylaşabilirsin.",
      },
    ],
  },
  "/tr/oyuncu-sohbet-uygulamasi": {
    sections: [
      {
        h: "Klan sunucusu için örnek yapı",
        p: ["Oyun şablonundan başlayıp kendi klanına göre şöyle bir düzen kurabilirsin:"],
        list: [
          "Bilgi kategorisi: duyurular (sadece liderler yazar), kurallar, yeni üyeler",
          "Sohbet kategorisi: genel sohbet, ekran görüntüleri ve klipler, oyun dışı muhabbet",
          "Ses kategorisi: rekabetçi takım 1, rekabetçi takım 2, rahat oyun, AFK",
          "Yönetim kategorisi: yetkili sohbeti ve yetkili ses odası (sadece moderatörler)",
          "Etkinlik: turnuva veya klan gecesi için sahne kanalı",
        ],
      },
      {
        h: "Yeni oyuncuları klana katmak",
        p: [
          "Birlikte birkaç oyun oynadığın ve anlaştığın oyunculara davet bağlantısı gönderip klan sunucuna çağırabilirsin.",
          "Yeni gelenler için “yeni üyeler” kanalında kısa bir karşılama mesajı ve kurallar, uyum sürecini kolaylaştırır. Deneme süresi uygulamak istiyorsan yeni üyelere ayrı bir rol verip bazı kanalları sadece kalıcı üyelere açabilirsin.",
        ],
      },
      {
        h: "Turnuva ve etkinlik geceleri",
        p: [
          "Klan içi turnuva veya topluluk gecesi düzenlerken duyuru kanalından tarih ve kuralları paylaş, takımları ayrı ses kanallarına dağıt, sonuçları sohbet kanalında topla. Sahne kanalı, açılış konuşması veya ödül anonsu gibi bir kişinin konuşup diğerlerinin dinlediği anlar için uygun. Ekran paylaşımıyla final maçını herkesin izleyebileceği bir kanalda yayınlayabilirsin.",
        ],
      },
    ],
    faq: [
      {
        q: "Ekran paylaşımında oyun akıcı görünür mü?",
        a: "Ekran paylaşımında kalite ön ayarları var; akıcılığı veya netliği öncelikleyen ayarı seçebilirsin. Sonuç bağlantı hızına da bağlıdır.",
      },
    ],
  },
  "/tr/discord-acildi-mi": {
    sections: [
      {
        h: "Zaman çizelgesi",
        p: ["Discord’un Türkiye’deki erişim durumunun kısa özeti:"],
        list: [
          "9 Ekim 2024: BTK, Ankara 1. Sulh Ceza Hâkimliği’nin 2024/12907 D. İş sayılı kararıyla Discord’a Türkiye’den erişimi engelledi (aynı gün yayımlanan ulusal haberler).",
          "Ekim 2024 sonrası: Web sitesi, masaüstü ve mobil uygulamalar Türkiye’deki internet servis sağlayıcıları üzerinden normal şekilde açılmaz hale geldi.",
          "2025: Haberlere göre engel yıl boyunca sürdü; kullanıcılar ve topluluklar alternatif uygulamalara yöneldi.",
          "Haziran 2026: Bakan Uraloğlu’nun, Discord’un istenen kriterleri karşıladığını ve yakında açılabileceğini söylediği haberler çıktı.",
          `${CHECKED}: Bu ay yayımlanan haberlere göre erişim hâlâ kapalıydı ve engelin kaldırıldığına dair resmi bir karar yoktu.`,
        ],
      },
      {
        h: "Discord’a erişip erişemediğini nasıl anlarsın?",
        p: [
          "Discord uygulaması açılışta sürekli bağlanmaya çalışıyorsa, web sitesi yüklenmiyorsa veya zaman aşımı hatası veriyorsa bunun sebebi büyük olasılıkla erişim engelidir; cihazında bir sorun olduğu anlamına gelmez. Uygulamayı silip yeniden kurmak bu durumu değiştirmez.",
          "Bazı kullanıcılar mobil veri ile Wi‑Fi arasında farklı sonuçlar gördüğünü söyleyebilir; bu genelde kısa süreli farklılıklardır ve engelin kaldırıldığı anlamına gelmez. Erişimin resmi olarak açılıp açılmadığını anlamanın en güvenilir yolu resmi açıklamalar ve güvenilir haber kaynaklarıdır.",
        ],
      },
      {
        h: "Topluluğunu kaybetmemek için",
        p: [
          "Engelden en çok etkilenenler, yıllar içinde kurulmuş toplulukları yöneten kişiler oldu. Topluluğunu ayakta tutmak için üyelerine ulaşabileceğin bir yedek kanal (örneğin bir mesajlaşma grubu) oluşturmak ve yeni ortak alanın davet bağlantısını oradan paylaşmak en pratik yöntem.",
          "Descall’da şablonlarla sunucunun iskeletini dakikalar içinde yeniden kurabilir, rolleri ve kanal izinlerini eski düzenine benzer şekilde ayarlayabilirsin. Mesaj geçmişini taşıyan bir araç yok; ama aktif bir topluluk için en önemli şey, insanların bir sonraki akşam aynı yerde buluşabilmesi.",
        ],
      },
    ],
    faq: [
      {
        q: "Discord’u telefondan kullanabilir miyim?",
        a: "Aktarılan haberlere göre erişim engeli mobil uygulamaları da kapsıyordu; engel sürdüğü sürece Türkiye’deki internet bağlantıları üzerinden Discord mobil uygulaması da normal şekilde çalışmıyordu. Durum o tarihten sonra değişmiş olabilir.",
      },
      {
        q: "Discord hesabım silindi mi?",
        a: "Haberlere göre erişim engeli hesapları silmedi; yalnızca Türkiye’den erişimi kısıtladı. Hesabın ve sunucuların Discord tarafında durmaya devam ediyor olmalı; kesin bilgi için Discord’un kendi açıklamalarına bakmak en doğrusu.",
      },
    ],
  },
  "/tr/discord-alternatifleri": {
    sections: [
      {
        h: "Özellik bazında kısa karşılaştırma",
        p: ["Discord’un en çok kullanılan özelliklerine göre genel bir tablo (✓ var, ~ sınırlı, – yok/uygun değil):"],
        list: [
          "Kalıcı ses odaları: Descall ✓ · TeamSpeak ✓ · Mumble ✓ · Telegram ~ · WhatsApp – · Slack ~ · Element ~",
          "Sunucu, kanal ve rol yapısı: Descall ✓ · TeamSpeak ~ · Mumble ~ · Telegram ~ · WhatsApp – · Slack ✓ · Element ✓",
          "Ekran paylaşımı: Descall ✓ · TeamSpeak ~ · Mumble – · Telegram ~ · WhatsApp ~ · Slack ~ · Element ~",
          "Hazır oyun şablonları: Descall ✓ · diğerleri –",
          "Kurulumsuz tarayıcı kullanımı: Descall ✓ · Telegram ✓ · WhatsApp ✓ · Slack ✓ · Element ✓ · TeamSpeak – · Mumble –",
          "Türkçe ve Türkiye’de geliştirilen: Descall ✓",
        ],
      },
      {
        h: "Birden fazla uygulamayı birlikte kullanmak",
        p: [
          "Pek çok grup tek bir uygulamaya bağlı kalmak zorunda değil. Örneğin günlük kısa yazışmalar için WhatsApp grubu, akşam oyun ve ses buluşmaları için Descall sunucusu kullanmak yaygın ve mantıklı bir düzen. Önemli olan, her uygulamanın hangi iş için kullanılacağının grupta net olması.",
          "Bu yaklaşım geçişi de kolaylaştırır: kimseyi alışkanlıklarından tamamen koparmadan, sadece ses ve sunucu ihtiyacını yeni uygulamaya taşırsın. Zamanla grubun hangi uygulamada daha çok vakit geçirdiği kendiliğinden ortaya çıkar.",
        ],
      },
    ],
    faq: [
      {
        q: "Discord’a en çok benzeyen uygulama hangisi?",
        a: "Sunucu, kanal, rol, ses kanalı ve ekran paylaşımı yapısıyla Descall, bu listedeki uygulamalar arasında Discord’a en yakın deneyimi sunar.",
      },
      {
        q: "Discord alternatifleri arasında oyunculara en uygun hangisi?",
        a: "Hazır oyun şablonları, ses kanalları ve ekran paylaşımı nedeniyle Descall oyuncu grupları için güçlü bir seçenek; sadece ses isteyenler TeamSpeak veya Mumble’ı da değerlendirebilir.",
      },
    ],
  },
};

for (const [p, extra] of Object.entries(EXTRA)) {
  const page = TR_LANDINGS[p];
  const at = Math.max(1, page.sections.length - 1);
  page.sections.splice(at, 0, ...extra.sections);
  page.faq.push(...extra.faq);
}

const EXTRA2 = {
  "/tr/turk-sohbet-uygulamasi": {
    h: "Discord kullanıcılarının en çok sorduğu üç şey",
    p: [
      "“Arkadaşlarım da gelecek mi?” Geçişin en zor kısmı bu. Descall’da kayıt ücretsiz ve tarayıcıdan bir dakikada yapılabildiği için arkadaşlarından bir şey kurmalarını istemek zorunda değilsin; davet bağlantısını göndermen yeterli. Masaüstü, iPhone ya da Android uygulamasını sonradan, isteyen kurar.",
      "“Sunucumu sıfırdan mı kuracağım?” Boş bir sunucuyla da başlayabilirsin, ama şablonlar işin büyük kısmını yapar. Oyun, Topluluk, Ders, Arkadaşlar ve Yayın şablonları rolleri, kategorileri ve kanalları hazır getirir; sen sadece isimleri ve izinleri kendine göre düzenlersin.",
      "“Ses kalitesi nasıl?” Descall sesi ve görüntüyü WebRTC ile taşır; zor ağlarda bağlantı kurulabilmesi için TURN sunucuları kullanılır. Kulaklık ve isteğe bağlı gürültü azaltma ile çoğu grup ilk akşamdan farkı hissetmez. Bir sorun yaşarsan geri bildirim göndermen, sorunun hızlı çözülmesine yardımcı olur.",
    ],
  },
  "/tr/sesli-sohbet-uygulamasi": {
    h: "Sık karşılaşılan ses sorunları ve çözümleri",
    p: [
      "Beni duymuyorlar: Ayarlardan doğru mikrofonun seçili olduğunu ve tarayıcı kullanıyorsan mikrofon izninin verildiğini kontrol et. Susturma simgesinin kapalı olduğundan emin ol.",
      "Yankı var: Genellikle birinin hoparlörden dinlemesinden kaynaklanır. Kulaklık kullanmak yankıyı ortadan kaldırır; gürültü azaltma da yardımcı olur.",
      "Ses kesik kesik geliyor: Bağlantı zayıf olabilir. Wi‑Fi yerine kablolu bağlantı denemek, arka planda büyük indirmeleri durdurmak veya ekran paylaşımında daha düşük bir kalite ön ayarı seçmek çoğu zaman sorunu çözer.",
      "Tarayıcıda ses arka planda kesiliyor: Bazı tarayıcılar arka plandaki sekmeleri kısıtlayabilir. Windows kullanıyorsan masaüstü uygulaması bu sorunu yaşamaz.",
    ],
  },
  "/tr/oyuncu-sohbet-uygulamasi": {
    h: "Discord’dan gelen klanlar için geçiş planı",
    p: [
      "Birinci gün: Klan liderleri Descall’da hesap açar, Oyun şablonuyla sunucuyu kurar ve rolleri eski düzene benzer şekilde adlandırır. Duyuru kanalına kuralları ve kısa bir hoş geldin mesajı yazılır.",
      "İkinci gün: Davet bağlantısı klanın mevcut mesajlaşma grubunda paylaşılır. Aktif üyeler katılır, ses kanallarında ilk buluşma yapılır. Mikrofon ve gürültü azaltma ayarları birlikte kontrol edilir.",
      "Birinci hafta: Tüm klan akşamları ve maçlar Descall ses kanallarında yapılır. Moderatörler denetim kayıtlarını ve izinleri gözden geçirir.",
      "Sonrası: Kullanılmayan kanallar silinir, ihtiyaç duyulan yenileri eklenir. Klanın kendi alışkanlıkları oturdukça sunucu da kendiliğinden şekillenir.",
    ],
  },
  "/tr/discord-acildi-mi": {
    h: "Bu sayfadaki bilgiler hakkında",
    p: [
      "Bu sayfa, Türkiye’deki kullanıcıların “Discord açıldı mı?” sorusuna net bir cevap bulabilmesi için hazırlandı. Bilgiler kamuya açık resmi açıklamalara ve yaygın şekilde haberleştirilmiş gelişmelere dayanıyor; hukuki tavsiye niteliği taşımıyor. Erişimi kendimiz test etmiyoruz ve bir durumu “doğrulanmış” olarak sunmuyoruz; her bilginin hangi tarihte yayımlanan haberlere dayandığını belirtiyoruz. Kaynakları her ay gözden geçiriyor, başlığın altındaki tarihleri buna göre güncelliyoruz.",
      "Descall, Discord ile bağlantılı değildir ve Discord’un bir parçası değildir. Descall, Türkiye’de Demir Sarp Kurtlar tarafından geliştirilen bağımsız bir sohbet uygulamasıdır. Bu sayfada Descall’dan söz etmemizin nedeni, engel sürecinde arkadaşlarıyla iletişimde kalmak isteyenlere Türkiye’den doğrudan erişilebilen bir seçenek sunmak.",
      "Bir bilginin eksik ya da yanlış olduğunu düşünüyorsan contact@descall.com adresine yazabilirsin; kontrol edip gerekirse sayfayı düzeltiriz.",
    ],
  },
};

for (const [p, section] of Object.entries(EXTRA2)) {
  const page = TR_LANDINGS[p];
  page.sections.splice(page.sections.length - 1, 0, section);
}

// 13 Kasım 2026 sayfaları (seo/trLandingsNov13.js): own sections, FAQ and related links.
Object.assign(TR_LANDINGS, TR_LANDINGS_NOV13);

for (const meta of TR_LANDING_META) Object.assign(TR_LANDINGS[meta.path], meta);

export const TR_LANDING_PATHS = Object.keys(TR_LANDINGS);
