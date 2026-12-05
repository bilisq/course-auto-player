@echo off
chcp 65001 >nul
setlocal
title Course Auto Player
set "NODE=node"
if "%CAP_PORT%"=="" set "CAP_PORT=9222"
set "CAP_PORT=%CAP_PORT%"
rem Max lessons per run (raise this if the course has more)
set "CAP_MAX=200"
rem Wait after playback ends, so the platform can sync progress (ms)
set "CAP_SETTLE=3000"
cd /d "%~dp0"

echo ==========================================
echo   Course Auto Player
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js not found in PATH.
    echo         Install Node 18+ from https://nodejs.org/
    pause
    exit /b 1
)

echo [1/2] Checking current courseware ...
echo.
"%NODE%" auto-player.js status
if errorlevel 1 goto fail

echo.
echo [2/2] Playing. Press Ctrl+C to stop.
echo.
"%NODE%" auto-player.js run

echo.
echo Done.
pause
exit /b 0

:fail
echo.
echo [ERROR] Cannot reach the browser.
echo         Run start-chrome.bat first, then open a courseware page.
echo.
pause
exit /b 1