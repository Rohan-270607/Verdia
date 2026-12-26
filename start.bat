@echo off
setlocal
cd /d "%~dp0"
title Verdia
if exist ".venv\ready" goto run
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY (
  echo Python 3.11 or newer is needed. Get it from python.org, then run this again.
  pause
  exit /b 1
)
echo Setting up for the first time. This needs the internet once.
%PY% -m venv .venv || goto fail
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r requirements.txt || goto fail
echo ok> ".venv\ready"
:run
".venv\Scripts\python.exe" run.py %*
if errorlevel 1 pause
exit /b
:fail
echo Setup did not finish. Check the internet connection and run this again.
pause
exit /b 1
