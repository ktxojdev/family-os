@echo off
title FamilyOS — Appliance Launcher
cd /d "%~dp0"

echo Starting FamilyOS Production Appliance on http://localhost:3000 ...
start "FamilyOS Engine" cmd /c "set NODE_ENV=production&& set PORT=3000&& npm start"

timeout /t 3 /nobreak >nul

where msedge >nul 2>nul
if %errorlevel%==0 (
  start "" msedge --app=http://localhost:3000 --start-fullscreen
  exit /b 0
)

start "" http://localhost:3000
