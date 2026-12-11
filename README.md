<p align="center">
  <img src="docs/images/header.jpg" alt="ueBroadcast – Bildregie und Live-Grafik im Browser für OBS" width="100%">
</p>

<p align="center">
  <a href="docs/RUNNER-SETUP.md"><b>🎮 Runner-Setup-Guide</b></a> ·
  <a href="#schnellstart">🚀 Schnellstart</a> ·
  <a href="#funktionen">✨ Funktionen</a> ·
  <a href="#das-mario-64-event-einrichten">⭐ Mario-64-Event einrichten</a> ·
  <a href="docs/KONZEPT.md">📐 Konzept</a>
</p>

> **Du bist Runner?** Alles, was du einstellen musst – OBS, virtuelles Audiokabel, die zwei VDO.Ninja-Räume (Game + Facecam + Spielton und Mikrofon) und LiveSplit – steht Schritt für Schritt im **[Runner-Setup-Guide](docs/RUNNER-SETUP.md)**.

# ueBroadcast

**ueBroadcast** ist eine browserbasierte Bildregie für OBS. Eine Person steuert damit ein Live-Event mit vielen Remote-Feeds: Multiview, Vorschau und Programm, Layouts per Tastendruck, Take, Ton, Sendegrafik, Live-Tabellen und Störungsalarm. Ein Highlight-Radar schlägt vor, wo gerade die Spannung liegt – auf Wunsch schneidet ein Autopilot selbst.

Gebaut für das **70 Star Invitational** (Super Mario 64, zwei Tage, Remote-Runner per VDO.Ninja, LiveSplit-Anbindung, Kommentar-Team), aufgebaut als allgemeines Werkzeug mit **Produktionen** und **Formaten**:

| Format          | Wofür                                                                         | Status                       |
| --------------- | ----------------------------------------------------------------------------- | ---------------------------- |
| `sm64-marathon` | Super-Mario-64-Speedrun-Event (70 Stars) mit Remote-Runnern, Host + Kommentar | erstes Event, voll ausgebaut |
| `multicam`      | Talk, Podcast, Panel, Bühne: Kameras, Bauchbinden, Ablaufplan                 | Vorlage für weitere Formate  |

Weitere Event-Formate lassen sich ergänzen, ohne den Kern anzufassen – siehe [docs/FORMATE.md](docs/FORMATE.md). Das Konzept steht in [docs/KONZEPT.md](docs/KONZEPT.md).

## Funktionen

### Regie im Browser

<img src="docs/images/regie.jpg" alt="Regie-Oberfläche mit Vorschau, Programm, TAKE, Layouts, Highlight-Radar und Runner-Kacheln" width="100%">

- **Vorschau und Programm** wie an einem Bildmischer: Szene in der Vorschau bauen, mit **TAKE** (oder `Enter`) auf Sendung – optional mit Stinger.
- **Layouts per Taste:** Einzel, Duell, Haupt + 3, 4er bis 9er, Alle, **Alle + Kommentar**, Starting Soon, Pause.
- **Multiview** aller Runner mit Live-Bild, Sternen, Split, Laufzeit, Abstand zur PB – und **„offline“ in Rot**, solange von einem Runner kein Bild ankommt.
- **Highlight-Radar:** sortiert nach PB-Pace, Endphase, Duellen und frischen Zieleinläufen. Der **Autopilot** schneidet danach, wenn die Regie Pause macht.
- **Störungs-Handling:** Fällt ein Feed auf Sendung aus, kommt eine Meldung und der nächstbeste Runner springt ein.
- Läuft auf Mac, Windows und der Synology NAS. Ohne OBS und ohne Runner probt man im **Simulationsmodus**.

### Szenen für jede Lage

| Alle + Kommentar                                                              | Duell                                                     | Haupt + 3                                                      |
| ----------------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------- |
| <img src="docs/images/szene-alle-kommentar.jpg" alt="Szene Alle + Kommentar"> | <img src="docs/images/szene-duell.jpg" alt="Szene Duell"> | <img src="docs/images/szene-haupt3.jpg" alt="Szene Haupt + 3"> |
| Kommentar-Kamera fest in der Mitte, alle Runner außen herum                   | Zwei Runner groß, darunter die Live-Tabelle               | Hauptbild plus drei Nebenbilder und Tabelle                    |

- **Namensschilder** mit Sternen, Laufzeit und Abstand zur PB an jeder Kachel.
- **Ton-Symbol** (Lautsprecher/Mikro) an den Runnern, deren Ton gerade im Stream läuft – ab drei Runnern im Bild.
- Event-Logo und Partner-Logo setzen sich automatisch in die freie Fläche.

### Live-Tabellen und Wertung

