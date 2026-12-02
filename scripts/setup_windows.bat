@echo off
setlocal
cd /d "%~dp0.."
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup_windows.ps1"
if errorlevel 1 pause
endlocal
