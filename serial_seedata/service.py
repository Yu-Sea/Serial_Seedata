"""Application services: live buffer, history, comparisons and exports."""

from __future__ import annotations

import math
import threading
import time
from collections import OrderedDict, deque
from datetime import datetime
from pathlib import Path
from typing import Any, Sequence

import numpy as np

from .config import (
    API_SAMPLE_LIMIT,
    APP_VERSION,
    BAUD_RATES,
    DEFAULT_VIEW_SAMPLES,
    MAX_CHANNELS,
    MAX_EXPORT_ROWS,
    MAX_HISTORY_SESSIONS,
    MAX_SAMPLES,
    SNAPSHOT_SAMPLES,
    exports_dir,
)
from .csv_import import parse_export_csv
from .data_store import (
    CompareResult,
    DataStore,
    compare_series,
    downsample_window,
    series_payload,
)
from .exporters import default_export_name, export_csv, safe_filename
from .history_store import HistoryStore, SessionInfo
from .serial_service import SerialService


def _finite(value: float) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _session_dict(info: SessionInfo) -> dict[str, Any]:
    return {
        "id": info.session_id,
        "name": info.name,
        "createdAt": info.created_at.isoformat(timespec="seconds"),
        "samples": info.samples,
        "channels": info.channels,
        "channelNames": list(info.channel_names),
        "sizeBytes": info.size_bytes,
        "sizeLabel": info.size_text,
        "port": info.port,
        "baud": info.baud,
    }


def _compare_dict(result: CompareResult, x: np.ndarray | None = None) -> dict[str, Any]:
    rates = result.rate_series
    if x is not None and len(rates) > API_SAMPLE_LIMIT:
        x, downsampled = downsample_window(
            x.astype(np.int64),
            rates.astype(np.float32).reshape(-1, 1),
            API_SAMPLE_LIMIT,
        )
        rates = downsampled[:, 0]
    payload: dict[str, Any] = {
        "samples": result.samples,
        "validSamples": result.valid_samples,
        "skippedZero": result.skipped_zero,
        "aLabel": result.a_label,
        "bLabel": result.b_label,
        "currentA": _finite(result.current_a),
        "currentB": _finite(result.current_b),
        "currentDiff": _finite(result.current_diff),
        "currentRate": _finite(result.current_rate),
        "meanAbsRate": _finite(result.mean_abs_rate),
        "maxAbsRate": _finite(result.max_abs_rate),
        "meanAbsDiff": _finite(result.mean_abs_diff),
        "maxAbsDiff": _finite(result.max_abs_diff),
        "rate": [
            None if not math.isfinite(float(value)) else round(float(value), 6)
            for value in rates
        ],
    }
    if x is not None and len(x) == len(rates):
        payload["x"] = [int(value) for value in x]
    return payload


class HistoryCache:
    """Small LRU cache so hover/range calls do not re-read compressed files."""

    def __init__(self, limit: int = 3):
        self.limit = limit
        self._items: OrderedDict[str, tuple[np.ndarray, SessionInfo]] = OrderedDict()
        self._lock = threading.RLock()

    def get(self, store: HistoryStore, session_id: str) -> tuple[np.ndarray, SessionInfo]:
        with self._lock:
            if session_id in self._items:
                self._items.move_to_end(session_id)
                return self._items[session_id]
        data, info = store.load(session_id)
        with self._lock:
            self._items[session_id] = (data, info)
            self._items.move_to_end(session_id)
            while len(self._items) > self.limit:
                self._items.popitem(last=False)
        return data, info

    def invalidate(self, session_id: str | None = None) -> None:
        with self._lock:
            if session_id is None:
                self._items.clear()
            else:
                self._items.pop(session_id, None)


