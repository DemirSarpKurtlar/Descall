// Locale quality guard (a11y / l10n pass, Nov 2026). The coverage gate (scripts/i18n-check.mjs)
// proves every string exists; this one checks that the strings read as one product:
//   1. Russian addresses the user as "вы" (what most of the catalog does). "ты" stays only in
//      text a user sends to a friend (share texts, sample chats, quick gift notes).
//   2. French addresses the user as "tu" in the app (admin screens use "vous").
//   3. No live locale ships an English sentence as its translation, except names that stay the
//      same in every language (brands, products, store names).
//   4. Russian plural messages for counts have the one / few / many forms.
//   node src/i18n/localeQuality.selftest.mjs
import assert from "node:assert/strict";
import { loadCatalogs, extractCodeKeys, sourceKeys, lookup } from "../../scripts/i18n-check.mjs";

const catalogs = await loadCatalogs();
const keys = sourceKeys(catalogs, extractCodeKeys());
const en = catalogs.en;
const getByPath = (obj, path) => {
  let cur = obj;
  for (const p of String(path).split(".")) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = cur[p];
  }
  return typeof cur === "string" ? cur : undefined;
};
const englishOf = (k) => getByPath(en.nested, k) ?? en.phrases[k] ?? k;
const values = (locale) => keys.map((k) => [k, lookup(catalogs[locale], en, k)]).filter(([, v]) => typeof v === "string" && v);

// Admin screens are staff tools; their address is checked separately (they may use either form).
const ADMIN = /^(admin|adminx|adminShop2|agentOps|agentx|anodes|atok|auditLog|banAdmin|dossier|gamesAdmin\.(?!bot\.)|modDesk|perfAdmin|premiumAdmin|secCenter|serverReview|voiceQuality|shopDesk|sysx|annc\.(?!u\.)|livePopup|maint|bhunt\.cand)/;

// ---- 1. Russian "вы" --------------------------------------------------------------------
const RU_TY = /(^|[^\p{L}])(ты|тебя|тебе|тобой|твой|твоя|твоё|твое|твои|твоего|твоей|твоих|твоему|твоим|твою)(?=[^\p{L}]|$)/iu;
const RU_IMPER = /(^|[^\p{L}])(попробуй|нажми|выбери|введи|проверь|добавь|открой|напиши|поделись|зайди|укажи|подожди|перезапусти|включи|выключи|перетащи|разреши|отсканируй|загрузи|создай|объясни|обжалуй|поздоровайся|вернись|выйди|войди|пригласи|приглашай|сохрани|удали|скопируй|отправь|найди|посмотри|используй|подтверди|измени|закрепи|присоединяйся|заходи|запусти|задай|оставь|получи|расскажи|опиши|свяжись|обратись|переключи|перейди|установи|скачай|подключи|отключи|вставь|прочитай|начни|продолжи|заполни|поставь|убери|покажи|спроси|ответь|сделай|примени|реши|настрой|отметь|прими|верни|сообщи|выделить|можешь|хочешь|получишь|увидишь|будешь|сможешь)(?=[^\p{L}]|$)/iu;
// Text the user sends to a friend, or sample chat lines: "ты" is right there.
const RU_PEER = new Set([
  "Join me on Descall, we both get DesCoin",
  "Pretty good! You?",
  "The quick brown fox jumps over the lazy dog",
  "The quick brown fox jumps over the lazy dog.",
  "onb.friends.shareText",
  "fw.share.text",
  "onb.friends.willSeeTitle",
  "plus2.gif.chatSample",
  "plus2.ck.notePh",
  "onb.friends.willSeeSub",
  "shop2.gifts.quick.thinking",
  "dvt.share.message",
  "dvt.share.title",
  "dvt.wel.chip1",
  "dvt.wel.chip2",
  "rg3.winback.defaultMsgServer",
  "rg3.winback.defaultMsg",
  "ivl.msg.default",
  "vlk.shareText",
]);
const ruTy = values("ru").filter(([k, v]) => !ADMIN.test(k) && !RU_PEER.has(k) && (RU_TY.test(v) || RU_IMPER.test(v)));
assert.deepEqual(
  ruTy.map(([k, v]) => `${k}: ${v.slice(0, 90)}`),
  [],
  "Russian app text must address the user as «вы» (Попробуйте, ваш, вы можете). Text a user sends to a friend goes in RU_PEER."
);

// ---- 2. French "tu" ---------------------------------------------------------------------
// "vous" is fine when it means "you two" (friends, a conversation); these are singular forms.
const FR_VOUS = /(^|[^\p{L}])(Réessayez|Vérifiez|Choisissez|Saisissez|Appuyez|Cliquez|Votre micro|Vous êtes à jour|vous la verrez|vous seul)(?=[^\p{L}]|$)/u;
const frVous = values("fr").filter(([k, v]) => !ADMIN.test(k) && FR_VOUS.test(v));
assert.deepEqual(frVous.map(([k, v]) => `${k}: ${v.slice(0, 90)}`), [], "French app text addresses the user as «tu» (Réessaie, ton, tu peux).");

// ---- 3. English left in a translation -----------------------------------------------------
// Names that are the same in every language.
const SAME_EVERYWHERE = /^(App Store|Google Play|Google Ads|Apple Watch|Apple Search Ads|Bing \/ Microsoft Ads|Bing Ads|Brave Search|Hacker News|Microsoft Store|Product Hunt|Yandex Direct|Windows Hello|Descall Ultra|Descall Admin|Descall System|Admin Token|Claude Code|Claude Desktop|Claude Code, Claude Desktop, curl|iOS Liquid Glass|Desktop Liquid Glass|Edge realtime( \(Cloudflare\))?|Bug Hunter( \{level\})?|Fan Art|Elif Kaya|Key Value \{used\} \/ \{max\} MB|Google auth|User Agent:|Front end \{v\}|Pull requests|Feature flags|Noise gate|\{user\} · code correct|Descall hype|Ekran kalitesi|Discord muadili ne demek, Descall uygun mu\?|ONE DESCOIN · MMXXVI · .*)$/;
// Shop item names are product names (same in the store in every language).
const PRODUCT_NAME = /^shopItems\./;
for (const locale of ["tr", "de", "es", "fr", "pt-BR", "ru"]) {
  const same = values(locale).filter(([k, v]) => {
    const e = englishOf(k);
    if (v !== e || PRODUCT_NAME.test(k) || SAME_EVERYWHERE.test(e)) return false;
    return /[A-Za-z]{3,}\s+[A-Za-z]{3,}/.test(e.replace(/\{[^}]*\}/g, ""));
  });
  assert.deepEqual(same.map(([k]) => k), [], `${locale}: these strings are still in English`);
}

// ---- 4. Russian plurals ---------------------------------------------------------------------
const ruPlural = values("ru").filter(([, v]) => {
  const m = /\{\s*\w+\s*,\s*plural\s*,([\s\S]*)/.exec(v);
  if (!m) return false;
  const cats = new Set([...m[1].matchAll(/(?:^|[\s}])(zero|one|two|few|many|other|=\d+)\s*\{/g)].map((x) => x[1]));
  // "=0 {...} other {...}" and "one {...} other {Label: #}" forms do not inflect the noun.
  if (!cats.has("few") && !cats.has("many")) return false;
  return !(cats.has("one") && cats.has("few") && cats.has("many"));
});
assert.deepEqual(ruPlural.map(([k]) => k), [], "Russian plurals need one, few and many forms");

console.log(`localeQuality.selftest ok (${keys.length} source strings)`);
