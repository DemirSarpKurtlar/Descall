/** "İlk gün planı" (first-week draft A, "fw.*"). Same keys in every fw.<locale>.js. */
export const FW_ES = {
  "addFriend": "Añadir amigo",
  "plan": {
    "title": "Tu plan del primer día",
    "heroPair": "{name} y tú ya sois amigos. Sumad a una persona más a vuestro equipo y entrad juntos a voz esta noche.",
    "heroNoPair": "Añade a un amigo, suma a una persona más a tu equipo y entrad juntos a voz esta noche.",
    "heroDone": "Plan completado. Tu equipo está listo para esta noche.",
    "heroTeam": "Vuestro equipo está listo. Elegid una hora y entrad juntos a voz esta noche.",
    "earnedToday": "DesCoin ganados hoy",
    "earned": "DesCoin ganados con el plan",
    "progress": "{done, plural, one {# paso hecho} other {# pasos hechos}}, faltan {left}",
    "allDone": "Todos los pasos están hechos",
    "ringAria": "{done} de {total} pasos hechos",
    "listAria": "Pasos del plan del primer día",
    "doneAria": "hecho"
  },
  "step": {
    "friend": {
      "t": "Añade a tu amigo",
      "s": "Añade a alguien que conozcas o comparte tu enlace",
      "sDone": "{name} y tú sois amigos"
    },
    "first_message": {
      "t": "Envía tu primer mensaje",
      "s": "Saluda a {name}",
      "sNoPair": "Saluda a un amigo",
      "sSent": "Escribiste a {name}, esperando respuesta",
      "sReply": "Escribiste a {name}, respondió {ago}",
      "write": "Escribir"
    },
    "team": {
      "t": "Suma a una tercera persona a tu equipo",
      "s": "Quien llegue con tu enlace será amigo tuyo y de {name}",
      "sShort": "También será amigo de {name}",
      "sNoPair": "Quien llegue con tu enlace será tu amigo",
      "sDone": "Vuestro equipo ya tiene tres personas"
    },
    "voice": {
      "t": "Entrad a voz esta noche",
      "s": "Elige una hora, también se lo recordaremos a {name}",
      "sNoPair": "Elige una hora para esta noche",
      "planned": "{time} · se lo recordaremos a {name}",
      "plannedTomorrow": "Mañana {time} · se lo recordaremos a {name}",
      "sDone": "Estuvisteis juntos en voz"
    },
    "reach": {
      "t": "Descarga la app de Windows",
      "s": "Notificaciones en segundo plano, entra a voz con un clic",
      "download": "Descargar",
      "sDone": "La app de escritorio está instalada"
    }
  },
  "link": {
    "cap": "Tu enlace",
    "copy": "Copiar",
    "copied": "Copiado",
    "aria": "Tu enlace de equipo",
    "none": "Estamos preparando tu enlace"
  },
  "share": {
    "cap": "Compartir",
    "wa": "WhatsApp",
    "ig": "Instagram",
    "qr": "Código QR",
    "qrShort": "QR",
    "other": "Más",
    "text": "Únete a mi equipo en Descall, esta noche entramos a voz:",
    "igHint": "Enlace copiado. Pégalo en Instagram.",
    "qrHint": "Escanéalo con la cámara del móvil",
    "close": "Cerrar"
  },
  "live": {
    "opens": "{n, plural, one {Tu enlace se abrió # vez.} other {Tu enlace se abrió # veces.}}",
    "signingUp": "Alguien se está registrando ahora mismo.",
    "joined": "{name} se unió con tu enlace.",
    "none": "Nadie ha abierto tu enlace todavía."
  },
  "fof": {
    "title": "Gente que conoce {name}",
    "friendOf": "Amigo de {name}",
    "friendOfMutual": "Amigo de {name} · {n, plural, one {# servidor en común} other {# servidores en común}}",
    "mutual": "{n, plural, one {# servidor en común} other {# servidores en común}}",
    "withServer": "Con {name} en {server}",
    "serverShort": "{server}",
    "add": "Añadir",
    "requested": "Enviada",
    "addAria": "Añadir a {name} como amigo"
  },
  "team": {
    "title": "Tu equipo",
    "name": "Equipo de la noche",
    "ready": "Tú y {name} · listos para un chat de voz en grupo",
    "readyMany": "Tú, {names} · listos para un chat de voz en grupo",
    "solo": "Añade a un amigo para empezar tu equipo",
    "createGroup": "Crear grupo",
    "openGroup": "Abrir grupo",
    "groupLink": "Copiar el enlace de invitación del grupo",
    "groupLinkCopied": "Enlace de invitación del grupo copiado",
    "seat": "Plaza libre"
  },
  "pair": {
    "online": "{name} está en línea",
    "onStart": "Ahora en la página de Inicio",
    "here": "Ahora en Descall",
    "offline": "{name} está desconectado",
    "offlineSub": "Déjale un mensaje para esta noche",
    "call": "Llamar a voz",
    "message": "Mensaje"
  },
  "remind": {
    "today": "Hoy {time}",
    "tomorrow": "Mañana {time}",
    "line": "Voz con {name} · avisarme 15 min antes",
    "aria": "Avisarme 15 minutos antes",
    "cancel": "Cancelar el plan",
    "hourAria": "Voz a las {time}"
  },
  "toast": {
    "joined": "{name} se unió a tu equipo",
    "signingUp": "Alguien se está registrando con tu enlace",
    "planFrom": "{name} eligió las {time} para la voz",
    "planCancelled": "{name} canceló el plan de esta noche",
    "reminder": "La voz con {name} empieza a las {time}",
    "copied": "Enlace copiado",
    "groupCreated": "Grupo Equipo de la noche creado",
    "step": {
      "friend": "Tu primer amigo · +{n} DesCoin",
      "first_message": "Tu primer mensaje · +{n} DesCoin",
      "team": "Vuestro equipo tiene tres personas · +{n} DesCoin",
      "voice": "Juntos en voz · +{n} DesCoin",
      "reach": "App de escritorio · +{n} DesCoin"
    }
  },
  "err": {
    "generic": "Algo salió mal. Inténtalo de nuevo.",
    "plan": "No se pudo guardar el plan.",
    "group": "No se pudo crear el grupo.",
    "copy": "No se pudo copiar el enlace.",
    "noPair": "Primero añade a un amigo."
  }
};
