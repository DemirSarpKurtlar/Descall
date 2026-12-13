/** "İlk gün planı" (first-week draft A, "fw.*"). Same keys in every fw.<locale>.js. */
export const FW_PT_BR = {
  "addFriend": "Adicionar amigo",
  "plan": {
    "title": "Seu plano do primeiro dia",
    "heroPair": "Você e {name} já são amigos. Chamem mais uma pessoa para a equipe e entrem juntos na voz hoje à noite.",
    "heroNoPair": "Adicione um amigo, chame mais uma pessoa para a equipe e entrem juntos na voz hoje à noite.",
    "heroDone": "Plano completo. Sua equipe está pronta para hoje à noite.",
    "heroTeam": "Sua equipe está pronta. Escolham um horário e entrem juntos na voz hoje à noite.",
    "earnedToday": "DesCoin ganhos hoje",
    "earned": "DesCoin ganhos com o plano",
    "progress": "{done, plural, one {# passo feito} other {# passos feitos}}, faltam {left}",
    "allDone": "Todos os passos foram feitos",
    "ringAria": "{done} de {total} passos feitos",
    "listAria": "Passos do plano do primeiro dia",
    "doneAria": "feito"
  },
  "step": {
    "friend": {
      "t": "Adicione seu amigo",
      "s": "Adicione alguém que você conhece ou compartilhe seu link",
      "sDone": "Você e {name} são amigos"
    },
    "first_message": {
      "t": "Envie sua primeira mensagem",
      "s": "Dê um oi para {name}",
      "sNoPair": "Dê um oi para um amigo",
      "sSent": "Você escreveu para {name}, aguardando resposta",
      "sReply": "Você escreveu para {name}, a resposta chegou {ago}",
      "write": "Escrever"
    },
    "team": {
      "t": "Chame uma terceira pessoa para a equipe",
      "s": "Quem entrar pelo seu link vira amigo seu e de {name}",
      "sShort": "Também vira amigo de {name}",
      "sNoPair": "Quem entrar pelo seu link vira seu amigo",
      "sDone": "Sua equipe tem três pessoas"
    },
    "voice": {
      "t": "Entrem na voz hoje à noite",
      "s": "Escolha um horário, também vamos lembrar {name}",
      "sNoPair": "Escolha um horário para hoje à noite",
      "planned": "{time} · {name} vai ser lembrado",
      "plannedTomorrow": "Amanhã {time} · {name} vai ser lembrado",
      "sDone": "Vocês estiveram juntos na voz"
    },
    "reach": {
      "t": "Baixe o app para Windows",
      "s": "Notificações em segundo plano, entre na voz com um clique",
      "download": "Baixar",
      "sDone": "O app para desktop está instalado"
    }
  },
  "link": {
    "cap": "Seu link",
    "copy": "Copiar",
    "copied": "Copiado",
    "aria": "Seu link de equipe",
    "none": "Seu link está sendo preparado"
  },
  "share": {
    "cap": "Compartilhar",
    "wa": "WhatsApp",
    "ig": "Instagram",
    "qr": "Código QR",
    "qrShort": "QR",
    "other": "Mais",
    "text": "Entre na minha equipe no Descall, hoje à noite a gente entra na voz:",
    "igHint": "Link copiado. Cole no Instagram.",
    "qrHint": "Leia com a câmera do celular",
    "close": "Fechar"
  },
  "live": {
    "opens": "{n, plural, one {Seu link foi aberto # vez.} other {Seu link foi aberto # vezes.}}",
    "signingUp": "Alguém está se cadastrando agora.",
    "joined": "{name} entrou pelo seu link.",
    "none": "Ninguém abriu seu link ainda."
  },
  "fof": {
    "title": "Pessoas que {name} conhece",
    "friendOf": "Amigo de {name}",
    "friendOfMutual": "Amigo de {name} · {n, plural, one {# servidor em comum} other {# servidores em comum}}",
    "mutual": "{n, plural, one {# servidor em comum} other {# servidores em comum}}",
    "withServer": "Com {name} em {server}",
    "serverShort": "{server}",
    "add": "Adicionar",
    "requested": "Enviado",
    "addAria": "Adicionar {name} como amigo"
  },
  "team": {
    "title": "Sua equipe",
    "name": "Equipe da noite",
    "ready": "Você e {name} · prontos para um chat de voz em grupo",
    "readyMany": "Você, {names} · prontos para um chat de voz em grupo",
    "solo": "Adicione um amigo para começar sua equipe",
    "createGroup": "Criar grupo",
    "openGroup": "Abrir grupo",
    "groupLink": "Copiar o link de convite do grupo",
    "groupLinkCopied": "Link de convite do grupo copiado",
    "seat": "Vaga livre"
  },
  "pair": {
    "online": "{name} está online",
    "onStart": "Agora na página Início",
    "here": "Agora no Descall",
    "offline": "{name} está offline",
    "offlineSub": "Deixe uma mensagem para hoje à noite",
    "call": "Chamar para a voz",
    "message": "Mensagem"
  },
  "remind": {
    "today": "Hoje {time}",
    "tomorrow": "Amanhã {time}",
    "line": "Voz com {name} · lembrar 15 min antes",
    "aria": "Lembrar 15 minutos antes",
    "cancel": "Cancelar o plano",
    "hourAria": "Voz às {time}"
  },
  "toast": {
    "joined": "{name} entrou na sua equipe",
    "signingUp": "Alguém está se cadastrando com seu link",
    "planFrom": "{name} escolheu {time} para a voz",
    "planCancelled": "{name} cancelou o plano de hoje à noite",
    "reminder": "A voz com {name} começa às {time}",
    "copied": "Link copiado",
    "groupCreated": "Grupo Equipe da noite criado",
    "step": {
      "friend": "Seu primeiro amigo · +{n} DesCoin",
      "first_message": "Sua primeira mensagem · +{n} DesCoin",
      "team": "Sua equipe tem três pessoas · +{n} DesCoin",
      "voice": "Juntos na voz · +{n} DesCoin",
      "reach": "App para desktop · +{n} DesCoin"
    }
  },
  "err": {
    "generic": "Algo deu errado. Tente de novo.",
    "plan": "Não foi possível salvar o plano.",
    "group": "Não foi possível criar o grupo.",
    "copy": "Não foi possível copiar o link.",
    "noPair": "Adicione um amigo primeiro."
  }
};
