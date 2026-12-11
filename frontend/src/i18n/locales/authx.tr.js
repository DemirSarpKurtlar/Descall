/** Auth polish ("authx.*"): email change, 2FA off without a password, delete confirm, code resend, ban appeal note. Same keys in every authx.<locale>.js. */
export const AUTHX_TR = {
  "email": {
    "change": "E-postayı değiştir",
    "newPlaceholder": "Yeni e-posta adresi",
    "reauthLabel": "{email} adresine gönderilen kod",
    "changeAddress": "Adresi değiştir"
  },
  "tfa": {
    "disableCodeLead": "İki adımlı girişi kapatmak için {email} adresine gönderdiğimiz kodu gir.",
    "sendCode": "Kod gönder"
  },
  "del": {
    "usernameLabel": "Onaylamak için @{username} yaz",
    "passwordLabel": "Onaylamak için şifreni gir"
  },
  "login": {
    "resendIn": "{seconds} sn sonra tekrar gönder",
    "codeResent": "Yeni bir kod yolda.",
    "unreachable": "Descall'a ulaşılamıyor. İnternet bağlantını kontrol edip tekrar dene."
  },
  "ban": {
    "appealFineNoEmail": "İtirazlar 3 iş günü içinde bir yönetici tarafından incelenir. Sonucu giriş yaptığında bu ekranda görürsün."
  },
  "pwchange": {
    "title": "Yeni şifreni belirle",
    "lead": "Descall ekibi sana geçici bir şifre verdi. Devam etmek için kendi şifreni seç.",
    "newLabel": "Yeni şifre",
    "repeatLabel": "Yeni şifre (tekrar)",
    "hint": "En az {min} karakter. Başka yerde kullanmadığın bir şifre seç.",
    "tooShort": "Şifre en az {min} karakter olmalı.",
    "mismatch": "İki şifre aynı değil.",
    "submit": "Şifreyi kaydet ve giriş yap",
    "working": "Bekle…",
    "cancel": "Vazgeç",
    "show": "Şifreyi göster",
    "hide": "Şifreyi gizle",
    "failed": "Şifre değiştirilemedi. Tekrar dene.",
    "codeTitle": "Doğrulama kodu",
    "codeLead": "Şifren değişti. Girişi bitirmek için doğrulama kodunu gir.",
    "codePh": "Doğrulama kodu",
    "verify": "Doğrula"
  },
  "gapp": {
    "title": "Google ile devam et",
    "opening": "Google açılıyor…",
    "continue": "Google'a git",
    "working": "Giriş yapılıyor…",
    "returning": "Uygulamaya dönülüyor…",
    "failed": "Google ile giriş tamamlanamadı. Tekrar dene.",
    "backToApp": "Uygulamaya dön",
    "notInApp": "Bu sayfa Descall iPhone uygulamasındaki Google ile giriş içindir. Uygulamada \"Google ile devam et\"e dokun.",
    "unavailable": "Google ile giriş şu an kullanılamıyor. Başka bir yolla giriş yapabilirsin."
  }
};
