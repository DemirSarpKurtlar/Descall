"use strict";

/** Günlük çark server copy (push "Hazır olunca bildir"). 7 live locales. */
const COPY = Object.freeze({
  readyTitle: {
    tr: "Günlük çarkın hazır",
    en: "Your daily wheel is ready",
    de: "Dein Tagesrad ist bereit",
    es: "Tu ruleta diaria está lista",
    fr: "Ta roue du jour est prête",
    "pt-BR": "Sua roleta diária está pronta",
    ru: "Ежедневное колесо готово",
  },
  readyBody: {
    tr: "Bugünkü çevirmen seni bekliyor. Küçük bir hediye var.",
    en: "Today's spin is waiting for you. There is a small gift.",
    de: "Dein heutiger Dreh wartet auf dich. Ein kleines Geschenk ist drin.",
    es: "Tu giro de hoy te espera. Hay un pequeño regalo.",
    fr: "Ton tour du jour t'attend. Un petit cadeau t'y attend.",
    "pt-BR": "O giro de hoje está esperando por você. Tem um presentinho.",
    ru: "Сегодняшний поворот ждёт тебя. Внутри небольшой подарок.",
  },
});

module.exports = { COPY };
