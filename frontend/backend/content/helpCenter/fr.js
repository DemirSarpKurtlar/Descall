"use strict";

/** Articles de départ du centre d'aide, français. Traduits de tr.js. */

module.exports = {
  "microphone-not-heard": {
    title: "On ne m'entend pas au micro",
    summary: "Si tes amis ne t'entendent pas, la cause est souvent un mauvais appareil ou une autorisation désactivée.",
    keywords: ["micro", "microphone", "pas de son", "on ne m'entend pas", "autorisation"],
    body: `Si tes amis ne t'entendent pas, la cause est souvent un mauvais appareil ou une autorisation désactivée. Les étapes ci-dessous règlent la plupart des cas en quelques minutes.

## Essaie d'abord ceci

1. Vérifie que tu n'es pas en sourdine
   L'icône du micro dans le panneau en bas à gauche ne doit pas être barrée. Si elle l'est, touche-la une fois.
2. Choisis le bon micro
   Dans **Paramètres › Voix et vidéo › Appareils**, choisis le micro que tu utilises puis appuie sur "Actualiser les appareils".

> Si ton micro enregistré n'est pas branché, Descall passe au micro par défaut et te le signale par un court message.

## Teste ton micro

1. Lance le test du micro
   Appuie sur "Lancer le test" sur la même page. Si la barre de niveau bouge quand tu parles, Descall capte ta voix. Avec "T'entendre", tu t'écoutes dans ton casque.
2. Règle la sensibilité d'entrée
   La ligne de seuil doit rester sous ton niveau de parole. Si on te rate quand tu parles doucement, augmente la sensibilité.

Si le push-to-talk est activé (uniquement dans l'application de bureau), maintiens la touche choisie pendant que tu parles.

## Autorisations sur téléphone et navigateur

Descall a besoin de l'autorisation d'utiliser le micro de ton téléphone. Sans elle, un avertissement apparaît quand tu lances quelque chose avec la voix.

> [!warn] Sur iPhone, si l'accès au micro est coupé, le bouton de l'avertissement t'amène directement dans Réglages. Active l'accès puis rejoins de nouveau l'appel.

Dans un navigateur, mets l'autorisation du micro sur "Autoriser" depuis le cadenas de la barre d'adresse. Sous Windows, vérifie dans **Paramètres › Confidentialité et sécurité › Microphone** que les applications de bureau peuvent utiliser le micro.

## Toujours pas entendu ?

Si ton micro marche dans d'autres applications mais pas dans Descall, envoie-nous une demande. Nous ajoutons pour toi les informations sur ton appareil et ta version.`,
  },

  "cant-hear-others": {
    title: "Je n'entends pas un ami ou sa voix coupe",
    summary: "Si tu n'entends pas quelqu'un ou que sa voix hache, vérifie d'abord tes réglages, puis ta connexion.",
    keywords: ["pas de son", "je n'entends pas", "coupe", "hache", "haut-parleur", "casque"],
    body: `Si tu n'entends pas du tout un ami ou que sa voix hache, vérifie d'abord les réglages de ton côté, puis ta connexion.

## Si tu n'entends personne

1. Vérifie que le son n'est pas coupé
   L'icône du casque dans le panneau en bas à gauche ne doit pas être barrée.
2. Choisis la bonne sortie
   Dans **Paramètres › Voix et vidéo › Appareils**, choisis ton haut-parleur ou ton casque et appuie sur "Jouer un son test". Si tu l'entends, la sortie est bonne.
3. Vérifie le volume
   Si le volume du haut-parleur est très bas sur la même page, monte-le. Sur iPhone, le volume se règle avec les boutons du téléphone.

## Si tu n'entends pas une seule personne

Fais un clic droit sur la personne (appui long sur téléphone) et vérifie son volume. S'il est à zéro, tu l'as rendue muette ; remonte le curseur.

Si personne dans le salon n'entend cette même personne, le problème vient sans doute de son micro. Envoie-lui l'article [On ne m'entend pas au micro](/fr/articles/microphone-not-heard).

## Si la voix coupe

- Descall te reconnecte automatiquement après une courte coupure et garde ta place dans le salon vocal.
- Si ton Wi-Fi est faible, rapproche-toi de la box ou essaie une connexion filaire.
- Les gros téléchargements et les VPN peuvent hacher la voix ; coupe-les un moment et réessaie.
- Si cela continue, quitte le salon puis rejoins-le.

> Si cela n'arrive que sur un réseau précis (école, travail), ce réseau limite peut-être les appels vocaux. Précise-le dans ta demande.`,
  },

  "screen-share-no-audio": {
    title: "Pas de son quand je partage mon écran",
    summary: "Si les spectateurs n'entendent pas ton partage d'écran, la cause tient souvent à ce que ton système ou navigateur permet.",
    keywords: ["partage d'écran", "son du stream", "son système", "partager le son"],
    body: `Si les spectateurs voient ton partage mais n'entendent rien, la cause tient souvent à ce que ton appareil permet.

## Dans l'application Windows

L'application Descall pour Windows envoie aussi le son de l'écran ou de la fenêtre partagée. Il faut pour cela **Windows 10 (version 2004 ou plus récente)** ou **Windows 11**. Sur les versions plus anciennes, seule l'image est partagée et Descall te le signale une fois.

Le son de l'appel Descall lui-même n'est pas mélangé au partage ; les spectateurs n'entendent pas leur propre voix dans ton stream.

## Dans un navigateur

1. Lance le partage
   Choisis un onglet, une fenêtre ou tout l'écran dans la fenêtre de partage.
2. Active le partage du son
   Coche la case de partage audio dans le sélecteur du navigateur. Les navigateurs envoient le mieux le son d'un onglet ; pour une fenêtre ou un écran, l'option n'existe pas sur tous les systèmes.

## Sur téléphone

Sur iPhone, le partage d'écran n'est pas disponible dans les appels privés ni dans les appels de groupe. Si tu partages depuis un ordinateur, les spectateurs entendent le son.

> [!warn] Si l'onglet ou l'application partagée est en sourdine, les spectateurs n'entendent rien non plus. Vérifie le volume de ce que tu partages.

Si tout est correct et qu'il n'y a toujours pas de son, arrête le partage et relance-le. Si le problème continue, envoie-nous une demande.`,
  },

  "two-step-verification": {
    title: "Activer la validation en deux étapes",
    summary: "Protège ton compte en demandant, en plus du mot de passe, un code d'une application d'authentification sur ton téléphone.",
    keywords: ["2fa", "deux étapes", "authentificateur", "code de récupération", "sécurité"],
    body: `Avec la validation en deux étapes, la connexion demande un code en plus de ton mot de passe. Même si quelqu'un connaît ton mot de passe, il ne peut pas entrer sans le code.

## L'activer avec une application d'authentification

1. Ouvre la page Sécurité
   Dans **Paramètres › Sécurité**, appuie sur "Configurer" sur la ligne "Application d'authentification".
2. Scanne le QR code
   Ouvre l'application d'authentification de ton téléphone, ajoute un compte et scanne le QR code affiché. Si tu ne peux pas, copie la clé pour la saisir à la main.
3. Saisis le code
   Tape le code à 6 chiffres affiché sous "Descall" dans l'application. Il change toutes les 30 secondes.
4. Garde tes codes de récupération
   Tu vois 10 codes de récupération. Chacun sert une fois et n'est plus affiché ; enregistre-les dans un endroit sûr.

> Si tu n'as pas encore d'application, tu peux en utiliser une gratuite comme Google Authenticator, Microsoft Authenticator ou 1Password.

## À la connexion

Après ton mot de passe, le code de l'application t'est demandé. "Se souvenir de cet appareil" saute la deuxième étape sur cet appareil pendant 30 jours.

> [!warn] Si tu perds ton téléphone, utilise un code de récupération à la place du code. Quand il en reste peu, crée-en de nouveaux sur la même page.

Tu peux aussi utiliser la validation en deux étapes avec un code par e-mail au lieu d'une application ; si les deux sont actifs, le code de l'application est demandé.`,
  },

  "forgot-password": {
    title: "J'ai oublié mon mot de passe",
    summary: "Utilise \"Mot de passe oublié\" sur l'écran de connexion et choisis un nouveau mot de passe avec le code reçu par e-mail.",
    keywords: ["mot de passe", "réinitialiser", "connexion impossible", "oublié"],
    body: `Si tu ne te souviens plus de ton mot de passe, tu peux en choisir un nouveau grâce à un code envoyé à l'adresse e-mail de ton compte.

## Réinitialiser ton mot de passe

1. Ouvre l'écran de connexion
   Appuie sur "Mot de passe oublié".
2. Indique ton compte
   Saisis ton nom d'utilisateur ou l'adresse e-mail de ton compte.
3. Saisis le code
   Tape le code à 6 chiffres reçu par e-mail. Il reste valable quelques minutes ; si rien n'arrive, regarde dans les spams.
4. Choisis un nouveau mot de passe
   Saisis-le deux fois et enregistre. Tu peux maintenant te connecter avec.

> Attends une minute avant de demander un nouveau code. Si tu saisis un mauvais code plusieurs fois de suite, la réinitialisation est bloquée un moment.

## Si tu te connectes avec Google ou Apple

Si tu as créé ton compte avec Google ou Apple, tu n'as peut-être pas de mot de passe. Continue avec le même bouton ou ajoute un mot de passe avec "Mot de passe oublié".

## Si ton compte n'a pas d'e-mail

Les anciens comptes sans adresse e-mail ne peuvent pas recevoir de code. Écris-nous alors via une demande d'assistance, que tu peux ouvrir sans te connecter ; nous te poserons quelques questions pour vérifier que le compte est bien à toi.`,
  },

  "profile-photo-and-banner": {
    title: "Changer sa photo de profil et sa bannière",
    summary: "Change ta photo de profil et ta bannière depuis ton ordinateur, ton téléphone ou avec un GIF.",
    keywords: ["photo de profil", "avatar", "image", "bannière", "couverture", "gif"],
    body: `Ta photo de profil et ta bannière apparaissent sur ta carte de profil, à côté de tes messages et dans les listes de membres.

## Changer la photo ou la bannière

1. Ouvre les paramètres du profil
   Dans **Paramètres › Profil**, appuie sur ta photo de profil ou ta bannière.
2. Choisis une source
   Choisis un fichier sur ton ordinateur, scanne le QR code avec ton téléphone pour utiliser une de ses photos ou choisis une image animée dans l'onglet GIF. Sur iPhone, tu peux choisir dans la photothèque ou prendre une photo.
3. Recadre
   Fais glisser l'image, zoome et fais-la pivoter si besoin. L'aperçu montre ta carte de profil.
4. Enregistre
   Vérifie l'aperçu final et enregistre.

> La bannière est une zone large (3:1). Place l'essentiel au centre de l'image.

## Astuces

- Les fichiers PNG, JPG, WebP et GIF fonctionnent.
- Si tu portes une bannière de la boutique, envoyer la tienne retire celle de la boutique.
- Tes amis voient le changement tout de suite ; l'ancienne image peut rester un peu en cache.`,
  },

  "server-invite-link": {
    title: "Créer un lien d'invitation au serveur",
    summary: "Crée un lien d'invitation limité ou illimité pour que tes amis rejoignent ton serveur.",
    keywords: ["invitation", "lien d'invitation", "rejoindre un serveur", "lien"],
    body: `Avec un lien d'invitation, tes amis rejoignent ton serveur en un geste. Il te faut l'autorisation de créer des invitations sur le serveur.

## Créer un lien

1. Ouvre la fenêtre d'invitation
   Appuie sur le nom du serveur et choisis "Inviter des personnes".
2. Choisis les réglages
   Indique combien de temps le lien reste valable et combien de fois il peut servir. Tu peux aussi donner une adhésion temporaire.
3. Partage le lien
   Génère l'invitation puis copie ou partage le lien.

Le lien ressemble à \`descall.com/servers/join/...\`. Une personne sans compte s'inscrit d'abord, puis rejoint directement ton serveur.

## Gérer les invitations

La même fenêtre liste tes invitations actives, combien de fois elles ont servi et quand elles expirent.

> [!warn] Une personne bannie du serveur ne peut pas revenir avec un lien d'invitation. Pour les liens publiés en public, nous conseillons une limite de durée ou d'utilisations.`,
  },

  "roles-and-permissions": {
    title: "Rôles et permissions",
    summary: "Utilise les rôles pour décider qui peut faire quoi sur ton serveur, et les permissions de salon pour régler chaque salon.",
    keywords: ["rôle", "permission", "modérateur", "permission de salon", "catégorie"],
    body: `Les rôles définissent ce que les membres de ton serveur peuvent faire. Un membre peut avoir plusieurs rôles.

## Créer un rôle

1. Ouvre les paramètres du serveur
   Appuie sur le nom du serveur et va dans Rôles dans les paramètres du serveur.
2. Ajoute un rôle
   Choisis le nom et la couleur du rôle.
3. Choisis les permissions
   Active ou désactive des permissions comme supprimer des messages, expulser des membres ou gérer les salons.
4. Attribue le rôle
   Fais un clic droit sur un membre dans la liste (appui long sur téléphone) et ajoute le rôle.

> Tu ne peux gérer que les rôles et membres situés sous ton rôle le plus haut. Un rôle avec la permission Administrateur peut tout faire ; donne-le avec prudence.

## Permissions de salon

Dans la partie permissions des paramètres d'un salon, tu peux définir des permissions pour certains rôles ou membres dans ce salon seulement ; par exemple, rendre un salon visible pour un seul rôle.

- Un salon sans permissions propres utilise celles de sa catégorie.
- La première fois que tu modifies un salon, les permissions de la catégorie y sont copiées ; ensuite, seul ce salon change.
- Si un membre a plusieurs rôles, une permission accordée par un rôle l'emporte sur le refus d'un autre.

Une personne qui ne voit pas un salon ne voit pas non plus ses messages ni son chat vocal.`,
  },

  "cancel-descall-plus": {
    title: "Comment résilier mon abonnement Descall+ ?",
    summary: "Désactive le renouvellement ; ton abonnement dure jusqu'à la fin de la période. Les abonnements App Store ou Google Play se résilient dans le store.",
    keywords: ["descall+", "abonnement", "résilier", "renouvellement", "plus"],
    body: `Tu peux résilier Descall+ à tout moment. La résiliation coupe le renouvellement ; ton abonnement dure jusqu'à la fin de la période payée.

## Résilier dans Descall

1. Ouvre la page d'abonnement
   Sur la page Descall+, va dans "Abonnement et boosts".
2. Résilie
   Appuie sur résilier et choisis une raison. Avant de confirmer, tu vois l'effet sur les serveurs que tu boostes.
3. Confirme
   Confirme la résiliation. La page affiche la date de fin de ton abonnement.

Si tu changes d'avis, tu peux réactiver le renouvellement sur la même page avant cette date.

## Si tu l'as acheté sur l'App Store ou Google Play

Les abonnements achetés dans une boutique d'applications se gèrent dans cette boutique. Le bouton App Store t'amène directement à tes abonnements. Sur Google Play, utilise **Play Store › Paiements et abonnements**.

> À la fin de ton abonnement, les boosts donnés aux serveurs sont retirés quelques jours plus tard, et les propriétaires sont prévenus à l'avance.

Si l'équipe Descall t'a offert ton abonnement, tu n'as pas besoin de le résilier ; il se termine tout seul.`,
  },

  "earn-descoin": {
    title: "Comment gagner des DesCoin ?",
    summary: "Gagne des DesCoin avec la récompense quotidienne, le vocal, le partage d'écran et les messages, puis dépense-les en boutique.",
    keywords: ["descoin", "pièces", "gagner", "récompense quotidienne", "boutique"],
    body: `Les DesCoin sont les points que tu utilises dans la boutique Descall pour des cosmétiques comme des bannières, des effets d'avatar et des couleurs de carte. Ils ne s'échangent pas contre de l'argent réel.

## Comment gagner

- **Récompense quotidienne :** récupère ta récompense chaque jour. Les jours d'affilée allongent ta série et augmentent la récompense.
- **Vocal :** tu gagnes des DesCoin en parlant avec un ami ou dans un salon vocal de serveur. Ton micro doit être activé et au moins une autre personne doit être présente.
- **Partage d'écran :** tu gagnes aussi pendant que tu partages ton écran.
- **Messages :** jusqu'à 30 DesCoin par heure et 60 par jour. Les messages d'au moins deux lettres ou chiffres comptent ; renvoyer le même texte ou écrire plus d'une fois toutes les 15 secondes ne compte pas.
- **Séries et tâches :** garder une série de messages avec des amis et les étapes du plan du premier jour rapportent aussi des récompenses.

> Les DesCoin gagnés par l'activité ont une limite quotidienne. Quand tu l'atteins, un court message s'affiche ; elle repart le lendemain.

## Suivre ton solde

Dans **Paramètres › Portefeuille et gains**, tu vois ce que tu as gagné aujourd'hui, ce qu'il te reste avant les limites et l'historique du portefeuille. Après un appel, un résumé de ce que tu y as gagné s'affiche aussi.`,
  },

  "delete-account": {
    title: "Comment supprimer mon compte ?",
    summary: "Ton compte est fermé tout de suite et supprimé définitivement si tu ne te connectes pas pendant 14 jours.",
    keywords: ["supprimer le compte", "fermer le compte", "geler", "rgpd"],
    body: `Quand tu supprimes ton compte, il est fermé tout de suite et supprimé définitivement au bout de 14 jours. Te reconnecter pendant ce délai annule la suppression.

## Supprimer ton compte

1. Ouvre la gestion du compte
   Va dans **Paramètres › Mon compte › Gestion du compte**.
2. Lance la suppression
   Choisis "Supprimer le compte".
3. Confirme
   Saisis ton mot de passe. Si tu n'en as pas (connexion avec Google ou Apple), tape ton nom d'utilisateur pour confirmer.

Dès le début de la suppression, tu es déconnecté sur tous tes appareils.

## Que se passe-t-il au bout de 14 jours ?

- Ton profil, tes amitiés, tes paramètres et les données qui ne concernent que toi sont supprimés.
- Les messages envoyés dans des conversations partagées restent sous le nom "Utilisateur supprimé", pour que l'historique des autres reste lisible.
- Si tu as un abonnement Descall+, nous te conseillons de le résilier avant.

> Pour garder une copie de tes données avant, lis [Comment télécharger mes données ?](/fr/articles/download-my-data)

## Geler plutôt que supprimer

Si tu veux juste faire une pause, utilise "Geler le compte" dans la même section. Ton profil est masqué ; quand tu te reconnectes, tout reprend là où tu t'étais arrêté.`,
  },

  "download-my-data": {
    title: "Comment télécharger mes données ?",
    summary: "Ton profil, les messages que tu as envoyés et tes paramètres sont réunis dans un seul fichier.",
    keywords: ["télécharger mes données", "export", "rgpd", "données personnelles"],
    body: `Tu peux télécharger une copie de tes données Descall dans un seul fichier. C'est le moyen le plus rapide d'exercer ton droit d'accès au titre de la protection des données.

## Demander un export

1. Ouvre la gestion du compte
   Dans **Paramètres › Mon compte › Gestion du compte**, va dans "Télécharger mes données".
2. Confirme que c'est toi
   Pour ta sécurité, saisis ton mot de passe. Si tu n'en as pas, saisis le code de ton application d'authentification.
3. Enregistre le fichier
   Le fichier se télécharge quand il est prêt. Sur iPhone, tu peux l'enregistrer dans Fichiers via le menu de partage.

## Que contient le fichier ?

- Les informations de ton profil et tes paramètres
- Les messages que tu as envoyés (messages privés, groupes et salons de serveur)
- Tes amitiés, les personnes que tu as bloquées et tes adhésions
- Tes mouvements de DesCoin, achats en boutique et badges
- Les retours et signalements que tu as envoyés

Le fichier est au format JSON ; ton mot de passe, tes clés d'authentification et tes jetons de session n'y figurent jamais.

> Tu peux demander jusqu'à 3 exports par jour. Pour d'autres demandes liées à la vie privée (rectification, opposition, etc.), envoie-nous une demande d'assistance.`,
  },

  "block-and-report": {
    title: "Bloquer et signaler quelqu'un",
    summary: "Bloque quelqu'un qui te dérange et signale à notre équipe les comportements contraires aux règles.",
    keywords: ["bloquer", "signaler", "harcèlement", "spam", "abus"],
    body: `Tu peux bloquer quelqu'un qui te dérange et signaler à l'équipe Descall les comportements contraires aux règles.

## Bloquer

1. Ouvre le profil
   Appuie sur le nom ou la photo de profil de la personne.
2. Bloque
   Choisis "Bloquer" dans le menu et confirme.

Une personne bloquée ne peut plus t'envoyer de messages privés ni de demandes d'ami. Tu peux la débloquer dans **Paramètres › Sécurité › Utilisateurs bloqués**.

## Signaler

1. Ouvre la fenêtre de signalement
   Choisis "Signaler" dans le menu du profil.
2. Choisis une raison
   Choisis une raison comme le harcèlement, les propos haineux, les menaces, le spam, l'arnaque, l'usurpation d'identité, le contenu sexuel ou la divulgation d'informations personnelles, et décris brièvement ce qui s'est passé.
3. Envoie
   Ton signalement arrive à notre équipe. La personne signalée ne voit pas qui l'a signalée.

> [!warn] Si quelqu'un est en danger immédiat, appelle d'abord le numéro d'urgence local. Les signalements sur Descall ne remplacent pas les secours.

Sur les serveurs, les modérateurs peuvent aussi exclure temporairement, expulser ou bannir des membres.`,
  },

  "windows-app-smartscreen": {
    title: "Télécharger l'application Windows et l'avertissement SmartScreen",
    summary: "Télécharge le programme d'installation sur descall.com ; SmartScreen peut demander une confirmation la première fois.",
    keywords: ["windows", "télécharger", "installer", "smartscreen", "application de bureau", "exe"],
    body: `L'application Descall pour Windows offre un son plus stable qu'un navigateur, le push-to-talk et le partage d'écran avec le son. Elle se met à jour toute seule.

## Télécharger et installer

1. Télécharge le programme d'installation
   Va sur descall.com/download et appuie sur le téléchargement pour Windows.
2. Lance le fichier
   Ouvre le programme d'installation dans ton dossier Téléchargements.
3. Connecte-toi
   À la fin de l'installation, Descall s'ouvre ; connecte-toi avec ton compte.

## Si un avertissement SmartScreen apparaît

Comme Descall est une application indépendante, Windows SmartScreen peut te demander de confirmer le programme d'installation la première fois. Appuie sur "Informations complémentaires" puis sur "Exécuter quand même".

> [!warn] Ne télécharge le programme d'installation que sur descall.com. N'exécute pas de fichiers venant d'autres sites ou envoyés par message.

## Autres appareils

- L'application iPhone et iPad est sur l'App Store. L'application Android arrive ; d'ici là, ouvre descall.com/app dans le navigateur de ton téléphone.
- Il n'y a pas d'application de bureau pour macOS ni Linux ; utilise Descall dans un navigateur sur ces ordinateurs.`,
  },

  "notifications-not-arriving": {
    title: "Je ne reçois pas de notifications",
    summary: "Vérifie les autorisations de ton appareil, les réglages de notification de Descall et les conversations en sourdine.",
    keywords: ["notifications", "pas de notification", "push", "sourdine", "alertes"],
    body: `Si les notifications de messages ou d'appels n'arrivent pas, la cause est souvent une autorisation ou une conversation en sourdine.

## Autorisations de l'appareil

1. Vérifie l'autorisation des notifications
   Sur iPhone, active-la dans **Réglages › Notifications › Descall** ; sur Android, dans la partie notifications des infos de l'application. Dans un navigateur, autorise les notifications depuis le cadenas de la barre d'adresse.
2. Vérifie Concentration et Ne pas déranger
   Un mode concentration sur ton téléphone ou ton ordinateur peut couper les notifications.

## Réglages de Descall

- Dans **Paramètres › Notifications**, vérifie que les notifications de mention sont activées.
- Si une conversation reste muette, ouvre Notifications dans son menu et choisis "Tous les messages" ou "Seulement les @mentions". Si elle est en sourdine pour un temps, appuie sur "Réactiver".
- Si tu as mis un serveur en sourdine, ses salons ne te notifient que si quelqu'un te mentionne.
- Dans l'application Windows, si tu as mis les notifications en pause par un clic droit sur l'icône Descall de la barre des tâches, retire la pause.

> Si l'"Aperçu du message" est désactivé, les notifications arrivent quand même mais sans le texte ; ce n'est pas un bug.

## Toujours rien ?

Déconnecte-toi de Descall puis reconnecte-toi. À la connexion, ton appareil est de nouveau inscrit pour les notifications.`,
  },
};
