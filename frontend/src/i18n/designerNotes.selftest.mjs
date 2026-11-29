// No designer notes in the UI (owner request, Nov 2026). Text that explains the design, the
// layout or the code to the team ("Tek kart, adım yok", "Taslak B", "on one screen",
// "BanDialog", a source path) is not for users, admin screens included. This guard scans
// every catalog value (app, marketing site, iOS / watch / widgets / share, Android) and the
// literal text in the code (JSX text and t("...") keys) for the removed notes and for the
// patterns they followed. Helper text that tells people what to do is fine and is not listed.
//   node src/i18n/designerNotes.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");
const LOCALES = ["tr", "en", "de", "es", "fr", "pt-BR", "ru"];

// Patterns of a designer note. Kept narrow on purpose: "Taslak" alone is a real feature
// (drafts), "A/B" is a real price test and "Beta" is the product's real status.
const PATTERNS = [
  [/\bBanDialog\b/, "a component name (say \"ban dialog\" / \"yasaklama penceresi\")"],
  [/(?<!\p{L})(?:Taslak|Draft|Entwurf|Borrador|Brouillon|Rascunho|Черновик)\s+[A-C](?![\p{L}\d])/u, "a design draft label"],
  [/owner pick|sahibin seçimi/i, "a design decision"],
  [/\bTODO\b|\bFIXME\b/, "a code note"],
  [/lorem ipsum/i, "filler text"],
  [/frontend\/src\/|(?<![\w.])src\/[\w./-]+\.(?:jsx?|mjs|cjs|css)\b/, "a source file path"],
  [/(?<!\p{L})(?:yeni tasarım|new design|canlı veri|live data|pano görünümü)(?!\p{L})/iu, "a design description"],
  [/\bVITE_[A-Z0-9_]+/, "a build setting name"],
  [/(?<!\p{L})(?:1\.\s?(?:faz|aşama)\p{L}*|(?:phase|fase) 1|(?:фазе|этапе) 1)(?!\d)/iu, "a project phase"],
];

