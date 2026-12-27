# Changelog

## 1.3.4 – 27.12.2026

- Sicherheit gehärtet: `localhost`-Origins in Produktion aus CORS entfernt, HTML-Escaping in ausgehenden E-Mails vervollständigt, Eingabegrenzen für Urlaubszeiträume/Feiertagsjahre sowie zusätzliche Rate-Limits ergänzt, Account-Löschung vollständig bereinigt und bekannte Abhängigkeitslücken (`axios`, `vite`, `parse5`, `semver`) behoben
- Gemeinsame SMTP-Drossel: maximal 25 Empfänger je 10 Minuten, davon höchstens 20 für Digest-Mails; To/CC/BCC zählen mit und Verbrauch bleibt über Neustarts erhalten
- Manueller Digest läuft mit Statusanzeige im Hintergrund; Timer wartet bei größeren Verteilern ohne Zeitlimit auf den gedrosselten Versand

- Betreuungs-Mail zeigt zusätzlich die Kennzahlen des gesamten Folgejahres; deutlich hervorgehobene Zeiträume grenzen Ausblick und Gesamtjahr voneinander ab

- Verwundbare tar/node-gyp-Installationskette durch das integrierte SQLite-Modul aus Node >= 22.13 ersetzt; bestehende Datenbankdateien bleiben unverändert nutzbar
- React Router und cross-spawn auf korrigierte Versionen aktualisiert
- Admin-Button zum manuellen Versand der Betreuungs-Mail ergänzt, mit Bestätigung, Schutz vor Doppelversand und Anzeige der Mailanzahl

- Monatliche Betreuungs-Mail mit kompakten Kennzahlen, gruppierten offenen Tagen und getrenntem Ausblick ins Folgejahr innerhalb der nächsten sechs Monate
- E-Mail-Footer verkleinert; Kalender- und Einstellungslinks öffnen direkt den passenden Kalender und das gewählte Jahr

- „Passwort vergessen?“ ergänzt: einmaliger E-Mail-Link (30 Minuten gültig), Hinweis auf den Benutzernamen und Abmeldung bestehender Sitzungen nach dem Zurücksetzen

- Irreführende Meldung „Sitzung abgelaufen“ bei abgelehnten Anmeldungen und falschen aktuellen Passwörtern verhindert
- Login gegen verspätete Statusantworten abgesichert und Speicherung der Sitzung im Browser vor dem Öffnen des Kalenders geprüft
- Verständliche Hinweise für falsche Anmeldedaten, unbestätigte E-Mail-Adressen und blockierte Login-Cookies ergänzt

## 1.3.3 – 07.11.2026

- Sidepanel durch engere Kartenabstände, weniger Innenabstand und kompaktere Desktop-Formularfelder verdichtet
- Kalenderleiste mit Jahresauswahl und Kennzahlen sowie Monatsüberschriften kompakter gesetzt und von der Desktop-Schriftvergrößerung ausgenommen
- Schrift im Sidepanel kompakter und unabhängig von der automatischen Desktop-Vergrößerung dargestellt
- Typografische Hierarchie im Sidepanel vereinheitlicht: Feldbezeichnungen und Fließtext kleiner als die Abschnittsüberschriften
- Kennzahl „Gemeinsam“ für gleichzeitig eingetragenen Urlaub beider Eltern ergänzt, einschließlich gemeinsamer Netto-Urlaubstage und Hinweis im Release-Popup
- Kalenderansicht auf großen Bildschirmen verbreitert und Bedienelemente besser lesbar gemacht
- Einheitliche, kompakte Tageszeilen mit mindestens 20 sichtbaren Tagen auf üblichen Desktopbildschirmen; weitere Tage sind bei Bedarf scrollbar
- Tageszahlen, Kinderpunkte und Wochentage übersichtlich auf einer gemeinsamen Mittellinie angeordnet; Feiertagsnamen ohne Überlagerung platziert
- Textkontrast automatisch an individuelle Kalenderfarben angepasst und Wochentage ohne störende Kästchen dargestellt
- Hoverinfos nach Klicks und bei fehlgeschlagenem Speichern sofort aktualisiert; feste Breite und stabiler Hoverrahmen verhindern Positionssprünge
- Aktive Zeile und Monatsspalte durch ein deutliches Fadenkreuz und hervorgehobene Überschriften markiert
- Sidebar bei jedem normalen Seitenaufruf eingeklappt gestartet; direkte Einstellungslinks öffnen weiterhin das passende Panel
- Überbreite Formularfelder im Sidepanel korrigiert und Admin-Log-Filter an die tatsächliche Panelbreite angepasst
- Release-Version in der isolierten Laufzeitkopie korrigiert und Deployment-Test um den Vergleich von Frontend- und Backend-Version erweitert
- Indirekte Backend-Abhängigkeiten einschließlich Sicherheitskorrektur für follow-redirects aktualisiert

