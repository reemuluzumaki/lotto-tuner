@echo off
REM Double-click to run Lotto Tuner on Windows. Requires Node.js 20.19+ (https://nodejs.org).
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS installer from https://nodejs.org & pause & exit /b 1)
if not exist node_modules (echo Installing dependencies... & call npm install || (pause & exit /b 1))
start "" http://localhost:5173
call npm run dev
pause
