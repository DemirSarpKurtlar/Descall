/** Aramayı devret (call-handoff draft A "Cihaz değiştir", "chd.*"). Same keys in every chd.<locale>.js. */
export const CHD_EN = {
  "dock": "Switch device",
  "pop": {
    "title": "Move the call to another device",
    "sub": "{name} hears no gap, the timer keeps counting.",
    "note": "When the {target} connects, this {self} leaves the call. Your screen share stops, the camera starts off on the {target}.",
    "empty": "No other device of yours is open. Open Descall on your phone or another computer.",
    "loading": "Looking for your devices…",
    "close": "Close"
  },
  "move": "Move",
  "name": {
    "iphone": "{owner}'s iPhone",
    "ipad": "iPad",
    "android": "Android phone",
    "desktop": "Descall Desktop",
    "web": "{browser} · {os}",
    "webAny": "Browser · {os}",
    "webBare": "Browser"
  },
  "sub": {
    "open": "App open · {ago}",
    "web": "descall.com · {ago}",
    "sleep": "Asleep · woken by a notification",
    "now": "now"
  },
  "dev": {
    "iphone": {
      "nom": "iPhone",
      "dat": "iPhone",
      "loc": "iPhone",
      "poss": "iPhone",
      "abl": "iPhone"
    },
    "ipad": {
      "nom": "iPad",
      "dat": "iPad",
      "loc": "iPad",
      "poss": "iPad",
      "abl": "iPad"
    },
    "android": {
      "nom": "phone",
      "dat": "phone",
      "loc": "phone",
      "poss": "phone",
      "abl": "phone"
    },
    "computer": {
      "nom": "computer",
      "dat": "computer",
      "loc": "computer",
      "poss": "computer",
      "abl": "computer"
    }
  },
  "kind": {
    "phone": {
      "nom": "phone",
      "gen": "phone",
      "abl": "phone",
      "loc": "on the phone"
    },
    "tablet": {
      "nom": "tablet",
      "gen": "tablet",
      "abl": "tablet",
      "loc": "on the tablet"
    },
    "computer": {
      "nom": "computer",
      "gen": "computer",
      "abl": "computer",
      "loc": "on the computer"
    }
  },
  "ask": {
    "label": "Take the call on this device",
    "title": "Continue this call here",
    "from": "Moving from your {from}",
    "inCall": "In call · {time}",
    "accept": "Continue here",
    "decline": "Not now",
    "linking": "Connecting…"
  },
  "waiting": {
    "title": "Waiting for your {dev}",
    "body": "Tap “Continue here” on your {dev}. Without an answer in 30 s the call stays here.",
    "cancel": "Cancel"
  },
  "moving": {
    "title": "Moving to your {dev}",
    "body": "Connecting the {target} audio. Then the {self} microphone turns off and its sound fades out in 0.4 s.",
    "bodyLinked": "The {target} audio is connected. The {self} microphone is off, its sound fades out in 0.4 s.",
    "tagLinking": "{target} connecting",
    "tagLinked": "{target} connected",
    "tagLeaving": "{self} leaving"
  },
  "received": "Taken over from your {from}",
  "connected": "Connected",
  "away": {
    "title": "Your call with {name} continues on your {dev}",
    "sub": "{time} · this {self} is not listening, its microphone is off",
    "pull": "Bring it back here",
    "end": "End",
    "pulling": "Bringing it back…"
  },
  "panel": {
    "away": "In a call on your {dev}",
    "awaySub": "{name} · {time}",
    "pull": "Take here",
    "moving": "Moving",
    "movingSub": "Call with {name} · to your {dev}"
  },
  "row": "In a call on your {dev} · {time}",
  "peerMark": "On a {from} now",
  "toast": {
    "declined": "The move was cancelled. The call continues on this device.",
    "timeout": "No answer from your {dev}. The call continues on this device.",
    "failed": "The call could not be moved. It continues on this device.",
    "takeFailed": "Could not take the call. It continues on your other device.",
    "busy": "End the call on this device first.",
    "gone": "That device is not open any more."
  },
  "sheet": {
    "title": "Move call",
    "sub": "{name} hears no gap.",
    "output": "Audio output"
  },
  "menu": "Move call"
};
