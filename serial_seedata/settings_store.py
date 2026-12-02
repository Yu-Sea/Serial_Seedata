"""Small persistent application settings stored inside the portable data dir."""

from __future__ import annotations

import json
import os
import tempfile
import threading
from pathlib import Path
from typing import Any

from .config import app_data_dir


class SettingsStore:
    """JSON settings with atomic writes.

    This is intentionally separate from browser preferences: the LAN sharing
    switch must survive an Electron restart and is owned by the backend.
    """

    def __init__(self, path: Path | None = None):
        self.path = Path(path) if path is not None else app_data_dir() / "settings.json"
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._data: dict[str, Any] = self._load()

    def _load(self) -> dict[str, Any]:
        try:
            payload = json.loads(self.path.read_text(encoding="utf-8-sig"))
            if not isinstance(payload, dict):
                return {}
            return payload
        except (OSError, ValueError, TypeError):
            return {}

    def reload(self) -> None:
        with self._lock:
            self._data = self._load()

    def get(self, key: str, default: Any = None) -> Any:
        with self._lock:
            return self._data.get(key, default)

    @property
    def lan_share(self) -> bool:
        return bool(self.get("lan_share", False))

    @property
    def lan_port(self) -> int:
        try:
            return int(self.get("lan_port", 8765))
        except (TypeError, ValueError):
            return 8765

    def set_lan(self, enabled: bool, port: int | None = None) -> None:
        with self._lock:
            self._data["lan_share"] = bool(enabled)
            if port is not None:
                self._data["lan_port"] = int(port)
            self._write()

    def _write(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temp: str | None = None
        try:
            fd, temp = tempfile.mkstemp(prefix=".settings-", suffix=".json", dir=self.path.parent)
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump(self._data, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
            os.replace(temp, self.path)
            temp = None
        finally:
            if temp:
                try:
                    Path(temp).unlink(missing_ok=True)
                except OSError:
                    pass
