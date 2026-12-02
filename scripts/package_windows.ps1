$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path 'node_modules\electron\dist\electron.exe')) {
  throw '未找到 Electron 运行时。请先运行 npm install，或执行 scripts\setup_windows.bat。'
}
if (-not (Test-Path '.venv\Scripts\python.exe')) {
  throw '未找到 .venv，请先运行 scripts/setup_windows.bat'
}

Write-Host '[1/3] 构建 React 界面' -ForegroundColor Yellow
npm run build:web
if ($LASTEXITCODE -ne 0) { throw '前端构建失败' }

Write-Host '[2/3] 构建后端可执行文件' -ForegroundColor Yellow
& powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build_windows.ps1
if ($LASTEXITCODE -ne 0) { throw '后端构建失败' }

Write-Host '[3/3] 组装 Electron 便携目录' -ForegroundColor Yellow
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$releaseRoot = Join-Path $root 'release'
$releaseDir = Join-Path $releaseRoot "SerialSeedata-$version-windows-x64"
$appDir = $releaseDir
$usedStage = $false
if (Test-Path $releaseDir) {
  try {
    Remove-Item $releaseDir -Recurse -Force -ErrorAction Stop
  } catch {
    # A preview/indexer can briefly hold one Electron file open. Build in a
    # staging folder whose leaf name is still the public folder name, so the
    # ZIP root stays correct and the build is not blocked by that handle.
    $stageRoot = Join-Path $releaseRoot ".stage-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    $appDir = Join-Path $stageRoot "SerialSeedata-$version-windows-x64"
    $usedStage = $true
    Write-Warning "发布目录被占用，改为临时目录组装：$appDir"
  }
}
New-Item -ItemType Directory -Force $appDir | Out-Null

Copy-Item -Path 'node_modules\electron\dist\*' -Destination $appDir -Recurse -Force
Rename-Item -Path (Join-Path $appDir 'electron.exe') -NewName 'SerialSeedataCore.exe'
Remove-Item -Path (Join-Path $appDir 'resources\default_app.asar') -Force -ErrorAction SilentlyContinue

$appResources = Join-Path $appDir 'resources\app'
New-Item -ItemType Directory -Force $appResources | Out-Null
Copy-Item desktop\main.cjs,desktop\preload.cjs,desktop\splash.html,desktop\package.json $appResources -Force
Copy-Item desktop\assets $appResources -Recurse -Force
Copy-Item dist\SerialSeedataServer (Join-Path $appDir 'resources\backend') -Recurse -Force

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { throw '未找到 .NET Framework csc.exe，无法生成便携启动器。' }
& $csc /nologo /target:winexe /platform:anycpu /optimize+ /codepage:65001 `
  /win32icon:desktop\assets\icon.ico `
  /reference:System.dll /reference:System.Core.dll /reference:System.Windows.Forms.dll `
  /out:"$appDir\SerialSeedata.exe" desktop\launcher.cs
if ($LASTEXITCODE -ne 0) { throw '便携启动器编译失败' }

@"
@echo off
cd /d "%~dp0"
echo Serial Seedata diagnostic start
echo.
echo Starting SerialSeedataCore.exe with Chromium logging...
echo Keep this window open and report any error text below.
echo.
"SerialSeedataCore.exe" --no-sandbox --enable-logging
echo.
echo The application exited with code %errorlevel%.
pause
"@ | Set-Content -Path (Join-Path $appDir 'Debug-Start.cmd') -Encoding ASCII

Copy-Item README.md,CHANGELOG.md,LICENSE $appDir -Force
Copy-Item docs $appDir -Recurse -Force

@"
Serial Seedata $version — Windows x64 portable
================================================

双击 SerialSeedata.exe 启动。

如果双击没有反应，运行 Debug-Start.cmd 查看错误信息。

所有设置、历史和导出都保存在本文件夹的 data\ 目录内。
删除整个 SerialSeedata-$version-windows-x64 文件夹即可完全卸载。
程序不会写入注册表，也不会在 AppData 中保存用户数据。

只读 Web 模式：
  resources\backend\SerialSeedataServer.exe --mode web --host 0.0.0.0 --port 8765
然后平板访问 http://电脑局域网IP:8765

数据目录：$releaseDir\data
"@ | Set-Content -Path (Join-Path $appDir 'README.txt') -Encoding UTF8

# The app must start with a clean data directory; remove QA leftovers.
if (Test-Path (Join-Path $appDir 'data')) { Remove-Item (Join-Path $appDir 'data') -Recurse -Force }

# Electron's upstream distribution uses 1980-01-01 timestamps for
# reproducible builds. Normalize them so Explorer does not show every runtime
# file as 1980 and so the ZIP entries carry a meaningful build date.
$buildTime = Get-Date
Get-ChildItem -LiteralPath $appDir -Recurse -Force | ForEach-Object {
  try {
    $_.CreationTime = $buildTime
    $_.LastWriteTime = $buildTime
  } catch {
    # Some read-only runtime files are best effort.
  }
}

$zip = Join-Path $releaseRoot "SerialSeedata-$version-windows-x64.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
  $appDir,
  $zip,
  [System.IO.Compression.CompressionLevel]::Optimal,
  $true
)

$hash = (Get-FileHash $zip -Algorithm SHA256).Hash
$size = (Get-Item $zip).Length
Write-Host ''
Write-Host "已生成：$zip" -ForegroundColor Green
Write-Host ("大小：{0:N1} MB" -f ($size / 1MB))
Write-Host "SHA256：$hash"

if ($usedStage) {
  Remove-Item $stageRoot -Recurse -Force -ErrorAction SilentlyContinue
}
