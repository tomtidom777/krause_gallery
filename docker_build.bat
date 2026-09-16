@echo off
setlocal EnableDelayedExpansion
title KRAUSE Gallery - Docker Build

cd /d "%~dp0"

echo ============================================================
echo  KRAUSE Gallery - Docker Image lokal bauen
echo ============================================================
echo.

REM ---------------------------------------------------------------
REM 1. Check for Docker
REM ---------------------------------------------------------------
where docker >nul 2>nul
if errorlevel 1 (
  echo [FEHLER] Docker wurde nicht gefunden.
  echo          Installiere Docker Desktop fuer Windows:
  echo          https://www.docker.com/products/docker-desktop/
  start "" "https://www.docker.com/products/docker-desktop/"
  goto :fail
)
echo [OK] Docker gefunden.

docker info >nul 2>nul
if errorlevel 1 (
  echo [FEHLER] Docker ist installiert, laeuft aber nicht.
  echo          Starte Docker Desktop und versuche es erneut.
  goto :fail
)
echo [OK] Docker laeuft.
echo.

REM ---------------------------------------------------------------
REM 2. Read the version from package.json (used to tag the image so
REM    docker_push.bat has something versioned to push later).
REM ---------------------------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo [FEHLER] Node.js wurde nicht gefunden ^(wird nur gebraucht, um die
  echo          Versionsnummer aus package.json zu lesen^).
  goto :fail
)
for /f "delims=" %%V in ('node -p "require('./package.json').version"') do set "IMG_VER=%%V"
if "%IMG_VER%"=="" (
  echo [FEHLER] Version konnte nicht aus package.json gelesen werden.
  goto :fail
)
echo [OK] Version: %IMG_VER%
echo.

REM ---------------------------------------------------------------
REM 3. Build the image, tagged both :local and :<version>
REM ---------------------------------------------------------------
echo Baue Image "krause-gallery:%IMG_VER%" ...
echo.
docker build -t krause-gallery:local -t krause-gallery:%IMG_VER% .
if errorlevel 1 (
  echo.
  echo [FEHLER] "docker build" ist fehlgeschlagen. Siehe Ausgabe oben.
  goto :fail
)

echo.
echo ============================================================
echo  Fertig! Images "krause-gallery:local" und "krause-gallery:%IMG_VER%"
echo  wurden gebaut.
echo.
echo  Lokal testen:
echo    docker compose up -d
echo    ^(nutzt dieselbe docker-compose.yml, liest .env fuer Zugangsdaten^)
echo.
echo  Auf deinen Server bringen ^(baut dort per SSH neu^): docker_deploy.bat
echo  Stattdessen fertiges Image zu einer Registry pushen: docker_push.bat
echo ============================================================
pause
exit /b 0

:fail
echo.
echo Es ist ein Fehler aufgetreten. Fenster bleibt offen zur Kontrolle.
pause
exit /b 1
