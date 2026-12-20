"use strict";

/**
 * Arkadaşlık yıl dönümü push copy (lib/friendAnniversary/notify.js). Names only, never message
 * text. {years} is the localized "1 yıl" / "2 years" / "3 года" phrase (yearsPhrase below).
 */

const COPY = Object.freeze({
  title: {
    tr: "{name} ile {years}",
    en: "{years} with {name}",
    de: "{years} mit {name}",
    es: "{years} con {name}",
    fr: "{years} avec {name}",
    "pt-BR": "{years} com {name}",
    ru: "{years} с {name}",
  },
  body: {
    tr: "Arkadaşlığınız bugün {n} yaşında. Kutlamak ister misin?",
    en: "Your friendship turns {years} today. Want to celebrate?",
    de: "Eure Freundschaft wird heute {years} alt. Möchtest du feiern?",
    es: "Vuestra amistad cumple {years} hoy. ¿Quieres celebrarlo?",
    fr: "Votre amitié fête ses {years} aujourd'hui. Envie de célébrer ?",
    "pt-BR": "A amizade de vocês completa {years} hoje. Quer comemorar?",
    ru: "Сегодня вашей дружбе {years}. Хочешь отметить?",
  },
});

const YEAR_WORDS = Object.freeze({
  tr: { other: "yıl" },
  en: { one: "year", other: "years" },
  de: { one: "Jahr", other: "Jahre" },
  es: { one: "año", other: "años" },
  fr: { one: "an", other: "ans" },
  "pt-BR": { one: "ano", other: "anos" },
  ru: { one: "год", few: "года", many: "лет", other: "года" },
});

const LANGS = Object.freeze(Object.keys(YEAR_WORDS));

function langOf(lang) {
  const l = String(lang || "").trim();
  if (LANGS.includes(l)) return l;
  const base = l.slice(0, 2).toLowerCase();
  if (base === "pt") return "pt-BR";
  return LANGS.includes(base) ? base : "tr";
}

function yearsPhrase(lang, n) {
  const l = langOf(lang);
  const words = YEAR_WORDS[l];
  let cat = "other";
  try {
    cat = new Intl.PluralRules(l === "pt-BR" ? "pt-BR" : l).select(n);
  } catch {
    cat = n === 1 ? "one" : "other";
  }
  return `${n} ${words[cat] || words.other}`;
}

function rt(lang, key, vars = {}) {
  const entry = COPY[key];
  if (!entry) return key;
  const text = entry[langOf(lang)] ?? entry.en;
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

module.exports = { COPY, LANGS, langOf, yearsPhrase, rt };
