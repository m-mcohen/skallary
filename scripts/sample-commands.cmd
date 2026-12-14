@echo off
rem Opens the "Skallary Sample commands" window for the sample that is running, where skl reaches
rem only that sample. Start-Sample.cmd does not open it; run this file when you want it.
rem It asks the sample's port which sample is running (the walk-through or the filled sample), so
rem the window reads that sample's folder, and opens nothing when no sample is running.
setlocal
title Skallary Sample commands launcher
set "SAMPLE_PORT=4330"
set "SAMPLE_URL=http://127.0.0.1:%SAMPLE_PORT%"
set "HERE=%~dp0"
pushd "%HERE%.." || (echo Could not open the app's folder. & exit /b 1)

set "INSTANCE=none"
for /f %%r in ('powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-RestMethod -Uri '%SAMPLE_URL%/api/instance' -TimeoutSec 3; if ($r.walkthrough -eq $true) { 'walkthrough' } elseif ($r.sample -eq $true) { 'sample' } else { 'other' } } catch { if ($_.Exception.Response) { 'other' } else { 'none' } }"') do set "INSTANCE=%%r"

set "SAMPLE_BASE="
if "%INSTANCE%"=="walkthrough" set "SAMPLE_BASE=%LOCALAPPDATA%\skallary-walkthrough"
if "%INSTANCE%"=="sample" set "SAMPLE_BASE=%LOCALAPPDATA%\skallary-sample"
if "%INSTANCE%"=="none" (
  echo The sample is not running. Start it with Start-Sample.cmd, then run this file again.
  goto :fail
)
if not defined SAMPLE_BASE (
  echo Something other than the sample app answers on port %SAMPLE_PORT%, so no commands window was opened.
  goto :fail
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%HERE%open-sample-commands.ps1" -Repo "%CD%" -Base "%SAMPLE_BASE%" || goto :fail
popd
exit /b 0

:fail
popd
pause
exit /b 1
