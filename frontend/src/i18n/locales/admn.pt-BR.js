/** Yönetici bildirimleri ("admn.*"): admin panel bell, inbox and Bildirimler card. Same keys in every admn.<locale>.js; kind / label / withMore mirror backend/i18n/adminNotify.js. */
export const ADMN_PT_BR = {
  "kind": {
    "reportNew": {
      "name": "Novas denúncias",
      "title": "Nova denúncia",
      "body": "Motivo: {reason}."
    },
    "reportUrgent": {
      "name": "Denúncias urgentes",
      "title": "Denúncia urgente",
      "body": "Motivo: {reason}. Analise agora."
    },
    "reportHot": {
      "name": "Contas com muitas denúncias",
      "title": "Conta com muitas denúncias",
      "body": "Uma conta tem {count, plural, one {# denúncia aberta} other {# denúncias abertas}}."
    },
    "queueOverdue": {
      "name": "Fila de denúncias atrasada",
      "title": "Denúncias esperando demais",
      "body": "{count, plural, one {# denúncia passou} other {# denúncias passaram}} do prazo de resposta."
    },
    "appealNew": {
      "name": "Recursos de banimento",
      "title": "Novo recurso de banimento",
      "body": "Um usuário banido enviou um recurso."
    },
    "flaggedContent": {
      "name": "Mensagens sinalizadas",
      "title": "Mensagem sinalizada",
      "body": "O filtro de conteúdo sinalizou uma mensagem."
    },
    "mediaBlockedCsam": {
      "name": "Material de abuso infantil bloqueado",
      "title": "Urgente: envio bloqueado",
      "body": "A verificação automática bloqueou e colocou em quarentena um envio sexual que pode envolver menores. A conta aguarda revisão urgente."
    },
    "mediaFlagged": {
      "name": "Mídias sinalizadas",
      "title": "Mídia sinalizada",
      "body": "A verificação automática sinalizou uma imagem ou vídeo. Ela aguarda na fila de Mídia da mesa de moderação."
    },
    "feedbackNew": {
      "name": "Novos feedbacks",
      "title": "Novo feedback",
      "body": "Um usuário enviou um novo feedback."
    },
    "feedbackReply": {
      "name": "Respostas de feedback",
      "title": "Resposta em feedback",
      "body": "Um usuário respondeu em uma conversa de feedback."
    },
    "errorSpike": {
      "name": "Aumentos de erros",
      "title": "Aumento de erros",
      "body": "{count, plural, one {# erro de cliente} other {# erros de cliente}} nos últimos {minutes} minutos."
    },
    "errorIssueSpike": {
      "name": "Erros repetidos",
      "title": "Um erro está se repetindo",
      "body": "O mesmo erro ocorreu {count, plural, one {# vez} other {# vezes}} em 10 minutos."
    },
    "errorRegression": {
      "name": "Regressões",
      "title": "Erro resolvido voltou",
      "body": "Um problema marcado como resolvido apareceu de novo ({platform})."
    },
    "dbBreakerOpen": {
      "name": "Disjuntor do banco de dados",
      "title": "Banco de dados sob carga",
      "body": "O disjuntor do banco de dados abriu. As solicitações estão sendo retidas."
    },
    "dbBreakerRecovered": {
      "name": "Recuperação do banco de dados",
      "title": "Banco de dados recuperado",
      "body": "O disjuntor do banco de dados fechou novamente."
    },
    "jobFailed": {
      "name": "Tarefas com falha",
      "title": "Tarefa em segundo plano falhou",
      "body": "A tarefa {job} falhou."
    },
    "voiceQualityDrop": {
      "name": "Qualidade de voz",
      "title": "Qualidade de voz caiu",
      "body": "A qualidade das conexões de voz está abaixo do normal."
    },
    "maintenanceStarted": {
      "name": "Início da manutenção",
      "title": "Manutenção iniciada",
      "body": "Uma janela de manutenção está ativa."
    },
    "maintenanceEnded": {
      "name": "Fim da manutenção",
      "title": "Manutenção encerrada",
      "body": "A janela de manutenção terminou."
    },
    "nodesAlert": {
      "name": "Rede de servidores",
      "title": "Alerta da rede de servidores",
      "body": "{node}."
    },
    "perfRegression": {
      "name": "Desempenho",
      "title": "Regressão de desempenho",
      "body": "{metric} em {platform} piorou {pct}%."
    },
    "rateLimitStorm": {
      "name": "Tempestade de limite de taxa",
      "title": "Tempestade de limite de taxa",
      "body": "{count, plural, one {# solicitação foi limitada} other {# solicitações foram limitadas}} em 10 minutos."
    },
    "stepUpFailures": {
      "name": "Verificação de admin com falha",
      "title": "Códigos de admin errados",
      "body": "{count, plural, one {# código de verificação errado} other {# códigos de verificação errados}} de um admin em 15 minutos."
    },
    "tokenAlert": {
      "name": "Token de admin",
      "title": "Alerta de token de admin",
      "body": "Token de admin: {token}."
    },
    "accessBanSpike": {
      "name": "Bloqueios de acesso",
      "title": "Aumento de bloqueios de acesso",
      "body": "As proibições de acesso bloquearam {count, plural, one {# tentativa} other {# tentativas}} em 10 minutos."
    },
    "antibotAlert": {
      "name": "Atividade suspeita",
      "title": "Atividade suspeita de DesCoin",
      "body": "{count, plural, one {# caso novo} other {# casos novos}} para analisar."
    },
    "signupSuspicious": {
      "name": "Cadastros suspeitos",
      "title": "Cadastro suspeito",
      "body": "Uma conta nova mostra sinais de alerta."
    },
    "signupSurge": {
      "name": "Aumentos de cadastros",
      "title": "Aumento de cadastros",
      "body": "{count, plural, one {# conta nova} other {# contas novas}} na última hora."
    },
    "economyBigGrant": {
      "name": "Grandes concessões",
      "title": "Grande concessão de DesCoin",
      "body": "Um admin concedeu {amount} DesCoin."
    },
    "shop2SetLive": {
      "name": "Conjuntos da loja",
      "title": "Conjunto da loja publicado",
      "body": "Um conjunto agendado da loja foi publicado."
    },
    "premiumPaymentFailed": {
      "name": "Pagamentos com falha",
      "title": "Pagamento falhou",
      "body": "Um pagamento do Descall+ falhou."
    },
    "premiumRefund": {
      "name": "Reembolsos",
      "title": "Reembolso",
      "body": "Um pagamento do Descall+ foi reembolsado."
    },
    "premiumWebhookFailed": {
      "name": "Eventos de pagamento",
      "title": "Falha em evento de pagamento",
      "body": "Um evento do provedor de pagamento não pôde ser processado."
    },
    "auditAnomaly": {
      "name": "Atividade de admin incomum",
      "title": "Atividade de admin incomum",
      "body": "{rule} ({count, plural, one {# ação} other {# ações}})."
    },
    "auditChainBroken": {
      "name": "Integridade do registro de ações",
      "title": "Integridade do registro de ações",
      "body": "A verificação da cadeia do registro de ações falhou."
    },
    "kvkkRequest": {
      "name": "Solicitações de dados",
      "title": "Nova solicitação de dados",
      "body": "Um usuário fez uma solicitação de dados pessoais (KVKK)."
    },
    "staffChanged": {
      "name": "Meu acesso",
      "title": "Seu acesso de admin mudou",
      "body": "Suas seções do painel foram atualizadas."
    },
    "staffAdded": {
      "name": "Função de admin",
      "title": "Agora você é admin",
      "body": "Você tem acesso ao painel de administração."
    },
    "healthDigest": {
      "name": "Relatório de status (a cada 3 horas)",
      "title": "Relatório de status: {state}",
      "body": "Banco de dados {db} · Servidor {server} · Site {site} · {errors, plural, one {# erro} other {# erros}} na última hora · {online, plural, one {# conexão} other {# conexões}} agora"
    },
    "platformDown": {
      "name": "Quedas críticas",
      "title": "Crítico: {part} está fora do ar",
      "body": "Sem resposta há {minutes, plural, one {# minuto} other {# minutos}}. Verifique agora."
    },
    "platformRecovered": {
      "name": "Queda resolvida",
      "title": "{part} voltou a funcionar",
      "body": "Recuperado após cerca de {minutes, plural, one {# minuto} other {# minutos}}."
    },
    "test": {
      "name": "Teste",
      "title": "Notificação de teste",
      "body": "As notificações de admin chegam a este dispositivo."
    }
  },
  "label": {
    "reason": {
      "harassment": "Assédio",
      "hate_speech": "Discurso de ódio",
      "threats": "Ameaças",
      "spam": "Spam",
      "scam": "Golpe",
      "impersonation": "Falsificação de identidade",
      "nsfw": "Conteúdo explícito",
      "doxxing": "Exposição de dados pessoais",
      "self_harm": "Automutilação",
      "child_safety": "Segurança infantil",
      "other": "Outro"
    },
    "node": {
      "pcDown": "O nó PC caiu",
      "kvFull": "Key Value está quase cheio",
      "kvDown": "Key Value está inacessível",
      "render90": "A memória do Render está em 90%",
      "test": "Alerta de teste",
      "bootstrap": "O PC obteve as configurações do nó"
    },
    "token": {
      "new_ip": "Novo endereço IP",
      "new_country": "Novo país",
      "burst": "Pico de solicitações"
    },
    "rule": {
      "ban_burst": "Muitos banimentos em pouco tempo",
      "timeout_burst": "Muitos silenciamentos em pouco tempo",
      "denied_repeat": "Acessos negados repetidos",
      "economy_burst": "Muitas ações de economia em pouco tempo",
      "sensitive_reads": "Muitas leituras sensíveis"
    },
    "state": {
      "ok": "tudo certo",
      "warn": "algo precisa de atenção",
      "down": "algo está fora do ar"
    },
    "db": {
      "ok": "saudável",
      "slow": "lento",
      "busy": "sob carga",
      "down": "inacessível"
    },
    "server": {
      "ok": "saudável",
      "busy": "com dificuldades",
      "down": "um nó caiu"
    },
    "site": {
      "ok": "no ar",
      "slow": "lento",
      "down": "fora do ar"
    },
    "part": {
      "database": "Banco de dados (Supabase)",
      "api": "Servidor (API)",
      "site": "Site (descall.com)",
      "storage": "Armazenamento de arquivos"
    }
  },
  "withMore": "{text} (+{count} a mais)",
  "severity": {
    "info": "Info",
    "warning": "Aviso",
    "critical": "Crítico"
  },
  "ui": {
    "bell": "Notificações de admin",
    "bellUnread": "Notificações de admin, {count} não lidas",
    "inbox": "Caixa de entrada",
    "settings": "Configurações",
    "close": "Fechar",
    "empty": "Ainda não há notificações de admin.",
    "loadFailed": "Não foi possível carregar as notificações.",
    "retry": "Tentar de novo",
    "markAll": "Marcar tudo como lido",
    "open": "Abrir seção",
    "memoryOnly": "A lista salva ainda não está pronta: esta lista é apagada quando o servidor reinicia.",
    "prefsTitle": "Notificações",
    "prefsHint": "Escolha quais eventos de admin chegam ao seu telefone e ao painel. Eventos críticos chegam também nas horas de silêncio.",
    "notReady": "As configurações de notificação ainda não podem ser salvas: falta uma atualização do banco de dados. Por enquanto valem os padrões.",
    "masterPush": "Notificações no telefone e no navegador",
    "masterInApp": "Notificações no painel",
    "colPush": "Telefone",
    "colInApp": "Painel",
    "quietTitle": "Horas de silêncio",
    "quietHint": "Sem notificações no telefone nessas horas, exceto eventos críticos.",
    "quietOn": "Usar horas de silêncio",
    "quietStart": "De",
    "quietEnd": "Até",
    "save": "Salvar",
    "saving": "Salvando",
    "saved": "Salvo",
    "saveFailed": "Não foi possível salvar",
    "test": "Enviar notificação de teste",
    "testSent": "Notificação de teste enviada",
    "testFailed": "Não foi possível enviar a notificação de teste",
    "kindsTitle": "Eventos",
    "newToast": "Nova notificação de admin"
  }
};
