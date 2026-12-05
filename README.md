# Platzrunde ✈️ – Flugbuch & Navi

**Platzrunde** ist ein digitales Flugbuch (UL / SEP) mit **GPS-Aufzeichnung**, **automatischer Erkennung von Start, Landung,
Touch-and-Go und Full-Stop** – ohne etwas tippen zu müssen – und einem **Vollbild-Navi (Moving Map)**.

> Status: Draft / Prototyp als Web-App (PWA). Läuft im Browser auf iPhone, Android und Desktop und lässt
> sich auf dem iPhone über „Zum Home-Bildschirm“ wie eine App installieren. Später: native iOS-App (siehe Roadmap).

## Funktionen

| Bereich | Was geht schon |
|---|---|
| **Flugbuch** | Einträge mit Datum, Kennzeichen, Muster, Von/Nach, Off-Block/Start/Landung/On-Block, **Flugzeit** (Off-Block bis On-Block) und **Betriebszeit** (Start bis Landung) – Begriffe wie b4takeoff/EASA, Landungen, Touch-and-Gos, Funktion (PIC / Schulung mit **Fluglehrer** / als FI mit **Flugschüler**), Bemerkungen. Suche, manuelle Einträge, Bearbeiten, GPS-Track (KML z. B. aus b4takeoff, GPX, IGC) nachträglich an manuelle/importierte Flüge anhängen – mit Vergleich und Übernahme der erkannten Zeiten, Flugweg-Karte im Vollbild mit Höhen- und Geschwindigkeitsdiagramm (antippen → Zeitstempel, Werte und Position auf der Karte), CSV-Export (Excel), GPX-Export je Flug |
| **Startbildschirm** | Flugzeug, Gesamtzeiten, Passagier-Gültigkeit (3 Ldg/90 Tage), Stunden im Jahr, Tage seit letztem Flug, letzte Flüge und „Flug starten“ im Daumenbereich |
| **GPS-Track-Import** | Flightradar24 (KML/CSV), GPX (SkyDemon, ForeFlight, Garmin …), IGC-Logger: Track läuft durch die Flugerkennung (Start, Landungen, T&G, Off-/On-Block, Plätze) und wird mit Strecke eingetragen |
| **Einheiten** | kt/NM oder km/h/km, ft/fpm oder m/m/s – in den Einstellungen oder per Tipp auf GS/ALT im Navi |
| **CSV-Import** | Import aus b4takeoff, mein-flugbuch, UL-Flugbuch, Excel o.ä.: Trennzeichen, Zeichensatz, Kopfzeile und Spalten werden automatisch erkannt (deutsche + englische Spaltennamen), Zuordnung vor dem Import prüf- und änderbar, Vorschau, Duplikate werden übersprungen |
| **GPS-Aufzeichnung** | Start drücken, Handy ablegen. Start/Landung/T&G/Full-Stop werden erkannt, Start- und Zielplatz automatisch aus der Flugplatzdatenbank (841 Plätze in DE inkl. UL-Plätzen + Nachbarländer) ermittelt. Nach 2 min Stillstand nach der letzten Landung wird der Flug automatisch gespeichert. Full-Stop-Landung mit erneutem Start → je Flug ein eigener Eintrag (On-/Off-Block am Halt dazwischen); Touch-and-Gos bleiben im Flug, ihre Aufsetzzeiten stehen in der Bemerkung. Aufzeichnung übersteht ein Neuladen der Seite. |
| **Navi / Moving Map** | Vollbild-Karte mit GS (kt), GPS-Höhe (ft), Vario (fpm), Track (°), Flugzeug-Symbol, geflogener Track, Flugplätze und Pisten auf der Karte, **Platz antippen → Details** (Pisten, Frequenzen, Links, eigene Notizen und Anflugkarten als PDF/Bild), **schematische Platzrunde** je Landerichtung (links/rechts, Abstand, Höhe einstellbar), nächster Platz mit Kurs/Distanz, Direct-To mit Kurs/Distanz/ETE, North-Up/Track-Up, Bildschirm bleibt an (Wake Lock), Meldungen „Start erkannt“, „Touch-and-Go erkannt“ … |
| **Karten** | Grundkarte OpenTopoMap / OpenStreetMap / eigene XYZ-URL, **openAIP-Overlay** (Lufträume, Plätze, Frequenzen – eigener kostenloser API-Key), **Offline-Karten aus MBTiles** (Import aus der Dateien-App, danach ohne Internet nutzbar; transparente Karten automatisch als Overlay, deckende als Grundkarte; über die höchste Zoomstufe wird hochskaliert) |
| **openflightmaps (OFMX)** | **Direkt-Download** der aktuellen OFM-Daten (AIRAC automatisch, z. B. Deutschland: 1169 **veröffentlichte Platzrunden** mit Höhe und Pistenzuordnung, 671 An-/Abflug-/Transitrouten und Warteverfahren als Linien – `<Prc>` aus `isolated/ofmx_xx.xml`; das offizielle ZIP und die `.ofmx`-Datei enthalten sie nicht), alternativ Datei-Import, exakte Pistenschwellen, Platzrundenrichtung je Piste, **VFR-Meldepunkte** (Pflicht/Bedarf) auf der Karte und im Platzblatt, Frequenzen mit Rufzeichen, Platzhinweise und Telefon. Streaming-Parser, auch für große Regionen. Gültigkeit (AIRAC) wird angezeigt |
| **openAIP-Platzrundenrichtung** | Mit openAIP-Key wird beim Öffnen eines Platzes `runways[].turnDirection` (0 rechts, 1 links, 2 beides) abgefragt und lokal gespeichert; dient als Richtung für die schematische Platzrunde, wo OFM keine Platzrunde hat |
| **Auswertung** | **Wo ich war**: Karte aller besuchten Plätze (Größe = Landungen, Linien = geflogene Verbindungen, mit GPS-Track werden auch T&Gs am richtigen Platz gezählt), Umschalter auf **Flugwege-Heatmap** aller GPS-Tracks, Kennzahlen (Plätze, neu im Jahr, weitester Platz, geflogene Strecke) und häufigste Plätze. Gesamtstunden nach EASA-Definition (Flugzeit = Off-Block bis On-Block, wie b4takeoff), Mitflüge zählen nicht mit, Passagiermitnahme je Klasse (UL/SEP/TMG/MEP: 3 Starts und Landungen in 90 Tagen als PIC oder in Schulung, mit Ablaufdatum), Erfahrung für die Verlängerung (12/24 Monate, PIC- und Lehrerzeit), nach Luftfahrzeug und Jahr. Zeiten wahlweise in UTC (Standard) oder Ortszeit, Plausibilitätsprüfung und Flüge über Mitternacht im Eintragsformular |
| **Simulator** | Spielt an einem beliebigen Platz eine Platzrunde mit Touch-and-Go + Full-Stop ab (Zeitraffer bis 30×) – zum Testen am Schreibtisch |
| **Daten** | Alles lokal auf dem Gerät (IndexedDB), offlinefähig, Backup-Export/-Import als JSON |

