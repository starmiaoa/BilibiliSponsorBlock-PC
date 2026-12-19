#Requires -Version 5.1
<#
.SYNOPSIS
  一键为哔哩哔哩 Windows PC 客户端注入（免装 Node.js，自动识别安装路径，兼容 v1.16 ~ v1.21.2+）：
  1. Re:BilibiliSponsorBlock 完整空降助手（原生 UI 融入 B 站设置与播放器控制栏）
  2. 彻底去除播放页右侧小火箭/传奇推流广告及首页推荐流同款推广卡片
  3. 自动适配 v1.21.2+ 的 app-asar.sha256 校验，并通过只读 ACL 阻止后台静默热更新覆盖补丁
#>
param(
  [switch]$NoRelaunch
)

$ErrorActionPreference = "Stop"
$PatchRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ResourceDir = Join-Path $env:APPDATA "bilibili\resource"
$VersionFile = Join-Path $ResourceDir ".version"
$UpdaterDir = Join-Path $env:LOCALAPPDATA "bilibili-updater"
$UpdaterPending = Join-Path $UpdaterDir "pending"
$CurrentSid = "*" + [Security.Principal.WindowsIdentity]::GetCurrent().User.Value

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
    $items = Get-ItemProperty $rp -ErrorAction SilentlyContinue | Where-Object {
      $_.DisplayName -match "哔哩哔哩|bilibili"
    }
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

  $commonRel = @(
    "Program Files\bilibili\哔哩哔哩.exe",
    "Program Files (x86)\bilibili\哔哩哔哩.exe",
    "bilibili\哔哩哔哩.exe",
    "Bilibili\哔哩哔哩.exe"
  )
  $candidates = @(
    (Join-Path $env:LOCALAPPDATA "Programs\bilibili\哔哩哔哩.exe")
  )
  foreach ($drv in @("C", "D", "E", "F")) {
    foreach ($rel in $commonRel) {
      $candidates += "${drv}:\${rel}"
    }
  }
  foreach ($c in $candidates) {
    if (Test-Path $c) { return $c }
  }

  try {
    $wsh = New-Object -ComObject WScript.Shell
    $lnkDirs = @(
      [Environment]::GetFolderPath("Desktop"),
      [Environment]::GetFolderPath("CommonDesktopDirectory"),
      (Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"),
      (Join-Path $env:ProgramData "Microsoft\Windows\Start Menu\Programs")
    ) | Where-Object { $_ -and (Test-Path $_) }
    foreach ($dir in $lnkDirs) {
      $lnks = Get-ChildItem -Path $dir -Filter "*.lnk" -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "哔哩哔哩|bilibili" }
      foreach ($lnk in $lnks) {
        $target = $wsh.CreateShortcut($lnk.FullName).TargetPath
        if ($target -and $target -match "\.exe$" -and (Test-Path $target)) { return $target }
      }
    }
  } catch {}

  return $null
}

Write-Host "=== 哔哩哔哩 PC 客户端增强补丁 (Re:BSB + 去推流广告 + 防自动更新) ===" -ForegroundColor Cyan

# 1. Detect running path first, then stop running Bilibili PC processes cleanly
$procs = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match "bilibili|哔哩哔哩" })
$runningExe = $null
if ($procs.Count -gt 0) {
  foreach ($p in $procs) {
    try {
      if ($p.Path -and (Test-Path $p.Path)) { $runningExe = $p.Path; break }
    } catch {}
  }
  Write-Host "[1/4] 正在关闭运行中的哔哩哔哩客户端 ($($procs.Count) 个进程)..." -ForegroundColor Yellow
  $procs | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}
$BiliExe = Find-BilibiliExe -RunningPath $runningExe

# If v1.21.2+ app-asar.sha256 exists in Program Files and isn't writable, auto-elevate cleanly via UAC
$Sha256File = $null
if ($BiliExe) {
  $candSha = Join-Path (Split-Path -Parent $BiliExe) "resources\app-asar.sha256"
  if (Test-Path $candSha) {
    $Sha256File = $candSha
    if (-not (Test-FileWritable $Sha256File) -and -not (Test-IsAdmin)) {
      Write-Host "[提示] 检测到 B 站 v1.21.2+ 校验文件位于受保护目录，正在请求管理员权限..." -ForegroundColor Yellow
      $argList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"")
      if ($NoRelaunch) { $argList += "-NoRelaunch" }
      $ep = Start-Process -FilePath "powershell.exe" -Verb RunAs -ArgumentList $argList -Wait -PassThru
      exit $ep.ExitCode
    }
  }
}

