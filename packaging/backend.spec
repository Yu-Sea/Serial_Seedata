# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec for the headless Serial Seedata backend.

The resulting one-dir folder is bundled into Electron's resources/backend.
It also works as a standalone read-only web server: launch it with
``--mode web --host 0.0.0.0 --port 8765``.
"""

from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules

ROOT = Path(SPECPATH).resolve().parent
WEB_DIST = ROOT / "web" / "dist"

a = Analysis(
    [str(ROOT / "server_main.py")],
    pathex=[str(ROOT)],
    binaries=[],
    datas=[(str(WEB_DIST), "web/dist")] if WEB_DIST.is_dir() else [],
    hiddenimports=collect_submodules("uvicorn")
    + ["websockets", "websockets.legacy.server", "serial.tools.list_ports"],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter", "PySide6", "pyqtgraph", "matplotlib", "scipy", "pandas"],
    noarchive=False,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="SerialSeedataServer",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=str(ROOT / "desktop" / "assets" / "icon.ico"),
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="SerialSeedataServer",
)