| Mini-Tabelle                                                                | Tabelle im Vollbild                                                    | Solo-Stats                                                            |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------- |
| <img src="docs/images/mini-tabelle.jpg" alt="Mini-Tabelle als Lower Third"> | <img src="docs/images/tabelle-vollbild.jpg" alt="Tabelle im Vollbild"> | <img src="docs/images/solo-stats.jpg" alt="Solo-Stats eines Runners"> |
| Top 5 mit Punkten, Sternen und Run-Zeit                                     | Alle Stats, Klassen in Gold, Silber und Bronze                         | Werte des Runners im Einzelbild                                       |

- **Wertung nach Bestzeit, Sternen oder Punkten.** Der Punkte-Score (bis 10.000) kombiniert **Performance** – Tempo im Vergleich zur eigenen Zielzeit – und **Grind** – gespielte Run-Minuten.
- Es zählen **nur vollständig durchgespielte Runs**: Resets, übersprungene Splits und zurückgenommene Ziele werden erkannt.
- **Gewertete Runs** lassen sich in der Regie nach Runner filtern, korrigieren, nachtragen und löschen.

### Kommentar

- Die OBS-Szene der Kommentatoren läuft **dauerhaft im Hintergrund** – die Kamera ist sofort da, ob als **Overlay**, im **Vollbild** oder fest im Raster.
- **Kommentar-Ton** ist in jeder Szene außer Starting Soon und Pause zu hören. Spielton und Runner-Mikros werden per **Ducking** leiser, sobald die Kommentatoren sprechen.
- **Bauchbinde Kommentatoren** per Knopf (`B`); im Kommentar-Vollbild wechseln sich Namen und Mini-Tabelle unten ab.

### Regeln als Folien

|                                                             |                                                                   |
| ----------------------------------------------------------- | ----------------------------------------------------------------- |
| <img src="docs/images/regeln-1.jpg" alt="Folie Die Regeln"> | <img src="docs/images/regeln-2.jpg" alt="Folie So wird gewertet"> |

Vier Vollbild-Folien erklären den Zuschauern das Format. Per Knopf oder Taste `H` weiterschalten – alle Elemente fliegen einzeln heraus und herein.

### Runner-Anbindung

- **VDO.Ninja:** je Runner zwei Verbindungen – **Spielbild + Spielton** (OBS Virtuelle Kamera + virtuelles Audiokabel) und **Mikrofon**. ueBroadcast erzeugt die Links und legt die Quellen in OBS an.
- **LiveSplit:** Das kleine **Split-Relay** schickt Timer und Splits direkt in die Tabellen.
- **Statusseite:** zeigt für jeden Runner, ob Bild, Mikro und LiveSplit ankommen, und liefert die Nachricht mit allen Links zum Weitergeben.
- Wie Runner das einrichten: **[Runner-Setup-Guide](docs/RUNNER-SETUP.md)**.

### Einstellungen ohne Dateien

<img src="docs/images/einstellungen.jpg" alt="Einstellungen: Runner, Produktion, OBS-Verbindung" width="100%">

Runner, Zielzeiten, Klassen, Signal-Links, Pegel, Kommentar-Szene, Branding und OBS-Verbindung werden in der Oberfläche gepflegt. **„OBS einrichten“** legt alle Szenen und Quellen in OBS an.

## Schnellstart

