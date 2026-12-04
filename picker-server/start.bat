@echo off
setlocal
cd /d "%~dp0"
title PA Picker Server
if not exist node_modules (
  echo [start.bat] node_modules missing — running npm install...
  call npm install
  if errorlevel 1 (
    echo [start.bat] npm install failed
    pause
    exit /b 1
  )
)
node server.js
echo.
echo [start.bat] server exited
pause
