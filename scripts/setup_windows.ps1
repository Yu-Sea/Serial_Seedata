$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host ''
Write-Host '  Serial Seedata · Windows setup' -ForegroundColor Cyan
Write-Host '  --------------------------------' -ForegroundColor DarkGray

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
  throw '未找到 Python。请安装 Python 3.10+ 并勾选 Add python.exe to PATH。'
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw '未找到 Node.js。请安装 Node.js 20.19+ / 22.12+（推荐 22 LTS）。'
}

$nodeVersion = [version]((node --version).TrimStart('v'))
$nodeOk = (($nodeVersion -ge [version]'20.19.0') -and ($nodeVersion -lt [version]'21.0.0')) -or ($nodeVersion -ge [version]'22.12.0')
if (-not $nodeOk) {
  throw "Node.js 版本不满足 Vite 8：$((node --version))。需要 Node.js 20.19+ 或 22.12+。"
}

$venvPython = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPython)) {
  Write-Host '[1/4] 创建项目内 Python 虚拟环境 .venv' -ForegroundColor Yellow
  python -m venv .venv
} else {
  Write-Host '[1/4] 复用已有 .venv' -ForegroundColor DarkGray
}

Write-Host '[2/4] 安装后端依赖（FastAPI / uvicorn / pyserial / numpy）' -ForegroundColor Yellow
& $venvPython -m pip install --upgrade pip
& $venvPython -m pip install -r requirements-dev.txt

Write-Host '[3/4] 安装前端依赖' -ForegroundColor Yellow
npm install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'npm install 失败' }

Write-Host '[4/4] 构建 React 界面' -ForegroundColor Yellow
npm run build:web
if ($LASTEXITCODE -ne 0) { throw '前端构建失败' }

Write-Host ''
Write-Host '  安装完成。' -ForegroundColor Green
Write-Host '  桌面应用： npm run start' -ForegroundColor White
Write-Host '  开发模式： npm run dev:desktop' -ForegroundColor DarkGray
Write-Host '  只读 Web： npm run start:web  然后访问 http://127.0.0.1:8765' -ForegroundColor DarkGray
Write-Host ''
