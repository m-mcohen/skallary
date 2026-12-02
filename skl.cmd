@echo off
rem With no words, open the app. With words, run its commands.
if not "%~1"=="" goto commands
if "%SKALLARY_SAMPLE%"=="1" (
  call "%~dp0cli\finance.cmd" --open-sample
) else (
  call "%~dp0Start.cmd"
)
exit /b %ERRORLEVEL%
:commands
call "%~dp0cli\finance.cmd" %*
exit /b %ERRORLEVEL%
