@echo off
setlocal
title PA Picker Server — uninstall task

set TASK=PA Picker Server
echo Removing scheduled task: %TASK%
schtasks /Delete /TN "%TASK%" /F
if errorlevel 1 (
  echo [uninstall-task] schtasks couldn't remove the task. It may not be installed,
  echo or it may have been registered with /RL HIGHEST — re-run as Administrator.
  pause
  exit /b 1
)
echo Done. The picker-server will no longer auto-start.
pause
