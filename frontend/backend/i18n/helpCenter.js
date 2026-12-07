"use strict";

/**
 * Help center e-mails to guests (support.descall.com requests without an account).
 * Keys -> one string per live locale. {ref}, {subject}, {url} are filled by lib/helpCenter/mail.js.
 */
const COPY = {
  replySubject: {
    tr: "Destek talebine yanıt geldi ({ref})",
    en: "New reply to your support request ({ref})",
    de: "Neue Antwort auf deine Supportanfrage ({ref})",
    es: "Nueva respuesta a tu solicitud de soporte ({ref})",
    fr: "Nouvelle réponse à ta demande d'assistance ({ref})",
    "pt-BR": "Nova resposta à sua solicitação de suporte ({ref})",
    ru: "Новый ответ на ваше обращение ({ref})",
  },
  replyIntro: {
    tr: "Descall ekibi \"{subject}\" talebine yanıt verdi:",
    en: "The Descall team replied to \"{subject}\":",
    de: "Das Descall-Team hat auf \"{subject}\" geantwortet:",
    es: "El equipo de Descall respondió a \"{subject}\":",
    fr: "L'équipe Descall a répondu à « {subject} » :",
    "pt-BR": "A equipe do Descall respondeu a \"{subject}\":",
    ru: "Команда Descall ответила на обращение «{subject}»:",
  },
  replyCta: {
    tr: "Yanıtlamak için talebini aç",
    en: "Open your request to reply",
    de: "Anfrage öffnen und antworten",
    es: "Abre tu solicitud para responder",
    fr: "Ouvre ta demande pour répondre",
    "pt-BR": "Abra sua solicitação para responder",
    ru: "Откройте обращение, чтобы ответить",
  },
  replyHow: {
    tr: "Talebini görmek için {url} adresine git ve bu e-posta adresiyle doğrula.",
    en: "To see your request, go to {url} and verify with this email address.",
    de: "Um deine Anfrage zu sehen, öffne {url} und bestätige mit dieser E-Mail-Adresse.",
    es: "Para ver tu solicitud, ve a {url} y verifica con este correo electrónico.",
    fr: "Pour voir ta demande, va sur {url} et vérifie avec cette adresse e-mail.",
    "pt-BR": "Para ver sua solicitação, acesse {url} e confirme com este e-mail.",
    ru: "Чтобы посмотреть обращение, откройте {url} и подтвердите этот адрес электронной почты.",
  },
  statusSubject: {
    tr: "Destek talebinin durumu değişti ({ref})",
    en: "Your support request was updated ({ref})",
    de: "Deine Supportanfrage wurde aktualisiert ({ref})",
    es: "Tu solicitud de soporte se actualizó ({ref})",
    fr: "Ta demande d'assistance a été mise à jour ({ref})",
    "pt-BR": "Sua solicitação de suporte foi atualizada ({ref})",
    ru: "Статус вашего обращения изменился ({ref})",
  },
  statusLine: {
    tr: "Yeni durum: {status}",
    en: "New status: {status}",
    de: "Neuer Status: {status}",
    es: "Nuevo estado: {status}",
    fr: "Nouveau statut : {status}",
    "pt-BR": "Novo status: {status}",
    ru: "Новый статус: {status}",
  },
  "status.in_progress": { tr: "İnceleniyor", en: "In progress", de: "In Bearbeitung", es: "En curso", fr: "En cours", "pt-BR": "Em andamento", ru: "В работе" },
  "status.resolved": { tr: "Çözüldü", en: "Resolved", de: "Gelöst", es: "Resuelta", fr: "Résolue", "pt-BR": "Resolvida", ru: "Решено" },
  "status.closed": { tr: "Kapatıldı", en: "Closed", de: "Geschlossen", es: "Cerrada", fr: "Fermée", "pt-BR": "Fechada", ru: "Закрыто" },
  "status.new": { tr: "Yeni", en: "New", de: "Neu", es: "Nueva", fr: "Nouvelle", "pt-BR": "Nova", ru: "Новое" },
  footer: {
    tr: "Bu e-postayı support.descall.com üzerinden açtığın destek talebi için aldın.",
    en: "You got this email because of a support request you opened on support.descall.com.",
    de: "Du erhältst diese E-Mail wegen einer Supportanfrage auf support.descall.com.",
    es: "Recibes este correo por una solicitud de soporte que abriste en support.descall.com.",
    fr: "Tu reçois cet e-mail pour une demande ouverte sur support.descall.com.",
    "pt-BR": "Você recebeu este e-mail por causa de uma solicitação aberta em support.descall.com.",
    ru: "Вы получили это письмо из-за обращения на support.descall.com.",
  },
};

function ht(lang, key, vars = {}) {
  const row = COPY[key] || {};
  const s = row[lang] || row.en || row.tr || key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? "" : String(vars[k])));
}

module.exports = { COPY, ht };
