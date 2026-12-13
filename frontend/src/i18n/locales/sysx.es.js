/** Panel de administración › Sistema ("sysx.*"). Same keys in every sysx.<locale>.js. */
export const SYSX_ES = {
  "title": "Sistema",
  "backupBtn": "Descargar copia",
  "restartBtn": "Reinicio seguro",
  "close": "Cerrar",
  "cancel": "Cancelar",
  "retry": "Reintentar",
  "loading": "Cargando…",
  "saving": "Guardando…",
  "system": "sistema",
  "pct": "{n} %",
  "pctDec": "{n} %",
  "people": "{n} personas",
  "sec": "{n} s",
  "bytes": "{n} {unit}",
  "pausedAt": "{n} % en pausa",
  "ver": {
    "front": "Front end {v}",
    "server": "Servidor {c}",
    "local": "local",
    "host": "Render · activo hace {t}",
    "hostLocal": "Servidor · activo hace {t}"
  },
  "time": {
    "dh": "{d} d {h} h",
    "hm": "{h} h {m} min",
    "m": "{m} min"
  },
  "ago": {
    "now": "ahora mismo",
    "m": "hace {n} min",
    "h": "hace {n} h",
    "d": "hace {n} d",
    "mShort": "{n} min",
    "hShort": "{n} h",
    "dShort": "{n} d"
  },
  "level": {
    "ok": "Normal",
    "warn": "Alto",
    "bad": "Crítico",
    "unknown": "Midiendo"
  },
  "tile": {
    "cpu": "Procesador",
    "cores": "{n} núcleos",
    "mem": "Memoria (RSS)",
    "ofMb": "/ {n} MB",
    "lag": "Bucle de eventos",
    "p99": "p99 {n} ms",
    "lagUnit": "ms de retraso",
    "sockets": "Sockets conectados",
    "edgeN": "{n} edge",
    "live": "en vivo",
    "db": "Base de datos",
    "supabase": "Supabase",
    "dbDown": "Sin respuesta",
    "dbUnit": "ms de respuesta",
    "uptime": "Tiempo activo"
  },
  "memAlert": {
    "title": {
      "warn": "Memoria alta",
      "bad": "Memoria crítica",
      "peak": "La memoria tuvo un pico hoy"
    },
    "body": {
      "warn": "El servidor usa {rss} / {limit} MB ({pct} %); lleva {min} minutos en {sustained} % o más.",
      "bad": "El servidor usa {rss} / {limit} MB ({pct} %). Si se llena la memoria, el servidor se reinicia y todos se desconectan.",
      "peak": "Ahora es normal ({pct} %), pero hoy llegó al {peak} %."
    },
    "advice": "Sube el Instance Type en Render a Standard ({gb} GB).",
    "watch": "Por ahora no hace falta nada; si se repite, piensa en un plan mayor.",
    "plan": "Abrir el plan de Render"
  },
  "flags": {
    "title": "Feature flags",
    "count": "{n} flags",
    "history": "Historial de cambios",
    "historyTitle": "Historial de cambios de flags",
    "historySub": "Cada cambio de flag, quién lo hizo y por qué. Haz clic en una fila para abrir el flag.",
    "openAria": "Abrir los ajustes de {name}",
    "toggleAria": "Activar o desactivar {name}",
    "tipTitle": "Haz clic en una fila",
    "tipBody": "Plataforma, porcentaje y solo equipo; cada cambio queda en el historial y se deshace con un clic."
  },
  "col": {
    "flag": "Flag",
    "scope": "Alcance",
    "reach": "Despliegue"
  },
  "flag": {
    "iosGlass": { "name": "iOS Liquid Glass", "desc": "app de iPhone y Android", "long": "interfaz de cristal de la app de iPhone y Android" },
    "desktopGlass": { "name": "Liquid Glass de escritorio", "desc": "escritorio y web", "long": "interfaz de escritorio y web" },
    "presenceScoped": { "name": "Lista de conectados acotada", "desc": "interruptor de emergencia", "long": "el estado en línea solo llega a amigos y servidores compartidos" },
    "bootDiet": { "name": "Inicio ligero al reconectar", "desc": "interruptor de emergencia", "long": "al reconectar no se reenvía una lista de amigos sin cambios" },
    "edgeRealtime": { "name": "Edge realtime", "desc": "Cloudflare", "long": "conexiones en tiempo real a través de Cloudflare" }
  },
  "reach": {
    "all": "Todos",
    "staff": "Equipo",
    "partial": "Parcial",
    "off": "Apagado"
  },
  "platform": {
    "web": "Web",
    "electron": "Escritorio",
    "ios": "iOS",
    "android": "Android",
    "all": "Todas"
  },
  "mode": {
    "off": "Apagado",
    "staff": "Solo equipo",
    "rollout": "Gradual",
    "all": "Todos",
    "rolloutPct": "Gradual {n} %"
  },
  "drawer": {
    "status": "Estado",
    "platforms": "Plataformas",
    "separateFlag": "{name} · flag aparte",
    "serverWide": "Este flag actúa en todo el servidor: solo apagado o para todos.",
    "percent": "Porcentaje de despliegue",
    "approx": "Unos {n} / {total} usuarios · fijo por ID de usuario, no cambia al recargar",
    "staff": "Siempre activo (equipo)",
    "staffEdge": "Usuarios del equipo (en todas las plataformas)",
    "add": "Añadir",
    "addStaff": "Añadir a alguien al equipo",
    "removeStaff": "Quitar a @{name}",
    "searchPh": "Buscar nombre de usuario",
    "noResults": "No se encontró a nadie",
    "staffChip": "Equipo",
    "reason": "Motivo (se guarda en el registro de auditoría)",
    "reasonPh": "Escribe por qué lo cambias",
    "autoRollback": "Revertir automáticamente en 15 min si la tasa de errores supera el 2 %",
    "tryFirst": "Probarlo en mi propia cuenta antes de guardar",
    "tryClientOnly": "Probar en tu cuenta solo funciona con flags de la app",
    "tryNow": "Probar en mi cuenta",
    "tried": "Activado solo en tus apps abiertas. Compruébalo y luego publícalo para todos.",
    "publishNow": "Publicar ahora",
    "save": "Guardar y publicar",
    "guardOn": "La reversión automática vigila · hasta las {time}",
    "history": "Historial de cambios",
    "historyMemory": "Por ahora el historial está en memoria; un reinicio del servidor lo borra.",
    "emptyHistory": "Aún no hay cambios",
    "now": "Ahora",
    "revert": "Volver a esto",
    "reverted": "deshecho",
    "autoReverted": "revertido automáticamente",
    "unknownState": "Sin detalles"
  },
  "edge": {
    "title": "Edge realtime (Cloudflare)",
    "masterAria": "Interruptor principal de edge realtime",
    "bridgeOpen": "Puente conectado",
    "bridgeDown": "Puente caído",
    "bridgeNone": "Puente sin configurar",
    "stats": "{n} sockets edge · {p} % del tráfico",
    "legendAll": "Todos los sockets",
    "legendEdge": "Sockets edge",
    "days": "{n} días",
    "chartAria": "Máximo de sockets conectados y sockets edge en los últimos 14 días",
    "chartEmpty": "Aún no hay mediciones",
    "stageLabel": "Fase de despliegue",
    "platforms": "Plataformas",
    "team": "Usuarios del equipo",
    "teamValue": "{n} personas · en todas las plataformas"
  },
  "stage": {
    "shadow": "Sombra",
    "team": "Equipo",
    "p5": "5 %",
    "p25": "25 %",
    "p50": "50 %",
    "p100": "100 %"
  },
  "kill": {
    "title": "Interruptores de emergencia",
    "orderLabel": "Orden",
    "order": {
      "area": "Por área",
      "state": "Por estado"
    },
    "planned": "Previsto: {range}",
    "plannedActive": "Mantenimiento en curso: {range}",
    "noPlan": "Sin mantenimiento previsto · página de Mantenimiento"
  },
  "group": {
    "chat": "Chat",
    "account": "Cuentas y mensajes",
    "media": "Voz y vídeo",
    "maintenance": "Mantenimiento",
    "cut": "Apagados ahora",
    "normal": "El resto"
  },
  "sw": {
    "chatFrozen": "Congelar chat",
    "translateEnabled": "Traducción de mensajes",
    "slowModeSeconds": "Modo lento",
    "slower": "Bajar el modo lento",
    "faster": "Subir el modo lento",
    "registrationEnabled": "Registros nuevos",
    "dmEnabled": "Mensajes directos",
    "groupCreationEnabled": "Crear grupos",
    "voice": "Voz",
    "video": "Vídeo",
    "screen": "Pantalla",
    "media": "Voz · Vídeo · Pantalla",
    "maintenanceMode": "Modo mantenimiento"
  },
  "state": {
    "on": "Activado",
    "off": "Apagado"
  },
  "cut": {
    "apply": "Aplicar",
    "reasonPh": "¿Por qué lo haces? Queda en el registro de auditoría.",
    "chatFrozen": { "title": "¿Congelar el chat?", "body": "Nadie podrá enviar mensajes; los administradores no se ven afectados. Se deshace con un clic." },
    "translateEnabled": { "title": "¿Desactivar la traducción de mensajes?", "body": "Se ocultan los botones de traducir y no se hacen traducciones nuevas; los mensajes no se ven afectados." },
    "maintenanceMode": { "title": "¿Activar el modo mantenimiento?", "body": "Los usuarios verán la pantalla de mantenimiento. Para trabajos previstos usa la página de Mantenimiento." },
    "registrationEnabled": { "title": "¿Cerrar los registros nuevos?", "body": "No se abrirán cuentas nuevas; las existentes no se ven afectadas." },
    "dmEnabled": { "title": "¿Desactivar los mensajes directos?", "body": "Nadie podrá enviar mensajes directos nuevos; los canales de servidor siguen funcionando." },
    "groupCreationEnabled": { "title": "¿Desactivar la creación de grupos?", "body": "No se podrán crear grupos nuevos; los existentes siguen funcionando." },
    "voice": { "title": "¿Desactivar la voz?", "body": "No empezarán llamadas ni canales de voz." },
    "video": { "title": "¿Desactivar el vídeo?", "body": "Las cámaras no se encenderán; las llamadas de voz siguen." },
    "screen": { "title": "¿Desactivar compartir pantalla?", "body": "No empezará ninguna pantalla compartida nueva." }
  },
  "lim": {
    "title": "Límites",
    "reset": "Volver a los valores por defecto",
    "resetTitle": "¿Volver los límites a sus valores por defecto?",
    "resetBody": "Longitud de mensaje 2.000, límite de peticiones apagado, 60 mensajes por minuto. Se puede deshacer.",
    "maxMessageLength": "Longitud de mensaje",
    "rateLimitGlobalMs": "Límite de peticiones",
    "maxMessagesPerMinute": "Mensajes por minuto",
    "unit": {
      "maxMessageLength": "caracteres",
      "rateLimitGlobalMs": "ms",
      "maxMessagesPerMinute": "mensajes"
    },
    "default": "Por defecto {n}",
    "off": "Apagado",
    "invalid": "El valor debe estar entre {min} y {max}."
  },
  "bc": {
    "title": "Difusión",
    "history": "Historial · {n}",
    "historyTitle": "Difusiones recientes",
    "ph": "Escribe un aviso instantáneo para todos…",
    "preview": "Vista previa",
    "send": "Enviar",
    "last": "Última difusión {date} · llegó a {n} personas",
    "none": "Aún no hay difusiones",
    "noText": "Texto no guardado",
    "more": "Dirigidos y programados:",
    "toAnnouncements": "Anuncios",
    "toLivePopup": "Pop-up en vivo",
    "previewTitle": "Así lo verán los usuarios",
    "sendTitle": "¿Enviar a todos?",
    "reach": "Ahora hay {n} personas conectadas; todas lo verán al instante.",
    "seen": "Lo que verán los usuarios",
    "seenNote": "Aparece en la app como un aviso de 8 segundos. Quien no esté conectado no lo verá.",
    "desktop": "Escritorio y web",
    "phone": "Teléfono",
    "notice": "Servidor: {text}",
    "sendN": "Enviar a {n} personas"
  },
  "bk": {
    "title": "Copia y filtro",
    "last": "Última copia {date}",
    "none": "Aún no hay copia · descargar ahora",
    "filterMoved": "El filtro de palabras está ahora en Moderación"
  },
  "rs": {
    "title": "¿Reiniciar el servidor de forma segura?",
    "sub": "{n} sockets conectados · {e} edge · servicio Render {svc} · corte estimado {min}-{max} s",
    "subNoSvc": "{n} sockets conectados · {e} edge · corte estimado {min}-{max} s",
    "step": {
      "stop": { "t": "Detener conexiones nuevas", "d": "El control de salud de Render responde 'vaciando'" },
      "notify": { "t": "Avisar a los usuarios", "d": "La app muestra una franja con cuenta atrás de {n} s", "dSkip": "La franja se muestra sin cuenta atrás" },
      "drain": { "t": "Vaciar sockets", "d": "{n} → 0 · los clientes edge no pasan al servidor principal" },
      "backup": { "t": "Copia de la memoria", "d": "Chat general, ajustes, muestra de auditoría · se descarga", "dSkip": "Esta vez no se descarga copia" },
      "exit": { "t": "Reiniciar el proceso", "d": "Render abre un proceso nuevo y los clientes se reconectan solos" }
    },
    "time": {
      "now": "al instante",
      "drain": "~20 s",
      "exit": "~40 s",
      "download": "se descarga",
      "skipped": "omitido"
    },
    "backupFirst": "Descargar la copia primero",
    "notifyTeam": "Avisar al equipo",
    "skipCountdown": "Omitir la cuenta atrás",
    "reason": "Motivo (obligatorio, se guarda en el registro de auditoría)",
    "reasonPh": "Ej.: la memoria pasó de 900 MB, posible fuga",
    "typeLabel": "Escribe {word} para confirmar",
    "confirmWord": "REINICIAR",
    "go": "Vaciar y reiniciar",
    "downloading": "Descargando la copia…",
    "preview": "Lo que verán los usuarios",
    "recent": "Reinicios recientes",
    "cause": {
      "admin": "administrador",
      "deploy": "despliegue",
      "auto": "automático",
      "first": "primer arranque"
    },
    "deploy": "Despliegue de Render {v}",
    "downtime": "{n} s de corte",
    "noHistory": "Aún no hay reinicios registrados",
    "noHistoryTable": "El historial aparecerá cuando se cree la tabla de la base de datos",
    "maintWarn": "Hay mantenimiento previsto el {date}. Si no es urgente, esperar a esa ventana afecta menos a los usuarios.",
    "running": "Vaciando; los pasos avanzan en orden.",
    "waiting": "El servidor se apagó, esperando el proceso nuevo…",
    "back": "El servidor ha vuelto · {n} s de corte",
    "active": "en curso",
    "done": "hecho",
    "left": "quedan {n}"
  },
  "strip": {
    "text": "Reiniciando, volvemos enseguida",
    "reconnecting": "Reconectando…"
  },
  "toast": {
    "undo": "Deshacer",
    "undone": "Deshecho",
    "saved": "Guardado",
    "noChange": "Sin cambios",
    "flagOn": "{name} activado",
    "flagOff": "{name} desactivado",
    "flagSaved": "{name} publicado",
    "restored": "{name} volvió al estado anterior",
    "stage": "Fase edge: {stage}",
    "switched": "{name}: {state}",
    "slow": "Modo lento: {n} s",
    "limits": "Límite guardado",
    "limitsReset": "Los límites volvieron a sus valores por defecto",
    "backup": "Copia descargada · {size}",
    "broadcast": "Enviado a {n} personas",
    "rollback": "La tasa de errores subió; {name} se revirtió automáticamente"
  },
  "err": {
    "generic": "Algo salió mal. Inténtalo de nuevo.",
    "load": "No se pudieron cargar los datos del sistema.",
    "stepUp": "Esta acción necesita un código de verificación.",
    "reason": "Hace falta un motivo.",
    "percent": "Un despliegue gradual debe estar entre el 1 % y el 99 %.",
    "serverWide": "Este flag es de todo el servidor: solo apagado o para todos.",
    "noStaff": "Añade al menos una persona para solo equipo.",
    "noPlatform": "Elige al menos una plataforma.",
    "confirm": "El texto de confirmación no coincide.",
    "running": "Ya hay un reinicio en curso.",
    "stale": "Este ajuste ha vuelto a cambiar desde entonces.",
    "alreadyUndone": "Este cambio ya se deshizo.",
    "permission": "No tienes acceso a esta sección.",
    "textLong": "Un aviso puede tener como máximo 500 caracteres."
  }
};
