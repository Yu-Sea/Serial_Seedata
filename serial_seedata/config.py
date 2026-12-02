"""Application-wide constants, portable paths and small helpers."""

from __future__ import annotations

import os
import sys
from pathlib import Path

APP_NAME = "Serial Seedata"
APP_ID = "SerialSeedata"
APP_VERSION = "2.0.0"
API_VERSION = "v1"

_cached_data_dir: Path | None = None

# Hard limits. They are intentionally conservative: this is a live debugging
# tool, not a data logger. Everything above the limits rolls off the buffer.
MAX_SAMPLES = 100_000          # rows retained per live / history session
MAX_CHANNELS = 16              # S1 ... S16
MAX_HISTORY_SESSIONS = 30      # explicitly saved sessions
MAX_EXPORT_ROWS = 100_000      # exported CSV rows
MAX_IMPORT_BYTES = 32 * 1024 * 1024
MAX_HISTORY_NAME = 60
DEFAULT_VIEW_SAMPLES = 500
Y_PADDING = 0.10
CURVE_WIDTH = 1.75

# Network defaults
DEFAULT_PORT = 8765
STREAM_INTERVAL_MS = 120
API_SAMPLE_LIMIT = 4000        # maximum samples returned in one window
SNAPSHOT_SAMPLES = 2400        # warm buffer sent to a newly connected chart

BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]


def app_root() -> Path:
    """Directory that contains the executable or the source project."""

    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def _is_writable(directory: Path) -> bool:
    probe = directory / f".write-test-{os.getpid()}"
    try:
        with open(probe, "wb") as handle:
            handle.write(b"ok")
        probe.unlink()
        return True
    except OSError:
        try:
            if probe.exists():
                probe.unlink()
        except OSError:
            pass
        return False


def app_data_dir() -> Path:
    """Return the portable writable data directory.

    Everything the application writes lives under ``<app folder>/data``:
    settings, history and generated CSV files. Deleting the application
    folder therefore removes every user-visible artifact. No registry keys,
    AppData cache or per-user history are written.

    ``SERIAL_SEEDATA_DATA_DIR`` overrides the location for tests, Electron and
    an explicitly chosen portable data folder.
    """

    global _cached_data_dir
    if _cached_data_dir is not None:
        return _cached_data_dir

    override = os.environ.get("SERIAL_SEEDATA_DATA_DIR")
    if override:
        root = Path(override).expanduser()
        if not root.is_absolute():
            root = app_root() / root
    else:
        root = app_root() / "data"

    try:
        root.mkdir(parents=True, exist_ok=True)
        if not _is_writable(root):
            raise PermissionError(f"目录不可写: {root}")
    except OSError as exc:
        raise RuntimeError(
            "程序目录不可写，无法创建数据文件夹。\n"
            f"{root}\n"
            "请把整个 Serial Seedata 文件夹放到可写的位置（例如桌面或用户目录），"
            "不要直接放在 Program Files 等受保护目录。\n"
            f"系统错误：{exc}"
        ) from exc

    _cached_data_dir = root
    return root


def settings_path() -> Path:
    return app_data_dir() / "settings.json"


def history_dir() -> Path:
    path = app_data_dir() / "history"
    path.mkdir(parents=True, exist_ok=True)
    return path


def exports_dir() -> Path:
    path = app_data_dir() / "exports"
    path.mkdir(parents=True, exist_ok=True)
    return path


def runtime_dir() -> Path:
    path = app_data_dir() / "runtime"
    path.mkdir(parents=True, exist_ok=True)
    return path


def web_dist_dir() -> Path | None:
    """Locate the built React application (development and packaged)."""

    override = os.environ.get("SERIAL_SEEDATA_WEB_DIST")
    candidates: list[Path] = []
    if override:
        candidates.append(Path(override).expanduser())
    candidates.extend(
        [
            app_root() / "web" / "dist",
            app_root() / "dist-web",
            Path(__file__).resolve().parent / "web",
        ]
    )
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        candidates.insert(0, Path(meipass) / "web" / "dist")
        candidates.insert(1, Path(meipass) / "web_dist")
    for candidate in candidates:
        if (candidate / "index.html").is_file():
            return candidate
    return None


def resource_path(relative: str) -> Path:
    relative_path = Path(relative)
    if getattr(sys, "_MEIPASS", None):
        base = Path(sys._MEIPASS)
        for candidate_base in (base, base / "serial_seedata"):
            candidate = candidate_base / relative_path
            if candidate.exists():
                return candidate
        return base / relative_path
    return Path(__file__).resolve().parent / relative_path


def default_session_name() -> str:
    from datetime import datetime

    return f"调试记录 {datetime.now().strftime('%m-%d %H:%M:%S')}"


def format_int(value: int) -> str:
    return f"{int(value):,}"


def format_value(value: float | None) -> str:
    """Compact serial value formatting for labels and hover cards."""

    if value is None:
        return "—"
    try:
        number = float(value)
    except (TypeError, ValueError):
        return "—"
    if number != number:  # NaN
        return "—"
    if number == float("inf"):
        return "∞"
    if number == float("-inf"):
        return "−∞"
    if number == 0:
        return "0"
    magnitude = abs(number)
    if magnitude >= 1e7 or magnitude < 1e-4:
        return f"{number:.5g}"
    text = f"{number:.6f}".rstrip("0").rstrip(".")
    return text if text not in ("", "-0") else "0"
