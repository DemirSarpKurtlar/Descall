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
const CARD_FILES = new Set([AUTH_CARD, "src/i18n/locales/adaptiveSignup.i18n.js", ...LOCALES.map((l) => `app catalog ${l}`), ...["de", "es", "fr", "pt-BR", "ru"].map((l) => `src/site/i18n/${l}/core.js`)]);

const lowerRemoved = REMOVED.map((s) => s.toLowerCase());
const lowerCard = CARD_NOTE.map((s) => s.toLowerCase());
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

const pending = [cardPending ? "\"One card, no steps\"" : "", PENDING_KEYS.size ? "the old help key" : ""].filter(Boolean);
console.log(`designerNotes.selftest: ok (${scanned} strings${pending.length ? `; sign-in card JSX still uses ${pending.join(" and ")}` : ""})`);
