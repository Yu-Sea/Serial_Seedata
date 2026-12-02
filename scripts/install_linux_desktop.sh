#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APPS="$HOME/.local/share/applications"
ICONS="$HOME/.local/share/icons/hicolor/256x256/apps"
mkdir -p "$APPS" "$ICONS"
cp "$ROOT/desktop/assets/icon-256.png" "$ICONS/serial-seedata.png"
cat > "$APPS/serial-seedata.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Serial Seedata
Comment=串口数据可视化调试台
Exec=bash "$ROOT/scripts/run_linux.sh"
Path=$ROOT
Icon=serial-seedata
Terminal=false
Categories=Development;Electronics;Science;
StartupWMClass=serial-seedata
EOF
chmod +x "$APPS/serial-seedata.desktop"
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPS" >/dev/null 2>&1 || true
fi
echo "已安装桌面入口：$APPS/serial-seedata.desktop"
echo "卸载：删除该文件和 $ICONS/serial-seedata.png，或删除整个程序文件夹。"