// The notes removed in Nov 2026 (every language), by their distinctive part.
const REMOVED = [
  // System / Moderation / People / Audit log headers: the screen describing itself.
  "tek ekranda", "on one screen", "auf einem Bildschirm", "en una sola pantalla", "sur un seul écran", "em uma só tela", "на одном экране",
  "tek masada", "on one desk", "an einem Tisch", "en una sola mesa", "sur une seule table", "em uma só mesa", "на одном столе",
  "yaptırımları tek sayfada", "sanctions on one page", "Sanktionen auf einer Seite", "sanciones en una página", "sanctions sur une seule page", "sanções em uma página", "санкции на одной странице",
  "olağan dışı olanı yakala", "catch what is unusual", "Ungewöhnliches erkennen", "detecta lo inusual", "repérer l'inhabituel", "o que foge do normal", "замечайте необычное",
  // Agent: the layout ("talk on the left, plan on the right").
  "Solda konuş", "Talk on the left", "Links sprechen", "Habla a la izquierda", "Discute à gauche", "Converse à esquerda", "Слева разговор",
  // Games / Credits: the layout's name.
  "Oyuncu çalışma alanı", "Player workspace", "Spieler-Arbeitsbereich", "Espacio de jugadores ·", "Espace joueurs ·", "Área de jogadores ·", "Рабочее место игрока",
  // Descall+ analytics / finance: the design principle.
  "Yalnızca gerçek veri", "Real data only", "Nur echte Daten", "Solo datos reales", "Uniquement des données réelles", "Só dados reais", "Только реальные данные",
  "tahmin edilmez", "nothing is estimated", "nichts wird geschätzt", "nada se estima", "rien n'est estimé", "nada é estimado", "ничего не оценивается",
  // Sign-in card help: "no separate page" explains the design (now short help in every language).
  "No separate page", "Ayrı bir sayfa yok", "Keine eigene Seite", "Sin otra página", "Pas de page à part", "Sem página separada", "Без отдельной страницы",
  // Second round (owner decision, 29 Nov 2026): page slogans and crumbs (live popup, security
  // center, announcements, shop desk, shop 2, performance, overview), the update notes lead,
  // the Descall+ phase 1 notes, the onboarding and sign-up stats targets and the live snippets
  // explanation on the sign-in page. Each sentence as it was, in every language.
  "Tägliches Schaufenster, Sets, Nachtmarkt, Regeln für Erneuern und Geschenke",
  "Veröffentlichungskalender · Schaufenster, Sets, Nachtmarkt und Aktionen in einem Diagramm",
  "Daily storefront, sets, night market, refresh and gift rules",
  "Publishing calendar · storefront, sets, night market and events on one chart",
  "Escaparate diario, sets, mercado nocturno, reglas de renovación y regalos",
  "Calendario de publicación · escaparate, sets, mercado nocturno y eventos en un solo gráfico",
  "Vitrine du jour, sets, marché de nuit, règles de renouvellement et de cadeaux",
  "Calendrier de publication · vitrine, sets, marché de nuit et événements sur un seul graphique",
  "Vitrine diária, conjuntos, mercado noturno, regras de renovação e presentes",
  "Calendário de publicação · vitrine, conjuntos, mercado noturno e eventos num só gráfico",
  "Ежедневная витрина, наборы, ночной рынок, правила обновления и подарков",
  "Календарь публикаций · витрина, наборы, ночной рынок и события на одной шкале",
  "Günlük vitrin, setler, gece pazarı, yenileme ve hediye kuralları",
  "Yayın takvimi · vitrin, setler, gece pazarı ve etkinlikler tek çizelgede",
  "Ankündigungen, die sofort an alle gehen, mit Planung, Zielgruppe und Interaktion",
  "Announcements published live to everyone, with scheduling, audience and engagement",
  "Anuncios que llegan al instante a todos, con programación, público e interacción",
  "Annonces diffusées en direct à tous, avec planification, audience et engagement",
  "Anúncios publicados ao vivo para todos, com agendamento, público e engajamento",
  "Объявления, которые сразу получают все, с планированием, аудиторией и статистикой",
  "Tüm kullanıcılara anlık yayınlanan duyurular, zamanlama, hedef kitle ve etkileşim",
  "Gutscheincodes für Mitgliedschaften. In Phase 1 bewirken nur Gutscheine für kostenlose Mitgliedschaften etwas.",
  "In Phase 1 werden keine Preise festgelegt.",
  "Live-Status, aktive Nutzer und neue Anmeldungen.",
  "Hier ist alles, was du seit deinem letzten Besuch verpasst hast.",
  "Here is everything you missed since your last visit.",
  "Live status, active users and new sign-ups.",
  "Códigos de cupón para membresías. En la fase 1 solo cambian algo los cupones de membresía gratuita.",
  "En la fase 1 no se fijan precios.",
  "Estado en vivo, usuarios activos y nuevos registros.",
  "Esto es todo lo que te perdiste desde tu última visita.",
  "Codes coupon pour les abonnements. En phase 1, seuls les coupons d'abonnement gratuit ont un effet.",
  "Aucun prix n'est fixé en phase 1.",
  "État en direct, utilisateurs actifs et nouvelles inscriptions.",
  "Voici tout ce que tu as manqué depuis ta dernière visite.",
  "Gesendetes live verfolgen, zurückrufen, an Verpasser erneut senden",
  "Follow what you sent live, recall it, resend to people who missed it",
  "Sigue en vivo lo que enviaste, retíralo, reenvíalo a quien se lo perdió",
  "Suis en direct ce que tu as envoyé, rappelle-le, renvoie-le à ceux qui l’ont manqué",
  "Acompanhe ao vivo o que enviou, recolha, reenvie para quem perdeu",
  "Следите за отправленным в реальном времени, отзывайте, отправляйте пропустившим",
  "Gönderilenleri canlı izle, geri çek, kaçıranlara yeniden gönder",
  "Ziel: erste Nachricht am ersten Tag bei neuen Konten von 42 % auf 65 %. Admins werden nicht gezählt.",
  "Goal: first message on day one for new accounts from 42% to 65%. Admins are not counted.",
  "Meta: primer mensaje el primer día en cuentas nuevas del 42 % al 65 %. No se cuentan admins.",
  "Objectif : premier message dès le premier jour pour les nouveaux comptes de 42 % à 65 %. Les admins ne sont pas comptés.",
  "Meta: primeira mensagem no primeiro dia em contas novas de 42% para 65%. Admins não contam.",
  "Цель: первое сообщение в первый день у новых аккаунтов с 42% до 65%. Админы не учитываются.",
  "Hedef: yeni hesapların ilk gün ilk mesaj oranı %42'den %65'e. Yöneticiler sayılmaz.",
  "System › Performance · Messungen echter Nutzer und Lighthouse CI",
  "System › Performance · real-user metrics and Lighthouse CI",
  "Sistema › Rendimiento · métricas de usuarios reales y Lighthouse CI",
  "Système › Performances · mesures d’utilisateurs réels et Lighthouse CI",
  "Sistema › Desempenho · métricas de usuários reais e Lighthouse CI",
  "Система › Производительность · метрики реальных пользователей и Lighthouse CI",
  "Sistem › Performans · gerçek kullanıcı ölçümleri ve Lighthouse CI",
  "Coupon codes for memberships. In phase 1 only free membership coupons change anything.",
  "Prices are not set in phase 1.",
  "Üyelik kupon kodları. 1. fazda yalnızca ücretsiz üyelik kuponları bir şey değiştirir.",
  "1. fazda fiyat belirlenmez.",
  "Códigos de cupom para assinaturas. Na fase 1 só os cupons de assinatura grátis mudam algo.",
  "Na fase 1 não há preços.",
  "Status ao vivo, usuários ativos e novos cadastros.",
  "Aqui está tudo o que você perdeu desde a última visita.",
  "Коды купонов на подписки. В фазе 1 что-то меняют только купоны на бесплатную подписку.",
  "В фазе 1 цены не задаются.",
  "Текущее состояние, активные пользователи и новые регистрации.",
  "Вот всё, что вы пропустили с последнего визита.",
  "Angriffe live verfolgen, die Plattform mit einem Schritt sperren, jede Einstellungsänderung umkehrbar halten",
  "Watch attacks live, lock the platform in one step, keep every settings change reversible",
  "Sigue los ataques en directo, bloquea la plataforma con un paso y deja cada cambio de ajustes reversible",
  "Suis les attaques en direct, verrouille la plateforme en un geste, garde chaque changement de réglage réversible",
  "Acompanhe ataques ao vivo, trave a plataforma com um toque e mantenha cada mudança de configuração reversível",
  "Следите за атаками вживую, блокируйте платформу одним действием, держите каждое изменение настроек обратимым",
  "Saldırıları canlı izle, platformu tek tuşla kilitle, her ayar değişikliğini geri alınabilir tut",
  "Katalog, DesCoin-Vorgänge, Geschenke und Abgleich",
  "Catalog, DesCoin operations, gifts and reconciliation",
  "Catálogo, operaciones de DesCoin, regalos y conciliación",
  "Catalogue, opérations DesCoin, cadeaux et rapprochement",
  "Catálogo, operações de DesCoin, presentes e conciliação",
  "Каталог, операции с DesCoin, подарки и сверка",
  "Katalog, DesCoin işlemleri, hediyeler ve mutabakat",
  "Son ziyaretinden beri kaçırdığın her şey burada.",
  "Canlı durum, aktif kullanıcılar ve yeni kayıtlar.",
  "Target: email taken and conflict near zero, breached password refusals under 30.",
  "Hedef: e-posta kayıtlı ve çakışma sıfıra yakın",
  "Ziel: „E-Mail vergeben“ und Konflikte nahe null",
  "Objetivo: correo ya en uso y conflictos cerca de cero",
  "Objectif : e-mail déjà utilisé et conflits proches de zéro",
  "Meta: e-mail em uso e conflitos perto de zero",
  "Цель: «email занят» и конфликты около нуля",
  "These snippets come only from public servers and appear after the card has loaded.",
  "48 saat içinde dönsün; dönenlerin bir ar",
  "of people away 7 days come back within 4",
  "der 7 Tage Abwesenden kommen in 48 Std.",
  "de quienes llevan 7 días fuera en 48 h;",
  "des absents depuis 7 jours reviennent so",
  "dos ausentes há 7 dias voltam em 48 h; e",
  "отсутствующих 7 дней возвращаются за 48",
  "Bu kesitler yalnız herkese açık sunuculardan gelir ve kart yüklendikten sonra belirir.",
  "Diese Ausschnitte stammen nur von öffentlichen Servern und erscheinen, nachdem die Karte geladen ist.",
  "Estos fragmentos vienen solo de servidores públicos y aparecen cuando la tarjeta ya se cargó.",
  "Ces extraits viennent uniquement de serveurs publics et apparaissent une fois la carte chargée.",
  "Esses trechos vêm só de servidores públicos e aparecem depois que o cartão carrega.",
  "Эти фрагменты берутся только с публичных серверов и появляются после загрузки карточки.",
];

