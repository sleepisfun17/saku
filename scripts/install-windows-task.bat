@echo off
setlocal DisableDelayedExpansion
set "SAKU_POWERSHELL=%ProgramFiles%\PowerShell\7\pwsh.exe"
if not exist "%SAKU_POWERSHELL%" set "SAKU_POWERSHELL=pwsh.exe"
"%SAKU_POWERSHELL%" -NoLogo -NoProfile -File "%~dp0install-windows-task.ps1" %*
set "SAKU_EXIT=%ERRORLEVEL%"
if "%SAKU_EXIT%"=="9009" echo Install PowerShell 7 or add pwsh.exe to PATH.
if "%~1"=="" pause
exit /b %SAKU_EXIT%
