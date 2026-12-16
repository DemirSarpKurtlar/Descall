/**
 * Davet şeridi (components/invites/InviteStrip.jsx, owner pick draft B, Dec 2026).
 * Keys live under "istrip" in every locale (same keys in all seven). Turkish uses "sen".
 */

const TR = {
  voiceTitle: "Odada yalnızsın, arkadaşını çağır",
  voiceSub: "Linkinle gelen arkadaşın aktif olunca ikiniz de DesCoin kazanırsınız",
  serverTitle: "Sunucun hazır, ekibini getir",
  serverSub: "Linke basan Descall'a kaydolur ve doğrudan bu sunucuya girer",
  serverMessage: "{server} sunucusunda buluşalım! Bu linkle katıl:",
  makeHint: "Davet linki ilk basışta hazırlanır",
  makeFailed: "Davet linki oluşturulamadı. Biraz sonra tekrar dene.",
  copy: "Kopyala",
  copiedShort: "Kopyalandı",
  copied: "Davet linki kopyalandı",
  copyFailed: "Kopyalanamadı. Linki seçip kendin kopyala.",
  whatsapp: "WhatsApp",
  qr: "QR kod",
  more: "Diğer uygulamalarla paylaş",
  invite: "Davet et",
  close: "Bugünlük gizle",
};

const EN = {
  voiceTitle: "You're alone in here, bring a friend",
  voiceSub: "When a friend who joins with your link gets active, you both earn DesCoin",
  serverTitle: "Your server is ready, bring your crew",
  serverSub: "Whoever taps the link signs up to Descall and lands right in this server",
  serverMessage: "Let's meet in {server}! Join with this link:",
  makeHint: "The invite link is made on the first tap",
  makeFailed: "Couldn't make an invite link. Try again in a moment.",
  copy: "Copy",
  copiedShort: "Copied",
  copied: "Invite link copied",
  copyFailed: "Couldn't copy. Select the link and copy it yourself.",
  whatsapp: "WhatsApp",
  qr: "QR code",
  more: "Share with other apps",
  invite: "Invite",
  close: "Hide for today",
};

const DE = {
  voiceTitle: "Du bist allein hier, hol einen Freund dazu",
  voiceSub: "Sobald ein Freund über deinen Link aktiv wird, bekommt ihr beide DesCoin",
  serverTitle: "Dein Server ist bereit, hol deine Leute",
  serverSub: "Wer auf den Link tippt, registriert sich bei Descall und landet direkt auf diesem Server",
  serverMessage: "Lass uns auf {server} treffen! Komm über diesen Link:",
  makeHint: "Der Einladungslink entsteht beim ersten Tippen",
  makeFailed: "Einladungslink konnte nicht erstellt werden. Versuch es gleich noch einmal.",
  copy: "Kopieren",
  copiedShort: "Kopiert",
  copied: "Einladungslink kopiert",
  copyFailed: "Kopieren fehlgeschlagen. Markiere den Link und kopiere ihn selbst.",
  whatsapp: "WhatsApp",
  qr: "QR-Code",
  more: "Mit anderen Apps teilen",
  invite: "Einladen",
  close: "Für heute ausblenden",
};

const ES = {
  voiceTitle: "Estás solo aquí, llama a un amigo",
  voiceSub: "Cuando un amigo que entra con tu enlace esté activo, los dos ganáis DesCoin",
  serverTitle: "Tu servidor está listo, trae a tu equipo",
  serverSub: "Quien toque el enlace se registra en Descall y entra directamente en este servidor",
  serverMessage: "¡Nos vemos en {server}! Únete con este enlace:",
  makeHint: "El enlace de invitación se crea al primer toque",
  makeFailed: "No se pudo crear el enlace de invitación. Inténtalo de nuevo en un momento.",
  copy: "Copiar",
  copiedShort: "Copiado",
  copied: "Enlace de invitación copiado",
  copyFailed: "No se pudo copiar. Selecciona el enlace y cópialo tú.",
  whatsapp: "WhatsApp",
  qr: "Código QR",
  more: "Compartir con otras apps",
  invite: "Invitar",
  close: "Ocultar por hoy",
};

const FR = {
  voiceTitle: "Tu es seul ici, appelle un ami",
  voiceSub: "Quand un ami venu par ton lien devient actif, vous gagnez tous les deux des DesCoin",
  serverTitle: "Ton serveur est prêt, fais venir ton équipe",
  serverSub: "Qui touche le lien s'inscrit sur Descall et arrive directement sur ce serveur",
  serverMessage: "Retrouvons-nous sur {server} ! Rejoins-nous avec ce lien :",
  makeHint: "Le lien d'invitation est créé au premier appui",
  makeFailed: "Impossible de créer le lien d'invitation. Réessaie dans un instant.",
  copy: "Copier",
  copiedShort: "Copié",
  copied: "Lien d'invitation copié",
  copyFailed: "Copie impossible. Sélectionne le lien et copie-le toi-même.",
  whatsapp: "WhatsApp",
  qr: "Code QR",
  more: "Partager avec d'autres apps",
  invite: "Inviter",
  close: "Masquer pour aujourd'hui",
};

const PT_BR = {
  voiceTitle: "Você está sozinho aqui, chame um amigo",
  voiceSub: "Quando um amigo que entrar pelo seu link ficar ativo, vocês dois ganham DesCoin",
  serverTitle: "Seu servidor está pronto, traga sua turma",
  serverSub: "Quem tocar no link se cadastra no Descall e cai direto neste servidor",
  serverMessage: "Bora nos encontrar no {server}! Entre por este link:",
  makeHint: "O link de convite é criado no primeiro toque",
  makeFailed: "Não foi possível criar o link de convite. Tente de novo daqui a pouco.",
  copy: "Copiar",
  copiedShort: "Copiado",
  copied: "Link de convite copiado",
  copyFailed: "Não foi possível copiar. Selecione o link e copie você mesmo.",
  whatsapp: "WhatsApp",
  qr: "Código QR",
  more: "Compartilhar com outros apps",
  invite: "Convidar",
  close: "Ocultar por hoje",
};

const RU = {
  voiceTitle: "Вы здесь одни, позовите друга",
  voiceSub: "Когда друг, пришедший по вашей ссылке, станет активным, вы оба получите DesCoin",
  serverTitle: "Сервер готов, зовите свою команду",
  serverSub: "Кто нажмёт на ссылку, зарегистрируется в Descall и сразу попадёт на этот сервер",
  serverMessage: "Встретимся на {server}! Заходите по этой ссылке:",
  makeHint: "Ссылка-приглашение создаётся при первом нажатии",
  makeFailed: "Не удалось создать ссылку-приглашение. Попробуйте чуть позже.",
  copy: "Копировать",
  copiedShort: "Скопировано",
  copied: "Ссылка-приглашение скопирована",
  copyFailed: "Не удалось скопировать. Выделите ссылку и скопируйте её сами.",
  whatsapp: "WhatsApp",
  qr: "QR-код",
  more: "Поделиться в других приложениях",
  invite: "Пригласить",
  close: "Скрыть на сегодня",
};

export const INVITE_STRIP_I18N = { tr: TR, en: EN, de: DE, es: ES, fr: FR, "pt-BR": PT_BR, ru: RU };
