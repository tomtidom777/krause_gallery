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

  REM package-lock.json wird von npm auf Windows manchmal leicht anders
  REM geschrieben als in diesem Repo eingecheckt, z.B. wegen plattform-
  REM spezifischer optionaler Pakete. Das ist eine reine Build-Datei -
  REM npm install erzeugt sie beim naechsten Start ohnehin neu - deshalb
  REM wird eine rein lokale Aenderung daran verworfen, statt "git pull"
  REM daran scheitern zu lassen. Echte, eigene Aenderungen an anderen
  REM Dateien bleiben unberuehrt.
  git diff --quiet -- package-lock.json 2>nul
  if errorlevel 1 (
    echo [INFO] package-lock.json wurde lokal veraendert ^(typischerweise durch npm install^)
    echo        - wird zurueckgesetzt, damit der Pull nicht daran scheitert ...
    git checkout -- package-lock.json
    echo.
  )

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
REM NOTE: use %CD% (never has a trailing backslash) instead of
REM "%TARGET_DIR%" as robocopy's destination argument. %TARGET_DIR%
REM ends in "\", and a quoted path ending in \" is misparsed by
REM robocopy.exe (classic Windows argv-escaping pitfall) - it silently
REM mangles the destination. /R:2 /W:1 avoids hanging forever if a
REM file is briefly locked (robocopy's default retry count is huge).
REM /XF clone.bat excludes this very script from the move: Windows
REM won't let a running .bat file be overwritten by itself, which
REM previously made robocopy fail on that one file while everything
REM else (including .git) still got moved - reporting a false overall
REM failure and leaving clone.bat untracked in the resulting repo.
robocopy "%TMP_CLONE_DIR%" "%CD%" /E /MOVE /R:2 /W:1 /NFL /NDL /XF clone.bat
if errorlevel 8 (
  echo.
  echo [FEHLER] robocopy konnte die Dateien nicht verschieben ^(Fehlercode %errorlevel%^).
  echo          Das frisch geklonte Repo liegt noch unversehrt hier:
  echo          %TMP_CLONE_DIR%
  echo          Du kannst den Inhalt von dort manuell in diesen Ordner verschieben.
  goto :fail
)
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
