#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
PORT="${PORT:-8765}"

if [ ! -x .venv/bin/python ]; then
  echo "未找到 .venv，请先运行 ./scripts/setup_linux_arm64.sh" >&2
  exit 1
fi
if [ ! -f web/dist/index.html ]; then
  npm run build:web
fi

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
echo
echo "  Serial Seedata · 只读 Web"
echo "  本机：http://127.0.0.1:${PORT}"
if [ -n "$IP" ]; then echo "  平板：http://${IP}:${PORT}"; fi
echo "  连接、保存、导出与删除接口在此模式下完全关闭。"
echo
exec .venv/bin/python -m serial_seedata.server --mode web --host 0.0.0.0 --port "$PORT"
