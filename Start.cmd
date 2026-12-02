@echo off
setlocal
rem In the sample commands window, open the sample (after checking it is the sample), never the real app.
if "%SKALLARY_SAMPLE%"=="1" goto :sample
if not exist "%~dp0dist\index.html" goto :setup
if not exist "%~dp0node_modules\better-sqlite3\package.json" goto :setup
call "%~dp0run.bat"
exit /b %errorlevel%

:setup
echo Open PowerShell in the Skallary folder and run npm run setup before starting Skallary.
pause
exit /b 1

:sample
call "%~dp0cli\finance.cmd" --open-sample
exit /b %errorlevel%
