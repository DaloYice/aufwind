# Aufwind – Fitness für jeden Einstieg

Fitness-PWA für den Hausgebrauch: tägliche Challenges für jeden Einstieg und ein persönliches Trainingszentrum mit Plan, Kalender, Ausdaueranalyse, Körperwerten, Ernährung, Tagebuch, Statistik und Berichten. Kein Konto, keine Werbung. Die Daten bleiben auf dem Gerät.

> Aufwind ist kein Medizinprodukt und stellt keine Diagnosen oder Trainingsfreigaben. Eine rechtliche Prüfung (z. B. DSGVO) hat nicht stattgefunden.

## Online
https://aufwind-4er.pages.dev/ (Cloudflare Pages; jeder Push auf `main` geht sofort live)

## Starten und prüfen
- Lokal: `start.bat` oder `npm start` → http://localhost:8080. `server.mjs` bildet die Pages Functions (Abgleich, Push-Abos) im Arbeitsspeicher nach und setzt dieselben Sicherheits-Kopfzeilen wie `_headers`.
- Unit-Tests: `npm test` (`node --test tests/*.test.mjs`)
- Browser-Durchläufe über Chrome im Headless-Modus:
  - `node tools/smoke-road.mjs . <ausgabe> <breite> [light]`: Plan, Kalender, Import, Rolle/Laufen, Tagebuch, Statistik, Erinnerungen, Datenschutz, offline, Barrierefreiheit, „Alle Daten löschen“
  - `node tools/smoke.mjs . <ausgabe> 412`: Onboarding, Familienprofile
  - `node tools/sync-smoke.mjs . <ausgabe>`: Abgleich zwischen zwei Geräten
- Barrierefreiheit: `tools/a11y-audit.js` prüft je Seite:
  - Namen und Beschriftungen;
  - Tippflächen ab 24 × 24 px;
  - Textkontrast 4,5 : 1 (großer Text 3 : 1);
  - doppelte IDs, Überschrift.

  Mit `A11Y_DETAIL=1` listet der Lauf die Fundstellen.

## Bereiche
- **Heute:** Check-in mit Bereitschaft und Belastungsampel, Tagesplan, Challenges morgens und abends, Schnellaktionen.
- **Training:** Übungsbibliothek mit Figuren und Muskelgruppen, geführter Player mit Timer, Tönen und Sprachansage.
  - Road to 5K: Phasen, Kriterien, Belastungstests.
  - Kalender: Tag, Woche, Monat, Jahr; verschieben, krank, Urlaub, eigene Termine, ICS-Export.
  - Rolle: Watt- und Pulsverläufe, FTP-Zonen, Vergleich, Zwift-Export.
  - Laufen: Geh-Lauf-Timer, Pace, Laufanteil, Schuhe.
- **Körper:** Gewicht mit 7-Tage-Schnitt und Zwischenzielen, weitere Maße, Ernährung und Trinken.
  - Tagebuch mit Beschwerdekarte (34 Stellen, Muster ohne Diagnose) und Muskelkarte.
- **Auswertung:** Statistik mit Zeiträumen, Vergleich und Heatmap; Wochen-, Monats- und Jahresbericht als Druck-PDF; Meilensteine und Chronik; Fortschritt und Abzeichen.
- **Konto:** Import (Strava-Dateien und -Export: FIT, TCX, GPX, CSV, ZIP – lokal, mit Vorschau und Erkennung von Doppelten), Profil, Erinnerungen, Geräte-Abgleich, Sicherung, Löschen.

## Architektur
- Vanilla JS mit ES-Modulen, kein Build-Schritt, keine Laufzeit-Abhängigkeiten. Schrift Archivo (OFL, `fonts/`), QR-Codes mit qrcode-generator (MIT, `vendor/`).
- **`js/core/`:** Geschäftslogik ohne DOM, einzeln getestet:
  - `road.js`: Plan, Sicherheitsregeln, Bereitschaft
  - `calendar.js`: Tagesstatus
  - `endurance.js`: Zonen, NP, Entkopplung, Pace
  - `importers.js`: FIT/TCX/GPX/CSV/ZIP
  - `body.js`, `food.js`, `journal.js`: Beschwerden, Muster, Muskelbelastung
  - `stats.js`: Kennzahlen, Berichte, Meilensteine
  - `remind.js`: Erinnerungsregeln, auch vom Push-Worker genutzt
  - `syncdata.js`: Zusammenführen
- **`js/views/`:** Oberflächen der Bereiche. `js/app.js` regelt Routing, Navigation und die übrigen Seiten.
- **Datenzugriff:**
  - `js/store.js`: `localStorage` (`aufwind:v1`) mit Migration beim Laden.
  - `js/db.js`: IndexedDB für Verläufe importierter Einheiten.
