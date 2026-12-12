/** Yönetici bildirimleri ("admn.*"): admin panel bell, inbox and Bildirimler card. Same keys in every admn.<locale>.js; kind / label / withMore mirror backend/i18n/adminNotify.js. */
export const ADMN_DE = {
  "kind": {
    "reportNew": {
      "name": "Neue Meldungen",
      "title": "Neue Meldung",
      "body": "Grund: {reason}."
    },
    "reportUrgent": {
      "name": "Dringende Meldungen",
      "title": "Dringende Meldung",
      "body": "Grund: {reason}. Bitte sofort prüfen."
    },
    "reportHot": {
      "name": "Häufig gemeldete Konten",
      "title": "Häufig gemeldetes Konto",
      "body": "Ein Konto hat {count, plural, one {# offene Meldung} other {# offene Meldungen}}."
    },
    "queueOverdue": {
      "name": "Überfällige Meldungen",
      "title": "Meldungen warten zu lange",
      "body": "{count, plural, one {# Meldung hat} other {# Meldungen haben}} die Antwortzeit überschritten."
    },
    "appealNew": {
      "name": "Sperreinsprüche",
      "title": "Neuer Sperreinspruch",
      "body": "Ein gesperrter Nutzer hat Einspruch eingelegt."
    },
    "flaggedContent": {
      "name": "Markierte Nachrichten",
      "title": "Markierte Nachricht",
      "body": "Der Inhaltsfilter hat eine Nachricht markiert."
    },
    "mediaBlockedCsam": {
      "name": "Blockiertes Missbrauchsmaterial mit Kindern",
      "title": "Dringend: blockierter Upload",
      "body": "Die automatische Prüfung hat einen sexuellen Upload, der Minderjährige zeigen könnte, blockiert und in Quarantäne verschoben. Das Konto wartet auf eine dringende Prüfung."
    },
    "mediaFlagged": {
      "name": "Markierte Medien",
      "title": "Markiertes Medium",
      "body": "Die automatische Prüfung hat ein Bild oder Video markiert. Es wartet in der Medien-Warteschlange der Moderation."
    },
    "feedbackNew": {
      "name": "Neues Feedback",
      "title": "Neues Feedback",
      "body": "Ein Nutzer hat neues Feedback gesendet."
    },
    "feedbackReply": {
      "name": "Feedback-Antworten",
      "title": "Antwort auf Feedback",
      "body": "Ein Nutzer hat in einem Feedback-Verlauf geantwortet."
    },
    "errorSpike": {
      "name": "Fehleranstiege",
      "title": "Fehleranstieg",
      "body": "{count, plural, one {# Client-Fehler} other {# Client-Fehler}} in den letzten {minutes} Minuten."
    },
    "errorIssueSpike": {
      "name": "Wiederholte Fehler",
      "title": "Ein Fehler wiederholt sich",
      "body": "Derselbe Fehler trat in 10 Minuten {count, plural, one {# Mal} other {# Mal}} auf."
    },
    "errorRegression": {
      "name": "Regressionen",
      "title": "Behobener Fehler ist zurück",
      "body": "Ein als behoben markiertes Problem ist wieder aufgetreten ({platform})."
    },
    "dbBreakerOpen": {
      "name": "Datenbank-Schutzschalter",
      "title": "Datenbank unter Last",
      "body": "Der Datenbank-Schutzschalter hat ausgelöst. Anfragen werden zurückgehalten."
    },
    "dbBreakerRecovered": {
      "name": "Datenbank-Erholung",
      "title": "Datenbank erholt",
      "body": "Der Datenbank-Schutzschalter ist wieder geschlossen."
    },
    "jobFailed": {
      "name": "Fehlgeschlagene Jobs",
      "title": "Hintergrundjob fehlgeschlagen",
      "body": "Job {job} ist fehlgeschlagen."
    },
    "voiceQualityDrop": {
      "name": "Sprachqualität",
      "title": "Sprachqualität gesunken",
      "body": "Die Qualität der Sprachverbindungen liegt unter dem üblichen Niveau."
    },
    "maintenanceStarted": {
      "name": "Wartungsbeginn",
      "title": "Wartung gestartet",
      "body": "Ein Wartungsfenster ist jetzt aktiv."
    },
    "maintenanceEnded": {
      "name": "Wartungsende",
      "title": "Wartung beendet",
      "body": "Das Wartungsfenster ist vorbei."
    },
    "nodesAlert": {
      "name": "Servernetz",
      "title": "Servernetz-Warnung",
      "body": "{node}."
    },
    "perfRegression": {
      "name": "Leistung",
      "title": "Leistungsrückgang",
      "body": "{metric} auf {platform} ist um {pct} % schlechter geworden."
    },
    "rateLimitStorm": {
      "name": "Ratenlimit-Sturm",
      "title": "Ratenlimit-Sturm",
      "body": "{count, plural, one {# Anfrage wurde} other {# Anfragen wurden}} in 10 Minuten begrenzt."
    },
    "stepUpFailures": {
      "name": "Fehlgeschlagene Admin-Bestätigung",
      "title": "Falsche Admin-Codes",
      "body": "{count, plural, one {# falscher Bestätigungscode} other {# falsche Bestätigungscodes}} für einen Admin in 15 Minuten."
    },
    "tokenAlert": {
      "name": "Admin-Token",
      "title": "Admin-Token-Warnung",
      "body": "Admin-Token: {token}."
    },
    "accessBanSpike": {
      "name": "Zugriffssperren-Treffer",
      "title": "Mehr Zugriffssperren-Treffer",
      "body": "Zugriffssperren haben in 10 Minuten {count, plural, one {# Versuch} other {# Versuche}} blockiert."
    },
    "antibotAlert": {
      "name": "Verdächtige Aktivität",
      "title": "Verdächtige DesCoin-Aktivität",
      "body": "{count, plural, one {# neuer Fall} other {# neue Fälle}} zu prüfen."
    },
    "signupSuspicious": {
      "name": "Verdächtige Registrierungen",
      "title": "Verdächtige Registrierung",
      "body": "Ein neues Konto zeigt Warnsignale."
    },
    "signupSurge": {
      "name": "Registrierungsanstiege",
      "title": "Registrierungsanstieg",
      "body": "{count, plural, one {# neues Konto} other {# neue Konten}} in der letzten Stunde."
    },
    "economyBigGrant": {
      "name": "Große Vergaben",
      "title": "Große DesCoin-Vergabe",
      "body": "Ein Admin hat {amount} DesCoin vergeben."
    },
    "shop2SetLive": {
      "name": "Shop-Sets",
      "title": "Shop-Set ist live",
      "body": "Ein geplantes Shop-Set wurde veröffentlicht."
    },
    "premiumPaymentFailed": {
      "name": "Fehlgeschlagene Zahlungen",
      "title": "Zahlung fehlgeschlagen",
      "body": "Eine Descall+-Zahlung ist fehlgeschlagen."
    },
    "premiumRefund": {
      "name": "Rückerstattungen",
      "title": "Rückerstattung",
      "body": "Eine Descall+-Zahlung wurde erstattet."
    },
    "premiumWebhookFailed": {
      "name": "Zahlungsereignisse",
      "title": "Zahlungsereignis fehlgeschlagen",
      "body": "Ein Ereignis des Zahlungsanbieters konnte nicht verarbeitet werden."
    },
    "auditAnomaly": {
      "name": "Ungewöhnliche Admin-Aktivität",
      "title": "Ungewöhnliche Admin-Aktivität",
      "body": "{rule} ({count, plural, one {# Aktion} other {# Aktionen}})."
    },
    "auditChainBroken": {
      "name": "Integrität des Aktionsprotokolls",
      "title": "Integrität des Aktionsprotokolls",
      "body": "Die Kettenprüfung des Aktionsprotokolls ist fehlgeschlagen."
    },
    "kvkkRequest": {
      "name": "Datenanfragen",
      "title": "Neue Datenanfrage",
      "body": "Ein Nutzer hat eine Anfrage zu personenbezogenen Daten (KVKK) gestellt."
    },
    "staffChanged": {
      "name": "Mein Zugriff",
      "title": "Dein Admin-Zugriff wurde geändert",
      "body": "Deine Panel-Bereiche wurden aktualisiert."
    },
    "staffAdded": {
      "name": "Admin-Rolle",
      "title": "Du bist jetzt Admin",
      "body": "Du hast Zugriff auf das Admin-Panel."
    },
    "healthDigest": {
      "name": "Statusbericht (alle 3 Stunden)",
      "title": "Statusbericht: {state}",
      "body": "Datenbank {db} · Server {server} · Website {site} · {errors, plural, one {# Fehler} other {# Fehler}} in der letzten Stunde · {online, plural, one {# Verbindung} other {# Verbindungen}} jetzt"
    },
    "platformDown": {
      "name": "Kritische Ausfälle",
      "title": "Kritisch: {part} ist ausgefallen",
      "body": "Seit {minutes, plural, one {# Minute} other {# Minuten}} keine Antwort. Bitte sofort prüfen."
    },
    "platformRecovered": {
      "name": "Ausfall behoben",
      "title": "{part} läuft wieder",
      "body": "Nach etwa {minutes, plural, one {# Minute} other {# Minuten}} wieder da."
    },
    "test": {
      "name": "Test",
      "title": "Testbenachrichtigung",
      "body": "Admin-Benachrichtigungen erreichen dieses Gerät."
    }
  },
  "label": {
    "reason": {
      "harassment": "Belästigung",
      "hate_speech": "Hassrede",
      "threats": "Drohungen",
      "spam": "Spam",
      "scam": "Betrug",
      "impersonation": "Identitätsmissbrauch",
      "nsfw": "Anstößige Inhalte",
      "doxxing": "Doxxing",
      "self_harm": "Selbstverletzung",
      "child_safety": "Kinderschutz",
      "other": "Sonstiges"
    },
    "node": {
      "pcDown": "Der PC-Knoten ist ausgefallen",
      "kvFull": "Key Value ist fast voll",
      "kvDown": "Key Value ist nicht erreichbar",
      "render90": "Render-Speicher bei 90 %",
      "test": "Testwarnung",
      "bootstrap": "Der PC hat seine Knoteneinstellungen abgerufen"
    },
    "token": {
      "new_ip": "Neue IP-Adresse",
      "new_country": "Neues Land",
      "burst": "Plötzlich viele Anfragen"
    },
    "rule": {
      "ban_burst": "Viele Sperren in kurzer Zeit",
      "timeout_burst": "Viele Timeouts in kurzer Zeit",
      "denied_repeat": "Wiederholte Zugriffsverweigerungen",
      "economy_burst": "Viele Wirtschaftsaktionen in kurzer Zeit",
      "sensitive_reads": "Viele Zugriffe auf sensible Inhalte"
    },
    "state": {
      "ok": "alles in Ordnung",
      "warn": "etwas braucht Aufmerksamkeit",
      "down": "etwas ist ausgefallen"
    },
    "db": {
      "ok": "in Ordnung",
      "slow": "langsam",
      "busy": "unter Last",
      "down": "nicht erreichbar"
    },
    "server": {
      "ok": "in Ordnung",
      "busy": "überlastet",
      "down": "ein Knoten ist ausgefallen"
    },
    "site": {
      "ok": "erreichbar",
      "slow": "langsam",
      "down": "nicht erreichbar"
    },
    "part": {
      "database": "Datenbank (Supabase)",
      "api": "Server (API)",
      "site": "Website (descall.com)",
      "storage": "Dateispeicher"
    }
  },
  "withMore": "{text} (+{count} weitere)",
  "severity": {
    "info": "Info",
    "warning": "Warnung",
    "critical": "Kritisch"
  },
  "ui": {
    "bell": "Admin-Benachrichtigungen",
    "bellUnread": "Admin-Benachrichtigungen, {count} ungelesen",
    "inbox": "Posteingang",
    "settings": "Einstellungen",
    "close": "Schließen",
    "empty": "Noch keine Admin-Benachrichtigungen.",
    "loadFailed": "Benachrichtigungen konnten nicht geladen werden.",
    "retry": "Erneut versuchen",
    "markAll": "Alle als gelesen markieren",
    "open": "Bereich öffnen",
    "memoryOnly": "Die gespeicherte Liste ist noch nicht bereit: Diese Liste wird beim Serverneustart geleert.",
    "prefsTitle": "Benachrichtigungen",
    "prefsHint": "Wähle, welche Admin-Ereignisse dein Telefon und das Panel erreichen. Kritische Ereignisse kommen auch in Ruhezeiten an.",
    "notReady": "Benachrichtigungseinstellungen können noch nicht gespeichert werden: Ein Datenbank-Update steht aus. Bis dahin gelten die Standardwerte.",
    "masterPush": "Telefon- und Browser-Benachrichtigungen",
    "masterInApp": "Benachrichtigungen im Panel",
    "colPush": "Telefon",
    "colInApp": "Panel",
    "quietTitle": "Ruhezeiten",
    "quietHint": "In diesen Stunden keine Telefon-Benachrichtigungen, außer bei kritischen Ereignissen.",
    "quietOn": "Ruhezeiten verwenden",
    "quietStart": "Von",
    "quietEnd": "Bis",
    "save": "Speichern",
    "saving": "Wird gespeichert",
    "saved": "Gespeichert",
    "saveFailed": "Speichern fehlgeschlagen",
    "test": "Testbenachrichtigung senden",
    "testSent": "Testbenachrichtigung gesendet",
    "testFailed": "Testbenachrichtigung konnte nicht gesendet werden",
    "kindsTitle": "Ereignisse",
    "newToast": "Neue Admin-Benachrichtigung"
  }
};
