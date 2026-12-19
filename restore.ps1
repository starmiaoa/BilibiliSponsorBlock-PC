#Requires -Version 5.1
<#
.SYNOPSIS
  一键将哔哩哔哩 Windows PC 客户端无损恢复为原始未修改状态（并解除自动更新 NTFS ACL 锁定）。
#>
param(
  [switch]$NoRelaunch
)

$ErrorActionPreference = "Stop"
$PatchRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ResourceDir = Join-Path $env:APPDATA "bilibili\resource"
$VersionFile = Join-Path $ResourceDir ".version"
$UpdaterPending = Join-Path $env:LOCALAPPDATA "bilibili-updater\pending"

function Find-BilibiliExe {
  param([string]$RunningPath)
  if ($RunningPath -and (Test-Path $RunningPath)) { return $RunningPath }
  $regPaths = @(
    "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*"
  )
  foreach ($rp in $regPaths) {
    $items = Get-ItemProperty $rp -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match "哔哩哔哩|bilibili" }
    foreach ($it in $items) {
      if ($it.DisplayIcon) {
        $cand = ($it.DisplayIcon -split ",")[0].Trim('"')
        if ($cand -match "\.exe$" -and (Test-Path $cand)) { return $cand }
      }
      if ($it.InstallLocation) {
        $cand = Join-Path $it.InstallLocation "哔哩哔哩.exe"
        if (Test-Path $cand) { return $cand }
      }
    }
  }
  foreach ($drv in @("C", "D", "E", "F")) {
    foreach ($rel in @("Program Files\bilibili\哔哩哔哩.exe", "Program Files (x86)\bilibili\哔哩哔哩.exe", "bilibili\哔哩哔哩.exe")) {
      $c = "${drv}:\${rel}"
      if (Test-Path $c) { return $c }
    }
  }
  return $null
}

Write-Host "=== 哔哩哔哩 PC 客户端补丁还原 ===" -ForegroundColor Cyan

$procs = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match "bilibili|哔哩哔哩" })
$runningExe = $null
if ($procs.Count -gt 0) {
  foreach ($p in $procs) {
    try { if ($p.Path -and (Test-Path $p.Path)) { $runningExe = $p.Path; break } } catch {}
  }
  Write-Host "[1/3] 正在关闭运行中的哔哩哔哩客户端..." -ForegroundColor Yellow
  $procs | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}
$BiliExe = Find-BilibiliExe -RunningPath $runningExe

if (Test-Path $VersionFile) {
  & icacls $VersionFile /reset 2>$null | Out-Null
  (Get-Item -Force $VersionFile).IsReadOnly = $false
}
$TempDir = Join-Path $ResourceDir ".temp"
if (Test-Path $TempDir) {
  $ti = Get-Item -Force $TempDir
  if (-not $ti.PSIsContainer) {
    $ti.IsReadOnly = $false
    Remove-Item -Force $TempDir -ErrorAction SilentlyContinue
  }
}
if (Test-Path $UpdaterPending) {
  & icacls $UpdaterPending /reset 2>$null | Out-Null
  Remove-Item -Path $UpdaterPending -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host "[2/3] 正在从原始备份恢复 ASAR..." -ForegroundColor Yellow
& (Join-Path $PatchRoot "tools\asar-patcher.ps1") -Mode "restore" -ResourceDir $ResourceDir

if (-not $NoRelaunch -and $BiliExe -and (Test-Path $BiliExe)) {
  Write-Host "[3/3] 正在重启原版哔哩哔哩 ($BiliExe)..." -ForegroundColor Green
  Start-Process -FilePath $BiliExe
} else {
  Write-Host "[3/3] 还原完成！请手动启动哔哩哔哩 PC 客户端。" -ForegroundColor Green
}
