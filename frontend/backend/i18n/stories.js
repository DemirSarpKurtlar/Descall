"use strict";

/**
 * In-app stories server copy (pushes and in-app notification texts) in the 7 live languages.
 * Same keys and placeholders in every language (lib/stories/model.selftest.cjs). No emoji;
 * Russian uses the formal "вы".
 */

const COPY = Object.freeze({
  replyTitle: {
    tr: "{name} hikâyene yanıt verdi",
    en: "{name} replied to your story",
    de: "{name} hat auf deine Story geantwortet",
    es: "{name} respondió a tu historia",
    fr: "{name} a répondu à ta story",
    "pt-BR": "{name} respondeu ao seu story",
    ru: "{name}: ответ на вашу историю",
  },
  reactTitle: {
    tr: "{name} hikâyene tepki verdi",
    en: "{name} reacted to your story",
    de: "{name} hat auf deine Story reagiert",
    es: "{name} reaccionó a tu historia",
    fr: "{name} a réagi à ta story",
    "pt-BR": "{name} reagiu ao seu story",
    ru: "{name}: реакция на вашу историю",
  },
  reactBody: {
    tr: "Hikâyeni kimlerin gördüğüne bak.",
    en: "See who viewed your story.",
    de: "Sieh nach, wer deine Story gesehen hat.",
    es: "Mira quién vio tu historia.",
    fr: "Vois qui a regardé ta story.",
    "pt-BR": "Veja quem viu seu story.",
    ru: "Посмотрите, кто видел вашу историю.",
  },
  newTitle: {
    tr: "{name} bir hikâye paylaştı",
    en: "{name} shared a story",
    de: "{name} hat eine Story geteilt",
    es: "{name} compartió una historia",
    fr: "{name} a partagé une story",
    "pt-BR": "{name} compartilhou um story",
    ru: "{name}: новая история",
  },
  newBody: {
    tr: "24 saat içinde kaybolmadan izle.",
    en: "Watch it before it disappears in 24 hours.",
    de: "Sieh sie dir an, bevor sie nach 24 Stunden verschwindet.",
    es: "Mírala antes de que desaparezca en 24 horas.",
    fr: "Regarde-la avant qu'elle disparaisse dans 24 heures.",
    "pt-BR": "Veja antes que ele suma em 24 horas.",
    ru: "Посмотрите её, пока она не исчезла через 24 часа.",
  },
  mentionTitle: {
    tr: "{name} seni hikâyesinde andı",
    en: "{name} mentioned you in their story",
    de: "{name} hat dich in der Story erwähnt",
    es: "{name} te mencionó en su historia",
    fr: "{name} t'a mentionné dans sa story",
    "pt-BR": "{name} mencionou você no story",
    ru: "{name} упомянул(а) вас в истории",
  },
  mentionBody: {
    tr: "Hikâyeyi görmek için dokun.",
    en: "Tap to see the story.",
    de: "Tippe, um die Story zu sehen.",
    es: "Toca para ver la historia.",
    fr: "Touche pour voir la story.",
    "pt-BR": "Toque para ver o story.",
    ru: "Нажмите, чтобы посмотреть историю.",
  },
  hiddenTitle: {
    tr: "Hikâyelerde yeni bir şey var",
    en: "New story activity",
    de: "Neues bei den Storys",
    es: "Novedades en las historias",
    fr: "Du nouveau dans les stories",
    "pt-BR": "Novidade nos stories",
    ru: "Новое в историях",
  },
  hiddenBody: {
    tr: "Görmek için Descall'a gir.",
    en: "Open Descall to see it.",
    de: "Öffne Descall, um es zu sehen.",
    es: "Abre Descall para verlo.",
    fr: "Ouvre Descall pour le voir.",
    "pt-BR": "Abra o Descall para ver.",
    ru: "Откройте Descall, чтобы посмотреть.",
  },
  someone: {
    tr: "Biri",
    en: "Someone",
    de: "Jemand",
    es: "Alguien",
    fr: "Quelqu'un",
    "pt-BR": "Alguém",
    ru: "Кто-то",
  },
});

module.exports = { COPY };
