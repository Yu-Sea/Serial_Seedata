$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path '.venv\Scripts\python.exe')) {
  throw '未找到 .venv，请先运行 scripts/setup_windows.bat'
}
if (-not (Test-Path 'web\dist\index.html')) {
  npm run build:web
}

Write-Host '构建后端可执行文件…' -ForegroundColor Yellow
& .venv\Scripts\python.exe -m PyInstaller --noconfirm --clean packaging\backend.spec
if ($LASTEXITCODE -ne 0) { throw 'PyInstaller 构建失败' }

$server = Join-Path $root 'dist\SerialSeedataServer\SerialSeedataServer.exe'
if (-not (Test-Path $server)) { throw '没有生成 SerialSeedataServer.exe' }

Write-Host ''
Write-Host "后端已生成：$server" -ForegroundColor Green
Write-Host '可继续运行 scripts\package_windows.ps1 生成 Electron 便携包（需要 electron-builder）。'
Write-Host ''
