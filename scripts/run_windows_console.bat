@echo off
setlocal
cd /d "%~dp0.."
echo.
echo Serial Seedata backend (desktop controls, loopback) on http://127.0.0.1:8799
echo Use the printed token if you open the browser manually.
echo.
.venv\Scripts\python.exe -m serial_seedata.server --mode desktop --host 127.0.0.1 --port 8799 %*
if errorlevel 1 pause
endlocal
