"use strict";

/**
 * Story DM cards (draft A "Mini hikâye", lib/stories/dmCards.js): the readable text an event card
 * carries as its message content. New apps draw the card and hide this text; older apps (and the
 * DM list on the server side) show it. Written in the SENDER's language, in the sender's voice
 * (the message is theirs). Same keys and placeholders in every language
 * (lib/stories/dmCards.selftest.cjs). No emoji; Russian uses the formal "вы".
 */

const COPY = Object.freeze({
  mentionText: {
    tr: "Seni hikâyemde andım",
    en: "I mentioned you in my story",
    de: "Ich habe dich in meiner Story erwähnt",
    es: "Te mencioné en mi historia",
    fr: "Je t'ai mentionné dans ma story",
    "pt-BR": "Mencionei você no meu story",
    ru: "Я упомянул вас в своей истории",
  },
  voiceText: {
    tr: "Sesli sohbet davetine katılıyorum: {title}",
    en: "I'm joining your voice chat invite: {title}",
    de: "Ich bin bei deiner Sprachchat-Einladung dabei: {title}",
    es: "Me uno a tu invitación al chat de voz: {title}",
    fr: "Je participe à ton invitation au chat vocal : {title}",
    "pt-BR": "Vou participar do seu convite de chat de voz: {title}",
    ru: "Я присоединяюсь к вашему голосовому чату: {title}",
  },
  voiceTextNoTitle: {
    tr: "Sesli sohbet davetine katılıyorum",
    en: "I'm joining your voice chat invite",
    de: "Ich bin bei deiner Sprachchat-Einladung dabei",
    es: "Me uno a tu invitación al chat de voz",
    fr: "Je participe à ton invitation au chat vocal",
    "pt-BR": "Vou participar do seu convite de chat de voz",
    ru: "Я присоединяюсь к вашему голосовому чату",
  },
});

const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);

function langOf(lang) {
  const l = String(lang || "").trim();
  if (LANGS.includes(l)) return l;
  const base = l.split(/[-_]/)[0].toLowerCase();
  if (base === "pt") return "pt-BR";
  return LANGS.includes(base) ? base : "tr";
}

function dt(lang, key, vars = {}) {
  const entry = COPY[key];
  if (!entry) return "";
  const text = entry[langOf(lang)] ?? entry.en;
  return text.replace(/\{(\w+)\}/g, (_m, k) => (vars[k] != null ? String(vars[k]) : ""));
}

module.exports = { COPY, LANGS, langOf, dt };