// The sign-in card JSX (AdaptiveAuthCard.jsx) is changed separately. While it still passes
// these English source keys to t(), the exact key may appear (in the code and as a catalog
// key); every translation is already clean. Once the JSX drops a key it is enforced
// everywhere like the rest.
const AUTH_CARD = "src/components/auth/adaptive/AdaptiveAuthCard.jsx";
const authCardSrc = read(AUTH_CARD);
const PENDING_KEYS = new Set(
  [
    "If you have an account the card turns into the sign-in card, otherwise we open your account right here. No separate page. You can also sign in with your username.",
  ].filter((k) => authCardSrc.includes(`t(${JSON.stringify(k)})`))
);
// "One card, no steps": the card's own change removes the line, the key and its translations.
const CARD_NOTE = ["One card, no steps", "Tek kart, adım yok", "Eine Karte, keine Schritte", "Una tarjeta, sin pasos", "Une carte, aucune étape", "Um cartão, sem etapas", "Одна карточка, без шагов"];
const cardPending = authCardSrc.includes('t("One card, no steps")');
// The compact help line ("the card turns into sign-in") describes the card; same rule.
const COMPACT_NOTE = ["If you have an account the card turns into sign-in, otherwise we open yours right here.", "Kayıtlıysan kart girişe döner, değilsen hesabını burada açarız.", "Hast du ein Konto, wird die Karte zur Anmeldung, sonst eröffnen wir deins direkt hier.", "Si tienes cuenta, la tarjeta pasa a iniciar sesión; si no, abrimos la tuya aquí mismo.", "Si tu as un compte, la carte passe à la connexion, sinon on ouvre le tien ici même.", "Se você tem conta, o cartão vira o de login; se não, abrimos a sua aqui mesmo.", "Если у вас есть аккаунт, карточка станет входом, иначе откроем ваш аккаунт прямо здесь."];
const compactPending = authCardSrc.includes(`t(${JSON.stringify(COMPACT_NOTE[0])})`);
const CARD_FILES = new Set([AUTH_CARD, "src/i18n/locales/adaptiveSignup.i18n.js", ...LOCALES.map((l) => `app catalog ${l}`), ...["de", "es", "fr", "pt-BR", "ru"].map((l) => `src/site/i18n/${l}/core.js`)]);