Voraussetzung: [Node.js](https://nodejs.org) ab Version 20.19 (die Starter bieten die Installation an, falls es fehlt).

### Mit einem Doppelklick

| System  | Datei                             | Erster Start                                                                                                                                         |
| ------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS   | **„ueBroadcast starten.command“** | Bei „nicht verifizierter Entwickler“: Rechtsklick → Öffnen → Öffnen. Fehlt Node.js, installiert das Skript es per Homebrew.                          |
| Windows | **„ueBroadcast.exe“**             | Bei „Der Computer wurde durch Windows geschützt“: „Weitere Informationen“ → „Trotzdem ausführen“. Fehlt Node.js, installiert die .exe es per winget. |
| Windows | **„ueBroadcast starten.bat“**     | Gleiche Aufgabe wie die .exe als lesbares Skript, ohne SmartScreen-Warnung. Fehlt Node.js, installiert sie es per winget.                            |

Alle Starter machen dasselbe:

1. OBS starten, falls es installiert ist und noch nicht läuft (OBS bleibt nach dem Beenden von ueBroadcast offen)
2. beim ersten Mal bzw. nach Updates die Pakete installieren
3. die Oberfläche bauen und den ueBroadcast-Server starten
4. die Regie im Browser öffnen, sobald der Server bereit ist

Läuft ueBroadcast schon, öffnen sie nur die Regie. Beenden: das Starter-Fenster schließen oder Strg/Ctrl+C. In der Datei `.env` lassen sich `UEB_PORT=4400` (Port) und `UEB_START_OBS=0` (OBS nicht mitstarten) setzen. Die Starter müssen im ueBroadcast-Ordner liegen (z. B. nach „Code → Download ZIP“ auf GitHub und Entpacken).

### Im Terminal

```bash
npm install
npm start
```

Dann im Browser **http://localhost:4400** öffnen. Ohne weitere Einstellungen läuft alles im **Simulationsmodus**: simulierte Runner spielen Mario 64 mit sechsfacher Geschwindigkeit, jeder mit eigener Spielweise, inklusive Splits, Resets, PBs und Feed-Ausfällen. **„Simulation neu starten“** setzt alle wieder auf 0. So lässt sich die Regie ohne OBS und ohne Runner ausprobieren und proben.

### Auf der Synology NAS (Docker)

Eine einzige geplante Aufgabe installiert ueBroadcast beim ersten Lauf als Docker-Container und hält es danach aktuell. Git und SSH sind nicht nötig, nur der **Container Manager** (Paketzentrum).

1. **File Station:** Ordner `docker/uebroadcast` anlegen (liegt dann unter `/volume1/docker/uebroadcast`).
2. **Systemsteuerung → Aufgabenplaner → Erstellen → Geplante Aufgabe → Benutzerdefiniertes Skript**
   - _Allgemein:_ Name `ueBroadcast Update`, Benutzer **root**
   - _Zeitplan:_ täglich, z. B. 05:00 Uhr (oder stündlich – ein Lauf ohne neue Version dauert nur eine Sekunde)
   - _Aufgabeneinstellungen:_ „Ausführungsdetails per E-Mail senden“ und „nur wenn das Skript abnormal beendet wird“ aktivieren
   - _Benutzerdefiniertes Skript:_
     ```bash
     BASE=/volume1/docker/uebroadcast
     mkdir -p "$BASE"
     [ -f "$BASE/uebroadcast-update.sh" ] || curl -fsSL https://raw.githubusercontent.com/Intracy/ueBroadcast/main/nas/uebroadcast-update.sh -o "$BASE/uebroadcast-update.sh"
     bash "$BASE/uebroadcast-update.sh"
     ```
3. Aufgabe markieren → **Ausführen**. Der erste Lauf baut das Image (je nach NAS 3 bis 10 Minuten). Danach läuft die Regie unter **`http://<NAS-IP>:4400`** und startet mit dem NAS automatisch.
4. In der Regie **Einstellungen → OBS-Verbindung**: Adresse `ws://<IP des OBS-Rechners>:4455` und Passwort eintragen, dann **OBS einrichten**. Die Browserquellen in OBS laden Overlay und Player dann vom NAS.

Was das Skript bei jedem Lauf macht:

- Es fragt bei GitHub den neuesten Stand von `main` ab. Ist nichts neu und der Container läuft, endet es sofort.
- Gibt es etwas Neues, sichert es `data/`, lädt den Quellcode, baut das Image und startet den Container neu. Antwortet er danach nicht innerhalb von 90 Sekunden, **stellt es automatisch die vorige Version** samt Daten wieder her und meldet sich per E-Mail. Ein fehlgeschlagener Build lässt die laufende Version unangetastet.
- Läuft der Container nicht (z. B. von Hand gestoppt), startet es ihn wieder. Das Skript aktualisiert sich selbst mit.

Im Ordner liegen danach:

| Pfad                | Inhalt                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------- |
| `data/productions/` | Produktionen (beim ersten Start die Beispiele) – bleibt bei Updates erhalten                               |
| `data/state/`       | Regie-Zustand, Runs, gespeicherte OBS-Verbindung – bleibt erhalten                                         |
| `data/backup/`      | Sicherung von `data/` vor jedem Update (die letzten fünf)                                                  |
| `.env`              | `UEB_PORT`, `UEB_PUBLIC_URL` (beim ersten Lauf mit der NAS-IP angelegt), optional `OBS_URL`, Twitch-Tokens |
| `app/`, `logs/`     | aktuelle Version und `update.log`                                                                          |

Der Container heißt im Container Manager **uebroadcast**. Sofort aktualisieren: Aufgabe ausführen. Neu bauen erzwingen: `bash "$BASE/uebroadcast-update.sh" --force`. Eigene Produktionen vom Mac übernehmen: die JSON-Dateien per File Station nach `data/productions/` hochladen und in der Regie unter **Produktionen → Neu laden** einlesen.

Gut zu wissen:

- **Ein Server pro OBS:** Läuft ueBroadcast auf dem NAS, den Starter auf dem Mac nicht zusätzlich öffnen – sonst steuern zwei Regien dasselbe OBS.
- **Kommentar-Kamera im Regie-Browser:** Browser geben Kameras (auch die virtuelle Kamera von OBS) nur unter `localhost` oder `https://` frei. Über `http://<NAS-IP>:4400` bleibt das Kommentar-Vorschaubild deshalb leer; Programm und OBS sind davon nicht betroffen. Abhilfe: die Regie per HTTPS öffnen (z. B. `tailscale serve` auf dem NAS oder Reverse Proxy in DSM mit Zertifikat) oder in Chrome unter `chrome://flags/#unsafely-treat-insecure-origin-as-secure` die NAS-Adresse eintragen.
- Das Skript lädt als root Code aus diesem Repository. Wer Updates lieber selbst freigibt, deaktiviert die Aufgabe und führt sie nur bei Bedarf von Hand aus.

Ohne Aufgabenplaner, mit Docker Compose: `docker compose up -d --build` im Repo-Ordner (vorher in `docker-compose.yml` die NAS-IP eintragen).

## Einstellungen

Über den Knopf **Einstellungen** oben rechts (oder einen Klick auf den OBS-Status) öffnet sich die Einstellungsseite mit drei Reitern:

| Reiter                                      | Inhalt                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Runner** (bei anderen Formaten **Feeds**) | Runner hinzufügen, bearbeiten, sortieren und entfernen. Pro Runner: Name, Twitch-Kanal, Discord, PB, Plattform, Notizen, Signalquelle (Stream über den Ingest-Server oder Browser-Link), VDO.Ninja-Links für Bild und Mikro, Vorschau-Adresse, Ingest-Pfad. Dazu die Sende-Links und der persönliche Relay-Code zum Weitergeben. |
| **Produktion**                              | Name, Beschreibung, SM64-Kategorie (0, 1, 16, 70, 120 Star), Wertung, Simulationsmodus, Ingest-Server (MediaMTX), Autopilot-Haltezeit, zusätzliche OBS-Quellen, Twitch-Marker, Token für das Split-Relay                                                                                                                         |
| **OBS-Verbindung**                          | Status, WebSocket-Adresse und Passwort, „OBS einrichten“, Overlay-Adresse                                                                                                                                                                                                                                                        |

Änderungen sammeln sich in einer Leiste unten und werden erst mit **Speichern** übernommen. Die Produktion lädt dann sofort neu: Neue Runner erscheinen in Multiview, Radar und Tabelle, das Raster „Alle“ passt sich der Anzahl an. Ist OBS bereits eingerichtet, legt ueBroadcast die Quellen neuer Runner direkt an. Laufende Runs, Bestzeiten und das Logbuch bleiben erhalten.

Gespeichert wird in `productions/<id>.json` (Produktion und Runner) und `data/settings.json` (OBS-Zugang, Overlay-Adresse, Relay-Token; nur lokal, nicht im Repository).

## Mit OBS verbinden

1. In OBS **Werkzeuge → WebSocket-Servereinstellungen** öffnen, Server aktivieren, Port und Passwort notieren.
2. In ueBroadcast unter **Einstellungen → OBS-Verbindung** Adresse (meist `ws://127.0.0.1:4455`) und Passwort eintragen und speichern. Alternativ `OBS_URL` und `OBS_PASSWORD` in einer `.env`-Datei; Werte aus den Einstellungen haben Vorrang.
3. Sobald „Verbunden – OBS ist noch nicht eingerichtet“ erscheint, auf **OBS einrichten** klicken.

Das Einrichten legt in OBS an (mehrfach ausführbar, ändert nichts doppelt):

- zwei Szenen **„ueB Programm A“** und **„ueB Programm B“**,
- je Feed eine Quelle **„ueB Feed &lt;id&gt;“** (Medienquelle für SRT/RTMP, Browserquelle z. B. für VDO.Ninja),
- die Browserquelle **„ueB Hintergrund“** ganz unten (Event-Hintergrund mit Logo in der freien Fläche),
- die Browserquelle **„ueB Overlay“** ganz oben,
- vorhandene Zusatzquellen aus `obs.extraSources` (z. B. eine Szene „Kommentar“ mit den Kameras von Huebi, Wadsm und Lino).

Beim **Take** belegt ueBroadcast die gerade nicht gesendete Szene mit dem neuen Layout und blendet über. Ist in OBS der **Studio-Modus** aktiv, wird der dort eingestellte Übergang genutzt. Alle Feeds bleiben dauerhaft geladen, deshalb gibt es beim Umschnitt kein Nachladen.

Feeds ohne `source` in der Konfiguration legt ueBroadcast nicht selbst an. Eine Quelle mit dem Namen `ueB Feed <id>` kann man in OBS auch selbst anlegen, sie wird dann genauso gesteuert.

## Bedienung der Regie

Die Oberfläche folgt [Material Design 3](https://m3.material.io): Links sitzt die Navigationsleiste (auf schmalen Bildschirmen unten), oben die Kopfleiste mit Simulation, Autopilot, OBS- und Server-Status. Über das Symbol unten in der Navigationsleiste wechselt das Farbschema zwischen **Dunkel**, **Hell** und **Wie System**; die Wahl bleibt im Browser gespeichert. Videoflächen (Monitore, Kacheln) bleiben in jedem Schema dunkel, Programm ist immer Rot, Vorschau immer Grün.

| Aktion                         | Maus                                        | Tastatur                               |
| ------------------------------ | ------------------------------------------- | -------------------------------------- |
| Layout für die Vorschau wählen | Layout-Leiste                               | `Q` `W` `E` `R` `T` `Y` (siehe Knöpfe) |
| Slot in der Vorschau wählen    | Slot anklicken                              | `←` `→`                                |
| Feed in den gewählten Slot     | Kachel anklicken oder auf einen Slot ziehen | `1`–`9`, `0`                           |
| Vorschau auf Sendung           | **TAKE**                                    | `Enter` oder Leertaste                 |
| Feed direkt in den Hauptslot   | „Schnitt“ (Kachel oder Radar)               | –                                      |
| Twitch-Marker setzen           | Reiter „Sendung“                            | `M`                                    |
| Tabelle im Vollbild ein/aus    | „Tabelle Vollbild“ unter TAKE               | `L`                                    |
| Mini-Tabelle ein/aus           | „Mini-Tabelle“ unter TAKE                   | `N`                                    |
| Solo-Stats ein/aus             | „Solo-Stats“ unter TAKE                     | `I`                                    |
| Bauchbinde Kommentatoren       | „Bauchbinde Kommentatoren“ unter TAKE       | `B`                                    |
| Regeln: nächste / vorige Folie | „Regeln“ und „Weiter“ unter TAKE            | `H` / `Umschalt`+`H`                   |
| Kommentar Overlay / Vollbild   | Kommentar-Leiste                            | `O` / `K`                              |

Weitere Funktionen:

- **Highlight-Radar** (rechts): sortiert die Runner nach Spannung, also PB-Pace, Endphase ab 60 Sternen, Duelle, frische Zieleinläufe und „lange nicht im Bild“. Mit „→ Vorschau“ oder „Duell“ geht der Vorschlag in die Vorschau.
- **Autopilot** (oben rechts): schneidet nach dem Radar selbst, mit Mindesthaltezeit (`autopilot.minHoldSec`). Gedacht für ruhige Phasen und Pausen der Regie. Er startet nach jedem Neustart ausgeschaltet.
- **Ton**: In Einzel und Duell sind die gezeigten Runner automatisch zu hören, in größeren Szenen schaltet die Regie Spielton und Mikro je Runner per Knopf („An“). Ein Lautsprecher-Symbol im Bild zeigt den Zuschauern, wessen Ton läuft. Der Kommentar liegt per Ducking immer obenauf.
- **Störungs-Handling**: Fällt ein Feed auf Sendung aus, kommt sofort eine Meldung und der Feed wird durch den nächstbesten ersetzt. Gibt es keinen Ersatz, schaltet ueBroadcast auf das Pausen-Layout.
- **Grafik**: Namen/Zeiten in den Slots, Ticker „Gleich spannend“, Tabelle und Bauchbinde.
- **Tabelle**: als Band im freien Platz unter den Feeds („Duell“, „Haupt + 3“), als Vollbild-Grafik mit allen Stats (Status, Split, Sterne, Zeit, Δ PB, PB, Runs, Resets …) und auf Wunsch als Lower Third, solange der Kommentar im Vollbild ist. Runner auf Sendung sind rot markiert, laufende Runs grün.
- **Logbuch**: Takes, Meldungen und Marker mit Uhrzeit, als CSV für VOD-Schnitt und Nachbereitung.
- Der Zustand (Logbuch, Runs, Tabelle, Bestzeiten) wird in `data/` gespeichert und übersteht Neustarts.

### Kommentar-Szene

Die Kommentatoren haben in OBS eine eigene Szene, z. B. mit der Kamera über einen Cam Link. Unter **Einstellungen → Produktion → Kommentar** trägst du den Namen dieser Szene ein („Szenen aus OBS laden“ listet alle Szenen), dazu die Namen fürs Bild, die Größe des Overlays und die Standard-Ecke. Danach einmal **OBS einrichten**: ueBroadcast bettet die Szene in „ueB Programm A/B“ ein, über den Runnern und unter dem Overlay.

Das Live-Bild der Kommentar-Szene in der Regie kommt über die **virtuelle Kamera von OBS**: In OBS beim Zahnrad neben „Virtuelle Kamera starten“ den Ausgabetyp **Szene** und die Kommentar-Szene wählen. ueBroadcast startet die virtuelle Kamera automatisch; in der Regie einmal „OBS-Bild verbinden“ klicken und den Videozugriff im Browser erlauben. Die Kommentar-Kachel im Runner-Überblick lässt sich wie ein Runner in jeden Slot ziehen.

In der Regie gibt es dafür eine eigene Leiste mit Live-Standbild aus OBS:

| Modus        | Wirkung                                                                                                                              | Taste |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| **Aus**      | nur Runner                                                                                                                           | –     |
| **Overlay**  | Kommentar-Bild in einer Ecke des Hauptbilds (im Raster „Alle“ in der Ecke der Leinwand), mit Rahmen und Namen; weicht dem Ticker aus | `O`   |
| **Vollbild** | nur die Kommentar-Szene, Spielton stumm, Autopilot pausiert                                                                          | `K`   |

Die Auswahl gilt für die Vorschau und geht mit **Take** auf Sendung, zusammen mit dem Layout. Über **Sofort** schaltest du Vollbild oder Overlay direkt aufs Programm, ohne die Runner-Belegung zu ändern. Ein Direktschnitt auf einen Runner beendet das Vollbild.

### Overlay

Die Overlay-Seite ist eine transparente 1920×1080-Browserquelle:

- `http://localhost:4400/overlay.html?view=program` – Programm-Overlay (wird von „OBS einrichten“ automatisch angelegt)
- `http://localhost:4400/overlay.html?view=background` – Hintergrund unter den Feeds (wird ebenfalls automatisch angelegt)
- `http://localhost:4400/overlay.html?view=leaderboard` – nur die Tabelle, z. B. für eine eigene Szene

### Sendegrafik und Logos

Alle Sendegrafiken folgen dem Event-Design: Schwarz mit warmem Schein unten links und violettem unten rechts, Montserrat (lokal eingebunden, OBS braucht dafür kein Internet), Verlauf Orange → Pink → Violett, glühende Sterne. Die Plätze 1 bis 3 tragen in den Tabellen einen goldenen, orangen und pinken Stern.

- **Hintergrund:** In Layouts mit freier Fläche („Alle“, „Duell“, „Haupt + 3“) steht das Event-Logo groß in der größten Lücke, das Veranstalter-Logo klein unten rechts. Tabellen-Band, Ticker, Bauchbinde und Kommentar-Bild haben Vorrang, das Logo weicht aus. In „Einzel“ und „4er“ füllen die Kacheln das Bild, dort gibt es kein Logo. Die Monitore der Regie zeigen denselben Hintergrund.
- **Kacheln:** Bei mehreren Bildern ein feiner Verlaufsrahmen um jede Kachel, Namensschilder mit Verlaufskante.
- **Pause:** großes Logo, „PAUSE – es geht gleich weiter!“ und die Tabelle.
- **Tabelle im Vollbild:** Logo, Überschrift im Stil des Event-Logos, alle Stats.

Die Logos stehen pro Produktion in `productions/<id>.json`; Pfade beziehen sich auf den ueBroadcast-Server (Dateien unter `web/public/`) oder sind volle Adressen:

```json
"branding": {
  "logo": "/branding/70star/logo.webp",
  "partnerLogo": "/branding/70star/uemedia.svg",
  "pauseTitle": "Pause",
  "pauseText": "es geht gleich weiter!"
}
```

Ohne `branding` bleibt das Design gleich, nur ohne Logos. Nach einem Update einmal **OBS einrichten**, damit die Hintergrund-Quelle angelegt wird.

Läuft OBS auf einem anderen Rechner als ueBroadcast, `UEB_PUBLIC_URL` in der `.env` auf die erreichbare Adresse setzen.

### Stream Deck / Bitfocus Companion

Alle Regie-Aktionen sind per HTTP erreichbar, z. B. über das Generic-HTTP-Modul von Companion:

| Endpunkt                                                     | Wirkung                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `POST /api/take`                                             | Vorschau auf Sendung                                                           |
| `POST /api/layout/<layoutId>`                                | Vorschau-Layout setzen (`single`, `duo`, `featured`, `quad`, `grid`, `pause`)  |
| `POST /api/cut/<feedId>`                                     | Feed direkt in den Hauptslot                                                   |
| `POST /api/autopilot/on` · `/off`                            | Autopilot schalten                                                             |
| `POST /api/action` mit `{"action": "...", "payload": {...}}` | jede andere Aktion, z. B. `{"action":"marker","payload":{"text":"Highlight"}}` |
| `GET /api/state`                                             | kompletter Zustand als JSON                                                    |
| `GET /api/log.csv`                                           | Logbuch                                                                        |

## Das Mario-64-Event einrichten

Die Vorlage ist [`productions/sm64-marathon.json`](productions/sm64-marathon.json). Für den Echtbetrieb:

1. **Runner eintragen:** unter **Einstellungen → Runner** alle Runner anlegen (Name, PB, Twitch, Kontakt …). Die PB lässt sich auch live in der Regie im Reiter „Runs & Tabelle“ ändern.
2. **Ingest-Server:** [MediaMTX](https://github.com/bluenviron/mediamtx) auf einem VPS betreiben, API aktivieren (Port 9997). Je Runner einen Pfad `runner01` … `runner10` mit eigenem Publish-Passwort anlegen.
   - Runner senden aus OBS per SRT an `srt://<ingest>:8890?streamid=publish:runner01:<user>:<pass>` (720p60, 4–6 Mbit/s, Keyframe 1–2 s).
   - Unter **Einstellungen → Produktion** die Adresse des Ingest-Servers eintragen. Danach füllt **„Adressen vom Ingest-Server übernehmen“** beim Runner Stream-Adresse (`srt://<ingest>:8890?streamid=read:runner01`), Vorschau (`http://<ingest>:8889/runner01`) und Pfad aus; die API-Adresse (`http://<ingest>:9997`, für Verbindungsstatus und Bitrate) lässt sich ebenso ableiten.
   - Genaue Syntax für Pfade und Zugangsdaten in der MediaMTX-Dokumentation prüfen.
3. **Signal per VDO.Ninja (zwei Links je Runner):** Unter **Einstellungen → Runner** beim Runner „Browser-Link“ wählen und **VDO.Ninja-Links erzeugen** klicken. Das legt eine geheime Stream-ID an und trägt zwei Empfangs-Links ein:
   - **Bild + Spielton** (`?view=<id>&proaudio&videobitrate=4000`) – wird die Quelle „ueB Feed r01“ in OBS.
   - **Mikrofon** (`?view=<id>_mic&novideo`) – wird die Quelle „ueB Mikro r01“ in der Szene „ueB Mikros“, die außerhalb des Bildes in beiden Programm-Szenen liegt.

   Darunter stehen die passenden Sende-Links für den Runner; **„Alles für … kopieren“** legt beide Links und den Relay-Code als fertigen Text in die Zwischenablage. Wie der Runner sie einrichtet, steht im [Runner-Setup-Guide](docs/RUNNER-SETUP.md).

4. **Mikros in der Regie:** Jede Runner-Kachel hat einen Mikro-Knopf (Auto → An → Aus), dazu die Liste **Sendung → Runner-Mikros**. Auto öffnet die Mikros der Runner, die groß im Bild sind (Einzel, Haupt, Duell – höchstens zwei); in 4er, Alle und im Kommentar-Vollbild sind alle zu. Der Spielton folgt weiter dem Hauptbild (Audio-Follow).
5. **Split-Relay (LiveSplit):** ueBroadcast öffnet neben der Regie einen zweiten Port nur für Split-Daten (`UEB_PORT + 1`, also 4401; `UEB_RELAY_PORT=0` schaltet ihn ab). Über ihn ist nichts anderes erreichbar.
   - Diesen Port aus dem Internet erreichbar machen, am einfachsten mit [Tailscale Funnel](https://tailscale.com/kb/1223/funnel) auf dem Rechner mit ueBroadcast: `tailscale funnel --bg 4401`. Die angezeigte Adresse (`https://<rechner>.<tailnet>.ts.net`) unter **Einstellungen → Produktion → Split-Relay der Runner** eintragen.
   - Danach zeigt jeder Runner unter **Einstellungen → Runner** seinen persönlichen Relay-Code (`https://…/run/r01?t=…`). Der Schlüssel gilt nur für diesen Runner; ein anderes Geheimnis unter „Eigenes Geheimnis“ macht alle Codes ungültig.
   - Beim Runner: LiveSplit → Rechtsklick → Control → **Start TCP Server**, dann [`runner/ueBroadcast-Split-Relay.zip`](runner/ueBroadcast-Split-Relay.zip) entpacken, die .exe darin starten und einmal den Code einfügen. Ohne Windows-Programm geht auch `node tools/split-relay.mjs --code <Relay-Code>`.
   - Das Relay schickt Timer, Split-Nummer und den Split-Namen aus den eigenen Splits des Runners. Die Sternzahl schätzt ueBroadcast aus der Split-Nummer anhand der Kategorie-Route (`formatConfig.splits`, Standard: 17 Splits für 70 Star) – bei stark abweichenden Split-Dateien stimmt sie nur ungefähr. Fällt ein Relay aus, bedient die Regie den Run im Reiter „Runs & Tabelle“ von Hand.
6. **Wertung** und **Simulationsmodus** unter **Einstellungen → Produktion** festlegen. Für das echte Event die Simulation ausschalten; mit Simulation lässt sich auch mit echtem OBS proben.

Bandbreite: Zehn Runner mit je etwa 4 Mbit/s Bild plus Ton brauchen beim Empfang rund 45 Mbit/s Download, zusätzlich zum eigenen Stream-Upload.

Für Ingest über einen eigenen Server (SRT statt VDO.Ninja) gibt es weiter die Felder für MediaMTX und **„Adressen vom Ingest-Server übernehmen“**.

## Twitch

Optional in der `.env`: `TWITCH_CLIENT_ID`, `TWITCH_ACCESS_TOKEN` (User-Token mit Scope `channel:manage:broadcast`) und `TWITCH_BROADCASTER_ID`. Dann setzt ueBroadcast Stream-Marker (manuell und mit `twitch.autoMarkers` automatisch bei PBs und Event-Bestzeiten) und kann den Titel ändern. Ohne Zugangsdaten landen Marker nur im Logbuch.

## Entwicklung

Der Windows-Starter liegt als Go-Quelltext in `launcher/windows` (nur Standardbibliothek). Neu bauen – auch von macOS oder Linux aus:

```bash
cd launcher/windows
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o ../../ueBroadcast.exe .
```

Ebenso das Split-Relay für die Runner (`launcher/split-relay`):

```bash
cd launcher/split-relay
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o ../../runner/ueBroadcast-Split-Relay.exe .
```

Farben und Symbole der Oberfläche werden erzeugt: `web/src/theme/tokens.css` aus der Grundfarbe `#2F5FD0` (M3 Tonal Spot, plus feste Farben für Programm, Vorschau und Warnung), `web/src/theme/icons.ts` aus den Material Symbols (Rounded). Zum Ändern die Werte in `tools/m3-theme.mts` bzw. `tools/m3-icons.mts` anpassen und neu erzeugen:

```bash
npm install --no-save @material/material-color-utilities@0.4.0 @material-symbols/svg-400@0.49.0
npx tsx tools/m3-theme.mts
npx tsx tools/m3-icons.mts
```

```bash
npm run dev        # Server mit Neustart bei Änderungen + Oberfläche mit Hot-Reload auf http://localhost:5173
npm test           # Tests (Layouts, Autopilot, SM64-Logik, Radar, Produktion, Relay, Mikros, OBS)
npm run typecheck
npm run format
```

Aufbau:

```
server/
  core/            Produktion, Layouts, Autopilot, Feed-Monitor (MediaMTX), Konfiguration
  obs/             OBS-Steuerung über obs-websocket v5
  formats/         Formate: sm64/ (Run-Logik, Radar, Simulator), multicam/
  integrations/    Twitch
  http.ts          HTTP-API + WebSocket
web/src/
  components/      Regie: Monitore, Multiview, Radar, Meldungen, Werkzeuge
  theme/           Material-3-Farben (tokens.css), Symbole, Farbschema-Umschaltung
  formats/         Format-Bedienfelder und Overlay-Bausteine
  overlay/         OBS-Overlay
shared/            Typen und Helfer für Server und Browser
productions/       Produktionen (eine JSON-Datei je Produktion)
tools/             Split-Relay (Node.js), Generatoren für Farben und Symbole
runner/            Für die Runner: Split-Relay für Windows (ueBroadcast-Split-Relay.exe, als ZIP mit Kurzanleitung)
launcher/          Quellcode der Windows-Programme (Starter, Split-Relay; Go)
nas/               Installations- und Update-Skript für die Synology (Aufgabenplaner)
```

Technik: TypeScript durchgehend, Node.js-Server (`ws`, `obs-websocket-js`), Oberfläche mit React und Vite. Server und Browser teilen sich die Typen in `shared/`.

## Grenzen und nächste Schritte

- **Kein Login:** ueBroadcast ist für das lokale Netz gedacht. Für die Runner nur den Relay-Port (4401) öffentlich machen, nie die Regie selbst.
- **OBS** ist gegen einen nachgebauten obs-websocket-Server getestet. Vor dem Event einmal mit echtem OBS und echten SRT-Feeds proben, besonders die Last beim Dekodieren von zehn Feeds.
- **therun.gg** ist nicht angebunden. Das eigene Split-Relay liefert dieselben Daten direkt aus LiveSplit.
- Noch offen aus dem Konzept: Replays aus der Ingest-Aufzeichnung, Twitch-Umfragen und Predictions, Runner-Check-in, Runner-Interviews per VDO.Ninja.
