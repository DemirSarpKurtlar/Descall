"use strict";

/**
 * Story stickers polish (18 Dec 2026): server copy for the voice invite and countdown notices
 * (lib/stories/voiceInvite.js) in the 7 live languages. Same keys and placeholders in every
 * language (lib/stories/voiceInvite.selftest.cjs). No emoji; Russian uses the formal "вы".
 * {title} is the invite / countdown title (or voiceDefault / countdownDefault), {name} a person.
 */

const VOICE_COPY = Object.freeze({
  voiceDefault: {
    tr: "Sesli sohbet",
    en: "Voice chat",
    de: "Sprachchat",
    es: "Chat de voz",
    fr: "Chat vocal",
    "pt-BR": "Chat de voz",
    ru: "Голосовой чат",
  },
  countdownDefault: {
    tr: "Geri sayım",
    en: "Countdown",
    de: "Countdown",
    es: "Cuenta atrás",
    fr: "Compte à rebours",
    "pt-BR": "Contagem regressiva",
    ru: "Обратный отсчёт",
  },
  joinOne: {
    tr: "{name} davetine katılıyor: {title}",
    en: "{name} is joining your invite: {title}",
    de: "{name} kommt zu deiner Einladung: {title}",
    es: "{name} se une a tu invitación: {title}",
    fr: "{name} rejoint ton invitation : {title}",
    "pt-BR": "{name} vai participar do seu convite: {title}",
    ru: "{name} присоединяется к вашему приглашению: {title}",
  },
  joinMany: {
    tr: "{name} ve {n} kişi daha katılıyor: {title}",
    en: "{name} and {n} more are joining: {title}",
    de: "{name} und {n} weitere kommen: {title}",
    es: "{name} y {n} más se unen: {title}",
    fr: "{name} et {n} autres viennent : {title}",
    "pt-BR": "{name} e mais {n} vão participar: {title}",
    ru: "{name} и ещё {n} присоединяются: {title}",
  },
  joinBody: {
    tr: "Sesli sohbet davetin. Kimlerin geldiğine bak.",
    en: "Your voice chat invite. See who is coming.",
    de: "Deine Sprachchat-Einladung. Sieh nach, wer kommt.",
    es: "Tu invitación al chat de voz. Mira quién viene.",
    fr: "Ton invitation au chat vocal. Vois qui vient.",
    "pt-BR": "Seu convite para o chat de voz. Veja quem vem.",
    ru: "Ваше приглашение в голосовой чат. Посмотрите, кто придёт.",
  },
  startTitle: {
    tr: "Şimdi canlı: {title}",
    en: "Live now: {title}",
    de: "Jetzt live: {title}",
    es: "En vivo ahora: {title}",
    fr: "En direct : {title}",
    "pt-BR": "Ao vivo agora: {title}",
    ru: "Сейчас в эфире: {title}",
  },
  startBody: {
    tr: "{name} seni sesli sohbete bekliyor. Sese girmek için dokun.",
    en: "{name} is waiting for you in voice. Tap to join.",
    de: "{name} wartet im Sprachchat auf dich. Tippe zum Beitreten.",
    es: "{name} te espera en el chat de voz. Toca para entrar.",
    fr: "{name} t'attend en vocal. Touche pour rejoindre.",
    "pt-BR": "{name} está esperando você no chat de voz. Toque para entrar.",
    ru: "{name} ждёт вас в голосовом чате. Нажмите, чтобы войти.",
  },
  countdownTitle: {
    tr: "Geri sayım bitti: {title}",
    en: "Countdown over: {title}",
    de: "Countdown vorbei: {title}",
    es: "Terminó la cuenta atrás: {title}",
    fr: "Compte à rebours terminé : {title}",
    "pt-BR": "Contagem encerrada: {title}",
    ru: "Отсчёт завершён: {title}",
  },
  countdownBody: {
    tr: "{name} paylaşmıştı; bitince hatırlatmamızı istemiştin.",
    en: "You asked to be reminded on a story by {name}.",
    de: "Du wolltest an die Story von {name} erinnert werden.",
    es: "Pediste un recordatorio en una historia de {name}.",
    fr: "Tu as demandé un rappel sur une story de {name}.",
    "pt-BR": "Você pediu um lembrete no story de {name}.",
    ru: "Вы просили напомнить об истории {name}.",
  },
});

module.exports = { VOICE_COPY };
