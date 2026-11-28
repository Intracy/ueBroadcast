#!/bin/bash
# ueBroadcast starten (macOS) – Doppelklick im Finder startet alles:
# OBS (falls installiert und noch nicht offen), beim ersten Mal die Pakete, den ueBroadcast-Server
# und die Regie im Browser. Zum Beenden dieses Fenster schließen oder Ctrl+C drücken – OBS bleibt offen.
#
# Optionen in der Datei .env (neben diesem Skript):
#   UEB_PORT=4400        Port der Regie
#   UEB_START_OBS=0      OBS nicht automatisch starten
cd "$(dirname "$0")" || exit 1

pause() { read -n 1 -s -r -p "  Taste drücken zum Schließen …"; echo; }

# Einstellungen aus .env lesen (Umgebungsvariablen haben Vorrang)
env_value() {
  [ -f .env ] || return
  grep -E "^$1=" .env | tail -1 | cut -d= -f2- | tr -d '"'"'"' \r'
}
PORT="${UEB_PORT:-$(env_value UEB_PORT)}"
PORT="${PORT:-4400}"
START_OBS="${UEB_START_OBS:-$(env_value UEB_START_OBS)}"
START_OBS="${START_OBS:-1}"
URL="http://localhost:$PORT"

echo ""
echo "  ueBroadcast – Start"
echo ""

# Läuft ueBroadcast schon? Dann nur die Regie öffnen.
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "  ueBroadcast läuft bereits – öffne $URL"
  open "$URL"
  sleep 2
  exit 0
fi

# OBS zuerst starten, damit es parallel hochfährt
if [ "$START_OBS" != "0" ]; then
  if pgrep -xq obs || pgrep -fq "OBS.app/Contents/MacOS"; then
    echo "  OBS läuft bereits."
  elif open -Ra "OBS" >/dev/null 2>&1; then
    echo "  OBS wird gestartet …"
    open -g -a "OBS"
  else
    echo "  OBS ist auf diesem Mac nicht installiert – ueBroadcast verbindet sich mit dem OBS aus den Einstellungen."
  fi
fi

# Node.js suchen (Homebrew, offizieller Installer, nvm, Volta, fnm)
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$PATH"
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh"; fi
if ! command -v node >/dev/null 2>&1 && command -v fnm >/dev/null 2>&1; then eval "$(fnm env)"; fi

if ! command -v node >/dev/null 2>&1; then
  echo "  Node.js ist auf diesem Mac nicht installiert."
  if command -v brew >/dev/null 2>&1; then
    read -r -p "  Jetzt Node.js über Homebrew installieren? [J/n] " ANSWER
    case "$ANSWER" in
      "" | [JjYy]*) brew install node || { pause; exit 1; } ;;
      *) pause; exit 1 ;;
    esac
  else
    echo "  Bitte die LTS-Version von https://nodejs.org installieren und dann erneut doppelklicken."
    open "https://nodejs.org/de/download"
    pause
    exit 1
  fi
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
NODE_MINOR=$(node -p "process.versions.node.split('.')[1]")
if [ "$NODE_MAJOR" -lt 20 ] || { [ "$NODE_MAJOR" -eq 20 ] && [ "$NODE_MINOR" -lt 19 ]; }; then
  echo "  Node.js $(node -v) ist zu alt – benötigt wird mindestens 20.19. Bitte über https://nodejs.org aktualisieren."
  open "https://nodejs.org/de/download"
  pause
  exit 1
fi

# Pakete installieren, wenn sie fehlen oder sich die Paketliste geändert hat
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo "  Installiere Pakete (einmalig, ca. 1 Minute) …"
  npm install --no-fund --no-audit || { echo "  Installation fehlgeschlagen. Internetverbindung prüfen."; pause; exit 1; }
fi

echo "  Baue die Oberfläche …"
node node_modules/vite/bin/vite.js build --logLevel warn || { echo "  Die Oberfläche konnte nicht gebaut werden."; pause; exit 1; }

# Regie im Browser öffnen, sobald der Server antwortet
(
  for _ in $(seq 1 90); do
    if curl -fs "$URL/api/health" >/dev/null 2>&1; then open "$URL"; exit 0; fi
    sleep 1
  done
  echo "  Der Server antwortet nicht – Meldungen oben prüfen."
) &

echo ""
echo "  ueBroadcast startet – zum Beenden dieses Fenster schließen oder Ctrl+C drücken."
echo ""
node node_modules/tsx/dist/cli.mjs server/index.ts
echo ""
echo "  ueBroadcast wurde beendet."
pause
