"use strict";

/**
 * Descall Yılın server copy (the "hazır" push) in the 7 live languages. Same keys and
 * placeholders everywhere (lib/yearRecap/notify.selftest.cjs). No emoji.
 */

const COPY = Object.freeze({
  readyTitle: {
    tr: "Descall Yılın hazır",
    en: "Your Descall Year is ready",
    de: "Dein Descall-Jahr ist da",
    es: "Tu Año en Descall está listo",
    fr: "Ton année Descall est prête",
    "pt-BR": "Seu Ano no Descall está pronto",
    ru: "Ваш год в Descall готов",
  },
  readyBody: {
    tr: "{year}'nı 12 karede özetledik. En çok kiminle konuştuğunu tahmin edebilir misin?",
    en: "We wrapped up your {year} in 12 slides. Can you guess who you talked to most?",
    de: "Wir haben dein {year} in 12 Bildern zusammengefasst. Errätst du, mit wem du am meisten gesprochen hast?",
    es: "Resumimos tu {year} en 12 pantallas. ¿Adivinas con quién hablaste más?",
    fr: "On a résumé ton {year} en 12 écrans. Tu devines avec qui tu as le plus parlé ?",
    "pt-BR": "Resumimos seu {year} em 12 telas. Consegue adivinhar com quem você mais conversou?",
    ru: "Мы собрали ваш {year} в 12 кадров. Угадаете, с кем вы говорили больше всего?",
  },
  watch: {
    tr: "Şimdi izle",
    en: "Watch now",
    de: "Jetzt ansehen",
    es: "Ver ahora",
    fr: "Regarder",
    "pt-BR": "Ver agora",
    ru: "Смотреть",
  },
});

const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);

function langOf(lang) {
  const s = String(lang || "").trim();
  if (LANGS.includes(s)) return s;
  const low = s.toLowerCase();
  if (low.startsWith("pt")) return "pt-BR";
  const two = low.slice(0, 2);
  return LANGS.includes(two) ? two : "tr";
}

function yt(lang, key, vars = {}) {
  const entry = COPY[key];
  if (!entry) return "";
  const raw = entry[langOf(lang)] || entry.en || "";
  return raw.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}

module.exports = { COPY, LANGS, langOf, yt };
