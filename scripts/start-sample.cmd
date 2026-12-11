@echo off
rem Start the app with made-up data, or reopen the sample if it is already running.
rem   Start-Sample.cmd            a blank sample that walks the setup interview, with answers ready
rem   Start-Sample.cmd --filled   the sample with a year of data already loaded
rem Each sample lives in its own folder (the filled sample in %LOCALAPPDATA%\skallary-sample, the
rem walk-through in %LOCALAPPDATA%\skallary-walkthrough) and runs on its own port, 4330, so it
rem never shares a database or a window with a real copy of the app.
rem The browser opens only after the server on that port says it is the sample.
setlocal
title Skallary Sample
set "SAMPLE_PORT=4330"
set "SAMPLE_URL=http://127.0.0.1:%SAMPLE_PORT%"
set "FILLED_BASE=%LOCALAPPDATA%\skallary-sample"
set "WALK_BASE=%LOCALAPPDATA%\skallary-walkthrough"
set "PID_FILE=%WALK_BASE%\walkthrough.pid"
rem This file's own folder, kept before the options are read: shift moves %0 too, so %~dp0
rem would point elsewhere after an option such as --filled.
set "HERE=%~dp0"

set "MODE=walkthrough"
:parse
if "%~1"=="" goto :parsed
if /i "%~1"=="--filled" (
  set "MODE=filled"
  shift
  goto :parse
)
echo Unknown option: %~1
echo Use Start-Sample.cmd for the walk-through, or Start-Sample.cmd --filled for the filled sample.
exit /b 1
:parsed
set "SAMPLE_BASE=%WALK_BASE%"
if "%MODE%"=="filled" set "SAMPLE_BASE=%FILLED_BASE%"

