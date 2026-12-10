/** Auth polish ("authx.*"): email change, 2FA off without a password, delete confirm, code resend, ban appeal note. Same keys in every authx.<locale>.js. */
export const AUTHX_PT_BR = {
  "email": {
    "change": "Alterar e-mail",
    "newPlaceholder": "Novo endereço de e-mail",
    "reauthLabel": "Código enviado para {email}",
    "changeAddress": "Alterar endereço"
  },
  "tfa": {
    "disableCodeLead": "Digite o código que enviamos para {email} para desativar o login em duas etapas.",
    "sendCode": "Enviar código"
  },
  "del": {
    "usernameLabel": "Digite @{username} para confirmar",
    "passwordLabel": "Digite sua senha para confirmar"
  },
  "login": {
    "resendIn": "Reenviar em {seconds} s",
    "codeResent": "Um novo código está a caminho.",
    "unreachable": "Não foi possível conectar ao Descall. Verifique sua conexão com a internet e tente novamente."
  },
  "ban": {
    "appealFineNoEmail": "Um administrador analisa os recursos em até 3 dias úteis. O resultado aparece nesta tela quando você entrar."
  },
  "pwchange": {
    "title": "Defina sua nova senha",
    "lead": "A equipe do Descall deu a você uma senha temporária. Escolha sua própria senha para continuar.",
    "newLabel": "Nova senha",
    "repeatLabel": "Nova senha (de novo)",
    "hint": "Pelo menos {min} caracteres. Escolha uma que você não usa em outro lugar.",
    "tooShort": "A senha precisa ter pelo menos {min} caracteres.",
    "mismatch": "As duas senhas não são iguais.",
    "submit": "Salvar senha e entrar",
    "working": "Aguarde…",
    "cancel": "Cancelar",
    "show": "Mostrar senha",
    "hide": "Ocultar senha",
    "failed": "Não foi possível trocar a senha. Tente de novo.",
    "codeTitle": "Código de verificação",
    "codeLead": "Sua senha foi trocada. Digite seu código de verificação para terminar de entrar.",
    "codePh": "Código de verificação",
    "verify": "Verificar"
  },
  "gapp": {
    "title": "Continuar com o Google",
    "opening": "Abrindo o Google…",
    "continue": "Ir para o Google",
    "working": "Entrando…",
    "returning": "Voltando para o app…",
    "failed": "O login com o Google não foi concluído. Tente de novo.",
    "backToApp": "Voltar para o app",
    "notInApp": "Esta página é para o login com o Google no app Descall para iPhone. Toque em \"Continuar com o Google\" no app.",
    "unavailable": "O login com o Google não está disponível agora. Você pode entrar de outro jeito."
  }
};