## 1.3.2 – 24.10.2026

- Automatischen Linux-Deployment-Test mit echtem systemd, Dienstbenutzer, Dateirechten, Login, Neustart, Digest und Monitoring ergänzt
- Bekannte Schwachstellen in Backend, Router und Build-Abhängigkeiten durch Updates behoben
- Anonyme Feedback-Anfragen und Registrierungen begrenzt; Login-Limits gegen gefälschte Proxy-Header abgesichert
- Anmeldedaten und Anfragegrößen begrenzt und Passwortableitung asynchron ausgeführt
- Session-Tokens nur noch gehasht gespeichert; bestehende Sitzungen automatisch migriert
- Produktionsdienst und Monitoring auf isolierten Systembenutzer mit restriktiven Dateirechten umgestellt
- Content-Security-Policy und konfigurierbare Netzwerkbindung ergänzt

## 1.3.1 – 09.10.2026

- Jahresübergreifende Schulferien vollständig übernommen, damit etwa Weihnachten 2026/2027 in Niedersachsen auch im Januar sichtbar bleibt
- Ferienkorrektur einheitlich auf Jahresansicht, Betreuungslücken und Digest-Auswertung angewendet

## 1.3.0 – 19.09.2026

- Einmaligen, mobil optimierten „Was ist neu?“-Hinweis für neue Releases ergänzt
- Mobile Monatsnavigation über Jahresgrenzen hinweg korrigiert
- Gesetzliche Feiertage pro Elternteil und Kind konfigurierbar gemacht; standardmäßig gelten sie für alle als freie Tage
- Urlaubstage berücksichtigen die persönliche Feiertagseinstellung, während Feiertage weiterhin keine Betreuungslücke auslösen
- Tageszahlen zusätzlich oben links in jeder Kalenderzelle eingeblendet
- Mobile „Mehr“-Navigation in der Seitenleiste und unteren Navigationsleiste repariert
- Serverseitigen Zugriffsschutz aller Admin-Einstellungen mit Regressionstest abgesichert
- Hoverinformationen für reine Feiertage ohne zusätzliche Einträge ausgeblendet
- Warnungs-Kachel klickbar gemacht und unbetreute Tage in einer kompakten Liste dargestellt

## 1.2.0

