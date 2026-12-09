# Runner-Setup – so kommst du in die Regie

Diese Anleitung bekommt jeder Runner zusammen mit seinen **persönlichen Links**. Du brauchst etwa **20 Minuten**, am besten vor dem Event einmal mit der Regie zusammen durchspielen.

Am Ende schickst du der Regie drei Dinge:

| #   | Was                      | Wie                                                             |
| --- | ------------------------ | --------------------------------------------------------------- |
| 1   | **Spielbild + Spielton** | VDO.Ninja-Link 1 – OBS Virtuelle Kamera + virtuelles Audiokabel |
| 2   | **Mikrofon**             | VDO.Ninja-Link 2 – nur dein Mikro, ohne Bild                    |
| 3   | **Splits aus LiveSplit** | Split-Relay mit deinem Relay-Code                               |

> **Deine Links sind persönlich.** Bitte nicht weitergeben, nicht im Stream zeigen und nicht in den Chat posten.

---

## Was du brauchst

- **OBS Studio** (ab Version 30) – darüber kommt dein Spielbild zu uns
- **Google Chrome** oder **Microsoft Edge** (aktuelle Version)
- ein **virtuelles Audiokabel**
  - Windows: [VB-Audio Virtual Cable](https://vb-audio.com/Cable/) (kostenlos)
  - macOS: [BlackHole 2ch](https://existential.audio/blackhole/) (kostenlos)
- **LiveSplit** mit deinen 70-Star-Splits (Windows)
- ein **Headset oder Kopfhörer** (sonst hören wir das Spiel doppelt über dein Mikro)
- Internet: mindestens **8 Mbit/s Upload**, am besten per **LAN-Kabel**

---

## Schritt 1 – Virtuelles Audiokabel installieren

1. VB-Audio Virtual Cable herunterladen und das ZIP entpacken.
2. `VBCABLE_Setup_x64.exe` **als Administrator** ausführen → _Install Driver_.
3. Rechner neu starten.

Danach gibt es zwei neue Audiogeräte: **„CABLE Input“** (dorthin schickst du Ton) und **„CABLE Output“** (dort kommt er wieder heraus).

Auf dem Mac heißt das Gerät nach der Installation von BlackHole einfach **„BlackHole 2ch“**, für Ein- und Ausgang.

> Wichtig: Stelle das Kabel **nicht** als Standard-Wiedergabegerät von Windows ein. Du hörst alles weiter ganz normal über dein Headset.

---

## Schritt 2 – OBS vorbereiten

### Szene „ueBroadcast“ anlegen

1. In OBS eine **neue Szene** anlegen, z. B. **„ueBroadcast“**.
2. Darin **nur das Spielbild** einfügen – deine Spielaufnahme, Capture-Karte oder das Emulator-Fenster (gern als _Bestehende Quelle_ aus deiner Stream-Szene).
3. Das Spielbild auf die **ganze Leinwand** ziehen: Rechtsklick → _Transformieren_ → _An Bildschirm anpassen_.
4. **Keine** Overlays, Alerts, Chat-Boxen, Webcam oder Timer in diese Szene – die Grafik macht die Regie.

Deine eigene Stream-Szene bleibt, wie sie ist. Du kannst parallel selbst streamen.

### Spielton ins Audiokabel schicken

1. OBS → **Einstellungen → Audio → Erweitert → Monitoring-Gerät**:
   - Windows: **„CABLE Input (VB-Audio Virtual Cable)“**
   - macOS: **„BlackHole 2ch“**
2. Im **Audio-Mixer** beim Zahnrad → **Erweiterte Audioeigenschaften**:
   - **Spielton** (Spielaufnahme, Capture-Karte, Emulator): Audioüberwachung **„Monitor und Ausgabe“**
   - **Mikrofon, Desktop-Audio, Discord, Musik, Alerts:** **„Nur Ausgabe“** bzw. **„Monitor aus“** – die dürfen **nicht** ins Kabel

Jetzt läuft nur dein Spielton ins Kabel. Dein Mikro schickst du getrennt (Schritt 4), damit die Regie beides einzeln regeln kann.

> **Mit Capture-Karte:** Hörst du das Spiel bisher über das OBS-Monitoring, hörst du es nach der Umstellung nicht mehr. Abhilfe unter Windows: _Sound-Einstellungen → Weitere Soundeinstellungen → Aufnahme → „CABLE Output“ → Eigenschaften → Abhören → „Dieses Gerät als Wiedergabequelle verwenden“_ und dort dein Headset wählen.

### Virtuelle Kamera auf die Szene stellen

1. OBS → **Steuerung** → beim **Zahnrad** neben _Virtuelle Kamera starten_:
   - Ausgabetyp: **Szene**
   - Ausgabeauswahl: **„ueBroadcast“**
2. **Virtuelle Kamera starten**.

So sieht die Regie immer nur dein Spielbild, egal welche Szene du selbst gerade streamst.

---

## Schritt 3 – VDO.Ninja-Link 1: Spielbild + Spielton

1. **Link 1** aus deiner Nachricht in **Chrome oder Edge** öffnen (eigenes Fenster, nicht nur ein Tab).
2. Bei der Abfrage den Zugriff auf Kamera und Mikrofon **erlauben**.
3. Auswählen:
   - **Video:** **„OBS Virtual Camera“**
   - **Audio:** **„CABLE Output (VB-Audio Virtual Cable)“** (macOS: **„BlackHole 2ch“**)
4. Auf **Start** klicken.

Qualität und Tonformat (Stereo, ohne Sprachfilter) stehen schon im Link, daran musst du nichts ändern.

**Prüfen:** Im Vorschaubild ist dein Spiel zu sehen, und der Pegel bewegt sich, wenn das Spiel Ton macht – aber **nicht**, wenn du sprichst.

> Fenster während des Events **offen lassen**. Minimieren ist okay, schließen beendet die Übertragung.

---

## Schritt 4 – VDO.Ninja-Link 2: Mikrofon

1. **Link 2** in einem **zweiten Fenster** öffnen.
2. **Audio:** dein **Headset- bzw. Stream-Mikrofon** wählen. Video ist im Link schon ausgeschaltet.
3. Auf **Start** klicken.

VDO.Ninja nutzt hier Rauschunterdrückung und Pegelausgleich, das ist gewollt.

**Prüfen:** Der Pegel bewegt sich beim Sprechen – aber **nicht**, wenn nur das Spiel Ton macht. Tut er es doch, hörst du über Lautsprecher statt Kopfhörer.

> Die Regie schaltet dein Mikro je nach Szene ein und aus. Du musst nichts stummschalten, solange du nicht privat reden willst – dafür gibt es in VDO.Ninja den Mute-Knopf.

---

## Schritt 5 – LiveSplit und Split-Relay

Damit Tabelle, Sterne und Zeiten im Stream automatisch stimmen, schickt das Split-Relay deine LiveSplit-Daten an die Regie.

1. **LiveSplit** öffnen, deine **70-Star-Splits** laden.
2. In LiveSplit **Rechtsklick → Control → Start TCP Server**. (Bei jedem LiveSplit-Start wiederholen.)
3. **[ueBroadcast-Split-Relay.exe](https://github.com/Intracy/uebroadcast/raw/main/runner/ueBroadcast-Split-Relay.exe)** herunterladen und starten.
   - Windows-Warnung „Der Computer wurde durch Windows geschützt“: _Weitere Informationen → Trotzdem ausführen_.
4. Beim ersten Start fragt das Relay nach deinem **Relay-Code** – den Code aus der Nachricht (Punkt 3) einfügen, Enter.
5. Das Fenster zeigt jetzt, dass es mit LiveSplit und der Regie verbunden ist. **Offen lassen.**

**Regeln für die Wertung:**

- Es zählen **nur Runs, die du komplett bis zum letzten Split durchspielst**. Ein Reset vor dem Ziel zählt nicht.
- **„Skip Split“ nicht benutzen** – ein Run mit übersprungenem Split wird nicht gewertet.
- Versehentlich den letzten Split gedrückt? **Undo Split** – dann nimmt die Regie das Ziel automatisch zurück.
- Das Relay muss laufen, **bevor** du einen Run startest. Ein Zieleinlauf ohne verfolgten Run zählt nicht automatisch.

---

## Schritt 6 – Test mit der Regie

Melde dich bei der Regie, sobald alles läuft. Dort sieht man auf der Statusseite für dich drei Felder:

| Feld                | Grün heißt                         |
| ------------------- | ---------------------------------- |
| **Bild + Spielton** | Link 1 sendet                      |
| **Mikrofon**        | Link 2 sendet                      |
| **LiveSplit**       | Relay läuft und erreicht LiveSplit |

Im Stream steht bei dir „**offline**“ (rot), solange kein Bild ankommt, und „**wartet**“, solange das Bild da ist, aber noch kein Run läuft.

---

## Checkliste vor jedem Event-Tag

- [ ] Headset auf, Lautsprecher aus
- [ ] OBS offen, **Virtuelle Kamera gestartet** (Ausgabe: Szene „ueBroadcast“)
- [ ] Spielton läuft ins Audiokabel (Monitoring „Monitor und Ausgabe“)
- [ ] **Link 1** offen und gestartet (OBS Virtual Camera + CABLE Output)
- [ ] **Link 2** offen und gestartet (Mikrofon)
- [ ] LiveSplit offen, **TCP Server gestartet**
- [ ] **Split-Relay** offen und verbunden
- [ ] LAN-Kabel statt WLAN, Downloads und Cloud-Sync pausiert

---

## Wenn etwas nicht klappt

| Problem                                 | Lösung                                                                                                                    |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| „OBS Virtual Camera“ fehlt in der Liste | In OBS _Virtuelle Kamera starten_, dann den VDO.Ninja-Tab neu laden.                                                      |
| Bild ist schwarz                        | Ausgabetyp der virtuellen Kamera auf **Szene „ueBroadcast“** stellen; prüfen, ob das Spielbild in der Szene sichtbar ist. |
| Kein Spielton bei der Regie             | OBS-Monitoring-Gerät = „CABLE Input“, Spielquelle auf „Monitor und Ausgabe“; in Link 1 „CABLE Output“ als Audio gewählt?  |
| Regie hört mich im Spielton             | Mikrofon in OBS auf „Monitor aus“ stellen – es darf nicht ins Kabel.                                                      |
| Regie hört das Spiel im Mikro           | Kopfhörer statt Lautsprecher benutzen.                                                                                    |
| Ich höre das Spiel nicht mehr           | Siehe Hinweis „Mit Capture-Karte“ in Schritt 2.                                                                           |
| Relay findet LiveSplit nicht            | In LiveSplit _Control → Start TCP Server_; LiveSplit vor dem Relay starten.                                               |
| Chrome fragt nicht nach Kamera/Mikrofon | Auf das Schloss links neben der Adresse klicken → Kamera und Mikrofon **zulassen** → Seite neu laden.                     |

Bei allem anderen: kurz in den Runner-Channel schreiben, die Regie hilft.
