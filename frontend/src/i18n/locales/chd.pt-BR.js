/** Aramayı devret (call-handoff draft A "Cihaz değiştir", "chd.*"). Same keys in every chd.<locale>.js. */
export const CHD_PT_BR = {
  "dock": "Trocar de dispositivo",
  "pop": {
    "title": "Passar a chamada para outro dispositivo",
    "sub": "{name} não ouve nenhum corte, o tempo continua contando.",
    "note": "Quando o {target} conectar, este {here} sai da chamada. Seu compartilhamento de tela para e a câmera começa desligada {targetLoc}.",
    "empty": "Nenhum outro dispositivo seu está aberto. Abra o Descall no celular ou em outro computador.",
    "loading": "Procurando seus dispositivos…",
    "close": "Fechar"
  },
  "move": "Passar",
  "name": {
    "iphone": "iPhone de {owner}",
    "ipad": "iPad",
    "android": "Celular Android",
    "desktop": "App Descall para computador",
    "web": "{browser} · {os}",
    "webAny": "Navegador · {os}",
    "webBare": "Navegador"
  },
  "sub": {
    "open": "App aberto · {ago}",
    "web": "descall.com · {ago}",
    "sleep": "Em repouso · acordado por notificação",
    "now": "agora"
  },
  "dev": {
    "iphone": {
      "nom": "iPhone",
      "dat": "para o seu iPhone",
      "loc": "no seu iPhone",
      "poss": "no seu iPhone",
      "abl": "do seu iPhone"
    },
    "ipad": {
      "nom": "iPad",
      "dat": "para o seu iPad",
      "loc": "no seu iPad",
      "poss": "no seu iPad",
      "abl": "do seu iPad"
    },
    "android": {
      "nom": "celular",
      "dat": "para o seu celular",
      "loc": "no seu celular",
      "poss": "no seu celular",
      "abl": "do seu celular"
    },
    "computer": {
      "nom": "computador",
      "dat": "para o seu computador",
      "loc": "no seu computador",
      "poss": "no seu computador",
      "abl": "do seu computador"
    }
  },
  "kind": {
    "phone": {
      "nom": "celular",
      "gen": "do celular",
      "abl": "do celular",
      "loc": "no celular"
    },
    "tablet": {
      "nom": "tablet",
      "gen": "do tablet",
      "abl": "do tablet",
      "loc": "no tablet"
    },
    "computer": {
      "nom": "computador",
      "gen": "do computador",
      "abl": "do computador",
      "loc": "no computador"
    }
  },
  "ask": {
    "label": "Atender a chamada neste dispositivo",
    "title": "Continuar esta chamada aqui",
    "from": "Passando {fromAbl}",
    "inCall": "Em chamada · {time}",
    "accept": "Continuar aqui",
    "decline": "Agora não",
    "linking": "Conectando…"
  },
  "waiting": {
    "title": "Aguardando resposta {devLoc}",
    "body": "Toque em “Continuar aqui” {devPoss}. Sem resposta em 30 s, a chamada fica aqui.",
    "cancel": "Cancelar"
  },
  "moving": {
    "title": "Passando {devDat}",
    "body": "Conectando o áudio {targetGen}. Depois o microfone {hereGen} desliga e o som some em 0,4 s.",
    "bodyLinked": "O áudio {targetGen} está conectado. O microfone {hereGen} está desligado, o som some em 0,4 s.",
    "tagLinking": "{target} conectando",
    "tagLinked": "{target} conectado",
    "tagLeaving": "{here} saindo"
  },
  "received": "Recebida {fromAbl}",
  "connected": "Conectado",
  "away": {
    "title": "Sua chamada com {name} continua {devPoss}",
    "sub": "{time} · este {here} não está ouvindo, o microfone está desligado",
    "pull": "Trazer de volta",
    "end": "Encerrar",
    "pulling": "Trazendo de volta…"
  },
  "panel": {
    "away": "Em chamada {devLoc}",
    "awaySub": "{name} · {time}",
    "pull": "Trazer",
    "moving": "Passando",
    "movingSub": "Chamada com {name} · {devDat}"
  },
  "row": "Em chamada {devLoc} · {time}",
  "peerMark": "Agora em um {from}",
  "toast": {
    "declined": "A troca foi cancelada. A chamada continua neste dispositivo.",
    "timeout": "Sem resposta {devAbl}. A chamada continua neste dispositivo.",
    "failed": "Não foi possível passar a chamada. Ela continua neste dispositivo.",
    "takeFailed": "Não foi possível atender a chamada. Ela continua no seu outro dispositivo.",
    "busy": "Encerre primeiro a chamada neste dispositivo.",
    "gone": "Esse dispositivo não está mais aberto."
  },
  "sheet": {
    "title": "Passar chamada",
    "sub": "{name} não ouve nenhum corte.",
    "output": "Saída de áudio"
  },
  "menu": "Passar chamada"
};
