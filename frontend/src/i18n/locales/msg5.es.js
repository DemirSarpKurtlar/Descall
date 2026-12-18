/** Messaging phase 5 ("msg5.*"): role / @everyone / @here mentions, push previews,
 * scheduled sending with one attachment. Same keys in every msg5.<locale>.js. */
export const MSG5_ES = {
  roles: {
    section: "Roles",
    subRole: "Rol · sus miembros reciben un aviso",
    subRoleAdmin: "Rol · solo los administradores pueden mencionarlo",
    subEveryone: "Avisa a todos los que ven este canal",
    subHere: "Avisa a quienes están en línea ahora",
    unknown: "rol desconocido",
    aria: "Rol: {name}",
    popover: "Rol · {name}",
    everyoneCooldown: "Puedes volver a usar @everyone o @here en {wait} s.",
  },
  channels: {
    unknown: "canal-desconocido",
    aria: "Canal: {name}",
  },
  preview: {
    settingDesc: "Si lo desactivas, las notificaciones de la app, del navegador y del teléfono solo muestran «Mensaje nuevo» en lugar del texto.",
    saveError: "No se pudo guardar. Inténtalo de nuevo en un momento.",
  },
  schedule: {
    addAttachment: "Añadir archivo",
    attachmentHint: "Una foto o un archivo, hasta 100 MB",
    attachment: "Adjunto",
    attachmentKept: "El adjunto se mantiene; puedes cambiar el texto y la hora.",
    removeAttachment: "Quitar adjunto",
    errAttachment: "Este archivo no se puede programar. Elige una foto, un vídeo o un documento.",
    errTooLarge: "El archivo es demasiado grande. El máximo es 100 MB.",
    errAttachNotReady: "Programar con archivo aún no está activo en el servidor. Quita el archivo para programar solo el texto.",
    errUpload: "No se pudo subir el archivo. Revisa tu conexión e inténtalo de nuevo.",
  },
  reengage: {
    friendVoice: "Un amigo está en voz",
    friendVoiceDesc: "Una notificación cuando un amigo entra en un canal de voz al que puedes unirte mientras no estás. Como mucho unas pocas al día, nunca de noche.",
    email: "Notificaciones por correo",
    emailDesc: "Correos sobre solicitudes de amistad e invitaciones que te perdiste, y algunos consejos para cuentas nuevas.",
  },
  media: {
    imageFailed: "No se pudo cargar la imagen",
    videoFailed: "No se pudo cargar el video",
  },
  upload: {
    uploading: "Subiendo {name}",
    cancel: "Cancelar subida",
    tooLarge: "El archivo es demasiado grande. El límite es {max} MB.",
    typeNotAllowed: "No se puede enviar este tipo de archivo.",
    failed: "No se pudo subir el archivo. Revisa tu conexión e inténtalo de nuevo.",
    dismiss: "Cerrar",
    dropTitle: "Suelta para adjuntar",
    dropHint: "Una foto, un vídeo o un archivo, hasta {max} MB",
  },
  failed: {
    label: "No enviado",
    retry: "Volver a enviar",
    discard: "Eliminar",
    menu: "Este mensaje no se envió.",
  },
  request: {
    pendingLabel: "Solicitud de mensaje",
    pendingInfo: "Enviado como solicitud de mensaje. El chat se abre cuando {name} acepte.",
  },
  group: {
    networkError: "No se pudo conectar. Inténtalo de nuevo.",
    notFriends: "Solo puedes añadir a tus amigos.",
  },
};
