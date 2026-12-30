@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 -m unittest discover -s tests -p "test_jiwa.py" -v
) else (
  python -m unittest discover -s tests -p "test_jiwa.py" -v
)
set result=%ERRORLEVEL%
pause
exit /b %result%
