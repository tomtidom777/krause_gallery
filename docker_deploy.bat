@echo off
setlocal EnableDelayedExpansion
title KRAUSE Gallery - Deploy

cd /d "%~dp0"

set "REPO_URL=https://github.com/tomtidom777/krause_gallery"

echo ============================================================
echo  KRAUSE Gallery - Deploy auf deinen Server (per Tailscale/SSH)
echo ============================================================
echo.

REM ---------------------------------------------------------------
REM 1. Check for ssh (built into Windows 10/11 by default)
REM ---------------------------------------------------------------
where ssh >nul 2>nul
if errorlevel 1 (
  echo [FEHLER] "ssh" wurde nicht gefunden.
  echo          Windows 10/11 bringen den OpenSSH-Client normalerweise mit.
  echo          Falls er fehlt: Einstellungen -^> Apps -^> Optionale Features
  echo          -^> "OpenSSH-Client" hinzufuegen. Oder per PowerShell ^(als
  echo          Administrator^):
  echo            Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0
  goto :fail
)
echo [OK] ssh gefunden.
echo.

REM ---------------------------------------------------------------
REM 2. Load deploy.env
REM ---------------------------------------------------------------
if not exist "deploy.env" (
  if exist "deploy.env.example" (
    copy /y "deploy.env.example" "deploy.env" >nul
  )
  echo [FEHLER] Keine deploy.env gefunden - eine leere Vorlage wurde erstellt.
  echo          Oeffne deploy.env und trage REMOTE_HOST, REMOTE_USER etc.
  echo          fuer deinen Tailscale-Server ein, dann dieses Skript erneut starten.
  goto :fail
)

for /f "usebackq eol=# tokens=1,* delims==" %%A in ("deploy.env") do (
  if not "%%A"=="" if not "%%B"=="" set "%%A=%%B"
)

if "%REMOTE_HOST%"=="" (
  echo [FEHLER] REMOTE_HOST ist in deploy.env nicht gesetzt.
  goto :fail
)
if "%REMOTE_USER%"=="" (
  echo [FEHLER] REMOTE_USER ist in deploy.env nicht gesetzt.
  goto :fail
)
if "%REMOTE_DIR%"=="" set "REMOTE_DIR=~/krause-gallery"
if "%REMOTE_SSH_PORT%"=="" set "REMOTE_SSH_PORT=22"

set "TARGET=%REMOTE_USER%@%REMOTE_HOST%"
echo [OK] Ziel: %TARGET%:%REMOTE_SSH_PORT%  ^(Verzeichnis: %REMOTE_DIR%^)
echo.

REM ---------------------------------------------------------------
REM 3. Test SSH connectivity (fails fast with a clear hint instead of
REM    hanging on a password prompt or timing out unhelpfully)
REM ---------------------------------------------------------------
echo Pruefe SSH-Verbindung ...
ssh -o BatchMode=yes -o ConnectTimeout=6 -p %REMOTE_SSH_PORT% %TARGET% "echo ok" >nul 2>nul
if errorlevel 1 (
  echo.
  echo [FEHLER] Konnte dich nicht per SSH-Key bei %TARGET% anmelden.
  echo          Moegliche Ursachen:
  echo            - Tailscale laeuft nicht ^(auf diesem PC oder dem Server^)
  echo              oder REMOTE_HOST in deploy.env ist falsch.
  echo            - Es ist noch kein SSH-Key fuer eine passwortlose Anmeldung
  echo              hinterlegt. Einrichten:
  echo                ssh-keygen                 ^(falls noch kein Key existiert^)
  echo                type %%USERPROFILE%%\.ssh\id_ed25519.pub ^| ssh %TARGET% "cat ^>^> ~/.ssh/authorized_keys"
  echo          Teste manuell: ssh %TARGET%
  goto :fail
)
echo [OK] SSH-Verbindung funktioniert.
echo.

