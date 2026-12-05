// Count words agree with their number (night pass, Dec 2026). Strings that put a variable count
// next to a noun used one fixed form, so Russian read "Ещё 1 друзей", "7 дня бесплатно",
// "1 участников" and English "1 friends to the Link badge", "Try 1 days free" (the Descall+ trial
// length is admin-configurable, 1 to 14 days). Each message below is formatted for 1, 2 and 5.
//   node src/i18n/countPlurals.selftest.mjs
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatMessage } from "./message.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const { loadCatalogs, lookup } = await import(pathToFileURL(join(root, "scripts/i18n-check.mjs")).href);
const cats = await loadCatalogs();
const TAG = { en: "en-US", tr: "tr-TR", de: "de-DE", es: "es-ES", fr: "fr-FR", "pt-BR": "pt-BR", ru: "ru-RU" };
const say = (locale, key, vars) => formatMessage(lookup(cats[locale], cats.en, key), vars, TAG[locale]);

const CASES = [
  // [key, var, { locale: [n=1, n=2, n=5] }]
  ["dvt.board.active", "n", {
    en: ["active invite", "active invites", "active invites"],
    de: ["aktive Einladung", "aktive Einladungen", "aktive Einladungen"],
    ru: ["активное приглашение", "активных приглашения", "активных приглашений"],
    tr: ["aktif davet", "aktif davet", "aktif davet"],
  }],
  ["dvt.ms.ringBadge", "n", {
    en: ["1 friend to the Link badge", "2 friends to the Link badge", "5 friends to the Link badge"],
    de: ["Noch 1 Freund bis zum Link-Abzeichen", "Noch 2 Freunde bis zum Link-Abzeichen", "Noch 5 Freunde bis zum Link-Abzeichen"],
    es: ["1 amigo para la insignia Enlace", "2 amigos para la insignia Enlace", "5 amigos para la insignia Enlace"],
    fr: ["1 ami avant le badge Lien", "2 amis avant le badge Lien", "5 amis avant le badge Lien"],
    "pt-BR": ["1 amigo para a insígnia Link", "2 amigos para a insígnia Link", "5 amigos para a insígnia Link"],
    ru: ["Ещё 1 друг до значка «Связь»", "Ещё 2 друга до значка «Связь»", "Ещё 5 друзей до значка «Связь»"],
  }],
  ["dvt.ms.ringDoneSub", "n", {
    en: ["You brought 1 active friend", "You brought 2 active friends", "You brought 5 active friends"],
    ru: ["Вы привели 1 активного друга", "Вы привели 2 активных друзей", "Вы привели 5 активных друзей"],
  }],
  ["plus2.cta.trial", "days", {
    en: ["Try 1 day free", "Try 2 days free", "Try 5 days free"],
    de: ["1 Tag kostenlos testen", "2 Tage kostenlos testen", "5 Tage kostenlos testen"],
    es: ["Prueba 1 día gratis", "Prueba 2 días gratis", "Prueba 5 días gratis"],
    fr: ["Essayer 1 jour gratuit", "Essayer 2 jours gratuits", "Essayer 5 jours gratuits"],
    "pt-BR": ["Teste 1 dia grátis", "Teste 2 dias grátis", "Teste 5 dias grátis"],
    ru: ["1 день бесплатно", "2 дня бесплатно", "5 дней бесплатно"],
  }],
  ["plus2.cta.trialThen", "days", { ru: ["1 день бесплатно, затем", "2 дня бесплатно, затем", "5 дней бесплатно, затем"], en: ["1 day free, then", "2 days free, then", "5 days free, then"] }],
  ["plus2.gif.try", "days", { ru: ["1 день бесплатно", "2 дня бесплатно", "5 дней бесплатно"], de: ["1 Tag kostenlos testen", "2 Tage kostenlos testen", "5 Tage kostenlos testen"] }],
  ["rg3.line.messagesWeek", "count", { ru: ["1 сообщение за неделю", "2 сообщения за неделю", "5 сообщений за неделю"] }],
  ["rg3.server.messagesWeek", "count", { ru: ["1 сообщение за неделю", "2 сообщения за неделю", "5 сообщений за неделю"] }],
];

for (const [key, name, perLocale] of CASES) {
  for (const [locale, want] of Object.entries(perLocale)) {
    [1, 2, 5].forEach((n, i) => {
      const got = say(locale, key, { [name]: n });
      assert.equal(got, want[i], `${locale} ${key} ${name}=${n}`);
    });
  }
}

// plus2.srv.meta: the member count inflects in Russian, the rest of the line stays.
assert.equal(say("ru", "plus2.srv.meta", { members: 1, online: 1, count: 2 }), "1 участник · 1 в сети · бустов: 2");
assert.equal(say("ru", "plus2.srv.meta", { members: 3, online: 1, count: 2 }), "3 участника · 1 в сети · бустов: 2");
assert.equal(say("ru", "plus2.srv.meta", { members: 25, online: 1, count: 2 }), "25 участников · 1 в сети · бустов: 2");

console.log("countPlurals.selftest ok");
