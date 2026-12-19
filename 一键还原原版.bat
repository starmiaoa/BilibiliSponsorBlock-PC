@echo off
chcp 65001 >nul
title 哔哩哔哩 PC 客户端增强补丁 - 一键还原原版
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0restore.ps1"
echo.
if %errorlevel% neq 0 (
  echo [失败] 还原遇到错误，请查看上方提示信息。
) else (
  echo [完成] 已无损恢复为官方原版并解除自动更新锁定。
)
echo.
pause