rem This file sits in scripts\; the app is the folder above it.
pushd "%HERE%.." || (echo Could not open the app's folder. & exit /b 1)

where node >nul 2>nul || (echo Node.js was not found. Install it, then start this file again. & goto :fail)
rem In the release ZIP, confirm this Node.js is the version its packages were prepared for.
node scripts\check-node.cjs || goto :fail

if not exist "dist\index.html" (
  echo The app's pages have not been built yet. In this folder:
  echo   %CD%
  echo run this once:  npm run build
  echo then start this file again.
  goto :fail
)

rem Already running?
call :ask_instance 1
if "%INSTANCE%"=="other" goto :not_sample
if "%MODE%"=="filled" (
  rem A running filled sample is opened as it is; a running walk-through this file started is replaced.
  if "%INSTANCE%"=="sample" goto :open
  if "%INSTANCE%"=="walkthrough" goto :stop_walkthrough
  goto :build_filled
)

rem Walk-through: a filled sample is never replaced from here.
if "%INSTANCE%"=="sample" goto :filled_running
if "%INSTANCE%"=="walkthrough" goto :stop_walkthrough
goto :build_walkthrough

:stop_walkthrough
echo Stopping the earlier walk-through.
set "STOP_RESULT=none"
for /f %%s in ('powershell -NoProfile -ExecutionPolicy Bypass -File "%HERE%sample-stop-walkthrough.ps1" -Port %SAMPLE_PORT% -PidFile "%PID_FILE%"') do set "STOP_RESULT=%%s"
if not "%STOP_RESULT%"=="stopped" goto :could_not_stop
if "%MODE%"=="filled" goto :build_filled
goto :build_walkthrough

:build_filled
rem Built once: the builder keeps a filled sample, and replaces only a walk-through left in this
rem folder by a sample from before the two folders were split.
echo Getting the filled sample ready. The first time, this takes a few seconds.
node --import tsx demo\build-sample-db.ts --if-needed || (echo The sample data could not be built. & goto :fail)
goto :start_server

:build_walkthrough
echo Building a blank sample with the setup answers ready.
node --import tsx demo\build-sample-db.ts --walkthrough || (echo The sample data could not be built. & goto :fail)

:start_server
echo Starting the sample app on port %SAMPLE_PORT%.
rem The sample folder, port and switches are set for the server process only: the browser
rem opened below keeps the usual LOCALAPPDATA, so it uses its usual profile.
set "SERVER_PID="
set "SERVER_START="
for /f "tokens=1,2" %%p in ('powershell -NoProfile -ExecutionPolicy Bypass -Command "$env:LOCALAPPDATA = '%SAMPLE_BASE%'; $env:FINANCE_PORT = '%SAMPLE_PORT%'; $env:FINANCE_NO_AUTOSYNC = '1'; $env:FINANCE_NO_OPEN = '1'; $p = Start-Process -FilePath node -ArgumentList '--import', 'tsx', 'server\index.ts' -WindowStyle Minimized -PassThru; '{0} {1}' -f $p.Id, $p.StartTime.ToUniversalTime().Ticks"') do (
  set "SERVER_PID=%%p"
  set "SERVER_START=%%q"
)
if not defined SERVER_PID (echo The sample app could not be started. & goto :fail)

rem Remember the walk-through server, with its start time, so the next start stops that one and
rem nothing else, even if Windows has given its PID to another program since.
if "%MODE%"=="walkthrough" (
  >"%PID_FILE%" echo %SERVER_PID% %SERVER_START%
) else (
  if exist "%PID_FILE%" del "%PID_FILE%" >nul 2>nul
)

call :ask_instance 30
if "%MODE%"=="walkthrough" if "%INSTANCE%"=="walkthrough" goto :open
if "%MODE%"=="filled" if "%INSTANCE%"=="sample" goto :open
rem Not the sample (a database there that this app did not build), or no answer: stop the
rem server this file started, so nothing is left running on that port.
taskkill /PID %SERVER_PID% /T /F >nul 2>nul
if exist "%PID_FILE%" del "%PID_FILE%" >nul 2>nul
if "%INSTANCE%"=="other" (
  echo The database in %SAMPLE_BASE% is not sample data, so nothing was opened.
  echo Move it out of that folder, then start this file again.
  goto :fail
)
echo The sample app did not start. Run "node --import tsx server\index.ts" with LOCALAPPDATA set to
echo %SAMPLE_BASE% and FINANCE_PORT set to %SAMPLE_PORT% to see why.
goto :fail

:open
rem The sample in an app window of its own (Edge or Chrome, never a tab beside another copy of
rem the app), then the "Skallary Sample commands" window, where skl reaches only the sample,
rem brought to the front so it does not land behind the browser. When no browser opens, the
rem helper says how to open the sample, and this window stays open so it can be read.
powershell -NoProfile -ExecutionPolicy Bypass -File "%HERE%open-sample-windows.ps1" -Repo "%CD%" -Base "%SAMPLE_BASE%" -Url "%SAMPLE_URL%" || goto :fail
popd
exit /b 0

:not_sample
echo Something other than the sample app answers on port %SAMPLE_PORT%, so nothing was opened.
echo Close it, then start this file again.
goto :fail

:filled_running
echo The filled sample is running on port %SAMPLE_PORT%, and this file did not start a walk-through there.
echo Close the filled sample's minimized console window, then start this file again.
echo To open the filled sample instead, run Start-Sample.cmd --filled.
goto :fail

:could_not_stop
echo A walk-through sample is running on port %SAMPLE_PORT%, but this file did not start it, or it did not stop in time.
echo Close its minimized console window, then start this file again.
goto :fail

:fail
popd
pause
exit /b 1

rem Sets INSTANCE to walkthrough, sample, other or none, asking the port for up to %1 seconds.
:ask_instance
set "INSTANCE=none"
for /f %%r in ('powershell -NoProfile -ExecutionPolicy Bypass -Command "$until = (Get-Date).AddSeconds(%1); do { try { $r = Invoke-RestMethod -Uri '%SAMPLE_URL%/api/instance' -TimeoutSec 2; if ($r.walkthrough -eq $true) { 'walkthrough' } elseif ($r.sample -eq $true) { 'sample' } else { 'other' }; exit } catch { if ($_.Exception.Response) { 'other'; exit }; Start-Sleep -Milliseconds 500 } } while ((Get-Date) -lt $until); 'none'"') do set "INSTANCE=%%r"
exit /b 0
