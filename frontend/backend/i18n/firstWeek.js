"use strict";

/**
 * "İlk gün planı" server copy (pushes) in the 7 live languages. Same keys and placeholders in
 * every language (lib/onboarding/firstWeekNotify.selftest.cjs). No emoji.
 */

const COPY = Object.freeze({
  joinedTitle: {
    tr: "{name} ekibinize katıldı",
    en: "{name} joined your team",
    de: "{name} ist eurem Team beigetreten",
    es: "{name} se unió a tu equipo",
    fr: "{name} a rejoint votre équipe",
    "pt-BR": "{name} entrou para a sua equipe",
    ru: "{name} присоединяется к вашей команде",
  },
  joinedBody: {
    tr: "Artık üçünüz arkadaşsınız. Bu akşam birlikte sese girin.",
    en: "The three of you are friends now. Hop into voice together tonight.",
    de: "Ihr drei seid jetzt befreundet. Geht heute Abend zusammen in den Sprachchat.",
    es: "Ahora los tres son amigos. Entren juntos a la voz esta noche.",
    fr: "Vous êtes maintenant amis tous les trois. Rejoignez le vocal ensemble ce soir.",
    "pt-BR": "Agora vocês três são amigos. Entrem juntos na voz hoje à noite.",
    ru: "Теперь вы трое друзья. Зайдите вместе в голосовой чат сегодня вечером.",
  },
  remindTitle: {
    tr: "{time} sesi 15 dakika sonra",
    en: "Voice at {time} starts in 15 minutes",
    de: "Sprachchat um {time} beginnt in 15 Minuten",
    es: "La voz de las {time} empieza en 15 minutos",
    fr: "Le vocal de {time} commence dans 15 minutes",
    "pt-BR": "A voz das {time} começa em 15 minutos",
    ru: "Голосовой чат в {time} начнется через 15 минут",
  },
  remindBody: {
    tr: "{name} ile planladığınız ses yaklaşıyor. Descall'u açıp sese girin.",
    en: "Your voice plan with {name} is coming up. Open Descall and join.",
    de: "Euer Sprachchat mit {name} steht bevor. Öffne Descall und komm dazu.",
    es: "Se acerca tu plan de voz con {name}. Abre Descall y únete.",
    fr: "Votre vocal prévu avec {name} approche. Ouvrez Descall et rejoignez-le.",
    "pt-BR": "Seu plano de voz com {name} está chegando. Abra o Descall e entre.",
    ru: "Скоро голосовой чат с {name}. Откройте Descall и присоединяйтесь.",
  },
});

module.exports = { COPY };
