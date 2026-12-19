@echo off
chcp 65001 >nul
title Bilibili PC SponsorBlock Restore
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0restore.ps1"
echo.
if %errorlevel% neq 0 (
  echo [FAILED] Restore failed. Please check the error message above.
) else (
  echo [OK] Restored to original Bilibili client.
)
echo.
pause
