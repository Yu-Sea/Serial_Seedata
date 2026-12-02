#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

SUDO=""
if [ "$(id -u)" -ne 0 ]; then SUDO="sudo"; fi

echo
echo "  Serial Seedata · Ubuntu / Debian ARM64 setup"
echo "  --------------------------------------------"

if ! command -v python3 >/dev/null 2>&1; then
  echo "缺少 python3，请先安装：sudo apt-get install -y python3 python3-venv" >&2
  exit 1
fi
PY_OK="$(python3 -c 'import sys; print(1 if sys.version_info >= (3,10) else 0)')"
if [ "$PY_OK" != "1" ]; then
  echo "需要 Python 3.10+，当前：$(python3 --version)" >&2
  exit 1
fi

echo "[1/5] 安装系统运行库（Electron / 中文字体 / Python venv）"
if [ "${SERIAL_SEEDATA_SKIP_APT:-0}" != "1" ]; then
  $SUDO apt-get update
  ALSA="libasound2"
  if apt-cache show libasound2t64 >/dev/null 2>&1; then ALSA="libasound2t64"; fi
  $SUDO apt-get install -y --no-install-recommends \
    python3 python3-venv python3-pip \
    libnss3 libatk1.0-0 libatk-bridge2.0-0 libgtk-3-0 libgbm1 \
    libxss1 libxtst6 libxrandr2 libxcomposite1 libxdamage1 libxfixes3 \
    libxkbcommon0 libpango-1.0-0 libcairo2 libatspi2.0-0 libcups2 libdrm2 \
    libxcb-cursor0 libxcb-present0 libxcb-sync1 libxcb-xfixes0 \
    libx11-xcb1 libxcb-dri3-0 "$ALSA" fonts-noto-cjk ca-certificates curl
fi

NODE_OK=0
if command -v node >/dev/null 2>&1; then
  NODE_OK="$(node -e 'const v=process.versions.node.split(".").map(Number); const ok=(v[0]===20&&v[1]>=19)||(v[0]===22&&v[1]>=12)||v[0]>22; process.stdout.write(ok?"1":"0")' 2>/dev/null || echo 0)"
fi
if [ "$NODE_OK" != "1" ]; then
  echo "[2/5] Node.js 版本不满足 Vite 8，安装 Node.js 22 LTS"
  if ! command -v curl >/dev/null 2>&1; then
    echo "需要 Node.js 20.19+ / 22.12+ 与 npm，请手动安装后重试。" >&2
    exit 1
  fi
  if [ -n "$SUDO" ]; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO -E bash -
  else
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  fi
  $SUDO apt-get install -y nodejs
else
  echo "[2/5] Node.js $(node --version)"
fi

if [ ! -x .venv/bin/python ]; then
  echo "[3/5] 创建项目内 Python 虚拟环境 .venv"
  python3 -m venv .venv
else
  echo "[3/5] 复用已有 .venv"
fi
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements-linux-arm64.txt

echo "[4/5] 安装前端依赖"
npm install --no-audit --no-fund

echo "[5/5] 构建 React 界面"
npm run build:web

chmod +x scripts/*.sh

echo
echo "  安装完成。"
echo "  桌面应用： ./scripts/run_linux.sh"
echo "  只读 Web： ./scripts/run_linux_web.sh"
echo "  可选桌面图标： ./scripts/install_linux_desktop.sh"
echo
echo "  如果 Electron 提示 sandbox 错误，运行脚本会自动设置"
echo "  SERIAL_SEEDATA_NO_SANDBOX=1（ARM64 默认开启）。"
echo
