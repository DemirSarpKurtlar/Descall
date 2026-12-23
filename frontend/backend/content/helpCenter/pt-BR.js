"use strict";

/** Artigos iniciais da central de ajuda, português do Brasil. Traduzidos de tr.js. */

module.exports = {
  "microphone-not-heard": {
    title: "Ninguém ouve meu microfone",
    summary: "Se seus amigos não ouvem você, a causa costuma ser o dispositivo errado ou uma permissão desativada.",
    keywords: ["microfone", "mic", "sem som", "não me ouvem", "permissão"],
    body: `Se seus amigos não ouvem você, a causa costuma ser o dispositivo errado ou uma permissão desativada. Os passos abaixo resolvem a maioria dos casos em poucos minutos.

## Tente isto primeiro

1. Confira se você não está mudo
   O ícone do microfone no painel do canto inferior esquerdo não pode estar riscado. Se estiver, toque nele uma vez.
2. Escolha o microfone certo
   Em **Configurações › Voz e vídeo › Dispositivos**, escolha o microfone que você usa e toque em "Atualizar dispositivos".

> Se o microfone salvo não estiver conectado, o Descall passa para o microfone padrão e avisa você com uma mensagem curta.

## Teste o microfone

1. Inicie o teste de microfone
   Toque em "Iniciar teste" na mesma página. Se a barra de nível se mexe enquanto você fala, o Descall está recebendo sua voz. Com "Ouvir a si mesmo" você se escuta pelo fone.
2. Ajuste a sensibilidade de entrada
   A linha de limite deve ficar abaixo do seu nível de fala. Se não ouvem você quando fala baixo, aumente a sensibilidade.

Se o apertar para falar estiver ativo (só no app para desktop), segure a tecla escolhida enquanto fala.

## Permissões no celular e no navegador

O Descall precisa de permissão para usar o microfone do celular. Sem ela, aparece um aviso quando você começa algo com voz.

> [!warn] No iPhone, se o acesso ao microfone estiver desativado, o botão do aviso leva você direto aos Ajustes. Ative o acesso e entre na chamada de novo.

No navegador, deixe a permissão do microfone em "Permitir" pelo cadeado da barra de endereço. No Windows, confira em **Configurações › Privacidade e segurança › Microfone** se os apps da área de trabalho podem usar o microfone.

## Ainda sem som?

Se o microfone funciona em outros apps mas não no Descall, envie uma solicitação. Nós incluímos os dados do seu dispositivo e da versão para você.`,
  },

  "cant-hear-others": {
    title: "Não ouço um amigo ou a voz dele corta",
    summary: "Se você não ouve alguém ou a voz fica cortando, confira primeiro suas configurações e depois sua conexão.",
    keywords: ["sem som", "não ouço", "cortando", "caindo", "alto-falante", "fone"],
    body: `Se você não ouve um amigo ou a voz dele fica cortando, confira primeiro as configurações do seu lado e depois sua conexão.

## Se você não ouve ninguém

1. Confira se o áudio não está desativado
   O ícone do fone no painel do canto inferior esquerdo não pode estar riscado.
2. Escolha a saída certa
   Em **Configurações › Voz e vídeo › Dispositivos**, escolha o alto-falante ou fone e toque em "Tocar som de teste". Se você ouvir, a saída está certa.
3. Confira o volume
   Se o volume do alto-falante estiver muito baixo na mesma página, aumente. No iPhone, o volume é ajustado pelos botões do celular.

## Se você não ouve uma pessoa

Clique com o botão direito na pessoa (no celular, toque e segure) e confira o volume dela. Se estiver em zero, você a silenciou; puxe o controle para cima.

Se ninguém no canal ouve a mesma pessoa, o problema provavelmente é o microfone dela. Envie para ela o artigo [Ninguém ouve meu microfone](/pt-br/articles/microphone-not-heard).

## Se a voz corta

- O Descall reconecta você automaticamente depois de uma queda curta e mantém seu lugar no canal de voz.
- Se o Wi-Fi estiver fraco, chegue mais perto do roteador ou tente uma conexão a cabo.
- Downloads grandes e VPNs podem cortar a voz; desligue por um tempo e tente de novo.
- Se continuar, saia do canal e entre de novo.

> Se só acontece em uma rede específica (escola, trabalho), essa rede pode estar limitando chamadas de voz. Conte isso ao enviar a solicitação.`,
  },

  "screen-share-no-audio": {
    title: "O som não vai na transmissão de tela",
    summary: "Se quem assiste não ouve sua tela compartilhada, a causa costuma ser o que seu sistema ou navegador suporta.",
    keywords: ["compartilhar tela", "som da transmissão", "áudio do sistema", "compartilhar áudio"],
    body: `Se quem assiste vê sua tela mas não ouve nada, a causa costuma ser o que seu dispositivo suporta.

## No app para Windows

O app do Descall para Windows também envia o som da tela ou janela compartilhada. Para isso é preciso **Windows 10 (versão 2004 ou mais recente)** ou **Windows 11**. Em versões mais antigas, só a imagem é compartilhada, e o Descall avisa uma vez.

O som da própria chamada do Descall não entra na transmissão; quem assiste não ouve a própria voz no seu stream.

## No navegador

1. Comece a compartilhar
   Escolha uma aba, uma janela ou a tela inteira na janela de compartilhamento.
2. Ative o compartilhamento de áudio
   Marque a opção de compartilhar áudio no seletor do navegador. Os navegadores enviam melhor o som ao compartilhar uma aba; para janelas ou telas a opção não existe em todos os sistemas.

## No celular

No iPhone, não é possível compartilhar a tela em chamadas privadas nem em chamadas em grupo. Se você compartilhar pelo computador, quem assiste ouve o som.

> [!warn] Se a aba ou o app compartilhado estiver mudo, quem assiste também não ouve nada. Confira o volume do que você compartilha.

Se tudo estiver certo e mesmo assim não houver som, pare a transmissão e comece de novo. Se o problema continuar, envie uma solicitação.`,
  },

  "two-step-verification": {
    title: "Como ativar a verificação em duas etapas",
    summary: "Proteja sua conta pedindo, além da senha, um código de um app autenticador no seu celular.",
    keywords: ["2fa", "duas etapas", "autenticador", "código de recuperação", "segurança"],
    body: `Com a verificação em duas etapas ativa, o login pede um código além da senha. Mesmo que alguém descubra sua senha, não entra sem o código.

## Ative com um app autenticador

1. Abra a página de segurança
   Em **Configurações › Segurança**, toque em "Configurar" na linha "App autenticador".
2. Leia o QR code
   Abra o app autenticador no celular, adicione uma conta nova e leia o QR code da tela. Se não conseguir, copie a chave para digitar à mão.
3. Digite o código
   Digite o código de 6 dígitos que aparece em "Descall" no app. Ele muda a cada 30 segundos.
4. Guarde os códigos de recuperação
   Você vê 10 códigos de recuperação. Cada um funciona uma vez e não aparece de novo; guarde em um lugar seguro.

> Se ainda não tem um app, use um gratuito como Google Authenticator, Microsoft Authenticator ou 1Password.

## Ao entrar

Depois da senha, pedimos o código do app. "Lembrar este dispositivo" pula a segunda etapa nesse dispositivo por 30 dias.

> [!warn] Se perder o celular, use um dos códigos de recuperação no lugar do código. Quando estiverem acabando, crie novos na mesma página.

Você também pode usar a verificação em duas etapas com um código por e-mail em vez de um app; se os dois estiverem ativos, pedimos o código do app.`,
  },

  "forgot-password": {
    title: "Esqueci minha senha",
    summary: "Use \"Esqueci a senha\" na tela de login e crie uma senha nova com o código enviado para seu e-mail.",
    keywords: ["senha", "redefinir senha", "não consigo entrar", "esqueci"],
    body: `Se você não lembra sua senha, pode criar outra com um código enviado ao e-mail da sua conta.

## Redefina sua senha

1. Abra a tela de login
   Toque em "Esqueci a senha".
2. Informe sua conta
   Digite seu nome de usuário ou o e-mail da conta.
3. Digite o código
   Digite o código de 6 dígitos do e-mail. Ele vale por alguns minutos; se o e-mail não chegar, confira a pasta de spam.
4. Crie uma senha nova
   Digite a nova senha duas vezes e salve. Agora você já pode entrar com ela.

> Espere um minuto antes de pedir um novo código. Se você errar o código várias vezes seguidas, a redefinição fica bloqueada por um tempo.

## Se você entra com Google ou Apple

Se você criou a conta com Google ou Apple, talvez não tenha senha. Continue entrando pelo mesmo botão ou adicione uma senha com "Esqueci a senha".

## Se sua conta não tem e-mail

Contas antigas sem e-mail não recebem código. Nesse caso, escreva para nós por uma solicitação de suporte, que você pode abrir sem entrar; faremos algumas perguntas para confirmar que a conta é sua.`,
  },

  "profile-photo-and-banner": {
    title: "Como trocar a foto de perfil e o banner",
    summary: "Troque sua foto de perfil e seu banner pelo computador, pelo celular ou escolhendo um GIF.",
    keywords: ["foto de perfil", "avatar", "imagem", "banner", "capa", "gif"],
    body: `Sua foto de perfil e seu banner aparecem no cartão de perfil, ao lado das suas mensagens e nas listas de membros.

## Troque a foto ou o banner

1. Abra as configurações de perfil
   Em **Configurações › Perfil**, toque na sua foto de perfil ou no banner.
2. Escolha a origem
   Escolha um arquivo do computador, leia o QR code com o celular para usar uma foto dele ou escolha uma imagem animada na aba GIF. No iPhone, você pode escolher da galeria ou tirar uma foto.
3. Recorte
   Arraste a imagem, aproxime e gire se precisar. A prévia mostra como seu cartão vai ficar.
4. Salve
   Confira a prévia final e salve.

> O banner é uma área larga (3:1). Deixe a parte importante no centro da imagem.

## Dicas

- Arquivos PNG, JPG, WebP e GIF funcionam.
- Se você usa um banner da loja, enviar o seu próprio remove o da loja.
- Seus amigos veem a mudança na hora; a imagem antiga pode ficar um tempo em cache.`,
  },

  "server-invite-link": {
    title: "Como criar um link de convite do servidor",
    summary: "Crie um link de convite com ou sem limite para seus amigos entrarem no seu servidor.",
    keywords: ["convite", "link de convite", "entrar no servidor", "link"],
    body: `Com um link de convite, seus amigos entram no seu servidor com um toque. Você precisa de permissão para criar convites no servidor.

## Crie um link

1. Abra a janela de convite
   Toque no nome do servidor e escolha "Convidar pessoas".
2. Escolha as configurações
   Defina por quanto tempo o link vale e quantas vezes pode ser usado. Também dá para dar uma participação temporária.
3. Compartilhe o link
   Gere o convite e copie ou compartilhe o link.

O link tem o formato \`descall.com/servers/join/...\`. Quem não tem conta se cadastra primeiro e depois entra direto no seu servidor.

## Gerencie os convites

Na mesma janela você vê seus convites ativos, quantas vezes foram usados e quando expiram.

> [!warn] Quem foi banido do servidor não volta com um link de convite. Para links publicados em lugares públicos, recomendamos um limite de tempo ou de usos.`,
  },

  "roles-and-permissions": {
    title: "Cargos e permissões",
    summary: "Use cargos para decidir quem pode fazer o quê no servidor e permissões de canal para ajustar cada canal.",
    keywords: ["cargo", "permissão", "moderador", "permissão de canal", "categoria"],
    body: `Os cargos definem o que os membros do seu servidor podem fazer. Um membro pode ter mais de um cargo.

## Crie um cargo

1. Abra as configurações do servidor
   Toque no nome do servidor e vá em Cargos nas configurações do servidor.
2. Adicione um cargo
   Escolha o nome e a cor do cargo.
3. Escolha as permissões
   Ative ou desative permissões como apagar mensagens, expulsar membros ou gerenciar canais.
4. Dê o cargo
   Clique com o botão direito em um membro da lista (no celular, toque e segure) e adicione o cargo.

> Você só gerencia cargos e membros abaixo do seu cargo mais alto. Um cargo com permissão de Administrador pode tudo; dê com cuidado.

## Permissões de canal

Na parte de permissões das configurações de um canal, você define permissões para cargos ou membros só naquele canal; por exemplo, deixar um canal visível só para um cargo.

- Um canal sem permissões próprias usa as da categoria.
- Na primeira vez que você muda um canal, as permissões da categoria são copiadas para ele; depois disso, só aquele canal muda.
- Se um membro tem vários cargos, a permissão que um cargo concede vale mais do que a negação de outro.

Quem não vê um canal também não vê as mensagens nem o chat de voz dele.`,
  },

  "cancel-descall-plus": {
    title: "Como cancelo minha assinatura do Descall+?",
    summary: "Desative a renovação; a assinatura vale até o fim do período. Assinaturas da App Store ou do Google Play são canceladas na loja.",
    keywords: ["descall+", "assinatura", "cancelar", "renovação", "plus"],
    body: `Você pode cancelar o Descall+ quando quiser. O cancelamento desativa a renovação; sua assinatura vale até o fim do período pago.

## Cancele no Descall

1. Abra a página da assinatura
   Na página do Descall+, entre em "Assinatura e impulsos".
2. Cancele
   Toque em cancelar e escolha um motivo. Antes, você vê como os servidores que você impulsiona serão afetados.
3. Confirme
   Confirme o cancelamento. A página mostra a data em que a assinatura termina.

Se mudar de ideia, ative a renovação de novo na mesma página antes dessa data.

## Se você comprou na App Store ou no Google Play

Assinaturas compradas numa loja de apps são gerenciadas nessa loja. O botão da App Store leva você direto às suas assinaturas. No Google Play, use **Play Store › Pagamentos e assinaturas**.

> Quando a assinatura acaba, os impulsos dados a servidores são retirados alguns dias depois, e os donos são avisados antes.

Se a equipe do Descall deu a assinatura para você, não precisa cancelar; ela termina sozinha.`,
  },

  "earn-descoin": {
    title: "Como ganho DesCoin?",
    summary: "Ganhe DesCoin com a recompensa diária, o chat de voz, a transmissão de tela e as mensagens, e gaste na loja.",
    keywords: ["descoin", "moedas", "ganhar", "recompensa diária", "loja"],
    body: `DesCoin são os pontos que você usa na loja do Descall para cosméticos como banners, efeitos de avatar e cores de cartão. Não podem ser trocados por dinheiro de verdade.

## Como ganhar

- **Recompensa diária:** pegue sua recompensa todo dia. Dias seguidos aumentam sua sequência e a recompensa.
- **Chat de voz:** você ganha DesCoin enquanto conversa com um amigo ou em um canal de voz de servidor. Seu microfone precisa estar ligado e deve haver pelo menos mais uma pessoa.
- **Transmissão de tela:** você também ganha enquanto compartilha a tela.
- **Mensagens:** até 30 DesCoin por hora e 60 por dia. Contam mensagens com pelo menos duas letras ou números; repetir o mesmo texto e mandar mensagens com menos de 15 segundos de intervalo não conta.
- **Sequências e tarefas:** manter uma sequência de mensagens com amigos e os passos do plano do primeiro dia também dão recompensas.

> O DesCoin ganho com atividade tem um limite diário. Ao chegar nele, aparece um aviso curto; ele reinicia no dia seguinte.

## Acompanhe seu saldo

Em **Configurações › Carteira e ganhos**, você vê quanto ganhou hoje, quanto falta para os limites e o histórico da carteira. Depois de uma chamada, aparece também um resumo do que você ganhou nela.`,
  },

  "delete-account": {
    title: "Como excluo minha conta?",
    summary: "Sua conta é fechada na hora e excluída de vez se você não entrar em 14 dias.",
    keywords: ["excluir conta", "fechar conta", "congelar", "lgpd"],
    body: `Ao excluir sua conta, ela é fechada na hora e apagada de vez depois de 14 dias. Se você entrar de novo nesse prazo, a exclusão é cancelada.

## Exclua sua conta

1. Abra o gerenciamento da conta
   Vá em **Configurações › Minha conta › Gerenciar conta**.
2. Inicie a exclusão
   Escolha "Excluir conta".
3. Confirme
   Digite sua senha. Se não tiver senha (entra com Google ou Apple), digite seu nome de usuário para confirmar.

Quando a exclusão começa, você sai da conta em todos os dispositivos.

## O que acontece depois de 14 dias?

- Seu perfil, suas amizades, suas configurações e os dados que são só seus são apagados.
- As mensagens que você enviou em conversas compartilhadas ficam com o nome "Usuário excluído", para o histórico dos outros continuar fazendo sentido.
- Se você tem assinatura do Descall+, recomendamos cancelar antes.

> Se quiser uma cópia dos seus dados antes, veja [Como baixo meus dados?](/pt-br/articles/download-my-data)

## Congelar em vez de excluir

Se só quer dar um tempo, use "Congelar conta" na mesma seção. Seu perfil fica oculto; quando você entrar de novo, tudo continua de onde parou.`,
  },

  "download-my-data": {
    title: "Como baixo meus dados?",
    summary: "Seu perfil, as mensagens que você enviou e suas configurações são reunidos em um só arquivo.",
    keywords: ["baixar dados", "exportar", "lgpd", "dados pessoais"],
    body: `Você pode baixar uma cópia dos seus dados no Descall em um só arquivo. É o jeito mais rápido de exercer seu direito de acesso pela lei de proteção de dados.

## Peça uma exportação

1. Abra o gerenciamento da conta
   Em **Configurações › Minha conta › Gerenciar conta**, entre em "Baixar meus dados".
2. Confirme que é você
   Por segurança, digite sua senha. Se não tiver, digite o código do seu app autenticador.
3. Salve o arquivo
   O arquivo é baixado quando fica pronto. No iPhone, você pode salvar em Arquivos pelo menu de compartilhar.

## O que tem no arquivo?

- Os dados do seu perfil e suas configurações
- As mensagens que você enviou (mensagens privadas, grupos e canais de servidor)
- Suas amizades, as pessoas que você bloqueou e suas participações
- Suas movimentações de DesCoin, compras na loja e insígnias
- Feedbacks e denúncias que você enviou

O arquivo está em JSON; sua senha, chaves do autenticador e tokens de sessão nunca entram nele.

> Você pode pedir até 3 exportações por dia. Para outros pedidos de privacidade (correção, oposição etc.), envie uma solicitação de suporte.`,
  },

  "block-and-report": {
    title: "Como bloquear e denunciar alguém",
    summary: "Bloqueie quem incomoda você e denuncie à nossa equipe comportamentos que quebram as regras.",
    keywords: ["bloquear", "denunciar", "assédio", "spam", "abuso"],
    body: `Você pode bloquear quem incomoda você e denunciar à equipe do Descall comportamentos que quebram as regras.

## Bloquear

1. Abra o perfil
   Toque no nome ou na foto de perfil da pessoa.
2. Bloqueie
   Escolha "Bloquear" no menu e confirme.

Quem você bloqueou não pode mandar mensagens privadas nem pedidos de amizade para você. Para desbloquear, vá em **Configurações › Segurança › Usuários bloqueados**.

## Denunciar

1. Abra a janela de denúncia
   Escolha "Denunciar" no menu do perfil.
2. Escolha um motivo
   Escolha um motivo como assédio, discurso de ódio, ameaças, spam, golpe, falsidade ideológica, conteúdo sexual ou exposição de dados pessoais, e conte rapidamente o que aconteceu.
3. Envie
   Sua denúncia chega à nossa equipe. A pessoa denunciada não vê quem denunciou.

> [!warn] Se alguém está em perigo imediato, ligue primeiro para o número de emergência local. As denúncias no Descall não substituem a ajuda de emergência.

Nos servidores, os moderadores também podem silenciar temporariamente, expulsar ou banir membros.`,
  },

  "windows-app-smartscreen": {
    title: "Como baixar o app para Windows e o aviso do SmartScreen",
    summary: "Baixe o instalador em descall.com; o SmartScreen pode pedir confirmação na primeira vez.",
    keywords: ["windows", "baixar", "instalar", "smartscreen", "app para desktop", "exe"],
    body: `O app do Descall para Windows tem som mais estável que o navegador, apertar para falar e transmissão de tela com som. Ele se atualiza sozinho.

## Baixe e instale

1. Baixe o instalador
   Acesse descall.com/download e toque no download para Windows.
2. Execute o arquivo
   Abra o instalador na pasta Downloads.
3. Entre na conta
   Quando a instalação terminar, o Descall abre; entre com sua conta.

## Se aparecer o aviso do SmartScreen

Como o Descall é um app independente, o Windows SmartScreen pode pedir que você confirme o instalador na primeira vez. Toque em "Mais informações" e depois em "Executar assim mesmo".

> [!warn] Baixe o instalador só em descall.com. Não execute arquivos de outros sites nem enviados por mensagem.

## Outros dispositivos

- O app para iPhone e iPad está na App Store. O app para Android está a caminho; até lá, abra descall.com/app no navegador do celular.
- Não existe app para desktop no macOS nem no Linux; nesses computadores, use o Descall no navegador.`,
  },

  "notifications-not-arriving": {
    title: "Não recebo notificações",
    summary: "Confira as permissões do dispositivo, as configurações de notificação do Descall e as conversas silenciadas.",
    keywords: ["notificações", "não chegam", "push", "silenciado", "alertas"],
    body: `Se as notificações de mensagens ou chamadas não chegam, a causa costuma ser uma permissão ou uma conversa silenciada.

## Permissões do dispositivo

1. Confira a permissão de notificações
   No iPhone, ative em **Ajustes › Notificações › Descall**; no Android, na parte de notificações das informações do app. No navegador, permita notificações pelo cadeado da barra de endereço.
2. Confira Foco e Não perturbe
   Um modo de foco no celular ou no computador pode silenciar as notificações.

## Configurações do Descall

- Em **Configurações › Notificações**, confira se as notificações de menções estão ativas.
- Se uma conversa continua em silêncio, abra Notificações no menu dela e escolha "Todas as mensagens" ou "Apenas @menções". Se estiver silenciada por um tempo, toque em "Ativar som".
- Se você silenciou um servidor, os canais dele só avisam quando alguém menciona você.
- No app para Windows, se você pausou as notificações clicando com o botão direito no ícone do Descall na barra de tarefas, tire a pausa.

> Se a "Prévia da mensagem" estiver desativada, as notificações chegam, mas sem o texto; isso não é um erro.

## Ainda nada?

Saia do Descall e entre de novo. Ao entrar, seu dispositivo é registrado de novo para notificações.`,
  },
};
