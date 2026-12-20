"use strict";

/**
 * Chat games server copy (pushes) in the 7 live languages. Same keys and placeholders in every
 * language (lib/chatGames/notify.selftest.cjs). No emoji; Russian uses the formal "вы".
 */

const COPY = Object.freeze({
  someone: { tr: "Biri", en: "Someone", de: "Jemand", es: "Alguien", fr: "Quelqu'un", "pt-BR": "Alguém", ru: "Кто-то" },
  "kind.xox": { tr: "XOX", en: "Tic-tac-toe", de: "Tic-Tac-Toe", es: "Tres en raya", fr: "Morpion", "pt-BR": "Jogo da velha", ru: "Крестики-нолики" },
  "kind.c4": { tr: "Dört Bağla", en: "Connect Four", de: "Vier gewinnt", es: "Conecta 4", fr: "Puissance 4", "pt-BR": "Lig 4", ru: "Четыре в ряд" },
  "kind.words": { tr: "Kelime zinciri", en: "Word chain", de: "Wortkette", es: "Cadena de palabras", fr: "Chaîne de mots", "pt-BR": "Corrente de palavras", ru: "Цепочка слов" },
  "kind.quiz": { tr: "Bilgi yarışması", en: "Quiz", de: "Quiz", es: "Trivia", fr: "Quiz", "pt-BR": "Quiz", ru: "Викторина" },
  inviteTitle: {
    tr: "{name} seni oyuna çağırıyor",
    en: "{name} invited you to a game",
    de: "{name} lädt dich zu einem Spiel ein",
    es: "{name} te invitó a jugar",
    fr: "{name} t'invite à jouer",
    "pt-BR": "{name} te chamou para jogar",
    ru: "{name} приглашает вас в игру",
  },
  inviteBody: {
    tr: "{game} · 2 dakika içinde kabul et.",
    en: "{game} · Accept within 2 minutes.",
    de: "{game} · Nimm innerhalb von 2 Minuten an.",
    es: "{game} · Acepta en 2 minutos.",
    fr: "{game} · Accepte dans les 2 minutes.",
    "pt-BR": "{game} · Aceite em até 2 minutos.",
    ru: "{game} · Примите в течение 2 минут.",
  },
  turnTitle: {
    tr: "Sıra sende",
    en: "Your turn",
    de: "Du bist dran",
    es: "Te toca",
    fr: "À toi de jouer",
    "pt-BR": "Sua vez",
    ru: "Ваш ход",
  },
  turnBody: {
    tr: "{game} · {name} hamlesini yaptı.",
    en: "{game} · {name} made a move.",
    de: "{game} · {name} hat gezogen.",
    es: "{game} · {name} hizo su jugada.",
    fr: "{game} · {name} a joué.",
    "pt-BR": "{game} · {name} fez a jogada.",
    ru: "{game} · {name} сделал(а) ход.",
  },
});

module.exports = { COPY };