- Tägliche Betriebsüberwachung mit Healthcheck, API-Fehlerquote, Speicherplatz- und Digest-Prüfung sowie E-Mail-Alarm und Entwarnung ergänzt
- Datenschutzfreundliche automatische Bereinigung für abgelaufene Sessions, Verifikationen, Einladungen und technische Laufdaten ergänzt
- Monitoring-Status im Adminbereich sichtbar gemacht und Aufbewahrungsfristen dokumentiert
- Sichtbare Datums- und Uhrzeitangaben in Wizard, Fehlerbericht, Digest- und Adminstatus auf deutsches Format vereinheitlicht
- Landingpage als inhaltlicher OnePager für berufstätige Eltern ausgebaut, mobil verbessert und SEO deutlich erweitert
- Öffentlichen Feedback-Dialog in App und Landingpage ergänzt, mobil optimiert und mit E-Mail-Versand verknüpft
- Feedback-Versand robuster gemacht: Reply-To-Fallback, alternativer Empfänger und bessere Protokollierung im Admin-Log
- Build- und Revisionsanzeige im Footer verbessert, Backend- und Frontend-Versionen synchronisiert und falschen Update-Hinweis behoben
- Matomo-Loader abgesichert, damit fehlende lokale Tracking-Dateien keine Browserfehler mehr auslösen
- Admin-Log dauerhaft für 90 Tage gespeichert und Admin-Benachrichtigungen für neue Kalender ergänzt
- Einladungen verbessert: Empfängeradresse sichtbar, Owner erhält CC bei E-Mail-Einladungen
- Registrierung und Verifikation verbessert: direkte Verifikationslinks sowie sauberer Re-Register-Prozess für unverifizierte Konten
- CI aktualisiert: GitHub Actions auf aktuelle Versionen angehoben und Test-Expectations bereinigt

## 1.1.0

- Einladungslinks führen zuverlässig in den App-/Login-Flow statt auf die öffentliche Startseite
- Alte `/?invite=...`-Links bleiben nutzbar und werden automatisch korrekt weitergereicht
- Empfängeradresse bei E-Mail-Einladungen in der Einladungsliste ergänzt
- Mobile Login- und Registrierungsfelder für iPhones optimiert, damit Safari die Ansicht nicht unerwartet vergrößert
- E-Mail-Bestätigungslink robuster gemacht und erneute Registrierungen unverifizierter Konten verbessert
- Automatische Bereinigung unverifizierter Konten nach sieben Tagen ergänzt
- Erkennung neuer Deployments mit Hinweis `Update verfügbar` im Footer ergänzt
- Produktionsstart ohne gültige `PUBLIC_BASE_URL` verhindert

## 1.0.1

- Domain- und SEO-Konfiguration im Frontend zentralisiert, einschließlich generierter `index.html`, `robots.txt` und `sitemap.xml`
- Landingpage als OnePager für berufstätige Eltern mit Fokus auf kostenlose Ferienbetreuungsplanung ausgebaut
- Admin-Log um Suche, Ereignisfilter und Meta-Ansicht erweitert
- Kalender-Layering verbessert, damit Tooltips und Overlays zuverlässig über der Oberfläche liegen
- Öffentliche Texte konsequent auf die Ich-Form umgestellt

## 0.2.0

- Admin: SMTP-Konfiguration direkt in der App speichern (verschlüsselt) + Testmail
- Admin: Instanz-Kennzahlen um Sessions, Einladungen, offene E-Mails und SMTP-Status erweitert
- Admin: Diagnoseexport als JSON ohne Secrets oder Tokens ergänzt
- Admin: Schreibgeschützte Datenbankansicht ergänzt
- Registrierung: Verifikationsmails nutzen gespeicherte SMTP-Konfiguration
- Passwortregel: Mindestlänge von 10 auf 8 Zeichen reduziert
- Profil: E-Mail-Adresse ändern mit Bestätigungslink
- Profil: Konto inkl. Kalender und gespeicherter Daten im Profil löschen (Self-Service)
- Admin: Neue Benutzer können nicht mehr als Admin angelegt werden (nur Bootstrap-Admin)
- Kalender: Mitgliederliste im Teilen-Tab + Freigaben entfernen (Owner)
- Setup: Hinweis im Einrichtungs-Wizard ergänzt (ohne Kalender-Name wird automatisch ein zufälliger Link erstellt)

## 0.1.0

- Open Signup (Registrierung) mit E-Mail-Verifikation (SMTP über Environment Variablen)
- Link-basierte Kalender-Einladungen mit Rollen (Owner/Editor/Viewer)
- Rollen-basierte Schreibrechte (Viewer = read-only)
- Sidebar-UX verbessert (Tablet), neuer Tab "Teilen" und neuer Bereich "Profil"
- Legende zeigt angelegte Kinder automatisch
