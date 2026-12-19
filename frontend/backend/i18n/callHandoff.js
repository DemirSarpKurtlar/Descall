"use strict";

/**
 * Aramayı devret: the lock-screen notice of the target iPhone / iPad (lib/callHandoff/index.js
 * -> lib/iosAlertPush.js type "call-handoff", category CALL_HANDOFF with "Burada sürdür" /
 * "Vazgeç"). Same keys and placeholders in every live language (callHandoff model selftest).
 * No emoji. The app draws its own sheets from `chd.*` (src/i18n/locales/chd.<locale>.js).
 */

const COPY = Object.freeze({
  title: {
    tr: "Bu aramayı burada sürdür",
    en: "Continue this call here",
    de: "Diesen Anruf hier fortsetzen",
    es: "Continuar esta llamada aquí",
    fr: "Poursuivre cet appel ici",
    "pt-BR": "Continuar esta chamada aqui",
    ru: "Продолжить звонок здесь",
  },
  body: {
    tr: "{name} ile araman bilgisayarında sürüyor ({time}). Dokununca telefona geçer, kilidi açman gerekmez.",
    en: "Your call with {name} is going on on your computer ({time}). Tap to move it to this phone, no need to unlock.",
    de: "Dein Anruf mit {name} läuft auf deinem Computer ({time}). Tippe, um ihn aufs Telefon zu holen, ohne zu entsperren.",
    es: "Tu llamada con {name} sigue en tu ordenador ({time}). Toca para pasarla al teléfono, sin desbloquear.",
    fr: "Ton appel avec {name} se poursuit sur ton ordinateur ({time}). Touche pour le passer sur le téléphone, sans déverrouiller.",
    "pt-BR": "Sua chamada com {name} continua no computador ({time}). Toque para passar para o celular, sem desbloquear.",
    ru: "Звонок с {name} идёт на компьютере ({time}). Нажмите, чтобы перенести его на телефон, разблокировать не нужно.",
  },
  bodyOther: {
    tr: "{name} ile araman başka bir cihazında sürüyor ({time}). Dokununca bu cihaza geçer, kilidi açman gerekmez.",
    en: "Your call with {name} is going on on another device ({time}). Tap to move it here, no need to unlock.",
    de: "Dein Anruf mit {name} läuft auf einem anderen Gerät ({time}). Tippe, um ihn hierher zu holen, ohne zu entsperren.",
    es: "Tu llamada con {name} sigue en otro dispositivo ({time}). Toca para pasarla aquí, sin desbloquear.",
    fr: "Ton appel avec {name} se poursuit sur un autre appareil ({time}). Touche pour le passer ici, sans déverrouiller.",
    "pt-BR": "Sua chamada com {name} continua em outro dispositivo ({time}). Toque para passar para cá, sem desbloquear.",
    ru: "Звонок с {name} идёт на другом устройстве ({time}). Нажмите, чтобы перенести его сюда, разблокировать не нужно.",
  },
  accept: {
    tr: "Burada sürdür",
    en: "Continue here",
    de: "Hier fortsetzen",
    es: "Continuar aquí",
    fr: "Poursuivre ici",
    "pt-BR": "Continuar aqui",
    ru: "Продолжить здесь",
  },
  decline: {
    tr: "Vazgeç",
    en: "Not now",
    de: "Abbrechen",
    es: "Ahora no",
    fr: "Pas maintenant",
    "pt-BR": "Agora não",
    ru: "Не сейчас",
  },
});

const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);

function fill(text, vars = {}) {
  return String(text || "").replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? "" : String(vars[k])));
}

/** Push words for one language; unknown languages read Turkish (the source). */
function handoffPushTexts(lang, { name, time, fromComputer = true } = {}) {
  const id = LANGS.includes(lang) ? lang : "tr";
  const vars = { name: String(name || "").slice(0, 48), time: String(time || "") };
  return {
    title: COPY.title[id],
    body: fill((fromComputer ? COPY.body : COPY.bodyOther)[id], vars),
  };
}

module.exports = { COPY, LANGS, handoffPushTexts };