const lowerRemoved = REMOVED.map((s) => s.toLowerCase());
const lowerCard = CARD_NOTE.map((s) => s.toLowerCase());
const lowerCompact = COMPACT_NOTE.map((s) => s.toLowerCase());
const hits = [];
let scanned = 0;
function check(where, text) {
  if (typeof text !== "string" || !text) return;
  scanned += 1;
  if (PENDING_KEYS.has(text)) return;
  const low = text.toLowerCase();
  for (const [re, why] of PATTERNS) if (re.test(text)) hits.push(`${where}: ${why}: ${JSON.stringify(text.slice(0, 120))}`);
  REMOVED.forEach((p, i) => {
    if (low.includes(lowerRemoved[i])) hits.push(`${where}: removed designer note "${p}": ${JSON.stringify(text.slice(0, 120))}`);
  });
  CARD_NOTE.forEach((p, i) => {
    if (!low.includes(lowerCard[i])) return;
    if (cardPending && CARD_FILES.has(where) && text === p) return;
    hits.push(`${where}: removed designer note "${p}"`);
  });
  COMPACT_NOTE.forEach((p, i) => {
    if (!low.includes(lowerCompact[i])) return;
    if (compactPending && CARD_FILES.has(where) && text === p) return;
    hits.push(`${where}: removed designer note "${p}"`);
  });
}
function walkValues(where, obj) {
  if (typeof obj === "string") return check(where, obj);
  if (!obj || typeof obj !== "object") return;
  for (const [k, v] of Object.entries(obj)) {
    check(where, k);
    walkValues(where, v);
  }
}
function files(dir, re, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const rel = `${dir}/${name}`;
    if (statSync(join(root, rel)).isDirectory()) files(rel, re, out);
    else if (re.test(name)) out.push(rel);
  }
  return out;
}
const stripComments = (code) =>
  code.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, p) => p + " ".repeat(m.length - p.length));
