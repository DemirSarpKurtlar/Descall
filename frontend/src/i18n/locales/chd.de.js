/** Aramayı devret (call-handoff draft A "Cihaz değiştir", "chd.*"). Same keys in every chd.<locale>.js. */
export const CHD_DE = {
  "dock": "Gerät wechseln",
  "pop": {
    "title": "Anruf auf ein anderes Gerät verschieben",
    "sub": "{name} hört keine Lücke, die Zeit läuft weiter.",
    "note": "Sobald das {target} verbunden ist, verlässt dieser {here} den Anruf. Deine Bildschirmfreigabe endet, die Kamera startet {targetLoc} ausgeschaltet.",
    "empty": "Kein anderes Gerät von dir ist geöffnet. Öffne Descall auf deinem Telefon oder einem anderen Computer.",
    "loading": "Deine Geräte werden gesucht…",
    "close": "Schließen"
  },
  "move": "Verschieben",
  "name": {
    "iphone": "iPhone von {owner}",
    "ipad": "iPad",
    "android": "Android-Telefon",
    "desktop": "Descall Desktop-App",
    "web": "{browser} · {os}",
    "webAny": "Browser · {os}",
    "webBare": "Browser"
  },
  "sub": {
    "open": "App geöffnet · {ago}",
    "web": "descall.com · {ago}",
    "sleep": "Im Ruhezustand · wird per Mitteilung geweckt",
    "now": "jetzt"
  },
  "dev": {
    "iphone": {
      "nom": "iPhone",
      "dat": "auf dein iPhone",
      "loc": "auf deinem iPhone",
      "poss": "auf deinem iPhone",
      "abl": "von deinem iPhone"
    },
    "ipad": {
      "nom": "iPad",
      "dat": "auf dein iPad",
      "loc": "auf deinem iPad",
      "poss": "auf deinem iPad",
      "abl": "von deinem iPad"
    },
    "android": {
      "nom": "Telefon",
      "dat": "auf dein Telefon",
      "loc": "auf deinem Telefon",
      "poss": "auf deinem Telefon",
      "abl": "von deinem Telefon"
    },
    "computer": {
      "nom": "Computer",
      "dat": "auf deinen Computer",
      "loc": "auf deinem Computer",
      "poss": "auf deinem Computer",
      "abl": "von deinem Computer"
    }
  },
  "kind": {
    "phone": {
      "nom": "Telefon",
      "gen": "des Telefons",
      "abl": "vom Telefon",
      "loc": "auf dem Telefon"
    },
    "tablet": {
      "nom": "Tablet",
      "gen": "des Tablets",
      "abl": "vom Tablet",
      "loc": "auf dem Tablet"
    },
    "computer": {
      "nom": "Computer",
      "gen": "des Computers",
      "abl": "vom Computer",
      "loc": "auf dem Computer"
    }
  },
  "ask": {
    "label": "Anruf auf diesem Gerät übernehmen",
    "title": "Diesen Anruf hier fortsetzen",
    "from": "Wird {fromAbl} übergeben",
    "inCall": "Im Anruf · {time}",
    "accept": "Hier fortsetzen",
    "decline": "Nicht jetzt",
    "linking": "Verbinden…"
  },
  "waiting": {
    "title": "Warte auf Bestätigung {devLoc}",
    "body": "Tippe {devPoss} auf „Hier fortsetzen“. Ohne Antwort in 30 s bleibt der Anruf hier.",
    "cancel": "Abbrechen"
  },
  "moving": {
    "title": "Wechsel {devDat}",
    "body": "Der Ton {targetGen} wird verbunden. Danach geht das Mikrofon {hereGen} aus und sein Ton wird in 0,4 s ausgeblendet.",
    "bodyLinked": "Der Ton {targetGen} ist verbunden. Das Mikrofon {hereGen} ist aus, sein Ton wird in 0,4 s ausgeblendet.",
    "tagLinking": "{target} verbindet",
    "tagLinked": "{target} verbunden",
    "tagLeaving": "{here} trennt"
  },
  "received": "{fromAbl} übernommen",
  "connected": "Verbunden",
  "away": {
    "title": "Dein Anruf mit {name} läuft {devPoss} weiter",
    "sub": "{time} · dieser {here} hört nicht mit, sein Mikrofon ist aus",
    "pull": "Hierher zurückholen",
    "end": "Beenden",
    "pulling": "Wird zurückgeholt…"
  },
  "panel": {
    "away": "Im Anruf {devLoc}",
    "awaySub": "{name} · {time}",
    "pull": "Hierher holen",
    "moving": "Wird verschoben",
    "movingSub": "Anruf mit {name} · {devDat}"
  },
  "row": "Im Anruf {devLoc} · {time}",
  "peerMark": "Jetzt am {from}",
  "toast": {
    "declined": "Das Verschieben wurde abgebrochen. Der Anruf läuft auf diesem Gerät weiter.",
    "timeout": "Keine Antwort {devAbl}. Der Anruf läuft auf diesem Gerät weiter.",
    "failed": "Der Anruf konnte nicht verschoben werden. Er läuft auf diesem Gerät weiter.",
    "takeFailed": "Der Anruf konnte nicht übernommen werden. Er läuft auf deinem anderen Gerät weiter.",
    "busy": "Beende zuerst den Anruf auf diesem Gerät.",
    "gone": "Dieses Gerät ist nicht mehr geöffnet."
  },
  "sheet": {
    "title": "Anruf verschieben",
    "sub": "{name} hört keine Lücke.",
    "output": "Audioausgabe"
  },
  "menu": "Anruf verschieben"
};
