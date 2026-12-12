"use strict";

/**
 * Message language guess for the translate button (message translation, draft A).
 * Small, offline, no network: script check (Cyrillic -> ru) then stopword and letter
 * scores over the seven app languages. Returns a base code (tr, en, de, es, fr, pt, ru)
 * or null when the text is short (< 20 letters) or no language clearly wins.
 *
 * The client keeps a byte-identical copy (frontend/src/lib/langDetect.js); the parity
 * check in frontend/src/lib/messageTranslate.selftest.mjs runs both over one corpus.
 */

const MIN_LETTERS = 20;

// Turkish letters are written as \u escapes: this is detector data, not UI text (i18n-check).
const STOP = {
  tr: "ve bir bu da de i\u00e7in ne mi m\u0131 mu m\u00fc \u00e7ok ben sen var yok gibi ama daha \u015fey nas\u0131l neden niye evet hay\u0131r de\u011fil kadar sonra ile \u015fu biz siz ki en olur oldu olan bunu \u015fimdi hemen bug\u00fcn yar\u0131n ak\u015fam gel geldi kim herkes tamam iyi yani hi\u00e7 her art\u0131k burada orada laz\u0131m misin musun m\u0131s\u0131n miyim de\u011filim te\u015fekk\u00fcrler merhaba selam",
  en: "the and is are to of you it that in for on with this was we i my have not be what so just can but they at do does did will would your me he she there here how why when who all if or an from about get got im dont its yeah yes no thanks hello",
  de: "der die das und ist nicht ich du sie es ein eine einen mit auf f\u00fcr den dem zu mir mich auch noch wie was wir ihr aber kann seit mehr hat haben bin bist sind war wird jemand heute morgen danke schon nur oder wenn dann doch mal gerade",
  es: "el la los las que y en es un una por para con no se del al lo como más pero sus le ya muy está estoy alguien sabe hora qué cuándo dónde gracias hola también porque esto eso hay tengo",
  fr: "le la les des et est une je tu il elle nous vous pas que qui pour dans sur avec ce cest ne au du mais très \u00e7a on suis sont était aussi merci bonjour quelquun quand où pourquoi comment",
  pt: "o a os as que e é um uma não em para com do da dos das por se mais como mas você eu ele ela está isso muito tem sou estou obrigado oi também quando onde porque alguém hoje",
  ru: "",
};

// Letters that point at one language (weight 2) or a small family (weight 1).
const LETTERS = {
  tr: { "\u011f": 3, "\u0131": 3, "\u015f": 3, "\u00e7": 1, "\u00f6": 1, "\u00fc": 1 },
  de: { "ß": 3, "ä": 2, "\u00f6": 1, "\u00fc": 1 },
  es: { "ñ": 3, "¿": 3, "¡": 3, "á": 1, "í": 1, "ó": 1, "ú": 1, "é": 0.5 },
  fr: { "è": 2, "ê": 2, "à": 1, "â": 1, "\u00e7": 1, "î": 2, "ï": 2, "ô": 1, "ù": 2, "û": 2, "œ": 3, "é": 1 },
  pt: { "ã": 3, "õ": 3, "\u00e7": 1, "â": 1, "ê": 1, "ô": 1, "á": 1, "é": 0.5, "í": 0.5, "ó": 0.5, "ú": 0.5 },
  en: {},
};

const STOP_SETS = Object.fromEntries(Object.entries(STOP).map(([k, v]) => [k, new Set(v.split(/\s+/).filter(Boolean))]));
const LANGS = ["tr", "en", "de", "es", "fr", "pt"];

/** Text without tokens, links, code and mentions: only words a person wrote. */
function cleanForDetect(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/<[^<>\s]{1,140}>/g, " ")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\b[\w-]+(?:\.[\w-]+)+\/\S*/g, " ")
    .replace(/:[\w+-]{2,40}:/g, " ")
    .replace(/@[\w.]{2,32}/g, " ")
    .replace(/#[\w-]{2,40}/g, " ");
}

/** Base language code of the text, or null. */
function detectLang(text) {
  const s = cleanForDetect(text).toLowerCase();
  let latin = 0;
  let cyr = 0;
  for (const ch of s) {
    if (/[a-zà-ÿ\u011f\u0131\u015fœß]/.test(ch)) latin += 1;
    else if (/[а-яё]/.test(ch)) cyr += 1;
  }
  const letters = latin + cyr;
  if (letters < MIN_LETTERS) return null;
  if (cyr / letters > 0.6) return /[іїєґ]/.test(s) ? null : "ru";
  if (latin / letters < 0.6) return null;
  const words = s.split(/[^a-zà-ÿ\u011f\u0131\u015fœß']+/).filter(Boolean).map((w) => w.replace(/'/g, ""));
  const score = Object.fromEntries(LANGS.map((l) => [l, 0]));
  for (const w of words) {
    for (const l of LANGS) if (STOP_SETS[l].has(w)) score[l] += 1;
  }
  for (const ch of s) {
    for (const l of LANGS) {
      const wgt = LETTERS[l][ch];
      if (wgt) score[l] += wgt;
    }
  }
  // English has no letters of its own: plain ASCII text with English stopwords leans English.
  if (!/[à-ÿ\u011f\u0131\u015fœß¿¡]/.test(s)) score.en += 0.5;
  const ranked = LANGS.map((l) => [l, score[l]]).sort((a, b) => b[1] - a[1]);
  const [best, second] = ranked;
  if (best[1] < 2) return null;
  if (best[1] < second[1] * 1.4 + 0.5) return null;
  return best[0];
}

/** "pt-BR" -> "pt", "TR" -> "tr"; null for anything that is not a language code. */
function baseLang(code) {
  const m = /^([a-z]{2,3})(?:[-_][a-z0-9]{2,8})*$/i.exec(String(code || "").trim());
  return m ? m[1].toLowerCase() : null;
}

module.exports = { detectLang, baseLang, cleanForDetect, MIN_LETTERS };
