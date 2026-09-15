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
REM 2. Build the image
REM ---------------------------------------------------------------
echo Baue Image "krause-gallery:local" ...
echo.
docker build -t krause-gallery:local .
if errorlevel 1 (
  echo.
  echo [FEHLER] "docker build" ist fehlgeschlagen. Siehe Ausgabe oben.
  goto :fail
)

echo.
echo ============================================================
echo  Fertig! Image "krause-gallery:local" wurde gebaut.
echo.
echo  Lokal testen:
echo    docker compose up -d
echo    ^(nutzt dieselbe docker-compose.yml, liest .env fuer Zugangsdaten^)
echo.
echo  Auf deinen Server bringen: docker_deploy.bat
echo ============================================================
pause
exit /b 0

:fail
echo.
echo Es ist ein Fehler aufgetreten. Fenster bleibt offen zur Kontrolle.
pause
exit /b 1
