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
REM    NOTE: deliberately no "if exist ( ... )" block here - this file
REM    already broke twice on parentheses inside such a block being
REM    miscounted by cmd.exe's parser (once in a REM comment, once
REM    almost again). Plain top-level statements with goto sidestep the
REM    whole class of bug for good.
REM ---------------------------------------------------------------
if not exist ".git" goto :do_clone

echo [INFO] Es existiert bereits ein Git-Repository in diesem Ordner.
echo        Aktualisiere auf den neuesten Stand ...
echo.

REM Dieser Ordner ist ein Deployment-Ordner, keine Entwicklungskopie -
REM eigene Anpassungen gehoeren in die .env-Datei, die git ohnehin nicht
REM verfolgt. Ein einfaches "git pull" kann trotzdem an rein technischen
REM lokalen Abweichungen scheitern, z.B. weil npm install
REM package-lock.json minimal anders schreibt als im Repo eingecheckt,
REM oder weil Zeilenumbrueche beim urspruenglichen Kopieren abweichen.
REM Deshalb wird hier stattdessen hart auf den aktuellen Stand des
REM Remote-Branches synchronisiert. Nur Dateien, die Teil des Repos
REM sind, werden dabei ueberschrieben - node_modules, dist, data und
REM media sind git-ignoriert und bleiben unberuehrt.
for /f "delims=" %%b in ('git rev-parse --abbrev-ref HEAD') do set "CURRENT_BRANCH=%%b"

git fetch origin
if errorlevel 1 goto :fail

REM clone.bat selbst wird von dieser Synchronisierung bewusst
REM ausgenommen: cmd.exe fuehrt eine .bat-Datei aus, indem es fuer jede
REM Zeile an eine Byte-Position in der Datei springt - wuerde die gerade
REM laufende Datei waehrend der Ausfuehrung ueberschrieben, koennte das
REM zu einem Sprung an eine falsche Stelle und damit zu unvorhersehbarem
REM Verhalten fuehren. Alle anderen Dateien werden ganz normal
REM aktualisiert; falls sich clone.bat im Repo geaendert hat, reicht es,
REM es beim naechsten Mal manuell neu herunterzuladen.
git reset --mixed "origin/!CURRENT_BRANCH!" >nul
if errorlevel 1 goto :fail
git checkout -- . ":(exclude)clone.bat"
if errorlevel 1 goto :fail
git add clone.bat >nul 2>nul

goto :done

:do_clone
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