## So funktioniert die automatische Erkennung

`src/lib/flightDetector.ts` – ein Zustandsautomat nur auf Basis von GPS:

```
AM BODEN ──GS > 35 kt für 3 s──▶ IN DER LUFT
IN DER LUFT ──GS < 25 kt  ODER  (Höhe < 30 ft über Grund & Vario ≈ 0)──▶ AUSROLLEN  (= Landung)
AUSROLLEN ──GS > 35 kt & steigt wieder──▶ IN DER LUFT    ⇒ Landung war Touch-and-Go
AUSROLLEN ──GS < 8 kt für 8 s──▶ AM BODEN                ⇒ Landung war Full-Stop
AM BODEN ──2 min Stillstand nach Landung──▶ Flug beendet, Eintrag wird gespeichert
```

Wichtig für Touch-and-Gos: Bei einem zügigen T&G fällt die Geschwindigkeit oft gar nicht unter die
Landeschwelle. Deshalb wird zusätzlich die **Höhe über Grund** genutzt: Die App misst beim Rollen die
GPS-Höhe am Boden als Referenz (unabhängig vom GPS-Geoid-Fehler) und verschiebt sie für andere Plätze um die
Höhendifferenz laut Flugplatzdatenbank. Alle Schwellen sind unter *Einstellungen* an das eigene
Luftfahrzeug anpassbar. Tests: `npm test`.

## Ausprobieren

Lokal (Node.js 20+ nötig):

```bash
npm install
npm run dev      # öffnet http://localhost:5173 – auch im gleichen WLAN vom Handy erreichbar
npm test         # Tests (Flugerkennung, Aufzeichnung, Flugbuch, Backup)
npm run lint     # ESLint – läuft mit Typprüfung, Tests und Build in der CI bei jedem Push und Pull Request
npm run build    # Produktions-Build nach dist/
```

Auf dem iPhone mit echtem GPS: GPS im Browser funktioniert nur über **HTTPS**. Am einfachsten über
GitHub Pages – der Workflow `.github/workflows/pages.yml` ist schon da:
1. Änderungen in den Standard-Branch des Repos mergen (der Workflow veröffentlicht automatisch von dort)
2. Repo → *Settings → Pages → Source: GitHub Actions*
3. URL in Safari öffnen → Teilen → **„Zum Home-Bildschirm“** → startet dann im Vollbild wie eine App

## Grenzen des Web-Drafts (ehrlich)

- **Bildschirm muss an bleiben**: iOS-Safari pausiert GPS, wenn das Display gesperrt wird oder die App im
  Hintergrund ist. Das Navi hält den Bildschirm aktiv (Wake Lock). Echte Hintergrund-Aufzeichnung mit
  gesperrtem Display geht erst mit der nativen iOS-App.