# 2. Unlock .version temporarily (in case re-patching) and ensure .temp is a normal directory
if (Test-Path $VersionFile) {
  & icacls $VersionFile /reset 2>$null | Out-Null
  $item = Get-Item -Force $VersionFile
  if ($item.IsReadOnly) { $item.IsReadOnly = $false }
}
$TempDir = Join-Path $ResourceDir ".temp"
if (Test-Path $TempDir) {
  $ti = Get-Item -Force $TempDir
  if (-not $ti.PSIsContainer) {
    $ti.IsReadOnly = $false
    Remove-Item -Force $TempDir -ErrorAction SilentlyContinue
  }
}

# 3. Run zero-dependency pure .NET ASAR patcher (no Node.js required!)
Write-Host "[2/4] 正在备份并注入补丁到当前热更新包..." -ForegroundColor Yellow
& (Join-Path $PatchRoot "tools\asar-patcher.ps1") -Mode "patch" -ResourceDir $ResourceDir -SrcDir (Join-Path $PatchRoot "src")

# 3.5 For Bilibili v1.21.2+: sync resources\app-asar.sha256 with patched ASAR SHA-256 so verify.js passes!
if ($Sha256File -and (Test-Path $VersionFile)) {
  $ver = (Get-Content -Raw $VersionFile).Trim()
  $md5 = [BitConverter]::ToString([Security.Cryptography.MD5]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($ver))).Replace("-","").ToLower().Substring(0,16)
  $patchedAsar = Join-Path $ResourceDir "$md5.asar"
  if (Test-Path $patchedAsar) {
    $shaBak = $Sha256File + ".bak"
    if (-not (Test-Path $shaBak)) {
      Copy-Item $Sha256File $shaBak -Force
    }
    $newSha = (Get-FileHash $patchedAsar -Algorithm SHA256).Hash.ToLower()
    [IO.File]::WriteAllText($Sha256File, "$newSha`n", (New-Object Text.UTF8Encoding($false)))
    Write-Host "[2.5/4] 已同步更新 v1.21.2+ 校验文件 (app-asar.sha256) 以通过原生校验。" -ForegroundColor Green
  }
}

# 4. Block background silent hot-updates & electron-updater full-installer staging
Write-Host "[3/4] 正在加固防自动更新（只读 + NTFS 只读 ACL 锁定 .version 与 bilibili-updater\pending）..." -ForegroundColor Yellow
if (Test-Path $VersionFile) {
  (Get-Item -Force $VersionFile).IsReadOnly = $true
  & icacls $VersionFile /inheritance:r /grant:r "*S-1-1-0:(R)" /grant:r "*S-1-5-32-544:(R,WDAC)" /grant:r "*S-1-5-18:(R)" /grant:r "${CurrentSid}:(R,WDAC)" | Out-Null
}

if (-not (Test-Path $UpdaterDir)) {
  New-Item -ItemType Directory -Path $UpdaterDir -Force | Out-Null
}
if (Test-Path $UpdaterPending) {
  & icacls $UpdaterPending /reset 2>$null | Out-Null
  Remove-Item -Path $UpdaterPending -Recurse -Force -ErrorAction SilentlyContinue
}
New-Item -ItemType Directory -Path $UpdaterPending -Force | Out-Null
& icacls $UpdaterPending /inheritance:r /grant:r "*S-1-1-0:(RX)" /grant:r "*S-1-5-32-544:(RX,WDAC)" /grant:r "*S-1-5-18:(RX)" /grant:r "${CurrentSid}:(RX,WDAC)" | Out-Null

# 5. Relaunch Bilibili PC client
if (-not $NoRelaunch -and $BiliExe -and (Test-Path $BiliExe)) {
  Write-Host "[4/4] 正在启动哔哩哔哩 PC 客户端 ($BiliExe)..." -ForegroundColor Green
  Start-Process -FilePath $BiliExe
} else {
  Write-Host "[4/4] 补丁注入已完成！请手动启动您的哔哩哔哩 PC 客户端。" -ForegroundColor Green
}