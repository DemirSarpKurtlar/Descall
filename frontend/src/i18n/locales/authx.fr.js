/** Auth polish ("authx.*"): email change, 2FA off without a password, delete confirm, code resend, ban appeal note. Same keys in every authx.<locale>.js. */
export const AUTHX_FR = {
  "email": {
    "change": "Changer d'e-mail",
    "newPlaceholder": "Nouvelle adresse e-mail",
    "reauthLabel": "Code envoyé à {email}",
    "changeAddress": "Changer d'adresse"
  },
  "tfa": {
    "disableCodeLead": "Saisis le code envoyé à {email} pour désactiver la connexion en deux étapes.",
    "sendCode": "Envoyer le code"
  },
  "del": {
    "usernameLabel": "Tape @{username} pour confirmer",
    "passwordLabel": "Saisis ton mot de passe pour confirmer"
  },
  "login": {
    "resendIn": "Renvoyer dans {seconds} s",
    "codeResent": "Un nouveau code arrive.",
    "unreachable": "Impossible de joindre Descall. Vérifie ta connexion internet et réessaie."
  },
  "ban": {
    "appealFineNoEmail": "Un administrateur examine les appels sous 3 jours ouvrés. Le résultat s'affiche sur cet écran à ta connexion."
  },
  "pwchange": {
    "title": "Choisis ton nouveau mot de passe",
    "lead": "L'équipe Descall t'a donné un mot de passe temporaire. Choisis ton propre mot de passe pour continuer.",
    "newLabel": "Nouveau mot de passe",
    "repeatLabel": "Nouveau mot de passe (encore)",
    "hint": "Au moins {min} caractères. Choisis-en un que tu n'utilises nulle part ailleurs.",
    "tooShort": "Le mot de passe doit contenir au moins {min} caractères.",
    "mismatch": "Les deux mots de passe ne correspondent pas.",
    "submit": "Enregistrer et se connecter",
    "working": "Patiente…",
    "cancel": "Annuler",
    "show": "Afficher le mot de passe",
    "hide": "Masquer le mot de passe",
    "failed": "Impossible de changer le mot de passe. Réessaie.",
    "codeTitle": "Code de vérification",
    "codeLead": "Ton mot de passe a été changé. Saisis ton code de vérification pour terminer la connexion.",
    "codePh": "Code de vérification",
    "verify": "Vérifier"
  },
  "gapp": {
    "title": "Continuer avec Google",
    "opening": "Ouverture de Google…",
    "continue": "Aller sur Google",
    "working": "Connexion en cours…",
    "returning": "Retour à l'application…",
    "failed": "La connexion avec Google n'a pas abouti. Réessaie.",
    "backToApp": "Revenir à l'application",
    "notInApp": "Cette page sert à la connexion Google dans l'application Descall pour iPhone. Touche \"Continuer avec Google\" dans l'application.",
    "unavailable": "La connexion avec Google n'est pas disponible pour le moment. Tu peux te connecter autrement."
  }
};
