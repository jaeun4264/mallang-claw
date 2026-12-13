@echo off
setlocal
cd /d "%~dp0"
title Claw Game
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 or newer is required: https://nodejs.org
  pause
  exit /b 1
)
node -e "process.exit(+process.versions.node.split('.')[0]<24?1:0)"
if errorlevel 1 (
  echo Node.js 24 or newer is required. Update it here: https://nodejs.org
  pause
  exit /b 1
)
if not exist "node_modules\vite\bin\vite.js" (
  echo Installing packages. This happens only once...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto fail
)
echo Building the game...
node "node_modules\vite\bin\vite.js" build --logLevel warn
if errorlevel 1 goto fail
if "%PORT%"=="" set PORT=8787
if "%NO_BROWSER%"=="" start "" /min node -e "setTimeout(()=>require('child_process').exec('start http://localhost:'+process.env.PORT+'/'),1200)"
echo.
echo   Game is running: http://localhost:%PORT%/
echo   Close this window to stop.
echo.
node "server\main.ts"
if errorlevel 1 goto fail
exit /b 0
:fail
echo.
echo Something went wrong. See the message above.
pause
exit /b 1