- **MBTiles**: nur Raster (PNG/JPG/WebP), keine Vektor-MBTiles. Beim Import wird die ganze Datei in den
  Arbeitsspeicher geladen – auf dem iPhone daher besser Dateien bis ca. 300 MB (Region/Zoomstufen begrenzen).
- **openAIP-Overlay** braucht Internet (gesehene Kacheln werden gecacht). Die Standard-Kachel-URL ist unter
  *Einstellungen → Karten → Erweitert* änderbar, falls openAIP sie ändert.
- **Höhe** ist GPS-Höhe, keine barometrische Höhe.
- **Platzrunden** sind schematisch aus der Pistenlage erzeugt (nur wo openflightmaps keine veröffentlichte Platzrunde liefert) – die veröffentlichten Platzrunden (AIP VFR / DFS) sind nicht frei verfügbar. Richtung/Abstand/Höhe pro Platz selbst einstellen; amtliche Sichtanflugkarte kann je Platz als PDF/Bild hinterlegt werden.
- **Platzdaten** (Pisten, Frequenzen) aus OurAirports – ohne Gewähr, vor dem Flug amtlich prüfen.
- Kein zugelassenes Navigationsgerät – nur zur Unterstützung.

## Roadmap

1. **iOS-App**: Grundgerüst steht (siehe oben). Als Nächstes: TestFlight-Pipeline, Barometer für Höhe/Vario,
   Sprachansagen („Touch-and-Go erkannt“), Offline-Kartenkacheln auch in der App.
2. **Karten**: Vektor-MBTiles, Offline-Download einer Region für openAIP, Lufträume als Daten (für Warnungen).
3. **Navi**: Route mit Wegpunkten, Luftraumwarnung, Geländewarnung, horizontale Leiste mit Kursabweichung.
4. **Flugbuch**: Nachtflug, Fluglehrer/Schüler, Unterschrift, PDF-Druck im EASA-Format, Import aus
   anderen Flugbüchern (CSV), Cloud-Sync zwischen Geräten.

## iPhone-App (Capacitor)

Die Web-App ist zusätzlich als **native iOS-App** verpackt (`ios/`, Capacitor 8). Unterschiede zur Web-Version:

- **GPS im Hintergrund**: Aufzeichnung läuft auch bei gesperrtem Bildschirm (Plugin `@capacitor-community/background-geolocation`, `UIBackgroundModes: location`).
- **Bildschirm bleibt an** im Navi (`@capacitor-community/keep-awake`).
- Eigenes App-Icon und Startbildschirm, Bundle-ID `app.platzrunde.flugbuch` (in `capacitor.config.ts`).

**Weg A – mit Mac (kostenlos, zum Ausprobieren):** Xcode aus dem App Store installieren, dann

```bash
npm install
npm run ios:sync     # Web-App bauen und ins iOS-Projekt kopieren
npm run ios:open     # öffnet Xcode
```

In Xcode: Projekt „App“ → *Signing & Capabilities* → *Team* = eigene Apple-ID, iPhone per Kabel anschließen, ▶ drücken.
Ohne bezahltes Entwicklerkonto läuft die App 7 Tage, danach erneut aus Xcode starten.

**Weg B – TestFlight (Apple Developer Program, 99 €/Jahr):** App wird über GitHub Actions auf einem Cloud-Mac gebaut und an TestFlight
geschickt, Installation dann über die TestFlight-App – ohne eigenen Mac. Dafür werden Signatur-Daten als GitHub-Secrets benötigt.

Der Workflow **„iOS Build“** (`.github/workflows/ios.yml`, manuell starten) prüft bereits jetzt auf einem macOS-Runner, dass das
Xcode-Projekt kompiliert.

## Technik

React + TypeScript + Vite, Leaflet für Karten, sql.js für MBTiles, IndexedDB lokal, Service Worker für Offline.
Flugplatzdaten: [OurAirports](https://ourairports.com/data/) (Public Domain).

```
src/lib/flightDetector.ts   Start/Landung/T&G-Erkennung (Kernlogik, getestet)
src/lib/recorder.ts         GPS/Simulator → Detector → Flugbucheintrag
src/lib/simulator.ts        Platzrunden-Simulation
src/lib/airfields.ts        Flugplatzdatenbank, nächster Platz, Suche
src/lib/db.ts               IndexedDB
src/lib/csvImport.ts        CSV-Import mit Spaltenerkennung (getestet)
src/lib/ofmx.ts             OFMX-Parser (openflightmaps), getestet mit den offiziellen Beispielen
src/lib/airfieldDetails.ts  Pisten, Frequenzen, Platzrunden-Geometrie, eigene Platznotizen
src/lib/mbtiles.ts          MBTiles-Import (sql.js) + Leaflet-Layer aus IndexedDB
src/components/tiles.ts     Kartenquellen (Grundkarten, openAIP, MBTiles)
src/components/NavMap.tsx   Vollbild-Navi / Moving Map
src/components/…            Übersicht (inkl. Flug starten), Flugbuch, Eintrag, Auswertung, Einstellungen, Einrichtung
tests/                      Vitest-Tests
```