REM ---------------------------------------------------------------
REM 4. Check remote prerequisites (git, docker, docker compose plugin)
REM ---------------------------------------------------------------
echo Pruefe Voraussetzungen auf dem Server ...
for /f "delims=" %%R in ('ssh -p %REMOTE_SSH_PORT% %TARGET% "command -v git >/dev/null 2>&1 && command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1 && echo PREREQ_OK || echo PREREQ_MISSING"') do set "PREREQ_RESULT=%%R"
if not "%PREREQ_RESULT%"=="PREREQ_OK" (
  echo.
  echo [FEHLER] Auf dem Server fehlt git, Docker, oder das Docker-Compose-Plugin
  echo          ^(oder %REMOTE_USER% hat keine Docker-Berechtigung - Mitgliedschaft
  echo          in der "docker"-Gruppe pruefen^). Bitte auf dem Server installieren:
  echo            https://docs.docker.com/engine/install/
  goto :fail
)
echo [OK] git/Docker sind auf dem Server vorhanden.
echo.

REM ---------------------------------------------------------------
REM 5. Clone (first deploy) or pull (later deploys)
REM ---------------------------------------------------------------
echo Aktualisiere Code auf dem Server ...
ssh -p %REMOTE_SSH_PORT% %TARGET% "if [ -d %REMOTE_DIR%/.git ]; then cd %REMOTE_DIR% && git pull; else git clone %REPO_URL% %REMOTE_DIR%; fi"
if errorlevel 1 (
  echo.
  echo [FEHLER] git clone/pull auf dem Server ist fehlgeschlagen. Siehe Ausgabe oben.
  goto :fail
)
echo.

REM ---------------------------------------------------------------
REM 6. Make sure a .env exists on the server (admin credentials etc.)
REM ---------------------------------------------------------------
for /f "delims=" %%R in ('ssh -p %REMOTE_SSH_PORT% %TARGET% "test -f %REMOTE_DIR%/.env && echo ENV_OK || echo ENV_MISSING"') do set "ENV_RESULT=%%R"
if not "%ENV_RESULT%"=="ENV_OK" (
  echo [WARNUNG] Auf dem Server liegt noch keine .env in %REMOTE_DIR%.
  if exist ".env" (
    set /p COPY_ENV="Deine lokale .env jetzt auf den Server kopieren? (j/n): "
    if /i "!COPY_ENV!"=="j" (
      scp -P %REMOTE_SSH_PORT% ".env" "%TARGET%:%REMOTE_DIR%/.env"
      if errorlevel 1 (
        echo [FEHLER] Kopieren der .env ist fehlgeschlagen.
        goto :fail
      )
      echo [OK] .env kopiert.
    ) else (
      echo Ohne .env generiert der Server beim ersten Start ein zufaelliges
      echo Admin-Passwort ^(siehe Server-Log^). Du kannst spaeter jederzeit
      echo manuell eine .env in %REMOTE_DIR% anlegen ^(Vorlage: .env.example^).
    )
  ) else (
    echo Weder lokal noch auf dem Server existiert eine .env. Der Server
    echo generiert beim ersten Start ein zufaelliges Admin-Passwort.
  )
  echo.
)

REM ---------------------------------------------------------------
REM 7. Build + start on the server
REM ---------------------------------------------------------------
echo Baue und starte den Container auf dem Server ...
echo ^(das kann beim ersten Mal ein paar Minuten dauern^)
echo.
ssh -p %REMOTE_SSH_PORT% %TARGET% "cd %REMOTE_DIR% && docker compose up -d --build"
if errorlevel 1 (
  echo.
  echo [FEHLER] "docker compose up" auf dem Server ist fehlgeschlagen. Siehe Ausgabe oben.
  goto :fail
)

echo.
echo ============================================================
echo  Deploy erfolgreich!
echo  Adminbereich: http://%REMOTE_HOST%:3000/#admin
echo  ^(Port anpassen, falls du PORT in der Server-.env geaendert hast^)
echo.
echo  Logs ansehen:
echo    ssh %TARGET% "cd %REMOTE_DIR% && docker compose logs -f"
echo ============================================================
pause
exit /b 0

:fail
echo.
echo Es ist ein Fehler aufgetreten. Fenster bleibt offen zur Kontrolle.
pause
exit /b 1
