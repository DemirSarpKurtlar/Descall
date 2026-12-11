/** Auth polish ("authx.*"): email change, 2FA off without a password, delete confirm, code resend, ban appeal note. Same keys in every authx.<locale>.js. */
export const AUTHX_EN = {
  "email": {
    "change": "Change email",
    "newPlaceholder": "New email address",
    "reauthLabel": "Code sent to {email}",
    "changeAddress": "Change address"
  },
  "tfa": {
    "disableCodeLead": "Enter the code we sent to {email} to turn off two-factor sign-in.",
    "sendCode": "Send code"
  },
  "del": {
    "usernameLabel": "Type @{username} to confirm",
    "passwordLabel": "Enter your password to confirm"
  },
  "login": {
    "resendIn": "Resend in {seconds}s",
    "codeResent": "A new code is on the way.",
    "unreachable": "Can't reach Descall. Check your internet connection and try again."
  },
  "ban": {
    "appealFineNoEmail": "An admin reviews appeals within 3 business days. The result appears on this screen when you sign in."
  },
  "pwchange": {
    "title": "Set your new password",
    "lead": "The Descall team gave you a temporary password. Choose your own password to continue.",
    "newLabel": "New password",
    "repeatLabel": "New password (again)",
    "hint": "At least {min} characters. Pick one you don't use anywhere else.",
    "tooShort": "The password must be at least {min} characters.",
    "mismatch": "The two passwords don't match.",
    "submit": "Save password and sign in",
    "working": "Please wait…",
    "cancel": "Cancel",
    "show": "Show password",
    "hide": "Hide password",
    "failed": "Could not change the password. Try again.",
    "codeTitle": "Verification code",
    "codeLead": "Your password was changed. Enter your verification code to finish signing in.",
    "codePh": "Verification code",
    "verify": "Verify"
  },
  "gapp": {
    "title": "Continue with Google",
    "opening": "Opening Google…",
    "continue": "Go to Google",
    "working": "Signing you in…",
    "returning": "Returning to the app…",
    "failed": "Google sign-in did not finish. Try again.",
    "backToApp": "Back to the app",
    "notInApp": "This page is for Google sign-in in the Descall iPhone app. Tap \"Continue with Google\" in the app.",
    "unavailable": "Google sign-in isn't available right now. You can sign in another way."
  }
};
