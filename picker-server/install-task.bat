@echo off
setlocal
cd /d "%~dp0"
title PA Picker Server — install task

set TASK=PA Picker Server
set EXE=%~dp0pa-picker-server.exe

if not exist "%EXE%" (
  echo [install-task] %EXE% not found.
  echo Run this script from the dist folder produced by `npm run build`.
  pause
  exit /b 1
)

echo Registering scheduled task: %TASK%
echo   Trigger:  ON LOGON ^(this user^)
echo   Action:   "%EXE%"
echo.
schtasks /Create /TN "%TASK%" /TR "\"%EXE%\"" /SC ONLOGON /F
if errorlevel 1 (
  echo.
  echo [install-task] schtasks reported an error. If you want the task to run for ALL users
  echo at SYSTEM STARTUP instead of this user's logon, re-run this script as Administrator
  echo and replace `/SC ONLOGON` with `/SC ONSTART /RL HIGHEST` inside the .bat.
  pause
  exit /b 1
)
echo.
echo Done. The picker-server will auto-launch the next time you log in.
echo To start it right now, double-click pa-picker-server.exe.
echo To remove the task, run uninstall-task.bat.
pause
