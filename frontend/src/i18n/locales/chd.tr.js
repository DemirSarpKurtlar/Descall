/** Aramayı devret (call-handoff draft A "Cihaz değiştir", "chd.*"). Same keys in every chd.<locale>.js. */
export const CHD_TR = {
  "dock": "Cihaz değiştir",
  "pop": {
    "title": "Aramayı başka cihaza taşı",
    "sub": "{name} kesinti duymaz, süre kaldığı yerden devam eder.",
    "note": "{target} bağlanınca bu {self} aramadan çıkar. Ekran paylaşımın durur, kamera {targetLoc} kapalı başlar.",
    "empty": "Açık başka cihazın yok. Descall'u telefonunda ya da başka bir bilgisayarda aç.",
    "loading": "Cihazların aranıyor…",
    "close": "Kapat"
  },
  "move": "Taşı",
  "name": {
    "iphone": "{ownerGen} iPhone'u",
    "ipad": "iPad",
    "android": "Android telefon",
    "desktop": "Descall Masaüstü",
    "web": "{browser} · {os}",
    "webAny": "Tarayıcı · {os}",
    "webBare": "Tarayıcı"
  },
  "sub": {
    "open": "Uygulama açık · {ago}",
    "web": "descall.com · {ago}",
    "sleep": "Uykuda · bildirimle uyandırılır",
    "now": "şimdi"
  },
  "dev": {
    "iphone": {
      "nom": "iPhone",
      "dat": "iPhone'a",
      "loc": "iPhone'da",
      "poss": "iPhone'unda",
      "abl": "iPhone'dan"
    },
    "ipad": {
      "nom": "iPad",
      "dat": "iPad'e",
      "loc": "iPad'de",
      "poss": "iPad'inde",
      "abl": "iPad'den"
    },
    "android": {
      "nom": "telefon",
      "dat": "telefona",
      "loc": "telefonda",
      "poss": "telefonunda",
      "abl": "telefondan"
    },
    "computer": {
      "nom": "bilgisayar",
      "dat": "bilgisayara",
      "loc": "bilgisayarda",
      "poss": "bilgisayarında",
      "abl": "bilgisayardan"
    }
  },
  "kind": {
    "phone": {
      "nom": "telefon",
      "gen": "telefonun",
      "abl": "telefondan",
      "loc": "telefonda"
    },
    "tablet": {
      "nom": "tablet",
      "gen": "tabletin",
      "abl": "tabletten",
      "loc": "tablette"
    },
    "computer": {
      "nom": "bilgisayar",
      "gen": "bilgisayarın",
      "abl": "bilgisayardan",
      "loc": "bilgisayarda"
    }
  },
  "ask": {
    "label": "Aramayı bu cihaza al",
    "title": "Bu aramayı burada sürdür",
    "from": "{fromAbl} aktarılıyor",
    "inCall": "Aramada · {time}",
    "accept": "Burada sürdür",
    "decline": "Vazgeç",
    "linking": "Bağlanıyor…"
  },
  "waiting": {
    "title": "{devLoc} onay bekleniyor",
    "body": "{devPoss} “Burada sürdür”e dokun. 30 sn içinde yanıt gelmezse arama burada kalır.",
    "cancel": "Vazgeç"
  },
  "moving": {
    "title": "{devDat} geçiliyor",
    "body": "{targetGen} sesi bağlanıyor. Bağlanınca {selfGen} mikrofonu kapanır, sesi 0,4 sn içinde kısılıp kapanır.",
    "bodyLinked": "{targetGen} sesi bağlandı. {selfGen} mikrofonu kapandı, sesi 0,4 sn içinde kısılıp kapanacak.",
    "tagLinking": "{target} bağlanıyor",
    "tagLinked": "{target} bağlı",
    "tagLeaving": "{self} ayrılıyor"
  },
  "received": "{fromAbl} alındı",
  "connected": "Bağlı",
  "away": {
    "title": "{name} ile araman {devPoss} sürüyor",
    "sub": "{time} · bu {self} dinlemiyor, mikrofonu kapalı",
    "pull": "Buraya geri al",
    "end": "Bitir",
    "pulling": "Geri alınıyor…"
  },
  "panel": {
    "away": "{devLoc} aramada",
    "awaySub": "{name} · {time}",
    "pull": "Buraya al",
    "moving": "Aktarılıyor",
    "movingSub": "{name} ile arama · {devDat}"
  },
  "row": "{devLoc} aramada · {time}",
  "peerMark": "{fromAbl} bağlı",
  "toast": {
    "declined": "Taşıma iptal edildi. Arama bu cihazda devam ediyor.",
    "timeout": "{devAbl} yanıt gelmedi. Arama bu cihazda devam ediyor.",
    "failed": "Arama taşınamadı. Bu cihazda devam ediyor.",
    "takeFailed": "Aramaya geçilemedi. Arama diğer cihazında sürüyor.",
    "busy": "Önce bu cihazdaki aramayı bitir.",
    "gone": "Bu cihaz artık açık değil."
  },
  "sheet": {
    "title": "Aramayı taşı",
    "sub": "{name} kesinti duymaz.",
    "output": "Ses çıkışı"
  },
  "menu": "Aramayı taşı"
};
