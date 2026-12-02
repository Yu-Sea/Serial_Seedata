@echo off
setlocal
cd /d "%~dp0.."
if not exist "web\dist\index.html" (
  echo First run: build the React UI...
  call npm run build:web
  if errorlevel 1 pause & exit /b 1
)
call npm run start
if errorlevel 1 pause
endlocal
