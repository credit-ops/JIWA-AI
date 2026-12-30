@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 -c "import sys; sys.exit(sys.version_info < (3,10))" >nul 2>nul
  if not errorlevel 1 (
    py -3 server.py
    goto finish
  )
)
where python >nul 2>nul
if not errorlevel 1 (
  python -c "import sys; sys.exit(sys.version_info < (3,10))" >nul 2>nul
  if not errorlevel 1 (
    python server.py
    goto finish
  )
)
echo Python 3.10 or later was not found. Install a supported Python 3 version
echo from python.org/downloads/windows/ and enable Add Python to PATH.
echo No pip packages are required. Then double-click this file again.
:finish
pause
