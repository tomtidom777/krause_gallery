@echo off
rem =====================================================================
rem  KRAUSE Gallery - Docker Image Push zu einer Registry (Windows)
rem  Taggt das zuvor mit docker_build.bat gebaute lokale Image
rem  fuer eine Ziel-Registry (z.B. eine private Registry auf deinem
rem  Tailscale-Server) und pusht Version- und latest-Tag dorthin.
rem
rem  Alternative zu docker_deploy.bat: docker_deploy.bat baut das Image
rem  PER SSH direkt auf dem Server (git pull + docker compose up --build).
rem  Dieses Skript baut LOKAL und pusht nur das fertige Image - dafuer
rem  muss der Server dann auf "image: ..." statt "build: ." in seiner
rem  docker-compose.yml umgestellt werden (Anleitung am Ende).
rem
rem  Voraussetzung: docker_build.bat wurde bereits ausgefuehrt.
rem  Bei HTTP-Registry ohne TLS muss sie auf dieser Maschine als
rem  insecure-registry eingetragen sein:
rem    Docker Desktop -> Settings -> Docker Engine -> JSON ergaenzen:
rem      { "insecure-registries": ["registry-host:port"] }
rem    -> Apply & Restart
rem =====================================================================
setlocal enabledelayedexpansion
cd /d "%~dp0"

rem --- Argumente ---
rem     Aufruf:   docker_push.bat <registry-host:port>
rem     Beispiel: docker_push.bat 100.68.13.43:5000
rem       liest das lokale Image krause-gallery:<version>
rem       und pusht es als 100.68.13.43:5000/krause-gallery:<version> usw.
set "REGISTRY=%~1"

if "%REGISTRY%"=="" (
    set /p "REGISTRY=Ziel-Registry (host:port): "
)
if "%REGISTRY%"=="" (
    echo FEHLER: Keine Ziel-Registry angegeben.
    pause
    exit /b 1
)
echo %REGISTRY%| findstr /r ":[0-9][0-9]*$" >nul
if errorlevel 1 (
    echo FEHLER: "%REGISTRY%" enthaelt keinen Port ^(z.B. :5000^).
    echo Ohne Port versucht Docker HTTPS auf Port 443 -^> "connection refused".
    echo Beispiel: 100.68.13.43:5000
    pause
    exit /b 1
)

rem --- Node ermitteln (fuer die Versionsnummer aus package.json) ---
where node >nul 2>nul
if errorlevel 1 (
    echo FEHLER: Node.js wurde nicht gefunden. Bitte Node installieren und im PATH haben.
    pause
    exit /b 1
)

rem --- Docker verfuegbar? ---
docker --version >nul 2>&1
if errorlevel 1 (
    echo FEHLER: Docker wurde nicht gefunden. Bitte Docker Desktop installieren/starten.
    pause
    exit /b 1
)

rem --- Version aus package.json lesen ---
for /f "delims=" %%V in ('node -p "require('./package.json').version"') do set "IMG_VER=%%V"
if "%IMG_VER%"=="" (
    echo FEHLER: Version konnte nicht aus package.json gelesen werden.
    pause
    exit /b 1
)

set "LOCAL_IMG=krause-gallery"
set "LOCAL_TAG_VER=%LOCAL_IMG%:%IMG_VER%"

rem --- Lokales Image muss existieren ---
docker image inspect "%LOCAL_TAG_VER%" >nul 2>&1
if errorlevel 1 (
    echo FEHLER: Lokales Image %LOCAL_TAG_VER% nicht gefunden.
    echo Zuerst bauen mit:  docker_build.bat
    pause
    exit /b 1
)

set "REMOTE_IMG=%REGISTRY%/%LOCAL_IMG%"

rem --- Beide Remote-Tags vom selben lokalen :<version>-Image ableiten -
rem     dann muss lokal kein separates ":latest"-Tag existieren, und ein
rem     fehlgeschlagenes "docker tag" wird nicht mehr stillschweigend
rem     ignoriert (das war der Bug, der zu "tag does not exist" beim
rem     Push von :latest gefuehrt hat).
echo.
echo Tagge %LOCAL_TAG_VER% als %REMOTE_IMG%:%IMG_VER% und :latest ...
docker tag "%LOCAL_TAG_VER%" "%REMOTE_IMG%:%IMG_VER%"
if errorlevel 1 goto tag_failed
docker tag "%LOCAL_TAG_VER%" "%REMOTE_IMG%:latest"
if errorlevel 1 goto tag_failed

echo.
echo Push zu %REGISTRY% ...
docker push "%REMOTE_IMG%:%IMG_VER%"
if errorlevel 1 goto push_failed
docker push "%REMOTE_IMG%:latest"
if errorlevel 1 goto push_failed

echo.
echo ============================================================
echo  Erfolgreich gepusht: %REMOTE_IMG%:%IMG_VER% / :latest
echo.
echo  Auf dem Server nutzt du dafuer docker-compose.image.yml
echo  ^(image: statt build: ., gleiche Volumes^) statt docker-compose.yml:
echo    docker compose -f docker-compose.image.yml pull
echo    docker compose -f docker-compose.image.yml up -d
echo.
echo  Optional in der Server-.env pinnen statt immer :latest zu holen:
echo    GALLERY_IMAGE=%REMOTE_IMG%:%IMG_VER%
echo ============================================================
echo.
pause
goto end

:tag_failed
echo.
echo FEHLER: "docker tag" ist fehlgeschlagen. Siehe Ausgabe oben.
pause
exit /b 1

:push_failed
echo.
echo FEHLER: Push fehlgeschlagen. Ist die Registry erreichbar ^(Tailscale
echo aktiv?^) und als insecure-registry in Docker Desktop eingetragen
echo ^(siehe Kopfkommentar dieser Datei^)?
pause
exit /b 1

:end
endlocal