- **Service Worker `sw.js`:** Network-First mit Cache-Liste (`tests/assets.test.mjs` prüft, dass jede JS-Datei darin steht). Offline laufen Start, Player, Timer, Dokumentieren, Gewicht und Tagesform.
- **Server (Cloudflare):**
  - `functions/api/sync/[id].js`: Abgleich, nur Chiffretext
  - `functions/api/push.js`: Push-Abos
  - `push/`: Worker `aufwind-push`, Cron alle 5 Minuten

## Daten
- Profil mit Einheiten (`sessions`), Übungsprotokoll (`exLog`), Check-ins, Messwerten (`logs`), Körperzielen (`body`), Ernährung (`food`), Kalender (`cal`), Plan (`road`), Tagebuch (`diary`), Beschwerden (`pains`), Schuhen und Erinnerungen (`notify`).
- Messwerte tragen Wert, Einheit, Datum, Uhrzeit und Quelle (manuell, importiert, berechnet, geschätzt), Importe zusätzlich Importzeitpunkt und Datei.
- Löschen erfolgt als Markierung mit Zeitstempel (`removed`, `removedAt`). So bleibt ein Löschen auch nach dem Abgleich bestehen und lässt sich rückgängig machen.

## Berechnungen (Auszug)
- **Gewicht:** 7-Tage-Schnitt über die Messwerte der letzten 7 Tage. Ein Zwischenziel gilt als erreicht, sobald der Schnitt aus mindestens 3 Werten es erreicht.
- **Bereitschaft:** 100 minus feste Abzüge je Antwort im Check-in; ohne Check-in „unbekannt“.
  - Ampel rot bei Krankheit oder akuten Beschwerden.
  - Ab 8/10 auf der Beschwerdekarte heute keine Belastung.
- **Rolle:** Zonen nach Coggan (Anteil der FTP).
  - Normalized Power über 30-Sekunden-Schnitt.
  - Entkopplung Leistung zu Puls: erste gegen zweite Hälfte, ab 20 Minuten.
- **Laufen:** Pace ab 200 m, schneller als 2:30 /km gilt als Messfehler. Gehanteil aus Kadenz, sonst aus der Geschwindigkeit (als geschätzt markiert).
- **Statistik:**
  - Konstanz: Anteil voller Wochen mit mindestens 2 Trainingstagen, ab der ersten Einheit.
  - Plan: absolviert, angepasst oder ausgelassen; Ruhe-, Urlaubs- und Krankheitstage zählen nicht als verpasst.
- **Beschwerden:** Abklärung empfohlen bei
  - 3 Tagen in 14 Tagen,
  - Stärke ab 7/10,
  - 3 steigenden Einträgen,
  - Dauer über mehrere Tage.

Die Bereiche zeigen jeweils unter „So wird gerechnet“, wie ihre Werte entstehen.

## Datenschutz und Sicherheit
- **Gespeichert:** auf dem Gerät (Browser-Speicher und IndexedDB). Ohne Abgleich verlassen keine Gesundheitsdaten das Gerät.
- **Geräte-Abgleich:** Ende-zu-Ende verschlüsselt (AES-GCM, Schlüssel aus dem Verbindungscode). Der Server sieht nur Chiffretext.
- **Push-Erinnerungen:** Der Server speichert Push-Endpunkt, Zeitzone, Vornamen, Uhrzeiten, Ruhezeit und je Erinnerungsart die Tage bzw. Wochentage – keine Gesundheitswerte. Die Eingaben werden serverseitig geprüft (`cleanEntries`); nur bekannte Push-Dienste sind erlaubt.
- **Kopfzeilen** (`_headers`):
  - Content-Security-Policy: nur eigene Skripte, keine eingebetteten Skripte, `frame-ancestors 'none'`;
  - `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `Permissions-Policy`.
- **Eingaben:** Texte werden beim Anzeigen maskiert (`esc`). Importdateien werden nur lokal gelesen und geprüft.
- **Deine Rechte in der App:**
  - Export aller Daten (JSON, mit Verläufen);
  - einzelne Einträge löschen;
  - Profil löschen;
  - „Alle Daten auf diesem Gerät löschen“, wahlweise mit der Server-Kopie des Abgleichs und der Abmeldung des Push-Abos.

## Einrichtung Cloudflare (einmalig)
1. Workers KV: Namespace `aufwind-sync` anlegen.
2. Pages-Projekt: KV-Bindung `AUFWIND_SYNC` setzen und neu ausrollen.
3. Push: siehe `push/README.md`. Dazu gehören die VAPID-Schlüssel und `npx wrangler deploy` im Ordner `push/`.

> Für Installation und Offline-Betrieb auf dem Handy braucht es HTTPS (oder localhost).
