@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 18 or later is needed only to run JavaScript developer tests.
  echo JIWA itself runs with Python and a browser.
  pause
  exit /b 1
)
node --test tests/voice.test.cjs tests/ui.test.cjs
set result=%ERRORLEVEL%
pause
exit /b %result%
