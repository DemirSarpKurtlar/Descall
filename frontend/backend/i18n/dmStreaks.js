"use strict";

/**
 * DM serisi server copy (pushes) in the 7 live languages. Same keys and placeholders in every
 * language (lib/dmStreaks/notify.selftest.cjs). No emoji.
 */

const COPY = Object.freeze({
  riskTitle: {
    tr: "{name} ile {count} günlük serin bitmek üzere",
    en: "Your {count}-day streak with {name} is about to end",
    de: "Deine {count}-Tage-Serie mit {name} endet bald",
    es: "Tu racha de {count} días con {name} está por terminar",
    fr: "Ta série de {count} jours avec {name} va bientôt s'arrêter",
    "pt-BR": "Sua sequência de {count} dias com {name} está quase acabando",
    ru: "Ваша серия с {name} ({count} дн.) скоро прервётся",
  },
  riskBody: {
    tr: "Gece yarısına kadar bir mesaj ya da bir dürtme yeter.",
    en: "One message or a poke before midnight keeps it going.",
    de: "Eine Nachricht oder ein Anstupser vor Mitternacht reicht.",
    es: "Un mensaje o un toque antes de medianoche basta.",
    fr: "Un message ou un petit coup avant minuit suffit.",
    "pt-BR": "Uma mensagem ou uma cutucada antes da meia-noite basta.",
    ru: "Достаточно одного сообщения или толчка до полуночи.",
  },
  breakTitle: {
    tr: "{name} ile {count} günlük serin koptu",
    en: "Your {count}-day streak with {name} ended",
    de: "Deine {count}-Tage-Serie mit {name} ist gerissen",
    es: "Tu racha de {count} días con {name} se cortó",
    fr: "Ta série de {count} jours avec {name} s'est arrêtée",
    "pt-BR": "Sua sequência de {count} dias com {name} acabou",
    ru: "Ваша серия с {name} ({count} дн.) прервалась",
  },
  breakBody: {
    tr: "48 saat içinde geri getirebilirsin.",
    en: "You can restore it within 48 hours.",
    de: "Du kannst sie innerhalb von 48 Stunden zurückholen.",
    es: "Puedes recuperarla en las próximas 48 horas.",
    fr: "Tu peux la récupérer dans les 48 heures.",
    "pt-BR": "Você pode recuperá-la em até 48 horas.",
    ru: "Её можно восстановить в течение 48 часов.",
  },
  restoredTitle: {
    tr: "{name} serinizi geri getirdi",
    en: "{name} restored your streak",
    de: "{name} hat eure Serie zurückgeholt",
    es: "{name} recuperó su racha",
    fr: "{name} a récupéré votre série",
    "pt-BR": "{name} recuperou a sequência de vocês",
    ru: "{name} восстанавливает вашу серию",
  },
  restoredBody: {
    tr: "{count} gün, kaldığınız yerden devam.",
    en: "{count} days, right where you left off.",
    de: "{count} Tage, genau da, wo ihr aufgehört habt.",
    es: "{count} días, justo donde lo dejaron.",
    fr: "{count} jours, là où vous vous étiez arrêtés.",
    "pt-BR": "{count} dias, de onde vocês pararam.",
    ru: "{count} дн., с того же места.",
  },
  milestoneTitle: {
    tr: "{name} ile {count} gün",
    en: "{count} days with {name}",
    de: "{count} Tage mit {name}",
    es: "{count} días con {name}",
    fr: "{count} jours avec {name}",
    "pt-BR": "{count} dias com {name}",
    ru: "{count} дн. с {name}",
  },
  milestoneBody: {
    tr: "Seriniz yeni bir seviyeye çıktı, ikinize de {reward} DesCoin.",
    en: "Your streak reached a new level: {reward} DesCoin for each of you.",
    de: "Eure Serie hat eine neue Stufe erreicht: {reward} DesCoin für jeden von euch.",
    es: "Su racha subió de nivel: {reward} DesCoin para cada uno.",
    fr: "Votre série passe un cap : {reward} DesCoin pour chacun de vous.",
    "pt-BR": "A sequência subiu de nível: {reward} DesCoin para cada um.",
    ru: "Серия вышла на новый уровень: по {reward} DesCoin каждому.",
  },
});

module.exports = { COPY };
