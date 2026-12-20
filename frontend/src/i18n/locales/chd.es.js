/** Aramayı devret (call-handoff draft A "Cihaz değiştir", "chd.*"). Same keys in every chd.<locale>.js. */
export const CHD_ES = {
  "dock": "Cambiar de dispositivo",
  "pop": {
    "title": "Pasar la llamada a otro dispositivo",
    "sub": "{name} no oye ningún corte, el tiempo sigue contando.",
    "note": "Cuando el {target} se conecte, este {here} saldrá de la llamada. Tu pantalla compartida se detiene y la cámara empieza apagada {targetLoc}.",
    "empty": "No tienes otro dispositivo abierto. Abre Descall en tu teléfono o en otro ordenador.",
    "loading": "Buscando tus dispositivos…",
    "close": "Cerrar"
  },
  "move": "Pasar",
  "name": {
    "iphone": "iPhone de {owner}",
    "ipad": "iPad",
    "android": "Teléfono Android",
    "desktop": "Descall Escritorio",
    "web": "{browser} · {os}",
    "webAny": "Navegador · {os}",
    "webBare": "Navegador"
  },
  "sub": {
    "open": "App abierta · {ago}",
    "web": "descall.com · {ago}",
    "sleep": "En reposo · se activa con una notificación",
    "now": "ahora"
  },
  "dev": {
    "iphone": {
      "nom": "iPhone",
      "dat": "a tu iPhone",
      "loc": "en tu iPhone",
      "poss": "en tu iPhone",
      "abl": "de tu iPhone"
    },
    "ipad": {
      "nom": "iPad",
      "dat": "a tu iPad",
      "loc": "en tu iPad",
      "poss": "en tu iPad",
      "abl": "de tu iPad"
    },
    "android": {
      "nom": "teléfono",
      "dat": "a tu teléfono",
      "loc": "en tu teléfono",
      "poss": "en tu teléfono",
      "abl": "de tu teléfono"
    },
    "computer": {
      "nom": "ordenador",
      "dat": "a tu ordenador",
      "loc": "en tu ordenador",
      "poss": "en tu ordenador",
      "abl": "de tu ordenador"
    }
  },
  "kind": {
    "phone": {
      "nom": "teléfono",
      "gen": "del teléfono",
      "abl": "desde el teléfono",
      "loc": "en el teléfono"
    },
    "tablet": {
      "nom": "tablet",
      "gen": "de la tablet",
      "abl": "desde la tablet",
      "loc": "en la tablet"
    },
    "computer": {
      "nom": "ordenador",
      "gen": "del ordenador",
      "abl": "desde el ordenador",
      "loc": "en el ordenador"
    }
  },
  "ask": {
    "label": "Tomar la llamada en este dispositivo",
    "title": "Continuar esta llamada aquí",
    "from": "Pasando {fromAbl}",
    "inCall": "En llamada · {time}",
    "accept": "Continuar aquí",
    "decline": "Ahora no",
    "linking": "Conectando…"
  },
  "waiting": {
    "title": "Esperando respuesta {devLoc}",
    "body": "Toca «Continuar aquí» {devPoss}. Si no hay respuesta en 30 s, la llamada se queda aquí.",
    "cancel": "Cancelar"
  },
  "moving": {
    "title": "Pasando {devDat}",
    "body": "Conectando el audio {targetGen}. Después el micrófono {hereGen} se apaga y su sonido se desvanece en 0,4 s.",
    "bodyLinked": "El audio {targetGen} está conectado. El micrófono {hereGen} está apagado, su sonido se desvanece en 0,4 s.",
    "tagLinking": "{target} conectando",
    "tagLinked": "{target} conectado",
    "tagLeaving": "{here} saliendo"
  },
  "received": "Recibida {fromAbl}",
  "connected": "Conectado",
  "away": {
    "title": "Tu llamada con {name} sigue {devPoss}",
    "sub": "{time} · este {here} no escucha, su micrófono está apagado",
    "pull": "Traerla aquí",
    "end": "Terminar",
    "pulling": "Trayéndola…"
  },
  "panel": {
    "away": "En llamada {devLoc}",
    "awaySub": "{name} · {time}",
    "pull": "Traer aquí",
    "moving": "Pasando",
    "movingSub": "Llamada con {name} · {devDat}"
  },
  "row": "En llamada {devLoc} · {time}",
  "peerMark": "Ahora desde un {from}",
  "toast": {
    "declined": "Se canceló el cambio. La llamada sigue en este dispositivo.",
    "timeout": "No hubo respuesta {devAbl}. La llamada sigue en este dispositivo.",
    "failed": "No se pudo pasar la llamada. Sigue en este dispositivo.",
    "takeFailed": "No se pudo tomar la llamada. Sigue en tu otro dispositivo.",
    "busy": "Primero termina la llamada en este dispositivo.",
    "gone": "Ese dispositivo ya no está abierto."
  },
  "sheet": {
    "title": "Pasar llamada",
    "sub": "{name} no oye ningún corte.",
    "output": "Salida de audio"
  },
  "menu": "Pasar llamada"
};
