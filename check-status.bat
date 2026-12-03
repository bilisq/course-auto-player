@echo off
chcp 65001 >nul
setlocal
title Check Status
cd /d "%~dp0"
node auto-player.js status
echo.
pause