@echo off
rem Starts the app from the folder this file sits in. Node comes from PATH, else from Program Files.
rem In the release ZIP, scripts\check-node.cjs first confirms this Node.js is the version the
rem packages were prepared for (Start.cmd sets FINANCE_NODE_CHECKED when it has checked already).
rem The Start menu launcher runs this file with no window and sets SKALLARY_HIDDEN=1, so a failed
rem check ends at once instead of waiting for a key press nobody can see.
setlocal
title Skallary
cd /d "%~dp0" || exit /b 1
set "NODE_EXE=node"
where node >nul 2>nul || set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not "%FINANCE_NODE_CHECKED%"=="1" (
  "%NODE_EXE%" scripts\check-node.cjs || goto :failed
)
"%NODE_EXE%" --import tsx server\index.ts
exit /b %errorlevel%

:failed
if not "%SKALLARY_HIDDEN%"=="1" pause
exit /b 1
