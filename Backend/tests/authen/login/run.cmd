@echo off
setlocal
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 or newer, then run this script again.
  pause
  exit /b 1
)

node --test "%~dp0api.test.js"
set "TEST_EXIT=%ERRORLEVEL%"
echo.
pause
exit /b %TEST_EXIT%
