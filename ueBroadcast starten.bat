@echo off
rem ueBroadcast starten (Windows) - Doppelklick im Explorer startet alles:
rem OBS (falls installiert und noch nicht offen), beim ersten Mal die Pakete, den ueBroadcast-Server
rem und die Regie im Browser. Zum Beenden dieses Fenster schliessen oder Strg+C druecken - OBS bleibt offen.
rem
rem Gleiche Aufgabe wie ueBroadcast.exe, aber als lesbares Skript ohne SmartScreen-Warnung.
rem Optionen in der Datei .env (neben diesem Skript):
rem   UEB_PORT=4400        Port der Regie
rem   UEB_START_OBS=0      OBS nicht automatisch starten
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title ueBroadcast
cd /d "%~dp0"

rem ---- Einstellungen: Umgebungsvariable vor .env vor Standardwert
set "PORT="
set "START_OBS="
if exist ".env" (
  for /f "usebackq eol=# tokens=1,* delims==" %%A in (".env") do (
    if /i "%%A"=="UEB_PORT" set "PORT=%%~B"
    if /i "%%A"=="UEB_START_OBS" set "START_OBS=%%~B"
  )
)
if defined UEB_PORT set "PORT=%UEB_PORT%"
if defined UEB_START_OBS set "START_OBS=%UEB_START_OBS%"
if not defined PORT set "PORT=4400"
if not defined START_OBS set "START_OBS=1"
set "URL=http://localhost:%PORT%"

echo.
echo   ueBroadcast – Start
echo.

rem ---- Läuft ueBroadcast schon? Dann nur die Regie öffnen.
netstat -ano -p tcp | findstr /r /c:":%PORT% .*LISTENING" >nul
if errorlevel 1 goto :obs
echo   ueBroadcast läuft bereits – öffne %URL%
start "" "%URL%"
timeout /t 2 /nobreak >nul
exit /b 0

:obs
rem ---- OBS zuerst starten, damit es parallel hochfährt
if "%START_OBS%"=="0" goto :node
tasklist /fi "imagename eq obs64.exe" /nh 2>nul | find /i "obs64.exe" >nul
if not errorlevel 1 (
  echo   OBS läuft bereits.
  goto :node
)
set "OBSDIR="
for /f "tokens=2,*" %%A in ('reg query "HKLM\SOFTWARE\OBS Studio" /ve 2^>nul ^| find "REG_SZ"') do set "OBSDIR=%%B"
if defined OBSDIR if exist "%OBSDIR%\bin\64bit\obs64.exe" goto :obs_start
set "OBSDIR=%ProgramFiles%\obs-studio"
if exist "%OBSDIR%\bin\64bit\obs64.exe" goto :obs_start
set "OBSDIR=%ProgramW6432%\obs-studio"
if exist "%OBSDIR%\bin\64bit\obs64.exe" goto :obs_start
echo   OBS ist auf diesem PC nicht installiert – ueBroadcast verbindet sich mit dem OBS aus den Einstellungen.
goto :node
:obs_start
echo   OBS wird gestartet …
rem OBS findet seine Dateien nur aus dem eigenen Ordner
start "" /d "%OBSDIR%\bin\64bit" "%OBSDIR%\bin\64bit\obs64.exe"

:node
rem ---- Node.js suchen (PATH, Standard-Installationsorte)
where node >nul 2>nul
if not errorlevel 1 goto :node_version
for %%D in ("%ProgramFiles%\nodejs" "%ProgramFiles(x86)%\nodejs" "%LOCALAPPDATA%\Programs\nodejs") do (
  if exist "%%~D\node.exe" set "PATH=%%~D;%PATH%"
)
where node >nul 2>nul
if not errorlevel 1 goto :node_version

echo   Node.js ist auf diesem PC nicht installiert.
where winget >nul 2>nul
if errorlevel 1 goto :node_manual
choice /c JN /n /m "  Jetzt Node.js (LTS) über winget installieren? [J/N] "
if errorlevel 2 goto :node_manual
winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if not errorlevel 1 goto :node_version
echo   Node.js wurde installiert. Bitte dieses Fenster schließen und die Datei erneut doppelklicken.
goto :fail
:node_manual
echo   Bitte die LTS-Version von https://nodejs.org installieren und dann erneut doppelklicken.
start "" "https://nodejs.org/de/download"
goto :fail

:node_version
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=19)?0:1)"
if not errorlevel 1 goto :install
for /f "delims=" %%V in ('node -v') do set "NODEV=%%V"
echo   Node.js %NODEV% ist zu alt – benötigt wird mindestens 20.19. Bitte über https://nodejs.org aktualisieren.
start "" "https://nodejs.org/de/download"
goto :fail

:install
rem ---- Pakete installieren, wenn sie fehlen oder sich die Paketliste geändert hat
set "NEEDS_INSTALL=1"
if exist "node_modules\.package-lock.json" (
  node -e "const fs=require('fs');process.exit(fs.statSync('package-lock.json').mtimeMs>fs.statSync('node_modules/.package-lock.json').mtimeMs?1:0)"
  if not errorlevel 1 set "NEEDS_INSTALL=0"
)
if "%NEEDS_INSTALL%"=="0" goto :build
echo   Installiere Pakete (einmalig, ca. 1 Minute) …
call npm install --no-fund --no-audit
if errorlevel 1 (
  echo   Installation fehlgeschlagen. Internetverbindung prüfen.
  goto :fail
)

:build
echo   Baue die Oberfläche …
node node_modules\vite\bin\vite.js build --logLevel warn
if errorlevel 1 (
  echo   Die Oberfläche konnte nicht gebaut werden.
  goto :fail
)

rem ---- Regie im Browser öffnen, sobald der Server antwortet (läuft nebenher im selben Fenster)
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -Command "for($i=0;$i -lt 90;$i++){try{Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 '%URL%/api/health' | Out-Null; Start-Process '%URL%'; exit}catch{Start-Sleep -Seconds 1}}; Write-Host '  Der Server antwortet nicht – Meldungen oben prüfen.'"

echo.
echo   ueBroadcast startet – zum Beenden dieses Fenster schließen oder Strg+C drücken.
echo.
node node_modules\tsx\dist\cli.mjs server\index.ts
echo.
echo   ueBroadcast wurde beendet.
pause
exit /b 0

:fail
echo.
pause
exit /b 1
