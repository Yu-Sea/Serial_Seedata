#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if ! command -v node >/dev/null 2>&1; then
  echo "未找到 Node.js，请先运行 ./scripts/setup_linux_arm64.sh" >&2
  exit 1
fi
if [ ! -x .venv/bin/python ]; then
  echo "未找到 .venv，请先运行 ./scripts/setup_linux_arm64.sh" >&2
  exit 1
fi
if [ ! -f web/dist/index.html ]; then
  echo "构建 React 界面…"
  npm run build:web
fi
if [ ! -x node_modules/electron/dist/electron ]; then
  echo "Electron 运行时未安装，执行 npm install…"
  npm install --no-audit --no-fund
fi

if [ "$(uname -m)" = "aarch64" ] || [ "$(uname -m)" = "arm64" ]; then
  export SERIAL_SEEDATA_NO_SANDBOX="${SERIAL_SEEDATA_NO_SANDBOX:-1}"
fi
# 有 Xwayland 时默认走 X11；RDK S100 等板子的 Wayland 后端会卡在启动画面。
# 需要强制 Wayland：SERIAL_SEEDATA_OZONE_PLATFORM=wayland ./scripts/run_linux.sh

exec node scripts/dev-desktop.mjs --production
