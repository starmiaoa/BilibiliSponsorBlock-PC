@echo off
chcp 65001 >nul
title 哔哩哔哩 PC 客户端增强补丁 - 一键安装
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0patch.ps1"
echo.
if %errorlevel% neq 0 (
  echo [失败] 补丁执行遇到错误，请查看上方提示信息。
) else (
  echo [完成] 如 B 站未自动弹出，请手动打开桌面上的哔哩哔哩客户端即可。
)
echo.
pause
