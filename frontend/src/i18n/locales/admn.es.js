/** Yönetici bildirimleri ("admn.*"): admin panel bell, inbox and Bildirimler card. Same keys in every admn.<locale>.js; kind / label / withMore mirror backend/i18n/adminNotify.js. */
export const ADMN_ES = {
  "kind": {
    "reportNew": {
      "name": "Nuevos reportes",
      "title": "Nuevo reporte",
      "body": "Motivo: {reason}."
    },
    "reportUrgent": {
      "name": "Reportes urgentes",
      "title": "Reporte urgente",
      "body": "Motivo: {reason}. Revísalo ahora."
    },
    "reportHot": {
      "name": "Cuentas con muchos reportes",
      "title": "Cuenta con muchos reportes",
      "body": "Una cuenta tiene {count, plural, one {# reporte abierto} other {# reportes abiertos}}."
    },
    "queueOverdue": {
      "name": "Cola de reportes atrasada",
      "title": "Reportes esperando demasiado",
      "body": "{count, plural, one {# reporte superó} other {# reportes superaron}} el tiempo de respuesta."
    },
    "appealNew": {
      "name": "Apelaciones de baneo",
      "title": "Nueva apelación de baneo",
      "body": "Un usuario baneado envió una apelación."
    },
    "flaggedContent": {
      "name": "Mensajes marcados",
      "title": "Mensaje marcado",
      "body": "El filtro de contenido marcó un mensaje."
    },
    "mediaBlockedCsam": {
      "name": "Material de abuso infantil bloqueado",
      "title": "Urgente: subida bloqueada",
      "body": "La revisión automática bloqueó y puso en cuarentena una subida sexual que podría involucrar a menores. La cuenta espera una revisión urgente."
    },
    "mediaFlagged": {
      "name": "Archivos marcados",
      "title": "Archivo marcado",
      "body": "La revisión automática marcó una imagen o un video. Espera en la cola de Archivos de la mesa de moderación."
    },
    "feedbackNew": {
      "name": "Nuevos comentarios",
      "title": "Nuevos comentarios",
      "body": "Un usuario envió nuevos comentarios."
    },
    "feedbackReply": {
      "name": "Respuestas a comentarios",
      "title": "Respuesta en comentarios",
      "body": "Un usuario respondió en un hilo de comentarios."
    },
    "errorSpike": {
      "name": "Aumentos de errores",
      "title": "Aumento de errores",
      "body": "{count, plural, one {# error de cliente} other {# errores de cliente}} en los últimos {minutes} minutos."
    },
    "errorIssueSpike": {
      "name": "Errores repetidos",
      "title": "Un error se repite",
      "body": "El mismo error ocurrió {count, plural, one {# vez} other {# veces}} en 10 minutos."
    },
    "errorRegression": {
      "name": "Regresiones",
      "title": "Volvió un error resuelto",
      "body": "Un problema marcado como resuelto apareció de nuevo ({platform})."
    },
    "dbBreakerOpen": {
      "name": "Cortacircuitos de la base de datos",
      "title": "Base de datos bajo carga",
      "body": "Se abrió el cortacircuitos de la base de datos. Las solicitudes se están reteniendo."
    },
    "dbBreakerRecovered": {
      "name": "Recuperación de la base de datos",
      "title": "Base de datos recuperada",
      "body": "El cortacircuitos de la base de datos se cerró de nuevo."
    },
    "jobFailed": {
      "name": "Tareas fallidas",
      "title": "Falló una tarea en segundo plano",
      "body": "La tarea {job} falló."
    },
    "voiceQualityDrop": {
      "name": "Calidad de voz",
      "title": "Bajó la calidad de voz",
      "body": "La calidad de las conexiones de voz está por debajo de lo habitual."
    },
    "maintenanceStarted": {
      "name": "Inicio de mantenimiento",
      "title": "Comenzó el mantenimiento",
      "body": "Una ventana de mantenimiento está activa."
    },
    "maintenanceEnded": {
      "name": "Fin de mantenimiento",
      "title": "Terminó el mantenimiento",
      "body": "La ventana de mantenimiento terminó."
    },
    "nodesAlert": {
      "name": "Red de servidores",
      "title": "Alerta de red de servidores",
      "body": "{node}."
    },
    "perfRegression": {
      "name": "Rendimiento",
      "title": "Regresión de rendimiento",
      "body": "{metric} en {platform} empeoró un {pct} %."
    },
    "rateLimitStorm": {
      "name": "Tormenta de límites de velocidad",
      "title": "Tormenta de límites de velocidad",
      "body": "{count, plural, one {# solicitud fue limitada} other {# solicitudes fueron limitadas}} en 10 minutos."
    },
    "stepUpFailures": {
      "name": "Verificación de admin fallida",
      "title": "Códigos de admin incorrectos",
      "body": "{count, plural, one {# código de verificación incorrecto} other {# códigos de verificación incorrectos}} de un admin en 15 minutos."
    },
    "tokenAlert": {
      "name": "Token de admin",
      "title": "Alerta de token de admin",
      "body": "Token de admin: {token}."
    },
    "accessBanSpike": {
      "name": "Bloqueos de acceso",
      "title": "Más bloqueos de acceso",
      "body": "Las prohibiciones de acceso bloquearon {count, plural, one {# intento} other {# intentos}} en 10 minutos."
    },
    "antibotAlert": {
      "name": "Actividad sospechosa",
      "title": "Actividad sospechosa de DesCoin",
      "body": "{count, plural, one {# caso nuevo} other {# casos nuevos}} por revisar."
    },
    "signupSuspicious": {
      "name": "Registros sospechosos",
      "title": "Registro sospechoso",
      "body": "Una cuenta nueva muestra señales de alerta."
    },
    "signupSurge": {
      "name": "Aumentos de registros",
      "title": "Aumento de registros",
      "body": "{count, plural, one {# cuenta nueva} other {# cuentas nuevas}} en la última hora."
    },
    "economyBigGrant": {
      "name": "Grandes entregas",
      "title": "Gran entrega de DesCoin",
      "body": "Un admin entregó {amount} DesCoin."
    },
    "shop2SetLive": {
      "name": "Sets de la tienda",
      "title": "Set de la tienda publicado",
      "body": "Se publicó un set programado de la tienda."
    },
    "premiumPaymentFailed": {
      "name": "Pagos fallidos",
      "title": "Pago fallido",
      "body": "Falló un pago de Descall+."
    },
    "premiumRefund": {
      "name": "Reembolsos",
      "title": "Reembolso",
      "body": "Se reembolsó un pago de Descall+."
    },
    "premiumWebhookFailed": {
      "name": "Eventos de pago",
      "title": "Error en evento de pago",
      "body": "No se pudo procesar un evento del proveedor de pagos."
    },
    "auditAnomaly": {
      "name": "Actividad de admin inusual",
      "title": "Actividad de admin inusual",
      "body": "{rule} ({count, plural, one {# acción} other {# acciones}})."
    },
    "auditChainBroken": {
      "name": "Integridad del registro de acciones",
      "title": "Integridad del registro de acciones",
      "body": "Falló la verificación de la cadena del registro de acciones."
    },
    "kvkkRequest": {
      "name": "Solicitudes de datos",
      "title": "Nueva solicitud de datos",
      "body": "Un usuario presentó una solicitud de datos personales (KVKK)."
    },
    "staffChanged": {
      "name": "Mi acceso",
      "title": "Tu acceso de admin cambió",
      "body": "Se actualizaron tus secciones del panel."
    },
    "staffAdded": {
      "name": "Rol de admin",
      "title": "Ahora eres admin",
      "body": "Tienes acceso al panel de administración."
    },
    "healthDigest": {
      "name": "Informe de estado (cada 3 horas)",
      "title": "Informe de estado: {state}",
      "body": "Base de datos {db} · Servidor {server} · Sitio {site} · {errors, plural, one {# error} other {# errores}} en la última hora · {online, plural, one {# conexión} other {# conexiones}} ahora"
    },
    "platformDown": {
      "name": "Caídas críticas",
      "title": "Crítico: {part} está caído",
      "body": "Sin respuesta desde hace {minutes, plural, one {# minuto} other {# minutos}}. Revísalo ahora."
    },
    "platformRecovered": {
      "name": "Caída resuelta",
      "title": "{part} vuelve a funcionar",
      "body": "Se recuperó tras unos {minutes, plural, one {# minuto} other {# minutos}}."
    },
    "test": {
      "name": "Prueba",
      "title": "Notificación de prueba",
      "body": "Las notificaciones de admin llegan a este dispositivo."
    }
  },
  "label": {
    "reason": {
      "harassment": "Acoso",
      "hate_speech": "Discurso de odio",
      "threats": "Amenazas",
      "spam": "Spam",
      "scam": "Estafa",
      "impersonation": "Suplantación de identidad",
      "nsfw": "Contenido explícito",
      "doxxing": "Doxxing",
      "self_harm": "Autolesión",
      "child_safety": "Seguridad infantil",
      "other": "Otro"
    },
    "node": {
      "pcDown": "El nodo PC está caído",
      "kvFull": "Key Value está casi lleno",
      "kvDown": "Key Value no responde",
      "render90": "La memoria de Render está al 90 %",
      "test": "Alerta de prueba",
      "bootstrap": "El PC obtuvo su configuración de nodo"
    },
    "token": {
      "new_ip": "Nueva dirección IP",
      "new_country": "Nuevo país",
      "burst": "Ráfaga de solicitudes"
    },
    "rule": {
      "ban_burst": "Muchos baneos en poco tiempo",
      "timeout_burst": "Muchos silenciamientos en poco tiempo",
      "denied_repeat": "Accesos denegados repetidos",
      "economy_burst": "Muchas acciones de economía en poco tiempo",
      "sensitive_reads": "Muchas lecturas sensibles"
    },
    "state": {
      "ok": "todo en orden",
      "warn": "algo requiere atención",
      "down": "algo está caído"
    },
    "db": {
      "ok": "bien",
      "slow": "lenta",
      "busy": "bajo carga",
      "down": "inaccesible"
    },
    "server": {
      "ok": "bien",
      "busy": "con dificultades",
      "down": "un nodo está caído"
    },
    "site": {
      "ok": "en línea",
      "slow": "lento",
      "down": "caído"
    },
    "part": {
      "database": "Base de datos (Supabase)",
      "api": "Servidor (API)",
      "site": "Sitio (descall.com)",
      "storage": "Almacenamiento de archivos"
    }
  },
  "withMore": "{text} (+{count} más)",
  "severity": {
    "info": "Info",
    "warning": "Advertencia",
    "critical": "Crítico"
  },
  "ui": {
    "bell": "Notificaciones de admin",
    "bellUnread": "Notificaciones de admin, {count} sin leer",
    "inbox": "Bandeja de entrada",
    "settings": "Ajustes",
    "close": "Cerrar",
    "empty": "Aún no hay notificaciones de admin.",
    "loadFailed": "No se pudieron cargar las notificaciones.",
    "retry": "Reintentar",
    "markAll": "Marcar todo como leído",
    "open": "Abrir sección",
    "memoryOnly": "La lista guardada aún no está lista: esta lista se vacía al reiniciar el servidor.",
    "prefsTitle": "Notificaciones",
    "prefsHint": "Elige qué eventos de admin llegan a tu teléfono y al panel. Los eventos críticos llegan también en horas de silencio.",
    "notReady": "Aún no se pueden guardar los ajustes de notificaciones: falta una actualización de la base de datos. Por ahora se aplican los valores predeterminados.",
    "masterPush": "Notificaciones en el teléfono y el navegador",
    "masterInApp": "Notificaciones en el panel",
    "colPush": "Teléfono",
    "colInApp": "Panel",
    "quietTitle": "Horas de silencio",
    "quietHint": "Sin notificaciones en el teléfono durante estas horas, salvo eventos críticos.",
    "quietOn": "Usar horas de silencio",
    "quietStart": "Desde",
    "quietEnd": "Hasta",
    "save": "Guardar",
    "saving": "Guardando",
    "saved": "Guardado",
    "saveFailed": "No se pudo guardar",
    "test": "Enviar notificación de prueba",
    "testSent": "Notificación de prueba enviada",
    "testFailed": "No se pudo enviar la notificación de prueba",
    "kindsTitle": "Eventos",
    "newToast": "Nueva notificación de admin"
  }
};
