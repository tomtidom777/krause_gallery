@echo off
setlocal EnableDelayedExpansion
title KRAUSE Gallery

cd /d "%~dp0"

echo ============================================================
echo  KRAUSE Gallery - Start
echo ============================================================
echo.

REM ---------------------------------------------------------------
REM 1. Check for Node.js
REM ---------------------------------------------------------------
where node >nul 2>nul
if errorlevel 1 goto :no_node

for /f "delims=" %%v in ('node -v') do set NODE_VERSION=%%v
echo [OK] Node.js gefunden: %NODE_VERSION%

REM Extract major version number (format vXX.YY.ZZ)
set "NODE_MAJOR=%NODE_VERSION:~1%"
for /f "delims=. tokens=1" %%m in ("%NODE_MAJOR%") do set "NODE_MAJOR=%%m"

if %NODE_MAJOR% LSS 18 (
  echo.
  echo [WARNUNG] Node.js %NODE_VERSION% ist sehr alt. Empfohlen wird Node.js 20 LTS oder neuer.
  echo           Lade die aktuelle Version von https://nodejs.org herunter, falls Probleme auftreten.
  echo.
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [FEHLER] npm wurde nicht gefunden, obwohl Node.js installiert ist.
  echo          Bitte installiere Node.js neu von https://nodejs.org
  goto :fail
)
echo [OK] npm gefunden.
echo.

REM ---------------------------------------------------------------
REM 2. Install/update npm dependencies
REM ---------------------------------------------------------------
echo Pruefe und installiere Projekt-Abhaengigkeiten (npm install) ...
call npm install
if errorlevel 1 (
  echo.
  echo [FEHLER] "npm install" ist fehlgeschlagen.
  echo          Falls better-sqlite3 nicht kompiliert werden konnte, installiere die
  echo          "Desktop-Entwicklung mit C++"-Workload der Visual Studio Build Tools:
  echo          https://visualstudio.microsoft.com/visual-cpp-build-tools/
  goto :fail
)
echo [OK] Abhaengigkeiten sind installiert.
echo.

REM ---------------------------------------------------------------
REM 3. Set up .env if it doesn't exist yet
REM ---------------------------------------------------------------
if not exist ".env" (
  if exist ".env.example" (
    echo Keine .env gefunden - erstelle eine neue mit einem zufaelligen Admin-Passwort ...
    copy /y ".env.example" ".env" >nul
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$bytes = New-Object byte[] 9; (New-Object Security.Cryptography.RNGCryptoServiceProvider).GetBytes($bytes); $pw = [Convert]::ToBase64String($bytes) -replace '[^a-zA-Z0-9]',''; (Get-Content '.env') -replace 'ADMIN_PASSWORD=change-me', ('ADMIN_PASSWORD=' + $pw) | Set-Content '.env'; Write-Host ''; Write-Host ('Admin-Zugangsdaten (in .env gespeichert):') -ForegroundColor Yellow; Write-Host ('  Benutzername: admin') -ForegroundColor Yellow; Write-Host ('  Passwort:     ' + $pw) -ForegroundColor Yellow; Write-Host ''"
    if errorlevel 1 (
      echo [WARNUNG] Konnte kein zufaelliges Passwort erzeugen. Bitte .env von Hand anpassen.
    )
  ) else (
    echo [WARNUNG] Weder .env noch .env.example gefunden - es wird beim Start ein
    echo           zufaelliges Admin-Passwort erzeugt und in der Konsole angezeigt.
  )
) else (
  echo [OK] .env vorhanden.
)
echo.

REM ---------------------------------------------------------------
REM 4. Build the frontend
REM ---------------------------------------------------------------
echo Baue das Frontend (npm run build) ...
call npm run build
if errorlevel 1 (
  echo.
  echo [FEHLER] "npm run build" ist fehlgeschlagen. Siehe Ausgabe oben.
  goto :fail
)
echo [OK] Build erfolgreich.
echo.

REM ---------------------------------------------------------------
REM 5. Start the server
REM ---------------------------------------------------------------
echo ============================================================
echo  Starte den Server ...
echo  Adminbereich: http://localhost:3000/#admin
echo  (Fenster offen lassen, mit Strg+C beenden)
echo ============================================================
echo.
call npm run start
if errorlevel 1 goto :fail

goto :eof

:no_node
echo [FEHLER] Node.js wurde nicht gefunden.
echo.
where winget >nul 2>nul
if errorlevel 1 (
  echo Bitte installiere Node.js ^(LTS-Version^) manuell von:
  echo   https://nodejs.org
  start "" "https://nodejs.org"
  goto :fail
)
echo winget wurde gefunden. Node.js LTS kann automatisch installiert werden.
set /p INSTALL_NODE="Node.js jetzt per winget installieren? (j/n): "
if /i "%INSTALL_NODE%"=="j" (
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  echo.
  echo Node.js wurde installiert. Bitte dieses Fenster schliessen und start.bat erneut ausfuehren,
  echo damit die PATH-Aenderung wirksam wird.
  goto :fail
) else (
  echo Bitte installiere Node.js manuell von https://nodejs.org und starte danach start.bat erneut.
  start "" "https://nodejs.org"
  goto :fail
)

:fail
echo.
echo Es ist ein Fehler aufgetreten. Fenster bleibt offen zur Kontrolle.
pause
exit /b 1
