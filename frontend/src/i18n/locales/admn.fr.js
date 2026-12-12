/** Yönetici bildirimleri ("admn.*"): admin panel bell, inbox and Bildirimler card. Same keys in every admn.<locale>.js; kind / label / withMore mirror backend/i18n/adminNotify.js. */
export const ADMN_FR = {
  "kind": {
    "reportNew": {
      "name": "Nouveaux signalements",
      "title": "Nouveau signalement",
      "body": "Motif : {reason}."
    },
    "reportUrgent": {
      "name": "Signalements urgents",
      "title": "Signalement urgent",
      "body": "Motif : {reason}. À examiner maintenant."
    },
    "reportHot": {
      "name": "Comptes très signalés",
      "title": "Compte très signalé",
      "body": "Un compte a {count, plural, one {# signalement ouvert} other {# signalements ouverts}}."
    },
    "queueOverdue": {
      "name": "File de signalements en retard",
      "title": "Signalements en attente trop longue",
      "body": "{count, plural, one {# signalement a dépassé} other {# signalements ont dépassé}} le délai de réponse."
    },
    "appealNew": {
      "name": "Recours contre les bannissements",
      "title": "Nouveau recours contre un bannissement",
      "body": "Un utilisateur banni a envoyé un recours."
    },
    "flaggedContent": {
      "name": "Messages signalés par le filtre",
      "title": "Message signalé par le filtre",
      "body": "Le filtre de contenu a signalé un message."
    },
    "mediaBlockedCsam": {
      "name": "Contenu pédocriminel bloqué",
      "title": "Urgent : envoi bloqué",
      "body": "Le contrôle automatique a bloqué et mis en quarantaine un envoi sexuel pouvant impliquer des mineurs. Le compte attend un examen urgent."
    },
    "mediaFlagged": {
      "name": "Médias signalés",
      "title": "Média signalé",
      "body": "Le contrôle automatique a signalé une image ou une vidéo. Elle attend dans la file Médias du bureau de modération."
    },
    "feedbackNew": {
      "name": "Nouveaux retours",
      "title": "Nouveau retour",
      "body": "Un utilisateur a envoyé un nouveau retour."
    },
    "feedbackReply": {
      "name": "Réponses aux retours",
      "title": "Réponse à un retour",
      "body": "Un utilisateur a répondu dans une discussion de retour."
    },
    "errorSpike": {
      "name": "Pics d'erreurs",
      "title": "Pic d'erreurs",
      "body": "{count, plural, one {# erreur client} other {# erreurs client}} au cours des {minutes} dernières minutes."
    },
    "errorIssueSpike": {
      "name": "Erreurs répétées",
      "title": "Une erreur se répète",
      "body": "La même erreur s'est produite {count, plural, one {# fois} other {# fois}} en 10 minutes."
    },
    "errorRegression": {
      "name": "Régressions",
      "title": "Une erreur résolue est revenue",
      "body": "Un problème marqué comme résolu est réapparu ({platform})."
    },
    "dbBreakerOpen": {
      "name": "Disjoncteur de la base de données",
      "title": "Base de données sous charge",
      "body": "Le disjoncteur de la base de données s'est ouvert. Les requêtes sont retenues."
    },
    "dbBreakerRecovered": {
      "name": "Rétablissement de la base de données",
      "title": "Base de données rétablie",
      "body": "Le disjoncteur de la base de données s'est refermé."
    },
    "jobFailed": {
      "name": "Tâches en échec",
      "title": "Échec d'une tâche de fond",
      "body": "La tâche {job} a échoué."
    },
    "voiceQualityDrop": {
      "name": "Qualité vocale",
      "title": "Baisse de la qualité vocale",
      "body": "La qualité des connexions vocales est inférieure à la normale."
    },
    "maintenanceStarted": {
      "name": "Début de maintenance",
      "title": "Maintenance commencée",
      "body": "Une fenêtre de maintenance est active."
    },
    "maintenanceEnded": {
      "name": "Fin de maintenance",
      "title": "Maintenance terminée",
      "body": "La fenêtre de maintenance est terminée."
    },
    "nodesAlert": {
      "name": "Réseau de serveurs",
      "title": "Alerte du réseau de serveurs",
      "body": "{node}."
    },
    "perfRegression": {
      "name": "Performance",
      "title": "Régression de performance",
      "body": "{metric} sur {platform} s'est dégradé de {pct} %."
    },
    "rateLimitStorm": {
      "name": "Tempête de limitations",
      "title": "Tempête de limitations",
      "body": "{count, plural, one {# requête a été limitée} other {# requêtes ont été limitées}} en 10 minutes."
    },
    "stepUpFailures": {
      "name": "Échecs de vérification admin",
      "title": "Codes admin incorrects",
      "body": "{count, plural, one {# code de vérification incorrect} other {# codes de vérification incorrects}} pour un admin en 15 minutes."
    },
    "tokenAlert": {
      "name": "Jeton admin",
      "title": "Alerte de jeton admin",
      "body": "Jeton admin : {token}."
    },
    "accessBanSpike": {
      "name": "Blocages d'accès",
      "title": "Hausse des blocages d'accès",
      "body": "Les interdictions d'accès ont bloqué {count, plural, one {# tentative} other {# tentatives}} en 10 minutes."
    },
    "antibotAlert": {
      "name": "Activité suspecte",
      "title": "Activité DesCoin suspecte",
      "body": "{count, plural, one {# nouveau cas} other {# nouveaux cas}} à examiner."
    },
    "signupSuspicious": {
      "name": "Inscriptions suspectes",
      "title": "Inscription suspecte",
      "body": "Un nouveau compte présente des signaux d'alerte."
    },
    "signupSurge": {
      "name": "Hausses des inscriptions",
      "title": "Hausse des inscriptions",
      "body": "{count, plural, one {# nouveau compte} other {# nouveaux comptes}} au cours de la dernière heure."
    },
    "economyBigGrant": {
      "name": "Gros dons",
      "title": "Gros don de DesCoin",
      "body": "Un admin a donné {amount} DesCoin."
    },
    "shop2SetLive": {
      "name": "Sets de boutique",
      "title": "Set de boutique en ligne",
      "body": "Un set de boutique programmé a été publié."
    },
    "premiumPaymentFailed": {
      "name": "Paiements échoués",
      "title": "Paiement échoué",
      "body": "Un paiement Descall+ a échoué."
    },
    "premiumRefund": {
      "name": "Remboursements",
      "title": "Remboursement",
      "body": "Un paiement Descall+ a été remboursé."
    },
    "premiumWebhookFailed": {
      "name": "Événements de paiement",
      "title": "Échec d'un événement de paiement",
      "body": "Un événement du prestataire de paiement n'a pas pu être traité."
    },
    "auditAnomaly": {
      "name": "Activité admin inhabituelle",
      "title": "Activité admin inhabituelle",
      "body": "{rule} ({count, plural, one {# action} other {# actions}})."
    },
    "auditChainBroken": {
      "name": "Intégrité du journal des actions",
      "title": "Intégrité du journal des actions",
      "body": "La vérification de la chaîne du journal des actions a échoué."
    },
    "kvkkRequest": {
      "name": "Demandes de données",
      "title": "Nouvelle demande de données",
      "body": "Un utilisateur a déposé une demande sur ses données personnelles (KVKK)."
    },
    "staffChanged": {
      "name": "Mon accès",
      "title": "Ton accès admin a changé",
      "body": "Tes sections du panneau ont été mises à jour."
    },
    "staffAdded": {
      "name": "Rôle admin",
      "title": "Tu es maintenant admin",
      "body": "Tu as accès au panneau d'administration."
    },
    "healthDigest": {
      "name": "Rapport d'état (toutes les 3 heures)",
      "title": "Rapport d'état : {state}",
      "body": "Base de données {db} · Serveur {server} · Site {site} · {errors, plural, one {# erreur} other {# erreurs}} dans la dernière heure · {online, plural, one {# connexion} other {# connexions}} maintenant"
    },
    "platformDown": {
      "name": "Pannes critiques",
      "title": "Critique : {part} est en panne",
      "body": "Aucune réponse depuis {minutes, plural, one {# minute} other {# minutes}}. À vérifier maintenant."
    },
    "platformRecovered": {
      "name": "Panne terminée",
      "title": "{part} fonctionne à nouveau",
      "body": "Rétabli après environ {minutes, plural, one {# minute} other {# minutes}}."
    },
    "test": {
      "name": "Test",
      "title": "Notification de test",
      "body": "Les notifications admin arrivent sur cet appareil."
    }
  },
  "label": {
    "reason": {
      "harassment": "Harcèlement",
      "hate_speech": "Discours haineux",
      "threats": "Menaces",
      "spam": "Spam",
      "scam": "Arnaque",
      "impersonation": "Usurpation d'identité",
      "nsfw": "Contenu explicite",
      "doxxing": "Divulgation d'informations personnelles",
      "self_harm": "Automutilation",
      "child_safety": "Sécurité des enfants",
      "other": "Autre"
    },
    "node": {
      "pcDown": "Le nœud PC est hors ligne",
      "kvFull": "Key Value est presque plein",
      "kvDown": "Key Value est injoignable",
      "render90": "La mémoire Render est à 90 %",
      "test": "Alerte de test",
      "bootstrap": "Le PC a récupéré ses réglages de nœud"
    },
    "token": {
      "new_ip": "Nouvelle adresse IP",
      "new_country": "Nouveau pays",
      "burst": "Pic de requêtes"
    },
    "rule": {
      "ban_burst": "Beaucoup de bannissements en peu de temps",
      "timeout_burst": "Beaucoup de mises en sourdine en peu de temps",
      "denied_repeat": "Refus d'accès répétés",
      "economy_burst": "Beaucoup d'actions économiques en peu de temps",
      "sensitive_reads": "Nombreuses consultations sensibles"
    },
    "state": {
      "ok": "tout va bien",
      "warn": "un point demande votre attention",
      "down": "quelque chose est en panne"
    },
    "db": {
      "ok": "opérationnelle",
      "slow": "lente",
      "busy": "sous charge",
      "down": "injoignable"
    },
    "server": {
      "ok": "opérationnel",
      "busy": "en difficulté",
      "down": "un nœud est hors ligne"
    },
    "site": {
      "ok": "en ligne",
      "slow": "lent",
      "down": "hors ligne"
    },
    "part": {
      "database": "Base de données (Supabase)",
      "api": "Serveur (API)",
      "site": "Site (descall.com)",
      "storage": "Stockage des fichiers"
    }
  },
  "withMore": "{text} (+{count} de plus)",
  "severity": {
    "info": "Info",
    "warning": "Avertissement",
    "critical": "Critique"
  },
  "ui": {
    "bell": "Notifications admin",
    "bellUnread": "Notifications admin, {count} non lues",
    "inbox": "Boîte de réception",
    "settings": "Réglages",
    "close": "Fermer",
    "empty": "Pas encore de notifications admin.",
    "loadFailed": "Impossible de charger les notifications.",
    "retry": "Réessayer",
    "markAll": "Tout marquer comme lu",
    "open": "Ouvrir la section",
    "memoryOnly": "La liste enregistrée n'est pas encore prête : cette liste se vide au redémarrage du serveur.",
    "prefsTitle": "Notifications",
    "prefsHint": "Choisis quels événements admin arrivent sur ton téléphone et dans le panneau. Les événements critiques arrivent aussi pendant les heures calmes.",
    "notReady": "Les réglages de notifications ne peuvent pas encore être enregistrés : une mise à jour de la base de données est en attente. Les valeurs par défaut s'appliquent pour l'instant.",
    "masterPush": "Notifications sur le téléphone et le navigateur",
    "masterInApp": "Notifications dans le panneau",
    "colPush": "Téléphone",
    "colInApp": "Panneau",
    "quietTitle": "Heures calmes",
    "quietHint": "Aucune notification sur le téléphone pendant ces heures, sauf les événements critiques.",
    "quietOn": "Utiliser les heures calmes",
    "quietStart": "De",
    "quietEnd": "À",
    "save": "Enregistrer",
    "saving": "Enregistrement",
    "saved": "Enregistré",
    "saveFailed": "Échec de l'enregistrement",
    "test": "Envoyer une notification de test",
    "testSent": "Notification de test envoyée",
    "testFailed": "Impossible d'envoyer la notification de test",
    "kindsTitle": "Événements",
    "newToast": "Nouvelle notification admin"
  }
};