const literals = (code) => (code.match(/"(?:\\.|[^"\\\n])*"/g) || []).map((s) => s.slice(1, -1));

// 1. App catalogs, every live language (keys are the English source, so they count too).
for (const l of LOCALES) {
  const mod = await import(pathToFileURL(join(root, "src/i18n/locales", `${l}.js`)).href);
  const cat = mod.default || mod;
  walkValues(`app catalog ${l}`, cat.nested);
  walkValues(`app catalog ${l}`, cat.phrases);
}

// 2. Marketing site catalogs.
for (const rel of files("src/site/i18n", /\.js$/)) {
  const mod = await import(pathToFileURL(join(root, rel)).href);
  walkValues(rel, mod.default);
}
{
  const mod = await import(pathToFileURL(join(root, "src/site/marketingPhrases.tr.js")).href);
  for (const [name, v] of Object.entries(mod)) if (v && typeof v === "object") walkValues(`src/site/marketingPhrases.tr.js ${name}`, v);
}

// 3. Native strings: iOS app, widgets, watch, share extension and Android resources.
const native = [
  ...files("ios/App", /\.strings$/),
  "ios/App/DescallWatch/WatchStrings.swift",
  "ios/App/DescallWatch/Games/GameStrings.swift",
  "ios/App/DescallShare/ShareStrings.swift",
];
for (const rel of native) for (const s of literals(stripComments(read(rel)))) check(rel, s);
for (const rel of files("android/app/src/main/res", /^strings\.xml$/)) {
  const xml = read(rel).replace(/<!--[\s\S]*?-->/g, "");
  for (const m of xml.matchAll(/<(?:string|item)\b[^>]*>([^<]*)</g)) check(rel, m[1]);
}

// 4. Code: JSX text and the literal keys passed to t().
const SKIP = /^src\/(?:i18n\/|site\/i18n\/)|\.(?:selftest|test|unit\.test|integration\.test)\.|\.e2e\./;
for (const rel of files("src", /\.(?:jsx|js|mjs)$/)) {
  if (SKIP.test(rel)) continue;
  const code = stripComments(read(rel));
  for (const m of code.matchAll(/\bt\(\s*(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) check(rel, m[2]);
  if (rel.endsWith(".jsx")) {
    for (const m of code.matchAll(/>\s*([^<>{}\n]*\p{L}[^<>{}\n]*?)\s*</gu)) check(rel, m[1]);
  }
}

assert.ok(scanned > 40000, `the scan reached the catalogs (${scanned} strings)`);
assert.deepEqual(hits, [], `designer notes in the UI:\n${hits.join("\n")}`);
// The sign-in card's help line and divider say what happens, not how the card is built
// (checked while the card still uses these keys).
if (PENDING_KEYS.size && authCardSrc.includes('t("or with your email or username")')) {
  const { default: translate, loadI18nCatalogs, ensureLocaleLoaded } = await import("./index.js");
  await loadI18nCatalogs("tr");
  await ensureLocaleLoaded("en");
  const help = "If you have an account the card turns into the sign-in card, otherwise we open your account right here. No separate page. You can also sign in with your username.";
  assert.equal(translate("tr", help), "Hesabın varsa girişe, yoksa kayda geçeriz. Kullanıcı adınla da giriş yapabilirsin.");
  assert.equal(translate("en", help), "If you have an account we go to sign-in, otherwise to sign-up. You can also sign in with your username.");
  assert.equal(translate("tr", "or with your email or username"), "veya");
  assert.equal(translate("en", "or with your email or username"), "or");
}

const pending = [cardPending ? "\"One card, no steps\"" : "", PENDING_KEYS.size ? "the old help key" : "", compactPending ? "the compact help line" : ""].filter(Boolean);
console.log(`designerNotes.selftest: ok (${scanned} strings${pending.length ? `; sign-in card JSX still uses ${pending.join(" and ")}` : ""})`);