class LiveService:
    """Single-process state shared by desktop and web clients."""

    def __init__(self, data_dir: Path | None = None):
        self.started_at = datetime.now().astimezone()
        self.lock = threading.RLock()
        self.store = DataStore()
        self.message_max = 300
        self._messages: deque[dict[str, Any]] = deque(maxlen=self.message_max)
        self._message_seq = 0
        self.history = HistoryStore(data_dir / "history" if data_dir else None)
        self.history_cache = HistoryCache()
        self._state_revision = 0
        self._load_failures = 0
        self._last_save: tuple[float, str] | None = None
        self.serial = SerialService(self._ingest, self._state_changed)
        self._history_changed = 0

    # ------------------------------------------------------------------ data
    def _ingest(self, lines: list[str]) -> None:
        if not lines:
            return
        received_at = datetime.now().astimezone().isoformat(timespec="seconds")
        with self.lock:
            for raw in lines:
                text = str(raw).strip()
                if not text:
                    continue
                self._message_seq += 1
                self._messages.append(
                    {
                        "id": self._message_seq,
                        "text": text[:1200],
                        "time": received_at,
                    }
                )
            result = self.store.append_lines(lines)
            if result.accepted:
                self._state_revision += 1

    def _state_changed(self) -> None:
        with self.lock:
            self._state_revision += 1

    @property
    def revision(self) -> int:
        return self._state_revision + self.store.version

    def state(self) -> dict[str, Any]:
        with self.lock:
            stats = self.store.stats()
            names = list(self.store.names)
            last = self.store.last_values()
            last_values = [
                None if not math.isfinite(float(value)) else round(float(value), 6)
                for value in last
            ]
            serial_state = self.serial.snapshot()
            return {
                "appVersion": APP_VERSION,
                "status": serial_state["status"],
                "detail": serial_state["detail"],
                "port": serial_state["port"],
                "baud": serial_state["baud"],
                "autoReconnect": serial_state["autoReconnect"],
                "connected": serial_state["connected"],
                "demo": serial_state["demo"],
                "stats": stats,
                "channels": [{"index": index, "name": name} for index, name in enumerate(names)],
                "channelNames": names,
                "lastValues": last_values,
                "revision": self.revision,
                "dataRevision": self.store.version,
                "stateRevision": self._state_revision,
                "historyRevision": self._history_changed,
                "messageSeq": self._message_seq,
                "messageCount": len(self._messages),
                "messageMax": self.message_max,
                "serverTime": datetime.now().astimezone().isoformat(timespec="seconds"),
                "limits": {
                    "maxSamples": MAX_SAMPLES,
                    "maxChannels": MAX_CHANNELS,
                    "maxHistorySessions": MAX_HISTORY_SESSIONS,
                    "maxExportRows": MAX_EXPORT_ROWS,
                    "maxApiSamples": API_SAMPLE_LIMIT,
                    "snapshotSamples": SNAPSHOT_SAMPLES,
                    "defaultViewSamples": DEFAULT_VIEW_SAMPLES,
                    "baudRates": list(BAUD_RATES),
                },
            }

    def window(
        self,
        start: int | None = None,
        end: int | None = None,
        *,
        limit: int = DEFAULT_VIEW_SAMPLES,
        max_points: int = API_SAMPLE_LIMIT,
        channels: Sequence[int] | None = None,
    ) -> dict[str, Any]:
        max_points = max(8, min(int(max_points), API_SAMPLE_LIMIT))
        limit = max(1, min(int(limit), MAX_SAMPLES))
        with self.lock:
            first = self.store.first_index
            last = self.store.next_index
            if self.store.used == 0:
                start_i = end_i = last
            else:
                if start is None and end is None:
                    start_i, end_i = max(first, last - limit), last
                elif start is None:
                    end_i = max(first, min(int(end), last))
                    start_i = max(first, end_i - limit)
                elif end is None:
                    start_i = max(first, min(int(start), last))
                    end_i = min(last, start_i + limit)
                else:
                    start_i = max(first, min(int(start), last))
                    end_i = max(first, min(int(end), last))
                    if end_i <= start_i:
                        end_i = min(last, start_i + 1)
            all_names = self.store.names
            selected = (
                [index for index in channels if 0 <= index < len(all_names)]
                if channels is not None
                else list(range(len(all_names)))
            )
            if not selected:
                selected = list(range(len(all_names)))
            x, values, _ = self.store.slice_window(start_i, end_i, selected)
            names = [all_names[index] for index in selected]
            payload = series_payload(x, values, names, max_points=max_points)
            payload.update(
                {
                    "start": int(start_i),
                    "end": int(end_i),
                    "firstIndex": int(first),
                    "nextIndex": int(last),
                    "revision": self.store.version,
                    "channels": [
                        {"index": index, "name": all_names[index]} for index in selected
                    ],
                }
            )
            return payload

    def latest(self, limit: int = 500) -> dict[str, Any]:
        return self.window(limit=limit, max_points=API_SAMPLE_LIMIT)

    def snapshot(self, limit: int = SNAPSHOT_SAMPLES) -> dict[str, Any]:
        return {
            "type": "snapshot",
            "state": self.state(),
            "window": self.window(limit=limit, max_points=API_SAMPLE_LIMIT),
        }

    def append_since(self, cursor: int) -> dict[str, Any] | None:
        with self.lock:
            first = self.store.first_index
            last = self.store.next_index
            if cursor < first or cursor > last:
                return None
            if cursor == last:
                return {"type": "append", "x": [], "series": [], "state": self.state()}
            x, values, names = self.store.slice_window(cursor, last, None)
            payload = series_payload(x, values, names, max_points=API_SAMPLE_LIMIT)
            payload.update(
                {
                    "type": "append",
                    "nextIndex": int(last),
                    "revision": self.store.version,
                    "state": self.state(),
                }
            )
            return payload

    # ----------------------------------------------------------------- serial
    def connect(self, port: str, baud: int, auto_reconnect: bool = True) -> None:
        self.serial.connect(port, baud, auto_reconnect)

    def disconnect(self) -> None:
        self.serial.disconnect()

    def demo(self) -> None:
        self.serial.start_demo()

    def stop_demo(self) -> None:
        self.serial.stop_demo()

    def clear(self) -> None:
        with self.lock:
            self.store.clear()
            self._state_revision += 1

    def delete_live_range(self, start: int, end: int) -> int:
        with self.lock:
            deleted = self.store.delete_range(start, end)
            if deleted:
                self._state_revision += 1
            return deleted

    def messages(self, after: int = 0, limit: int = 300) -> dict[str, Any]:
        limit = max(1, min(int(limit), self.message_max))
        with self.lock:
            items = [dict(item) for item in self._messages if int(item["id"]) > int(after)]
            return {
                "messages": items[-limit:],
                "seq": self._message_seq,
                "count": len(self._messages),
                "max": self.message_max,
            }

    def channel_stats(self) -> dict[str, Any]:
        with self.lock:
            data = self.store.data()
            names = list(self.store.names)
            channels: list[dict[str, Any]] = []
            for index, name in enumerate(names):
                column = np.asarray(data[:, index], dtype=np.float64)
                finite = column[np.isfinite(column)]
                if finite.size == 0:
                    channels.append(
                        {
                            "index": index,
                            "name": name,
                            "current": None,
                            "min": None,
                            "max": None,
                            "mean": None,
                            "count": 0,
                        }
                    )
                    continue
                current = float(finite[-1])
                channels.append(
                    {
                        "index": index,
                        "name": name,
                        "current": round(current, 9),
                        "min": round(float(np.min(finite)), 9),
                        "max": round(float(np.max(finite)), 9),
                        "mean": round(float(np.mean(finite)), 9),
                        "count": int(finite.size),
                    }
                )
            return {
                "channels": channels,
                "used": int(self.store.used),
                "timestamp": datetime.now().astimezone().isoformat(timespec="seconds"),
            }

    def ports(self, force: bool = False) -> list[dict[str, str]]:
        return [port.as_dict() for port in self.serial.ports(force=force)]

    # ---------------------------------------------------------------- history
    def list_history(self) -> dict[str, Any]:
        sessions = self.history.list_sessions()
        return {
            "sessions": [_session_dict(info) for info in sessions],
            "count": len(sessions),
            "max": MAX_HISTORY_SESSIONS,
            "totalBytes": self.history.total_bytes(),
            "errors": list(self.history.last_scan_errors),
            "revision": self._history_changed,
        }

    def _load_history(self, session_id: str) -> tuple[np.ndarray, SessionInfo]:
        return self.history_cache.get(self.history, session_id)

    def history_session(self, session_id: str) -> dict[str, Any]:
        data, info = self._load_history(session_id)
        return {
            "session": _session_dict(info),
            "samples": int(data.shape[0]),
            "channels": int(data.shape[1]),
            "channelNames": list(info.channel_names),
            "firstIndex": 0,
            "nextIndex": int(data.shape[0]),
        }

    def history_window(
        self,
        session_id: str,
        start: int | None = None,
        end: int | None = None,
        *,
        limit: int | None = None,
        max_points: int = API_SAMPLE_LIMIT,
        channels: Sequence[int] | None = None,
    ) -> dict[str, Any]:
        data, info = self._load_history(session_id)
        total = int(data.shape[0])
        max_points = max(8, min(int(max_points), API_SAMPLE_LIMIT))
        if total == 0:
            return {
                "x": [],
                "series": [],
                "start": 0,
                "end": 0,
                "firstIndex": 0,
                "nextIndex": 0,
                "revision": 0,
                "channels": [],
            }
        if limit is None:
            limit = total
        limit = max(1, min(int(limit), total))
        if start is None and end is None:
            start_i, end_i = max(0, total - limit), total
        elif start is None:
            end_i = max(0, min(int(end), total))
            start_i = max(0, end_i - limit)
        elif end is None:
            start_i = max(0, min(int(start), total))
            end_i = min(total, start_i + limit)
        else:
            start_i = max(0, min(int(start), total))
            end_i = max(0, min(int(end), total))
            if end_i <= start_i:
                end_i = min(total, start_i + 1)
        names = list(info.channel_names)
        if channels is None:
            selected = list(range(data.shape[1]))
        else:
            selected = [index for index in channels if 0 <= index < data.shape[1]]
        if not selected:
            selected = list(range(data.shape[1]))
        block = data[start_i:end_i][:, selected]
        x = np.arange(start_i, end_i, dtype=np.int64)
        if len(x) > max_points:
            x, block = downsample_window(x, block, max_points)
        payload = series_payload(x, block, [names[index] for index in selected], max_points=max_points)
        payload.update(
            {
                "start": int(start_i),
                "end": int(end_i),
                "firstIndex": 0,
                "nextIndex": total,
                "revision": int(info.created_at.timestamp()),
                "channels": [
                    {"index": index, "name": names[index]} for index in selected
                ],
            }
        )
        return payload

    def save_history(self, name: str) -> dict[str, Any]:
        with self.lock:
            data, names = self.store.snapshot()
            port = self.serial.snapshot().get("port", "")
            baud = int(self.serial.snapshot().get("baud", 0) or 0)
        with self.lock:
            info = self.history.save(data, names, name, port, baud)
            self._history_changed += 1
        self._last_save = (time.time(), info.session_id)
        return _session_dict(info)

    def rename_history(self, session_id: str, name: str) -> dict[str, Any]:
        info = self.history.rename(session_id, name)
        self.history_cache.invalidate(session_id)
        with self.lock:
            self._history_changed += 1
        return _session_dict(info)

    def delete_history(self, session_id: str) -> None:
        self.history.delete(session_id)
        self.history_cache.invalidate(session_id)
        with self.lock:
            self._history_changed += 1

    def delete_history_range(self, session_id: str, start: int, end: int) -> dict[str, Any]:
        before = self._load_history(session_id)[1].samples
        info = self.history.delete_range(session_id, start, end)
        self.history_cache.invalidate(session_id)
        with self.lock:
            self._history_changed += 1
        return {
            "deleted": max(0, int(before) - int(info.samples)),
            "session": _session_dict(info),
            "samples": int(info.samples),
        }

    def import_history(self, text: str, name: str | None = None) -> dict[str, Any]:
        data, names, truncated = parse_export_csv(text)
        fallback = f"导入 {datetime.now().strftime('%m-%d %H:%M:%S')}"
        with self.lock:
            info = self.history.save(data, names, name or fallback)
            self._history_changed += 1
        self.history_cache.invalidate(info.session_id)
        return {
            "session": _session_dict(info),
            "rows": int(data.shape[0]),
            "truncated": int(truncated),
        }

    def export_history(self, session_id: str, name: str | None = None) -> dict[str, Any]:
        data, info = self._load_history(session_id)
        filename = safe_filename(name or f"{info.name}_{default_export_name()}", "history")
        if not filename.lower().endswith(".csv"):
            filename += ".csv"
        path = exports_dir() / filename
        rows = export_csv(path, data, info.channel_names)
        return {
            "path": str(path),
            "filename": path.name,
            "rows": rows,
            "downloadUrl": f"/api/v1/exports/{path.name}",
        }

    # ----------------------------------------------------------------- export
    def export_live(
        self,
        *,
        start: int | None = None,
        end: int | None = None,
        name: str | None = None,
    ) -> dict[str, Any]:
        with self.lock:
            first = self.store.first_index
            last = self.store.next_index
            start_i = max(first, int(start)) if start is not None else first
            end_i = min(last, int(end)) if end is not None else last
            x, values, names = self.store.slice_window(start_i, end_i, None)
        filename = safe_filename(name or default_export_name(), "serial_data")
        if not filename.lower().endswith(".csv"):
            filename += ".csv"
        path = exports_dir() / filename
        # export_csv adds its own sample column; values are the channel matrix.
        rows = export_csv(path, values, names, start_index=int(start_i))
        return {
            "path": str(path),
            "filename": path.name,
            "rows": rows,
            "start": int(start_i),
            "end": int(end_i),
            "downloadUrl": f"/api/v1/exports/{path.name}",
        }

    # ---------------------------------------------------------------- compare
    def compare_live(
        self,
        a: int,
        b: int,
        baseline: str = "A",
        start: int | None = None,
        end: int | None = None,
    ) -> dict[str, Any]:
        with self.lock:
            first = self.store.first_index
            last = self.store.next_index
            start_i = max(first, int(start)) if start is not None else first
            end_i = min(last, int(end)) if end is not None else last
            x, values, names = self.store.slice_window(start_i, end_i, None)
            if values.size == 0 or a >= values.shape[1] or b >= values.shape[1]:
                raise ValueError("通道超出当前数据范围")
            result = compare_series(values, a, b, names, baseline)
            return _compare_dict(result, x)

    def compare_history(
        self,
        session_id: str,
        a: int,
        b: int,
        baseline: str = "A",
        start: int | None = None,
        end: int | None = None,
    ) -> dict[str, Any]:
        data, info = self._load_history(session_id)
        total = int(data.shape[0])
        start_i = max(0, int(start)) if start is not None else 0
        end_i = min(total, int(end)) if end is not None else total
        block = data[start_i:end_i]
        if block.size == 0 or a >= block.shape[1] or b >= block.shape[1]:
            raise ValueError("通道超出当前数据范围")
        result = compare_series(block, a, b, list(info.channel_names), baseline)
        x = np.arange(start_i, end_i, dtype=np.int64)
        return _compare_dict(result, x)

    def shutdown(self) -> None:
        self.serial.shutdown()
