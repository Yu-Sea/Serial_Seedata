#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ ! -x node_modules/electron/dist/electron ]; then
  echo "未找到 Linux Electron 运行时，请先运行 npm install" >&2
  exit 1
fi
if [ ! -x .venv/bin/python ]; then
  echo "未找到 .venv，请先运行 ./scripts/setup_linux_arm64.sh" >&2
  exit 1
fi

VERSION="$(node -p "require('./package.json').version")"
ARCH="$(uname -m)"
if [ "$ARCH" != "aarch64" ] && [ "$ARCH" != "arm64" ]; then
  echo "此脚本用于 ARM64；当前架构：$ARCH" >&2
  exit 1
fi

npm run build:web
./scripts/build_linux_arm64.sh

APP="$ROOT/release/SerialSeedata-$VERSION-linux-arm64"
rm -rf "$APP"
mkdir -p "$APP/resources/app"

cp -a node_modules/electron/dist/. "$APP/"
mv "$APP/electron" "$APP/serial-seedata"
chmod +x "$APP/serial-seedata"
rm -f "$APP/resources/default_app.asar"

cp desktop/main.cjs desktop/preload.cjs desktop/splash.html desktop/package.json "$APP/resources/app/"
cp -a desktop/assets "$APP/resources/app/"
cp -a dist/SerialSeedataServer "$APP/resources/backend"

cat > "$APP/run.sh" <<'EOF'
#!/bin/sh
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PLATFORM="${SERIAL_SEEDATA_OZONE_PLATFORM:-}"
if [ -z "$PLATFORM" ] && [ -n "${DISPLAY:-}" ]; then PLATFORM=x11; fi
if [ -z "$PLATFORM" ] && [ -n "${WAYLAND_DISPLAY:-}" ]; then PLATFORM=wayland; fi
if [ "${SERIAL_SEEDATA_NO_SANDBOX:-1}" = "1" ]; then
  if [ -n "$PLATFORM" ]; then
    exec "$DIR/serial-seedata" --no-sandbox --ozone-platform="$PLATFORM" "$@"
  fi
  exec "$DIR/serial-seedata" --no-sandbox "$@"
fi
if [ -n "$PLATFORM" ]; then
  exec "$DIR/serial-seedata" --ozone-platform="$PLATFORM" "$@"
fi
exec "$DIR/serial-seedata" "$@"
EOF
chmod +x "$APP/run.sh"

cat > "$APP/README.txt" <<EOF
Serial Seedata $VERSION — Linux ARM64 portable
================================================

运行：./run.sh
（ARM64 默认传入 --no-sandbox，以兼容关闭 user namespace 的开发板）
（有 Xwayland 时默认使用 X11；如需强制 Wayland：SERIAL_SEEDATA_OZONE_PLATFORM=wayland ./run.sh）

所有设置、历史和导出都保存在本文件夹的 data/ 目录内。
删除整个 SerialSeedata-$VERSION-linux-arm64 文件夹即可完全卸载。

只读 Web 模式：
  resources/backend/SerialSeedataServer --mode web --host 0.0.0.0 --port 8765
然后平板访问 http://开发板局域网IP:8765
EOF

cp README.md CHANGELOG.md LICENSE "$APP/"
rm -rf "$APP/data"
TAR="$ROOT/release/SerialSeedata-$VERSION-linux-arm64.tar.gz"
tar -C "$ROOT/release" -czf "$TAR" "SerialSeedata-$VERSION-linux-arm64"
sha256sum "$TAR"
ls -lh "$TAR"
