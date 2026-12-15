@echo off
setlocal DisableDelayedExpansion
set "SAKU_POWERSHELL=%ProgramFiles%\PowerShell\7\pwsh.exe"
if not exist "%SAKU_POWERSHELL%" set "SAKU_POWERSHELL=powershell.exe"
"%SAKU_POWERSHELL%" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0publish-home.ps1" %*
set "SAKU_EXIT=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %SAKU_EXIT%
