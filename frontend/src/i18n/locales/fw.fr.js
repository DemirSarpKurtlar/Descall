/** "İlk gün planı" (first-week draft A, "fw.*"). Same keys in every fw.<locale>.js. */
export const FW_FR = {
  "addFriend": "Ajouter un ami",
  "plan": {
    "title": "Ton plan du premier jour",
    "heroPair": "{name} et toi êtes amis. Ajoutez une personne de plus à votre équipe et rejoignez le vocal ensemble ce soir.",
    "heroNoPair": "Ajoute un ami, fais venir une personne de plus dans ton équipe et rejoignez le vocal ensemble ce soir.",
    "heroDone": "Plan terminé. Ton équipe est prête pour ce soir.",
    "heroTeam": "Ton équipe est prête. Choisis une heure et rejoignez le vocal ensemble ce soir.",
    "earnedToday": "DesCoin gagnés aujourd'hui",
    "earned": "DesCoin gagnés avec le plan",
    "progress": "{done, plural, one {# étape faite} other {# étapes faites}}, encore {left}",
    "allDone": "Toutes les étapes sont faites",
    "ringAria": "{done} étapes sur {total} faites",
    "listAria": "Étapes du plan du premier jour",
    "doneAria": "fait"
  },
  "step": {
    "friend": {
      "t": "Ajoute ton ami",
      "s": "Ajoute quelqu'un que tu connais ou partage ton lien",
      "sDone": "{name} et toi êtes amis"
    },
    "first_message": {
      "t": "Envoie ton premier message",
      "s": "Dis bonjour à {name}",
      "sNoPair": "Dis bonjour à un ami",
      "sSent": "Tu as écrit à {name}, en attente de réponse",
      "sReply": "Tu as écrit à {name}, réponse reçue {ago}",
      "write": "Écrire"
    },
    "team": {
      "t": "Fais venir une troisième personne dans ton équipe",
      "s": "Qui arrive par ton lien devient ami avec toi et avec {name}",
      "sShort": "Elle devient aussi amie avec {name}",
      "sNoPair": "Qui arrive par ton lien devient ton ami",
      "sDone": "Votre équipe compte trois personnes"
    },
    "voice": {
      "t": "Rejoignez le vocal ce soir",
      "s": "Choisis une heure, on préviendra aussi {name}",
      "sNoPair": "Choisis une heure pour ce soir",
      "planned": "{time} · {name} sera prévenu",
      "plannedTomorrow": "Demain {time} · {name} sera prévenu",
      "sDone": "Vous étiez ensemble en vocal"
    },
    "reach": {
      "t": "Télécharge l'app Windows",
      "s": "Notifications en arrière-plan, rejoins le vocal en un clic",
      "download": "Télécharger",
      "sDone": "L'app de bureau est installée"
    }
  },
  "link": {
    "cap": "Ton lien",
    "copy": "Copier",
    "copied": "Copié",
    "aria": "Ton lien d'équipe",
    "none": "Ton lien est en préparation"
  },
  "share": {
    "cap": "Partager",
    "wa": "WhatsApp",
    "ig": "Instagram",
    "qr": "Code QR",
    "qrShort": "QR",
    "other": "Plus",
    "text": "Rejoins mon équipe sur Descall, on se retrouve en vocal ce soir :",
    "igHint": "Lien copié. Colle-le dans Instagram.",
    "qrHint": "Scanne-le avec l'appareil photo du téléphone",
    "close": "Fermer"
  },
  "live": {
    "opens": "{n, plural, one {Ton lien a été ouvert # fois.} other {Ton lien a été ouvert # fois.}}",
    "signingUp": "Quelqu'un est en train de s'inscrire.",
    "joined": "{name} a rejoint grâce à ton lien.",
    "none": "Personne n'a encore ouvert ton lien."
  },
  "fof": {
    "title": "Des gens que {name} connaît",
    "friendOf": "Ami de {name}",
    "friendOfMutual": "Ami de {name} · {n, plural, one {# serveur en commun} other {# serveurs en commun}}",
    "mutual": "{n, plural, one {# serveur en commun} other {# serveurs en commun}}",
    "withServer": "Avec {name} sur {server}",
    "serverShort": "{server}",
    "add": "Ajouter",
    "requested": "Envoyée",
    "addAria": "Ajouter {name} en ami"
  },
  "team": {
    "title": "Ton équipe",
    "name": "Équipe du soir",
    "ready": "Toi et {name} · prêts pour un vocal de groupe",
    "readyMany": "Toi, {names} · prêts pour un vocal de groupe",
    "solo": "Ajoute un ami pour lancer ton équipe",
    "createGroup": "Créer le groupe",
    "openGroup": "Ouvrir le groupe",
    "groupLink": "Copier le lien d'invitation du groupe",
    "groupLinkCopied": "Lien d'invitation du groupe copié",
    "seat": "Place libre"
  },
  "pair": {
    "online": "{name} est en ligne",
    "onStart": "En ce moment sur la page Démarrer",
    "here": "En ce moment sur Descall",
    "offline": "{name} est hors ligne",
    "offlineSub": "Laisse un message pour ce soir",
    "call": "Appeler en vocal",
    "message": "Message"
  },
  "remind": {
    "today": "Aujourd'hui {time}",
    "tomorrow": "Demain {time}",
    "line": "Vocal avec {name} · me prévenir 15 min avant",
    "aria": "Me prévenir 15 minutes avant",
    "cancel": "Annuler le plan",
    "hourAria": "Vocal à {time}"
  },
  "toast": {
    "joined": "{name} a rejoint ton équipe",
    "signingUp": "Quelqu'un s'inscrit avec ton lien",
    "planFrom": "{name} a choisi {time} pour le vocal",
    "planCancelled": "{name} a annulé le plan de ce soir",
    "reminder": "Le vocal avec {name} commence à {time}",
    "copied": "Lien copié",
    "groupCreated": "Groupe Équipe du soir créé",
    "step": {
      "friend": "Ton premier ami · +{n} DesCoin",
      "first_message": "Ton premier message · +{n} DesCoin",
      "team": "Votre équipe compte trois personnes · +{n} DesCoin",
      "voice": "Ensemble en vocal · +{n} DesCoin",
      "reach": "App de bureau · +{n} DesCoin"
    }
  },
  "err": {
    "generic": "Une erreur s'est produite. Réessaie.",
    "plan": "Impossible d'enregistrer le plan.",
    "group": "Impossible de créer le groupe.",
    "copy": "Impossible de copier le lien.",
    "noPair": "Ajoute d'abord un ami."
  }
};
