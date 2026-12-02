@echo off
setlocal
cd /d "%~dp0.."
if not exist "web\dist\index.html" call npm run build:web
echo.
echo Read-only web UI: http://127.0.0.1:8765
echo LAN tablet:       http://YOUR-LAN-IP:8765
echo.
call .venv\Scripts\python.exe -m serial_seedata.server --mode web --host 0.0.0.0 --port 8765 --open
endlocal
