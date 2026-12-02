"""Built-in read-only LAN web server for desktop mode."""

from __future__ import annotations

import socket
import threading
import time
from typing import Any

import uvicorn

from .settings_store import SettingsStore


def _local_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("8.8.8.8", 80))
            address = sock.getsockname()[0]
            if address and not address.startswith("127."):
                return address
    except OSError:
        pass
    try:
        return socket.gethostbyname(socket.gethostname())
    except OSError:
        return "127.0.0.1"


class LanShareManager:
    """Start or stop a read-only web server on demand.

    The desktop app still uses its loopback-only writable server. The LAN
    listener is a second FastAPI app sharing the same LiveService, always in
    ``web`` mode so every write endpoint returns 403.
    """

    def __init__(self, service, settings: SettingsStore, avoid_ports: set[int] | None = None):
        self.service = service
        self.settings = settings
        self._avoid_ports = set(avoid_ports or ())
        self._lock = threading.RLock()
        self._server: uvicorn.Server | None = None
        self._thread: threading.Thread | None = None
        self._port = int(settings.lan_port or 8765)
        self._error: str | None = None
        self._url: str | None = None

    def _try_port(self, port: int) -> tuple[uvicorn.Server, threading.Thread] | str:
        # Import lazily: api -> service and lan_share -> api would otherwise
        # form an import cycle during module initialization.
        from .api import create_app

        try:
            app = create_app(mode="web", service=self.service, owns_service=False)
            config = uvicorn.Config(
                app,
                host="0.0.0.0",
                port=port,
                log_level="warning",
                access_log=False,
                lifespan="on",
                ws="auto",
                loop="asyncio",
            )
            server = uvicorn.Server(config)
            thread = threading.Thread(target=server.run, name="lan-web", daemon=True)
            thread.start()
            deadline = time.monotonic() + 5.0
            while time.monotonic() < deadline:
                if server.started:
                    return server, thread
                if not thread.is_alive():
                    break
                time.sleep(0.05)
            server.should_exit = True
            thread.join(timeout=2.0)
            return f"端口 {port} 无法启动"
        except OSError as exc:
            return f"端口 {port} 不可用：{exc}"
        except Exception as exc:  # pragma: no cover - defensive startup path
            return f"局域网服务启动失败：{exc}"

    def start(self) -> dict[str, Any]:
        with self._lock:
            if self._server is not None and self._thread is not None and self._thread.is_alive():
                return self.status()
            self._error = None
            saved = int(self.settings.lan_port or 8765)
            ports = [saved] + [port for port in range(8765, 8790) if port != saved]
            ports = [port for port in ports if port not in self._avoid_ports]
            result: tuple[uvicorn.Server, threading.Thread] | str | None = None
            used_port = ports[0] if ports else 8765
            for port in ports:
                result = self._try_port(port)
                if not isinstance(result, str):
                    used_port = port
                    break
                self._error = result
            if isinstance(result, str) or result is None:
                self._server = None
                self._thread = None
                self._url = None
                self.settings.set_lan(False)
                return self.status()
            self._server, self._thread = result
            self._port = used_port
            self._url = f"http://{_local_ip()}:{used_port}"
            self.settings.set_lan(True, used_port)
            return self.status()

    def stop(self, persist: bool = False) -> dict[str, Any]:
        with self._lock:
            server = self._server
            thread = self._thread
            self._server = None
            self._thread = None
            self._url = None
            self._error = None
        if server is not None:
            server.should_exit = True
        if thread is not None and thread.is_alive():
            thread.join(timeout=4.0)
        if persist:
            self.settings.set_lan(False)
        return self.status()

    def set_enabled(self, enabled: bool) -> dict[str, Any]:
        if enabled:
            return self.start()
        self.stop(persist=True)
        return self.status()

    def start_if_enabled(self) -> dict[str, Any]:
        if self.settings.lan_share:
            return self.start()
        return self.status()

    def status(self) -> dict[str, Any]:
        with self._lock:
            running = bool(
                self._server is not None
                and self._thread is not None
                and self._thread.is_alive()
            )
            return {
                "enabled": bool(self.settings.lan_share),
                "running": running,
                "port": self._port,
                "url": self._url if running else None,
                "host": "0.0.0.0",
                "readOnly": True,
                "error": self._error,
            }

    def shutdown(self) -> None:
        self.stop(persist=False)
