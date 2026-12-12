/** Adminbereich › System ("sysx.*"). Same keys in every sysx.<locale>.js. */
export const SYSX_DE = {
  "title": "System",
  "backupBtn": "Backup herunterladen",
  "restartBtn": "Sicherer Neustart",
  "close": "Schließen",
  "cancel": "Abbrechen",
  "retry": "Erneut versuchen",
  "loading": "Wird geladen…",
  "saving": "Wird gespeichert…",
  "system": "System",
  "pct": "{n} %",
  "pctDec": "{n} %",
  "people": "{n} Personen",
  "sec": "{n} s",
  "bytes": "{n} {unit}",
  "pausedAt": "{n} % pausiert",
  "ver": {
    "front": "Frontend {v}",
    "server": "Server {c}",
    "local": "lokal",
    "host": "Render · online seit {t}",
    "hostLocal": "Server · online seit {t}"
  },
  "time": {
    "dh": "{d} T {h} Std.",
    "hm": "{h} Std. {m} Min.",
    "m": "{m} Min."
  },
  "ago": {
    "now": "gerade eben",
    "m": "vor {n} Min.",
    "h": "vor {n} Std.",
    "d": "vor {n} T",
    "mShort": "{n} Min.",
    "hShort": "{n} Std.",
    "dShort": "{n} T"
  },
  "level": {
    "ok": "Normal",
    "warn": "Hoch",
    "bad": "Kritisch",
    "unknown": "Wird gemessen"
  },
  "tile": {
    "cpu": "Prozessor",
    "cores": "{n} Kerne",
    "mem": "Speicher (RSS)",
    "ofMb": "/ {n} MB",
    "lag": "Event-Loop",
    "p99": "p99 {n} ms",
    "lagUnit": "ms Verzögerung",
    "sockets": "Verbundene Sockets",
    "edgeN": "{n} Edge",
    "live": "live",
    "db": "Datenbank",
    "supabase": "Supabase",
    "dbDown": "Keine Antwort",
    "dbUnit": "ms Antwort",
    "uptime": "Laufzeit"
  },
  "memAlert": {
    "title": {
      "warn": "Hohe Speicherauslastung",
      "bad": "Speicher kritisch",
      "peak": "Speicherspitze heute"
    },
    "body": {
      "warn": "Der Server nutzt {rss} / {limit} MB ({pct} %); seit {min} Minuten liegt er bei {sustained} % oder mehr.",
      "bad": "Der Server nutzt {rss} / {limit} MB ({pct} %). Ist der Speicher voll, startet der Server neu und alle Verbindungen brechen ab.",
      "peak": "Im Moment normal ({pct} %), heute aber bis {peak} %."
    },
    "advice": "Stelle den Instance Type bei Render auf Standard ({gb} GB) um.",
    "watch": "Noch nichts zu tun; wenn es wieder passiert, einen größeren Plan erwägen.",
    "plan": "Render-Plan öffnen"
  },
  "flags": {
    "title": "Feature-Flags",
    "count": "{n} Flags",
    "history": "Änderungsverlauf",
    "historyTitle": "Verlauf der Flag-Änderungen",
    "historySub": "Jede Flag-Änderung, wer sie gemacht hat und warum. Zeile anklicken, um das Flag zu öffnen.",
    "openAria": "Einstellungen von {name} öffnen",
    "toggleAria": "{name} ein- oder ausschalten",
    "tipTitle": "Zeile anklicken",
    "tipBody": "Plattform, Prozentsatz und nur fürs Team; jede Änderung landet im Verlauf und lässt sich mit einem Klick zurücknehmen."
  },
  "col": {
    "flag": "Flag",
    "scope": "Bereich",
    "reach": "Rollout"
  },
  "flag": {
    "iosGlass": { "name": "iOS Liquid Glass", "desc": "iPhone- und Android-App", "long": "Glasoberfläche der iPhone- und Android-App" },
    "desktopGlass": { "name": "Desktop Liquid Glass", "desc": "Desktop und Web", "long": "Oberfläche für Desktop und Web" },
    "presenceScoped": { "name": "Eingeschränkte Online-Liste", "desc": "Notschalter", "long": "der Online-Status geht nur an Freunde und gemeinsame Server" },
    "bootDiet": { "name": "Leichter Start beim Wiederverbinden", "desc": "Notschalter", "long": "eine unveränderte Freundesliste wird beim Wiederverbinden nicht erneut gesendet" },
    "edgeRealtime": { "name": "Edge Realtime", "desc": "Cloudflare", "long": "Echtzeitverbindungen über Cloudflare" }
  },
  "reach": {
    "all": "Alle",
    "staff": "Team",
    "partial": "Teilweise",
    "off": "Aus"
  },
  "platform": {
    "web": "Web",
    "electron": "Desktop",
    "ios": "iOS",
    "android": "Android",
    "all": "Alle"
  },
  "mode": {
    "off": "Aus",
    "staff": "Nur Team",
    "rollout": "Schrittweise",
    "all": "Alle",
    "rolloutPct": "Schrittweise {n} %"
  },
  "drawer": {
    "status": "Status",
    "platforms": "Plattformen",
    "separateFlag": "{name} · eigenes Flag",
    "serverWide": "Dieses Flag gilt serverweit: nur aus oder für alle.",
    "percent": "Rollout-Anteil",
    "approx": "Etwa {n} / {total} Nutzer · fest nach Nutzer-ID, ändert sich beim Neuladen nicht",
    "staff": "Immer an (Team)",
    "staffEdge": "Team-Nutzer (auf jeder Plattform)",
    "add": "Hinzufügen",
    "addStaff": "Person zum Team hinzufügen",
    "removeStaff": "@{name} entfernen",
    "searchPh": "Benutzername suchen",
    "noResults": "Niemand gefunden",
    "staffChip": "Team",
    "reason": "Grund (wird im Prüfprotokoll gespeichert)",
    "reasonPh": "Schreib, warum du es änderst",
    "autoRollback": "Automatisch innerhalb von 15 Min. zurücknehmen, wenn die Fehlerrate 2 % übersteigt",
    "tryFirst": "Vor dem Speichern mit meinem eigenen Konto testen",
    "tryClientOnly": "Testen mit dem eigenen Konto geht nur bei App-Flags",
    "tryNow": "Mit meinem Konto testen",
    "tried": "Nur in deinen geöffneten Apps eingeschaltet. Prüfe es und veröffentliche dann für alle.",
    "publishNow": "Jetzt veröffentlichen",
    "save": "Speichern und veröffentlichen",
    "guardOn": "Automatische Rücknahme überwacht · bis {time}",
    "history": "Änderungsverlauf",
    "historyMemory": "Der Verlauf liegt vorerst im Speicher; ein Serverneustart löscht ihn.",
    "emptyHistory": "Noch keine Änderungen",
    "now": "Aktuell",
    "revert": "Hierzu zurück",
    "reverted": "zurückgenommen",
    "autoReverted": "automatisch zurückgenommen",
    "unknownState": "Keine Details"
  },
  "edge": {
    "title": "Edge Realtime (Cloudflare)",
    "masterAria": "Hauptschalter für Edge Realtime",
    "bridgeOpen": "Brücke verbunden",
    "bridgeDown": "Brücke getrennt",
    "bridgeNone": "Brücke nicht eingerichtet",
    "stats": "{n} Edge-Sockets · {p} % des Verkehrs",
    "legendAll": "Alle Sockets",
    "legendEdge": "Edge-Sockets",
    "days": "{n} Tage",
    "chartAria": "Höchstzahl verbundener Sockets und Edge-Sockets der letzten 14 Tage",
    "chartEmpty": "Noch keine Messungen",
    "stageLabel": "Rollout-Phase",
    "platforms": "Plattformen",
    "team": "Team-Nutzer",
    "teamValue": "{n} Personen · auf jeder Plattform"
  },
  "stage": {
    "shadow": "Schatten",
    "team": "Team",
    "p5": "5 %",
    "p25": "25 %",
    "p50": "50 %",
    "p100": "100 %"
  },
  "kill": {
    "title": "Notschalter",
    "orderLabel": "Sortierung",
    "order": {
      "area": "Nach Bereich",
      "state": "Nach Zustand"
    },
    "planned": "Geplant: {range}",
    "plannedActive": "Wartung läuft: {range}",
    "noPlan": "Keine geplante Wartung · Wartungsseite"
  },
  "group": {
    "chat": "Chat",
    "account": "Konten und Nachrichten",
    "media": "Sprache und Video",
    "maintenance": "Wartung",
    "cut": "Gerade aus",
    "normal": "Alles andere"
  },
  "sw": {
    "chatFrozen": "Chat einfrieren",
    "translateEnabled": "Nachrichtenübersetzung",
    "slowModeSeconds": "Langsamer Modus",
    "slower": "Langsamen Modus verringern",
    "faster": "Langsamen Modus erhöhen",
    "registrationEnabled": "Neue Registrierungen",
    "dmEnabled": "Direktnachrichten",
    "groupCreationEnabled": "Gruppen erstellen",
    "voice": "Sprache",
    "video": "Video",
    "screen": "Bildschirm",
    "media": "Sprache · Video · Bildschirm",
    "maintenanceMode": "Wartungsmodus"
  },
  "state": {
    "on": "An",
    "off": "Aus"
  },
  "cut": {
    "apply": "Anwenden",
    "reasonPh": "Warum machst du das? Es landet im Prüfprotokoll.",
    "chatFrozen": { "title": "Chat einfrieren?", "body": "Niemand kann Nachrichten senden; Admins sind nicht betroffen. Ein Klick macht es rückgängig." },
    "translateEnabled": { "title": "Nachrichtenübersetzung ausschalten?", "body": "Die Übersetzen-Schaltflächen werden ausgeblendet und es werden keine neuen Übersetzungen erstellt; Nachrichten sind nicht betroffen." },
    "maintenanceMode": { "title": "Wartungsmodus einschalten?", "body": "Nutzer sehen den Wartungsbildschirm. Für geplante Arbeiten die Wartungsseite verwenden." },
    "registrationEnabled": { "title": "Neue Registrierungen schließen?", "body": "Es werden keine neuen Konten angelegt; bestehende Konten sind nicht betroffen." },
    "dmEnabled": { "title": "Direktnachrichten ausschalten?", "body": "Niemand kann neue Direktnachrichten senden; Serverkanäle funktionieren weiter." },
    "groupCreationEnabled": { "title": "Gruppen erstellen ausschalten?", "body": "Neue Gruppen sind nicht möglich; bestehende Gruppen funktionieren weiter." },
    "voice": { "title": "Sprache ausschalten?", "body": "Sprachanrufe und Sprachkanäle starten nicht." },
    "video": { "title": "Video ausschalten?", "body": "Kameras gehen nicht an; Sprachanrufe laufen weiter." },
    "screen": { "title": "Bildschirmfreigabe ausschalten?", "body": "Keine neue Bildschirmfreigabe startet." }
  },
  "lim": {
    "title": "Limits",
    "reset": "Auf Standard zurücksetzen",
    "resetTitle": "Limits auf Standard zurücksetzen?",
    "resetBody": "Nachrichtenlänge 2.000, Anfragelimit aus, 60 Nachrichten pro Minute. Lässt sich rückgängig machen.",
    "maxMessageLength": "Nachrichtenlänge",
    "rateLimitGlobalMs": "Anfragelimit",
    "maxMessagesPerMinute": "Nachrichten pro Minute",
    "unit": {
      "maxMessageLength": "Zeichen",
      "rateLimitGlobalMs": "ms",
      "maxMessagesPerMinute": "Nachrichten"
    },
    "default": "Standard {n}",
    "off": "Aus",
    "invalid": "Der Wert muss zwischen {min} und {max} liegen."
  },
  "bc": {
    "title": "Rundruf",
    "history": "Verlauf · {n}",
    "historyTitle": "Letzte Rundrufe",
    "ph": "Sofortige Mitteilung an alle schreiben…",
    "preview": "Vorschau",
    "send": "Senden",
    "last": "Letzter Rundruf {date} · {n} Personen erreicht",
    "none": "Noch keine Rundrufe",
    "noText": "Text nicht gespeichert",
    "more": "Gezielt und geplant:",
    "toAnnouncements": "Ankündigungen",
    "toLivePopup": "Live-Pop-up",
    "previewTitle": "So sehen es die Nutzer",
    "sendTitle": "An alle senden?",
    "reach": "Gerade sind {n} Personen online; alle sehen es sofort.",
    "seen": "Was Nutzer sehen",
    "seenNote": "Erscheint in der App als Hinweis für 8 Sekunden. Wer offline ist, sieht ihn nicht.",
    "desktop": "Desktop und Web",
    "phone": "Telefon",
    "notice": "Server: {text}",
    "sendN": "An {n} Personen senden"
  },
  "bk": {
    "title": "Backup und Filter",
    "last": "Letztes Backup {date}",
    "none": "Noch kein Backup · jetzt herunterladen",
    "filterMoved": "Der Wortfilter ist jetzt unter Moderation"
  },
  "rs": {
    "title": "Server sicher neu starten?",
    "sub": "{n} verbundene Sockets · {e} Edge · Render-Dienst {svc} · erwartete Ausfallzeit {min}-{max} s",
    "subNoSvc": "{n} verbundene Sockets · {e} Edge · erwartete Ausfallzeit {min}-{max} s",
    "step": {
      "stop": { "t": "Neue Verbindungen stoppen", "d": "Der Render-Health-Check meldet 'draining'" },
      "notify": { "t": "Nutzer informieren", "d": "Die App zeigt einen Streifen mit {n} s Countdown", "dSkip": "Der Streifen erscheint ohne Countdown" },
      "drain": { "t": "Sockets leeren", "d": "{n} → 0 · Edge-Clients wechseln nicht zum Hauptserver" },
      "backup": { "t": "Speicher-Backup erstellen", "d": "Allgemeiner Chat, Einstellungen, Protokollauszug · wird heruntergeladen", "dSkip": "Diesmal wird kein Backup heruntergeladen" },
      "exit": { "t": "Prozess neu starten", "d": "Render startet einen neuen Prozess, Clients verbinden sich selbst neu" }
    },
    "time": {
      "now": "sofort",
      "drain": "~20 s",
      "exit": "~40 s",
      "download": "Download",
      "skipped": "übersprungen"
    },
    "backupFirst": "Zuerst Backup herunterladen",
    "notifyTeam": "Team benachrichtigen",
    "skipCountdown": "Countdown überspringen",
    "reason": "Grund (Pflicht, wird im Prüfprotokoll gespeichert)",
    "reasonPh": "z. B. Speicher über 900 MB, Verdacht auf Leck",
    "typeLabel": "Zum Bestätigen {word} eingeben",
    "confirmWord": "NEUSTART",
    "go": "Leeren und neu starten",
    "downloading": "Backup wird heruntergeladen…",
    "preview": "Was Nutzer sehen",
    "recent": "Letzte Neustarts",
    "cause": {
      "admin": "Admin",
      "deploy": "Deployment",
      "auto": "automatisch",
      "first": "erster Start"
    },
    "deploy": "Render-Deployment {v}",
    "downtime": "{n} s Ausfall",
    "noHistory": "Noch keine Neustarts erfasst",
    "noHistoryTable": "Der Verlauf erscheint, sobald die Datenbanktabelle eingerichtet ist",
    "maintWarn": "Geplante Wartung am {date}. Wenn es nicht dringend ist, trifft das Warten auf dieses Fenster weniger Nutzer.",
    "running": "Wird geleert; die Schritte laufen nacheinander.",
    "waiting": "Der Server ist aus, warte auf den neuen Prozess…",
    "back": "Der Server ist zurück · {n} s Ausfall",
    "active": "läuft",
    "done": "fertig",
    "left": "noch {n}"
  },
  "strip": {
    "text": "Neustart läuft, wir sind gleich zurück",
    "reconnecting": "Verbindung wird wiederhergestellt…"
  },
  "toast": {
    "undo": "Rückgängig",
    "undone": "Rückgängig gemacht",
    "saved": "Gespeichert",
    "noChange": "Keine Änderung",
    "flagOn": "{name} eingeschaltet",
    "flagOff": "{name} ausgeschaltet",
    "flagSaved": "{name} veröffentlicht",
    "restored": "{name} auf den früheren Stand zurückgesetzt",
    "stage": "Edge-Phase: {stage}",
    "switched": "{name}: {state}",
    "slow": "Langsamer Modus: {n} s",
    "limits": "Limit gespeichert",
    "limitsReset": "Limits auf Standard zurückgesetzt",
    "backup": "Backup heruntergeladen · {size}",
    "broadcast": "An {n} Personen gesendet",
    "rollback": "Die Fehlerrate stieg; {name} wurde automatisch zurückgenommen"
  },
  "err": {
    "generic": "Etwas ist schiefgelaufen. Versuch es erneut.",
    "load": "Die Systemdaten konnten nicht geladen werden.",
    "stepUp": "Für diese Aktion ist ein Bestätigungscode nötig.",
    "reason": "Ein Grund ist erforderlich.",
    "percent": "Ein schrittweiser Rollout muss zwischen 1 % und 99 % liegen.",
    "serverWide": "Dieses Flag ist serverweit: nur aus oder für alle.",
    "noStaff": "Füge für „Nur Team“ mindestens eine Person hinzu.",
    "noPlatform": "Wähle mindestens eine Plattform.",
    "confirm": "Der Bestätigungstext stimmt nicht.",
    "running": "Ein Neustart läuft bereits.",
    "stale": "Diese Einstellung hat sich seitdem erneut geändert.",
    "alreadyUndone": "Diese Änderung wurde bereits zurückgenommen.",
    "permission": "Du hast keinen Zugriff auf diesen Bereich.",
    "textLong": "Eine Mitteilung darf höchstens 500 Zeichen haben."
  }
};
