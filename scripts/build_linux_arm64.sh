#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ ! -x .venv/bin/python ]; then
  echo "未找到 .venv，请先运行 ./scripts/setup_linux_arm64.sh" >&2
  exit 1
fi
if [ ! -f web/dist/index.html ]; then
  npm run build:web
fi

echo "构建后端可执行文件（必须在目标 ARM64 机器上执行）…"
.venv/bin/python -m PyInstaller --noconfirm --clean packaging/backend.spec

echo
echo "后端已生成：$ROOT/dist/SerialSeedataServer/SerialSeedataServer"
echo "如需 Electron 便携包，安装 electron-builder 后运行 packaging 脚本。"
echo
