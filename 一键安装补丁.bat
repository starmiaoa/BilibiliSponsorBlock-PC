@echo off
chcp 65001 >nul
title Bilibili PC SponsorBlock Patch
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0patch.ps1"
echo.
if %errorlevel% neq 0 (
  echo [FAILED] Patch failed. Please check the error message above.
) else (
  echo [OK] Done! If Bilibili did not open automatically, please launch it manually.
)
echo.
pause
