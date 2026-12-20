/** Aramayı devret (call-handoff draft A "Cihaz değiştir", "chd.*"). Same keys in every chd.<locale>.js. */
export const CHD_FR = {
  "dock": "Changer d'appareil",
  "pop": {
    "title": "Transférer l'appel sur un autre appareil",
    "sub": "{name} n'entend aucune coupure, la durée continue.",
    "note": "Quand le {target} se connecte, cet {here} quitte l'appel. Ton partage d'écran s'arrête, la caméra démarre éteinte {targetLoc}.",
    "empty": "Aucun autre de tes appareils n'est ouvert. Ouvre Descall sur ton téléphone ou un autre ordinateur.",
    "loading": "Recherche de tes appareils…",
    "close": "Fermer"
  },
  "move": "Transférer",
  "name": {
    "iphone": "iPhone de {owner}",
    "ipad": "iPad",
    "android": "Téléphone Android",
    "desktop": "Descall Bureau",
    "web": "{browser} · {os}",
    "webAny": "Navigateur · {os}",
    "webBare": "Navigateur"
  },
  "sub": {
    "open": "Appli ouverte · {ago}",
    "web": "descall.com · {ago}",
    "sleep": "En veille · réveillé par une notification",
    "now": "maintenant"
  },
  "dev": {
    "iphone": {
      "nom": "iPhone",
      "dat": "vers ton iPhone",
      "loc": "sur ton iPhone",
      "poss": "sur ton iPhone",
      "abl": "de ton iPhone"
    },
    "ipad": {
      "nom": "iPad",
      "dat": "vers ton iPad",
      "loc": "sur ton iPad",
      "poss": "sur ton iPad",
      "abl": "de ton iPad"
    },
    "android": {
      "nom": "téléphone",
      "dat": "vers ton téléphone",
      "loc": "sur ton téléphone",
      "poss": "sur ton téléphone",
      "abl": "de ton téléphone"
    },
    "computer": {
      "nom": "ordinateur",
      "dat": "vers ton ordinateur",
      "loc": "sur ton ordinateur",
      "poss": "sur ton ordinateur",
      "abl": "de ton ordinateur"
    }
  },
  "kind": {
    "phone": {
      "nom": "téléphone",
      "gen": "du téléphone",
      "abl": "depuis le téléphone",
      "loc": "sur le téléphone"
    },
    "tablet": {
      "nom": "tablette",
      "gen": "de la tablette",
      "abl": "depuis la tablette",
      "loc": "sur la tablette"
    },
    "computer": {
      "nom": "ordinateur",
      "gen": "de l'ordinateur",
      "abl": "depuis l'ordinateur",
      "loc": "sur l'ordinateur"
    }
  },
  "ask": {
    "label": "Prendre l'appel sur cet appareil",
    "title": "Continuer cet appel ici",
    "from": "Transfert {fromAbl}",
    "inCall": "En appel · {time}",
    "accept": "Continuer ici",
    "decline": "Plus tard",
    "linking": "Connexion…"
  },
  "waiting": {
    "title": "En attente {devLoc}",
    "body": "Touche « Continuer ici » {devPoss}. Sans réponse sous 30 s, l'appel reste ici.",
    "cancel": "Annuler"
  },
  "moving": {
    "title": "Transfert {devDat}",
    "body": "Connexion du son {targetGen}. Ensuite le micro {hereGen} se coupe et son son s'éteint en 0,4 s.",
    "bodyLinked": "Le son {targetGen} est connecté. Le micro {hereGen} est coupé, son son s'éteint en 0,4 s.",
    "tagLinking": "{target} en connexion",
    "tagLinked": "{target} connecté",
    "tagLeaving": "{here} se retire"
  },
  "received": "Repris {fromAbl}",
  "connected": "Connecté",
  "away": {
    "title": "Ton appel avec {name} continue {devPoss}",
    "sub": "{time} · cet {here} n'écoute pas, son micro est coupé",
    "pull": "Reprendre ici",
    "end": "Terminer",
    "pulling": "Reprise…"
  },
  "panel": {
    "away": "En appel {devLoc}",
    "awaySub": "{name} · {time}",
    "pull": "Prendre ici",
    "moving": "Transfert",
    "movingSub": "Appel avec {name} · {devDat}"
  },
  "row": "En appel {devLoc} · {time}",
  "peerMark": "Maintenant sur un {from}",
  "toast": {
    "declined": "Le transfert a été annulé. L'appel continue sur cet appareil.",
    "timeout": "Pas de réponse {devAbl}. L'appel continue sur cet appareil.",
    "failed": "L'appel n'a pas pu être transféré. Il continue sur cet appareil.",
    "takeFailed": "Impossible de prendre l'appel. Il continue sur ton autre appareil.",
    "busy": "Termine d'abord l'appel sur cet appareil.",
    "gone": "Cet appareil n'est plus ouvert."
  },
  "sheet": {
    "title": "Transférer l'appel",
    "sub": "{name} n'entend aucune coupure.",
    "output": "Sortie audio"
  },
  "menu": "Transférer l'appel"
};
