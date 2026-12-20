"use strict";

/**
 * Doğum günü server copy (morning notice, push, the Kutlama kartı DM text) in the 7 live
 * languages. Same keys and placeholders in every language (lib/birthdays/model.selftest.cjs).
 * No emoji.
 */

const COPY = Object.freeze({
  // Morning notice to a friend (in-app + push).
  todayTitle: {
    tr: "Bugün {nameGen} doğum günü",
    en: "It's {name}'s birthday today",
    de: "Heute hat {name} Geburtstag",
    es: "Hoy es el cumpleaños de {name}",
    fr: "C'est l'anniversaire de {name} aujourd'hui",
    "pt-BR": "Hoje é aniversário de {name}",
    ru: "Сегодня день рождения у {name}",
  },
  todayTitlePrivate: {
    tr: "Bugün bir arkadaşının doğum günü",
    en: "It's a friend's birthday today",
    de: "Heute hat ein Freund Geburtstag",
    es: "Hoy es el cumpleaños de un amigo",
    fr: "C'est l'anniversaire d'un ami aujourd'hui",
    "pt-BR": "Hoje é aniversário de um amigo",
    ru: "Сегодня день рождения у друга",
  },
  todayBody: {
    tr: "Bir kutlama kartı gönder ya da güzel bir gün dile.",
    en: "Send a celebration card or wish them a great day.",
    de: "Schick eine Glückwunschkarte oder wünsch einen schönen Tag.",
    es: "Envía una tarjeta de felicitación o deséale un gran día.",
    fr: "Envoie une carte de vœux ou souhaite-lui une belle journée.",
    "pt-BR": "Envie um cartão de parabéns ou deseje um ótimo dia.",
    ru: "Отправьте открытку или пожелайте хорошего дня.",
  },
  // Text stored with the card DM (older apps, push, search).
  cardText: {
    tr: "İyi ki doğdun {name}",
    en: "Happy birthday {name}",
    de: "Alles Gute zum Geburtstag, {name}",
    es: "Feliz cumpleaños, {name}",
    fr: "Joyeux anniversaire, {name}",
    "pt-BR": "Feliz aniversário, {name}",
    ru: "С днём рождения, {name}",
  },
});

module.exports = { COPY };
