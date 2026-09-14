@echo off
setlocal EnableDelayedExpansion
title KRAUSE Gallery - Repository klonen

set "TARGET_DIR=%~dp0"
set "REPO_URL=https://github.com/tomtidom777/krause_gallery"

cd /d "%TARGET_DIR%"

echo ============================================================
echo  KRAUSE Gallery - Repository klonen
echo  Ziel: %TARGET_DIR%
echo ============================================================
echo.

REM ---------------------------------------------------------------
REM 1. Check for Git
REM ---------------------------------------------------------------
where git >nul 2>nul
if errorlevel 1 goto :no_git

for /f "delims=" %%v in ('git --version') do echo [OK] %%v
echo.

REM ---------------------------------------------------------------
REM 2. Already cloned? Update instead.
REM ---------------------------------------------------------------
if exist ".git" (
  echo [INFO] Es existiert bereits ein Git-Repository in diesem Ordner.
  echo        Ueberspringe das Klonen und aktualisiere stattdessen ^(git pull^) ...
  echo.
  git pull
  if errorlevel 1 goto :fail
  goto :done
)

REM ---------------------------------------------------------------
REM 3. Clone into a temp folder, then move everything here.
REM    (git clone refuses a non-empty directory, and this .bat file
REM    is already sitting in the target folder.)
REM ---------------------------------------------------------------
set "TMP_CLONE_DIR=%TEMP%\krause_gallery_clone_%RANDOM%"

echo Klone %REPO_URL% ...
echo.
git clone "%REPO_URL%" "%TMP_CLONE_DIR%"
if errorlevel 1 goto :fail

echo.
echo Verschiebe die Dateien in diesen Ordner ...
robocopy "%TMP_CLONE_DIR%" "%TARGET_DIR%" /E /MOVE /NFL /NDL /NJH >nul
rmdir /s /q "%TMP_CLONE_DIR%" >nul 2>nul

if not exist ".git" (
  echo [FEHLER] Klonen ist fehlgeschlagen ^(kein .git-Ordner gefunden^).
  goto :fail
)

:done
echo.
echo ============================================================
echo  Fertig! Das Repository liegt jetzt in:
echo  %TARGET_DIR%
echo.
echo  Naechster Schritt: start.bat in diesem Ordner ausfuehren,
echo  um die Anwendung zu starten.
echo ============================================================
pause
exit /b 0

:no_git
echo [FEHLER] Git wurde nicht gefunden.
echo.
where winget >nul 2>nul
if errorlevel 1 (
  echo Bitte installiere Git fuer Windows manuell von:
  echo   https://git-scm.com/download/win
  start "" "https://git-scm.com/download/win"
  goto :fail
)
echo winget wurde gefunden. Git kann automatisch installiert werden.
set /p INSTALL_GIT="Git jetzt per winget installieren? (j/n): "
if /i "%INSTALL_GIT%"=="j" (
  winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements
  echo.
  echo Git wurde installiert. Bitte dieses Fenster schliessen und clone.bat
  echo erneut ausfuehren, damit die PATH-Aenderung wirksam wird.
  goto :fail
) else (
  echo Bitte installiere Git manuell von https://git-scm.com/download/win und starte danach clone.bat erneut.
  start "" "https://git-scm.com/download/win"
  goto :fail
)

:fail
echo.
echo Es ist ein Fehler aufgetreten. Fenster bleibt offen zur Kontrolle.
pause
exit /b 1
