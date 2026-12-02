"""Backend entry point used by the desktop shell and the web server."""

from __future__ import annotations

import argparse
import json
import os
import secrets
import socket
import sys
import threading
import webbrowser

import uvicorn

from .api import create_app
from .config import APP_NAME, APP_VERSION, DEFAULT_PORT
from .lan_share import LanShareManager
from .service import LiveService
from .settings_store import SettingsStore


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="serial-seedata-server",
        description="Serial Seedata backend — serial bridge, history API and web UI",
    )
    parser.add_argument("--host", default=None, help="Bind host (default: 127.0.0.1 desktop, 0.0.0.0 web)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="Port, 0 chooses a free port")
    parser.add_argument(
        "--mode",
        choices=("desktop", "web"),
        default=os.environ.get("SERIAL_SEEDATA_MODE", "desktop"),
        help="desktop enables guarded local controls; web is read-only",
    )
    parser.add_argument("--token", default=None, help="Desktop control token (normally generated)")
    parser.add_argument("--data-dir", default=None, help="Portable data directory override")
    parser.add_argument("--demo", action="store_true", help="Start the synthetic signal source")
    parser.add_argument("--open", action="store_true", help="Open the web UI in a browser")
    parser.add_argument("--log-level", default="warning", choices=("critical", "error", "warning", "info", "debug"))
    parser.add_argument("--version", action="version", version=f"{APP_NAME} {APP_VERSION}")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.data_dir:
        os.environ["SERIAL_SEEDATA_DATA_DIR"] = str(args.data_dir)

    host = args.host or ("127.0.0.1" if args.mode == "desktop" else "0.0.0.0")
    port = int(args.port) if args.port else _free_port()
    token = (args.token or secrets.token_urlsafe(32)) if args.mode == "desktop" else None

    settings_store = SettingsStore()
    service = LiveService()
    manager = (
        LanShareManager(service, settings_store, avoid_ports={port})
        if args.mode == "desktop"
        else None
    )
    if manager is not None:
        manager.start_if_enabled()

    app = create_app(
        mode=args.mode,
        desktop_token=token,
        service=service,
        lan_manager=manager,
    )
    if args.demo:
        service.demo()

    base = f"http://{'127.0.0.1' if host in ('0.0.0.0', '::') else host}:{port}"
    ready = {
        "event": "ready",
        "url": base,
        "token": token,
        "mode": args.mode,
        "pid": os.getpid(),
        "lanShare": manager.status() if manager is not None else None,
    }
    # Electron reads this line. Keep it on its own line and flush immediately.
    print("SERIAL_SEEDATA_READY " + json.dumps(ready, ensure_ascii=False), flush=True)
    if args.open:
        threading.Timer(0.8, lambda: webbrowser.open(base)).start()

    config = uvicorn.Config(
        app,
        host=host,
        port=port,
        log_level=args.log_level,
        access_log=False,
        ws="auto",
        loop="asyncio",
        lifespan="on",
    )
    server = uvicorn.Server(config)
    try:
        server.run()
    except KeyboardInterrupt:
        pass
    finally:
        if manager is not None:
            try:
                manager.shutdown()
            except Exception:
                pass
        try:
            service.shutdown()
        except Exception:
            pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
