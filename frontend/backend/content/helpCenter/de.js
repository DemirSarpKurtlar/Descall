"use strict";

/** Hilfe-Center Startartikel, Deutsch. Übersetzt aus tr.js. */

module.exports = {
  "microphone-not-heard": {
    title: "Man hört mein Mikrofon nicht",
    summary: "Wenn deine Freunde dich nicht hören, liegt es meist am falschen Gerät oder an einer ausgeschalteten Berechtigung.",
    keywords: ["mikrofon", "mic", "kein ton", "hören mich nicht", "berechtigung"],
    body: `Wenn deine Freunde dich nicht hören, liegt es meist am falschen Gerät oder an einer ausgeschalteten Berechtigung. Mit den folgenden Schritten löst du die meisten Fälle in wenigen Minuten.

## Probiere zuerst das

1. Prüfe, ob du stummgeschaltet bist
   Das Mikrofonsymbol im Bereich unten links darf nicht durchgestrichen sein. Falls doch, tippe einmal darauf.
2. Wähle das richtige Mikrofon
   Wähle unter **Einstellungen › Sprache & Video › Geräte** dein Mikrofon aus und drücke dann "Geräte aktualisieren".

> Ist dein gespeichertes Mikrofon nicht angeschlossen, wechselt Descall zum Standardmikrofon und sagt dir das mit einem kurzen Hinweis.

## Mikrofon testen

1. Starte den Mikrofontest
   Drücke auf derselben Seite "Test starten". Bewegt sich der Pegel beim Sprechen, empfängt Descall deine Stimme. Mit "Dich selbst hören" hörst du dich über Kopfhörer.
2. Passe die Eingangsempfindlichkeit an
   Die Schwellenlinie sollte unter deinem Sprechpegel liegen. Wenn man dich bei leisem Sprechen verpasst, erhöhe die Empfindlichkeit.

Ist Push-to-Talk aktiv (nur in der Desktop-App), halte beim Sprechen die gewählte Taste gedrückt.

## Berechtigungen auf Handy und im Browser

Descall braucht auf deinem Handy die Berechtigung für das Mikrofon. Fehlt sie, siehst du eine Warnung, sobald du etwas mit Sprache startest.

> [!warn] Ist der Mikrofonzugriff auf dem iPhone aus, führt dich die Schaltfläche in der Warnung direkt zu den Einstellungen. Schalte den Zugriff ein und tritt dem Anruf erneut bei.

Im Browser stellst du die Mikrofonberechtigung über das Schloss in der Adressleiste auf "Zulassen". Prüfe unter Windows in **Einstellungen › Datenschutz und Sicherheit › Mikrofon**, ob Desktop-Apps das Mikrofon nutzen dürfen.

## Immer noch nicht zu hören?

Funktioniert dein Mikrofon in anderen Apps, aber nicht in Descall, schick uns eine Anfrage. Gerät und Version fügen wir automatisch hinzu.`,
  },

  "cant-hear-others": {
    title: "Ich höre einen Freund nicht oder sein Ton bricht ab",
    summary: "Hörst du jemanden gar nicht oder bricht der Ton ständig ab, prüfe zuerst deine Einstellungen und dann deine Verbindung.",
    keywords: ["kein ton", "höre nichts", "abgehackt", "bricht ab", "lautsprecher", "kopfhörer"],
    body: `Hörst du einen Freund gar nicht oder bricht seine Stimme ständig ab, prüfe zuerst die Einstellungen auf deiner Seite und dann deine Verbindung.

## Wenn du niemanden hörst

1. Prüfe, ob du taub geschaltet bist
   Das Kopfhörersymbol im Bereich unten links darf nicht durchgestrichen sein.
2. Wähle den richtigen Lautsprecher
   Wähle unter **Einstellungen › Sprache & Video › Geräte** deinen Lautsprecher oder Kopfhörer und drücke "Testton abspielen". Hörst du ihn, stimmt die Ausgabe.
3. Prüfe die Lautsprecherlautstärke
   Ist die Lautstärke auf derselben Seite sehr niedrig, erhöhe sie. Auf dem iPhone stellst du die Lautstärke mit den Tasten des Handys ein.

## Wenn du eine Person nicht hörst

Klicke mit der rechten Maustaste auf die Person (auf dem Handy lange drücken) und prüfe ihre Lautstärke. Steht sie auf null, hast du sie stummgeschaltet; zieh den Regler nach oben.

Hört niemand im Kanal dieselbe Person, liegt es sehr wahrscheinlich an ihrem Mikrofon. Schick ihr den Artikel [Man hört mein Mikrofon nicht](/de/articles/microphone-not-heard).

## Wenn der Ton abbricht

- Descall verbindet dich nach kurzen Abbrüchen automatisch neu und hält deinen Platz im Sprachkanal.
- Ist dein WLAN schwach, geh näher an den Router oder versuche eine Kabelverbindung.
- Große Downloads und VPNs können die Sprache stören; schalte sie kurz aus und versuche es erneut.
- Hält das Problem an, verlasse den Kanal und tritt erneut bei.

> Passiert es nur in einem bestimmten Netz (Schule, Arbeit), schränkt dieses Netz vielleicht Sprachanrufe ein. Schreib das in deine Anfrage.`,
  },

  "screen-share-no-audio": {
    title: "Kein Ton bei der Bildschirmübertragung",
    summary: "Hören Zuschauer deine Bildschirmübertragung nicht, liegt es meist daran, was dein System oder Browser unterstützt.",
    keywords: ["bildschirm teilen", "stream ton", "systemton", "ton teilen"],
    body: `Sehen Zuschauer deine Übertragung, hören aber nichts, liegt es meist daran, was dein Gerät unterstützt.

## In der Windows-App

Die Descall-App für Windows sendet auch den Ton des geteilten Bildschirms oder Fensters. Dafür brauchst du **Windows 10 (Version 2004 oder neuer)** oder **Windows 11**. Auf älteren Windows-Versionen wird nur das Bild geteilt, und Descall weist dich einmal darauf hin.

Der Ton des Descall-Anrufs selbst wird nicht in die Übertragung gemischt; Zuschauer hören ihre eigenen Stimmen nicht in deinem Stream.

## Im Browser

1. Starte die Übertragung
   Wähle im Freigabedialog einen Tab, ein Fenster oder den ganzen Bildschirm.
2. Schalte die Audiofreigabe ein
   Setze im Auswahlfenster des Browsers den Haken für die Audiofreigabe. Browser senden Ton am besten bei der Tab-Freigabe; bei Fenstern oder Bildschirmen gibt es die Option nicht auf jedem System.

## Auf dem Handy

Auf dem iPhone ist die Bildschirmübertragung in privaten Anrufen und Gruppenanrufen nicht verfügbar. Startest du die Übertragung am Computer, hören die Zuschauer den Ton.

> [!warn] Ist der geteilte Tab oder die App stummgeschaltet, hören auch die Zuschauer nichts. Prüfe die Lautstärke dessen, was du teilst.

Stimmt alles und es gibt trotzdem keinen Ton, beende die Übertragung und starte sie neu. Bleibt das Problem, schick uns eine Anfrage.`,
  },

  "two-step-verification": {
    title: "Zwei-Schritt-Verifizierung einschalten",
    summary: "Schütze dein Konto, indem zusätzlich zum Passwort ein Code aus einer Authenticator-App auf deinem Handy verlangt wird.",
    keywords: ["2fa", "zwei-schritt", "authenticator", "wiederherstellungscode", "sicherheit"],
    body: `Mit eingeschalteter Zwei-Schritt-Verifizierung wird bei der Anmeldung zusätzlich zum Passwort ein Code verlangt. Selbst wer dein Passwort kennt, kommt ohne den Code nicht hinein.

## Mit einer Authenticator-App einschalten

1. Öffne die Sicherheitsseite
   Drücke unter **Einstellungen › Sicherheit** in der Zeile "Authenticator-App" auf "Einrichten".
2. Scanne den QR-Code
   Öffne die Authenticator-App auf deinem Handy, füge ein neues Konto hinzu und scanne den QR-Code auf dem Bildschirm. Klappt das nicht, kopiere den Schlüssel zur manuellen Eingabe.
3. Gib den Code ein
   Tippe den 6-stelligen Code ein, der in der App unter "Descall" steht. Der Code ändert sich alle 30 Sekunden.
4. Bewahre die Wiederherstellungscodes auf
   Du siehst 10 Wiederherstellungscodes. Jeder gilt einmal und wird nicht noch einmal angezeigt; speichere sie an einem sicheren Ort.

> Hast du noch keine App, kannst du eine kostenlose wie Google Authenticator, Microsoft Authenticator oder 1Password nutzen.

## Bei der Anmeldung

Nach dem Passwort wirst du nach dem Code aus der App gefragt. "Dieses Gerät merken" überspringt den zweiten Schritt auf diesem Gerät 30 Tage lang.

> [!warn] Verlierst du dein Handy, nutze statt eines Codes einen deiner Wiederherstellungscodes. Werden sie knapp, erstelle auf derselben Seite neue.

Statt einer App kannst du die Zwei-Schritt-Verifizierung auch mit einem E-Mail-Code nutzen; ist beides aktiv, wird der App-Code verlangt.`,
  },

  "forgot-password": {
    title: "Ich habe mein Passwort vergessen",
    summary: "Nutze \"Passwort vergessen\" auf dem Anmeldebildschirm und setze mit dem Code aus deiner E-Mail ein neues Passwort.",
    keywords: ["passwort", "passwort zurücksetzen", "anmeldung geht nicht", "vergessen"],
    body: `Erinnerst du dich nicht an dein Passwort, kannst du mit einem Code an die E-Mail-Adresse deines Kontos ein neues festlegen.

## Passwort zurücksetzen

1. Öffne den Anmeldebildschirm
   Drücke "Passwort vergessen".
2. Gib dein Konto an
   Tippe deinen Benutzernamen oder die E-Mail-Adresse deines Kontos ein.
3. Gib den Code ein
   Tippe den 6-stelligen Code aus deiner E-Mail ein. Er gilt einige Minuten; kommt keine E-Mail an, sieh im Spam-Ordner nach.
4. Lege ein neues Passwort fest
   Gib dein neues Passwort zweimal ein und speichere es. Ab jetzt meldest du dich damit an.

> Warte eine Minute, bevor du einen neuen Code anforderst. Gibst du mehrmals hintereinander einen falschen Code ein, wird das Zurücksetzen eine Weile gesperrt.

## Wenn du dich mit Google oder Apple anmeldest

Hast du dein Konto mit Google oder Apple erstellt, hast du vielleicht kein Passwort. Melde dich weiter mit derselben Schaltfläche an oder füge mit "Passwort vergessen" ein Passwort hinzu.

## Wenn dein Konto keine E-Mail hat

Ältere Konten ohne E-Mail-Adresse können keinen Code erhalten. Schreib uns dann über eine Supportanfrage, die du auch ohne Anmeldung öffnen kannst; wir stellen ein paar Fragen, um zu prüfen, dass das Konto dir gehört.`,
  },

  "profile-photo-and-banner": {
    title: "Profilbild und Banner ändern",
    summary: "Ändere Profilbild und Banner vom Computer, vom Handy oder mit einem GIF.",
    keywords: ["profilbild", "avatar", "bild", "banner", "titelbild", "gif"],
    body: `Dein Profilbild und dein Banner erscheinen auf deiner Profilkarte, neben deinen Nachrichten und in Mitgliederlisten.

## Bild oder Banner ändern

1. Öffne die Profileinstellungen
   Drücke unter **Einstellungen › Profil** auf dein Profilbild oder dein Banner.
2. Wähle eine Quelle
   Wähle eine Datei auf deinem Computer, scanne den QR-Code mit dem Handy, um ein Foto von dort zu nehmen, oder wähle im GIF-Tab ein bewegtes Bild. Auf dem iPhone kannst du aus der Mediathek wählen oder ein Foto aufnehmen.
3. Zuschneiden
   Verschiebe das Bild, zoome und drehe es bei Bedarf. Die Vorschau zeigt, wie deine Profilkarte aussieht.
4. Speichern
   Prüfe die letzte Vorschau und speichere.

> Das Banner ist eine breite Fläche (3:1). Platziere das Wichtige in der Bildmitte.

## Tipps

- PNG, JPG, WebP und GIF funktionieren.
- Trägst du ein Banner aus dem Shop, wird es entfernt, sobald du ein eigenes hochlädst.
- Deine Freunde sehen die Änderung sofort; das alte Bild kann kurz im Cache bleiben.`,
  },

  "server-invite-link": {
    title: "Einen Server-Einladungslink erstellen",
    summary: "Erstelle einen befristeten oder unbegrenzten Einladungslink, damit Freunde deinem Server beitreten.",
    keywords: ["einladung", "einladungslink", "server beitreten", "link"],
    body: `Mit einem Einladungslink treten deine Freunde deinem Server mit einem Tipp bei. Du brauchst auf dem Server die Berechtigung, Einladungen zu erstellen.

## Link erstellen

1. Öffne das Einladungsfenster
   Drücke auf den Servernamen und wähle "Leute einladen".
2. Wähle die Einstellungen
   Lege fest, wie lange der Link gilt und wie oft er genutzt werden kann. Du kannst auch eine vorübergehende Mitgliedschaft vergeben.
3. Teile den Link
   Drücke auf "Einladung erstellen", kopiere oder teile dann den Link.

Der Link sieht so aus: \`descall.com/servers/join/...\`. Wer kein Konto hat, registriert sich zuerst und tritt dann direkt deinem Server bei.

## Einladungen verwalten

Im selben Fenster siehst du deine aktiven Einladungen, wie oft sie genutzt wurden und wann sie ablaufen.

> [!warn] Wer vom Server gebannt ist, kann mit einem Einladungslink nicht zurückkommen. Für öffentlich geteilte Links empfehlen wir eine Zeit- oder Nutzungsgrenze.`,
  },

  "roles-and-permissions": {
    title: "Rollen und Berechtigungen",
    summary: "Lege mit Rollen fest, wer auf deinem Server was darf, und passe einzelne Kanäle mit Kanalberechtigungen an.",
    keywords: ["rolle", "berechtigung", "moderator", "kanalberechtigung", "kategorie"],
    body: `Rollen legen fest, was Mitglieder deines Servers tun dürfen. Ein Mitglied kann mehrere Rollen haben.

## Eine Rolle erstellen

1. Öffne die Servereinstellungen
   Drücke auf den Servernamen und öffne in den Servereinstellungen den Bereich Rollen.
2. Füge eine neue Rolle hinzu
   Wähle Name und Farbe der Rolle.
3. Wähle Berechtigungen
   Schalte Berechtigungen wie Nachrichten löschen, Mitglieder kicken oder Kanäle verwalten ein oder aus.
4. Vergib die Rolle
   Klicke in der Mitgliederliste mit der rechten Maustaste auf ein Mitglied (auf dem Handy lange drücken) und füge die Rolle hinzu.

> Du kannst nur Rollen und Mitglieder unterhalb deiner höchsten Rolle verwalten. Eine Rolle mit Administratorrecht darf alles; vergib sie mit Bedacht.

## Kanalberechtigungen

Im Berechtigungsbereich der Kanaleinstellungen legst du Berechtigungen für bestimmte Rollen oder Mitglieder nur für diesen Kanal fest; so machst du einen Kanal zum Beispiel nur für eine Rolle sichtbar.

- Ein Kanal ohne eigene Berechtigungen nutzt die seiner Kategorie.
- Änderst du einen Kanal zum ersten Mal, werden die Berechtigungen der Kategorie in ihn kopiert; danach ändert sich nur dieser Kanal.
- Hat ein Mitglied mehrere Rollen, gewinnt eine Erlaubnis einer Rolle gegen das Verbot einer anderen.

Wer einen Kanal nicht sieht, sieht auch seine Nachrichten und seinen Sprachchat nicht.`,
  },

  "cancel-descall-plus": {
    title: "Wie kündige ich mein Descall+-Abo?",
    summary: "Schalte die Verlängerung aus; die Mitgliedschaft läuft bis zum Ende des Zeitraums. Abos aus App Store oder Google Play kündigst du im Store.",
    keywords: ["descall+", "abo", "kündigen", "verlängerung", "plus"],
    body: `Du kannst Descall+ jederzeit kündigen. Die Kündigung schaltet die Verlängerung aus; deine Mitgliedschaft läuft bis zum Ende des bezahlten Zeitraums.

## In Descall kündigen

1. Öffne die Mitgliedschaftsseite
   Öffne auf der Descall+-Seite "Mitgliedschaft und Boosts".
2. Kündigen
   Drücke "Kündigen" und wähle einen Grund. Vorher siehst du, wie sich das auf die Server auswirkt, die du boostest.
3. Bestätigen
   Bestätige die Kündigung. Die Seite zeigt, wann deine Mitgliedschaft endet.

Änderst du deine Meinung, kannst du die Verlängerung vor diesem Datum auf derselben Seite wieder einschalten.

## Wenn du im App Store oder bei Google Play gekauft hast

Abos aus einem App-Store werden dort verwaltet. Die Schaltfläche für den App Store führt dich direkt zu deinen Abos. Bei Google Play nutzt du **Play Store › Zahlungen und Abos**.

> Endet deine Mitgliedschaft, werden deine Server-Boosts einige Tage später entfernt, und die Serverbesitzer werden vorher informiert.

Hat dir das Descall-Team die Mitgliedschaft gegeben, musst du nicht kündigen; sie endet von selbst.`,
  },

  "earn-descoin": {
    title: "Wie verdiene ich DesCoin?",
    summary: "Verdiene DesCoin mit der täglichen Belohnung, Sprachchat, Bildschirmübertragung und Nachrichten und gib sie im Shop aus.",
    keywords: ["descoin", "coin", "verdienen", "tägliche belohnung", "shop"],
    body: `DesCoin sind die Punkte, mit denen du im Descall-Shop Kosmetik wie Banner, Avatar-Effekte und Kartenfarben kaufst. Sie lassen sich nicht in echtes Geld tauschen.

## So verdienst du

- **Tägliche Belohnung:** hol dir jeden Tag deine Belohnung. Aufeinanderfolgende Tage verlängern deine Serie und erhöhen die Belohnung.
- **Sprachchat:** du verdienst DesCoin, während du mit einem Freund oder in einem Server-Sprachkanal sprichst. Dein Mikrofon muss an sein und mindestens eine weitere Person muss da sein.
- **Bildschirmübertragung:** auch beim Teilen deines Bildschirms verdienst du.
- **Nachrichten:** bis zu 30 DesCoin pro Stunde und 60 pro Tag. Nachrichten mit mindestens zwei Buchstaben oder Ziffern zählen; derselbe Text erneut und Nachrichten öfter als alle 15 Sekunden zählen nicht.
- **Serien und Aufgaben:** Nachrichtenserien mit Freunden und die Schritte des Plans für den ersten Tag bringen ebenfalls Belohnungen.

> Für DesCoin aus Aktivität gibt es ein Tageslimit. Erreichst du es, siehst du einen kurzen Hinweis; am nächsten Tag beginnt es neu.

## Behalte dein Guthaben im Blick

Unter **Einstellungen › Wallet und Verdienst** siehst du, wie viel du heute verdient hast, wie nah du an den Limits bist, und deinen Wallet-Verlauf. Nach einem Anruf siehst du außerdem, was du darin verdient hast.`,
  },

  "delete-account": {
    title: "Wie lösche ich mein Konto?",
    summary: "Dein Konto wird sofort geschlossen und endgültig gelöscht, wenn du dich 14 Tage lang nicht anmeldest.",
    keywords: ["konto löschen", "konto schließen", "einfrieren", "dsgvo"],
    body: `Löschst du dein Konto, wird es sofort geschlossen und nach 14 Tagen endgültig gelöscht. Meldest du dich in dieser Zeit wieder an, wird das Löschen abgebrochen.

## Konto löschen

1. Öffne die Kontoverwaltung
   Gehe zu **Einstellungen › Mein Konto › Kontoverwaltung**.
2. Starte das Löschen
   Wähle "Konto löschen".
3. Bestätige
   Gib dein Passwort ein. Hast du keins (Anmeldung mit Google oder Apple), tippe zur Bestätigung deinen Benutzernamen.

Beginnt das Löschen, wirst du auf allen Geräten abgemeldet.

## Was passiert nach 14 Tagen?

- Dein Profil, deine Freundschaften, Einstellungen und Daten, die nur dir gehören, werden gelöscht.
- Nachrichten in gemeinsamen Chats bleiben unter dem Namen "Gelöschter Nutzer", damit der Verlauf anderer verständlich bleibt.
- Hast du ein Descall+-Abo, kündige es am besten vorher.

> Möchtest du vorher eine Kopie deiner Daten, lies [Wie lade ich meine Daten herunter?](/de/articles/download-my-data)

## Einfrieren statt löschen

Brauchst du nur eine Pause, nutze "Konto einfrieren" im selben Bereich. Dein Profil wird ausgeblendet; meldest du dich wieder an, geht alles dort weiter, wo du aufgehört hast.`,
  },

  "download-my-data": {
    title: "Wie lade ich meine Daten herunter?",
    summary: "Dein Profil, deine gesendeten Nachrichten und deine Einstellungen werden in einer Datei bereitgestellt.",
    keywords: ["daten herunterladen", "export", "dsgvo", "persönliche daten"],
    body: `Du kannst eine Kopie deiner Daten bei Descall als eine Datei herunterladen. So nutzt du dein Auskunftsrecht nach dem Datenschutzrecht am schnellsten.

## Export anfordern

1. Öffne die Kontoverwaltung
   Öffne unter **Einstellungen › Mein Konto › Kontoverwaltung** den Punkt "Meine Daten herunterladen".
2. Bestätige, dass du es bist
   Gib zu deiner Sicherheit dein Passwort ein. Hast du keins, gib den Code aus deiner Authenticator-App ein.
3. Speichere die Datei
   Die Datei wird heruntergeladen, sobald sie fertig ist. Auf dem iPhone speicherst du sie über das Teilen-Menü in Dateien.

## Was steht in der Datei?

- Deine Profildaten und Einstellungen
- Deine gesendeten Nachrichten (private Nachrichten, Gruppen und Serverkanäle)
- Deine Freundschaften, blockierte Personen und Mitgliedschaften
- Deine DesCoin-Bewegungen, Shop-Käufe und Abzeichen
- Feedback und Meldungen, die du gesendet hast

Die Datei ist im JSON-Format; dein Passwort, deine Authenticator-Schlüssel und Sitzungstoken sind nie enthalten.

> Du kannst bis zu 3 Exporte pro Tag anfordern. Für andere Datenschutzanliegen (Berichtigung, Widerspruch usw.) schick uns eine Supportanfrage.`,
  },

  "block-and-report": {
    title: "Jemanden blockieren und melden",
    summary: "Blockiere jemanden, der dich stört, und melde Regelverstöße unserem Team.",
    keywords: ["blockieren", "melden", "belästigung", "spam", "missbrauch"],
    body: `Du kannst jemanden blockieren, der dich stört, und Regelverstöße dem Descall-Team melden.

## Blockieren

1. Öffne das Profil
   Drücke auf den Namen oder das Profilbild der Person.
2. Blockieren
   Wähle im Menü "Blockieren" und bestätige.

Wen du blockierst, kann dir keine privaten Nachrichten und keine Freundschaftsanfragen senden. Die Blockierung hebst du unter **Einstellungen › Sicherheit › Blockierte Nutzer** auf.

## Melden

1. Öffne das Meldefenster
   Wähle im Menü des Profils "Melden".
2. Wähle einen Grund
   Wähle einen Grund wie Belästigung, Hassrede, Drohungen, Spam, Betrug, Identitätsmissbrauch, sexuelle Inhalte oder das Teilen persönlicher Daten und beschreibe kurz, was passiert ist.
3. Senden
   Deine Meldung erreicht unser Team. Die gemeldete Person sieht nicht, wer sie gemeldet hat.

> [!warn] Ist jemand in akuter Gefahr, ruf zuerst den örtlichen Notruf an. Meldungen bei Descall ersetzen keine Nothilfe.

Auf Servern können auch die Servermoderatoren Mitglieder stummschalten, kicken oder bannen.`,
  },

  "windows-app-smartscreen": {
    title: "Windows-App herunterladen und die SmartScreen-Warnung",
    summary: "Lade das Installationsprogramm von descall.com; SmartScreen fragt beim ersten Mal eventuell nach einer Bestätigung.",
    keywords: ["windows", "herunterladen", "installieren", "smartscreen", "desktop-app", "exe"],
    body: `Die Descall-App für Windows bietet stabileren Ton als der Browser, Push-to-Talk und Bildschirmübertragung mit Ton. Sie aktualisiert sich selbst.

## Herunterladen und installieren

1. Lade das Installationsprogramm herunter
   Öffne descall.com/download und drücke auf den Download für Windows.
2. Starte die Datei
   Öffne das Installationsprogramm in deinem Download-Ordner.
3. Melde dich an
   Nach der Installation öffnet sich Descall; melde dich mit deinem Konto an.

## Wenn eine SmartScreen-Warnung erscheint

Weil Descall eine unabhängige App ist, fragt Windows SmartScreen beim ersten Mal eventuell nach einer Bestätigung. Drücke in der Warnung auf "Weitere Informationen" und dann auf "Trotzdem ausführen".

> [!warn] Lade das Installationsprogramm nur von descall.com. Führe keine Dateien von anderen Seiten oder aus Nachrichten aus.

## Andere Geräte

- Die App für iPhone und iPad bekommst du im App Store. Die Android-App ist unterwegs; bis dahin öffnest du descall.com/app im Browser deines Handys.
- Für macOS und Linux gibt es keine Desktop-App; nutze Descall dort im Browser.`,
  },

  "notifications-not-arriving": {
    title: "Ich bekomme keine Benachrichtigungen",
    summary: "Prüfe die Berechtigungen deines Geräts, die Benachrichtigungseinstellungen in Descall und stummgeschaltete Chats.",
    keywords: ["benachrichtigungen", "keine benachrichtigung", "push", "stumm", "hinweise"],
    body: `Kommen keine Benachrichtigungen für Nachrichten oder Anrufe an, liegt es meist an einer Berechtigung oder einem stummgeschalteten Chat.

## Geräteberechtigungen

1. Prüfe die Benachrichtigungsberechtigung
   Schalte sie auf dem iPhone unter **Einstellungen › Mitteilungen › Descall** ein, auf Android im Bereich Benachrichtigungen der App-Info. Im Browser erlaubst du Benachrichtigungen über das Schloss in der Adressleiste.
2. Prüfe Fokus und Nicht stören
   Ein Fokusmodus auf Handy oder Computer kann Benachrichtigungen stummschalten.

## Einstellungen in Descall

- Prüfe unter **Einstellungen › Benachrichtigungen**, ob Benachrichtigungen für Erwähnungen an sind.
- Bleibt ein Chat stumm, öffne im Menü des Chats "Benachrichtigungen" und wähle "Allen Nachrichten" oder "Nur @Erwähnungen". Ist er zeitweise stumm, drücke "Ton an".
- Hast du einen Server stummgeschaltet, benachrichtigen dich seine Kanäle nur, wenn dich jemand erwähnt.
- Hast du in der Windows-App Benachrichtigungen per Rechtsklick auf das Descall-Symbol in der Taskleiste pausiert, schalte die Pause aus.

> Ist die "Nachrichtenvorschau" aus, kommen Benachrichtigungen trotzdem an, zeigen aber keinen Text; das ist kein Fehler.

## Immer noch nichts?

Melde dich bei Descall ab und wieder an. Bei der Anmeldung wird dein Gerät erneut für Benachrichtigungen registriert.`,
  },
};
