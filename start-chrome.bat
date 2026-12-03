@echo off
setlocal
title Start Course Browser

rem ---- ????????????----
if "%CAP_PORT%"=="" set "CAP_PORT=9222"

rem ---- ???? Chromium ????? ----
set "BROWSER="
if not defined CAP_BROWSER (
    if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe"  set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
)
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe" set "BROWSER=%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\360\360Chrome\Chrome\Application\360chrome.exe" set "BROWSER=%ProgramFiles(x86)%\360\360Chrome\Chrome\Application\360chrome.exe"
if defined CAP_BROWSER set "BROWSER=%CAP_BROWSER%"

rem ---- ??????????? chrome-profile ----
set "PROFILE=%~dp0chrome-profile"
if not exist "%PROFILE%" set "PROFILE=%USERPROFILE%\.dsh-cua\profile"

echo ==========================================
echo   Start browser for course automation
echo   Browser: %BROWSER%
echo   Profile: %PROFILE%
echo   Port   : %CAP_PORT%
echo ==========================================
echo.

if not defined BROWSER (
    echo [ERROR] No Chromium-based browser found.
    echo         Set it manually, for example:
    echo             set "CAP_BROWSER=D:\Apps\msedge.exe"
    pause
    exit /b 1
)

start "" "%BROWSER%" --remote-debugging-port=%CAP_PORT% --remote-allow-origins=* --user-data-dir="%PROFILE%" --no-first-run --no-default-browser-check https://zyk.icve.com.cn/

echo Browser launched with remote debugging on port %CAP_PORT%.
echo.
echo Next steps:
echo   1) Log in inside that window (first time only)
echo   2) Open a courseware page
echo   3) Double-click run-auto.bat
echo.
ping -n 7 127.0.0.1 >nul