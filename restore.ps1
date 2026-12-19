#Requires -Version 5.1
<#
.SYNOPSIS
  一键将哔哩哔哩 Windows PC 客户端无损恢复为原始未修改状态（还原 ASAR、app-asar.sha256 并解除自动更新锁定）。
#>
param(
  [switch]$NoRelaunch
)

$ErrorActionPreference = "Stop"
$PatchRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ResourceDir = Join-Path $env:APPDATA "bilibili\resource"
$VersionFile = Join-Path $ResourceDir ".version"
$UpdaterPending = Join-Path $env:LOCALAPPDATA "bilibili-updater\pending"

function Test-IsAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal($id)
  return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Test-FileWritable {
  param([string]$Path)
  try {
    $fs = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Write, [IO.FileShare]::ReadWrite)
    $fs.Close()
    return $true
  } catch {
    return $false
  }
}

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

# Restore v1.21.2+ app-asar.sha256 if backed up
if ($BiliExe) {
  $shaFile = Join-Path (Split-Path -Parent $BiliExe) "resources\app-asar.sha256"
  $shaBak = $shaFile + ".bak"
  if (Test-Path $shaBak) {
    if (-not (Test-FileWritable $shaFile) -and -not (Test-IsAdmin)) {
      Write-Host "[提示] 需要管理员权限以恢复 app-asar.sha256，正在请求提升..." -ForegroundColor Yellow
      $argList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"")
      if ($NoRelaunch) { $argList += "-NoRelaunch" }
      $ep = Start-Process -FilePath "powershell.exe" -Verb RunAs -ArgumentList $argList -Wait -PassThru
      exit $ep.ExitCode
    }
    Copy-Item $shaBak $shaFile -Force
    Remove-Item $shaBak -Force -ErrorAction SilentlyContinue
    Write-Host "[Restore] 已恢复原版校验文件: $shaFile" -ForegroundColor Green
  }
}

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