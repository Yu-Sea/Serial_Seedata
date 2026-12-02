"""Explicitly saved history sessions (compressed, bounded, no logs)."""

from __future__ import annotations

import json
import os
import re
import uuid
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

import numpy as np

from .config import (
    APP_VERSION,
    MAX_CHANNELS,
    MAX_HISTORY_NAME,
    MAX_HISTORY_SESSIONS,
    MAX_SAMPLES,
    history_dir,
)

_ID_RE = re.compile(r"^[A-Za-z0-9_\-]+$")


@dataclass(frozen=True)
class SessionInfo:
    session_id: str
    path: Path
    name: str
    created_at: datetime
    samples: int
    channels: int
    channel_names: tuple[str, ...]
    size_bytes: int
    port: str = ""
    baud: int = 0

    @property
    def date_text(self) -> str:
        return self.created_at.strftime("%Y-%m-%d %H:%M")

    @property
    def detail_text(self) -> str:
        return f"{self.samples:,} 样本 · {self.channels} 通道 · {self.size_text}"

    @property
    def size_text(self) -> str:
        size = float(self.size_bytes)
        if size < 1024:
            return f"{int(size)} B"
        if size < 1024 * 1024:
            return f"{size / 1024:.0f} KB"
        return f"{size / (1024 * 1024):.1f} MB"


class HistoryStore:
    def __init__(self, root: Path | None = None):
        self.root = Path(root) if root is not None else history_dir()
        self.root.mkdir(parents=True, exist_ok=True)
        self.last_scan_errors: list[str] = []

    # ------------------------------------------------------------------ paths
    def _path(self, session_id: str) -> Path:
        if not _ID_RE.fullmatch(session_id):
            raise ValueError("非法会话 ID")
        return self.root / f"{session_id}.npz"

    def max_sessions(self) -> int:
        return MAX_HISTORY_SESSIONS

    def is_full(self) -> bool:
        return len(self.list_sessions()) >= MAX_HISTORY_SESSIONS

    def count(self) -> int:
        return len(list(self.root.glob("*.npz")))

    def total_bytes(self) -> int:
        total = 0
        for path in self.root.glob("*.npz"):
            try:
                total += path.stat().st_size
            except OSError:
                pass
        return total

    # ------------------------------------------------------------------- save
    def save(
        self,
        data: np.ndarray,
        channel_names: tuple[str, ...] | list[str],
        name: str,
        port: str = "",
        baud: int = 0,
    ) -> SessionInfo:
        if len(self.list_sessions()) >= MAX_HISTORY_SESSIONS:
            raise RuntimeError(
                f"历史会话已达上限（{MAX_HISTORY_SESSIONS} 条），请先删除旧会话"
            )
        array = np.asarray(data, dtype=np.float32)
        if array.ndim != 2 or array.shape[0] == 0 or array.shape[1] == 0:
            raise ValueError("没有可保存的数据")
        array = array[-MAX_SAMPLES:, :MAX_CHANNELS].copy()
        names = list(channel_names)[: array.shape[1]]
        while len(names) < array.shape[1]:
            names.append(f"S{len(names) + 1}")
        clean_name = self._clean_name(name)
        created = datetime.now().astimezone()
        session_id = f"{created.strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:6]}"
        path = self._path(session_id)
        meta = {
            "format": 1,
            "app": APP_VERSION,
            "name": clean_name,
            "created_at": created.isoformat(timespec="seconds"),
            "samples": int(array.shape[0]),
            "channels": int(array.shape[1]),
            "channel_names": names,
            "port": str(port or ""),
            "baud": int(baud or 0),
        }
        self._write_atomic(path, array, meta)
        return self._info(session_id, path, meta)

    def _clean_name(self, name: str) -> str:
        clean = " ".join(str(name or "").strip().split())
        if not clean:
            clean = "未命名会话"
        return clean[:MAX_HISTORY_NAME]

    def _write_atomic(self, path: Path, array: np.ndarray, meta: dict[str, Any]) -> None:
        tmp = self.root / f".tmp-{uuid.uuid4().hex}.npz"
        try:
            with open(tmp, "wb") as handle:
                np.savez_compressed(
                    handle,
                    data=np.ascontiguousarray(array, dtype=np.float32),
                    meta=np.asarray(json.dumps(meta, ensure_ascii=False)),
                )
            os.replace(tmp, path)
        finally:
            try:
                if tmp.exists():
                    tmp.unlink()
            except OSError:
                pass

    # ------------------------------------------------------------------- read
    def list_sessions(self) -> list[SessionInfo]:
        sessions: list[SessionInfo] = []
        self.last_scan_errors = []
        for path in self.root.glob("*.npz"):
            if path.name.startswith(".tmp-"):
                continue
            try:
                meta = self._read_meta(path)
                session_id = path.stem
                sessions.append(self._info(session_id, path, meta))
            except Exception as exc:
                self.last_scan_errors.append(f"{path.name}: {exc}")
        sessions.sort(key=lambda item: item.created_at, reverse=True)
        return sessions

    def _read_meta(self, path: Path) -> dict[str, Any]:
        with np.load(path, allow_pickle=False) as archive:
            raw = archive["meta"]
            if isinstance(raw, np.ndarray):
                text = str(raw.item()) if raw.shape == () else str(raw)
            else:
                text = str(raw)
        meta = json.loads(text)
        if not isinstance(meta, dict):
            raise ValueError("元数据格式错误")
        return meta

    def _info(self, session_id: str, path: Path, meta: dict[str, Any]) -> SessionInfo:
        channel_count = int(meta.get("channels") or 0)
        names = tuple(str(name) for name in (meta.get("channel_names") or []))
        if not names:
            names = tuple(f"S{i + 1}" for i in range(channel_count))
        elif len(names) < channel_count:
            names = names + tuple(f"S{i + 1}" for i in range(len(names), channel_count))
        try:
            created = datetime.fromisoformat(str(meta.get("created_at")))
        except (TypeError, ValueError):
            created = datetime.fromtimestamp(path.stat().st_mtime).astimezone()
        return SessionInfo(
            session_id=session_id,
            path=path,
            name=str(meta.get("name") or "未命名会话"),
            created_at=created,
            samples=int(meta.get("samples") or 0),
            channels=channel_count,
            channel_names=names,
            size_bytes=path.stat().st_size,
            port=str(meta.get("port") or ""),
            baud=int(meta.get("baud") or 0),
        )

    def load(self, session_id: str) -> tuple[np.ndarray, SessionInfo]:
        path = self._path(session_id)
        if not path.exists():
            raise FileNotFoundError("会话文件不存在")
        meta = self._read_meta(path)
        with np.load(path, allow_pickle=False) as archive:
            data = np.asarray(archive["data"], dtype=np.float32)
        if data.ndim != 2:
            raise ValueError("会话数据格式错误")
        data = np.ascontiguousarray(data[-MAX_SAMPLES:, :MAX_CHANNELS])
        meta["samples"] = int(data.shape[0])
        meta["channels"] = int(data.shape[1])
        return data, self._info(session_id, path, meta)

    def rename(self, session_id: str, new_name: str) -> SessionInfo:
        path = self._path(session_id)
        if not path.exists():
            raise FileNotFoundError("会话文件不存在")
        meta = self._read_meta(path)
        with np.load(path, allow_pickle=False) as archive:
            data = np.asarray(archive["data"], dtype=np.float32)
        clean_name = self._clean_name(new_name)
        meta["name"] = clean_name
        self._write_atomic(path, data, meta)
        return self._info(session_id, path, meta)

    def delete_range(self, session_id: str, start: int, end: int) -> SessionInfo:
        """Delete a half-open sample range from one saved session."""

        path = self._path(session_id)
        if not path.exists():
            raise FileNotFoundError("会话文件不存在")
        meta = self._read_meta(path)
        with np.load(path, allow_pickle=False) as archive:
            data = np.asarray(archive["data"], dtype=np.float32)
        if data.ndim != 2:
            raise ValueError("会话数据格式错误")
        total = int(data.shape[0])
        start_i = max(0, min(int(start), total))
        end_i = max(0, min(int(end), total))
        if end_i <= start_i:
            raise ValueError("请选择有效区间")
        if start_i == 0 and end_i == total:
            raise ValueError("不能删除全部样本，请直接删除整个会话")
        keep = np.concatenate((data[:start_i], data[end_i:]), axis=0)
        meta["samples"] = int(keep.shape[0])
        meta["channels"] = int(keep.shape[1])
        self._write_atomic(path, keep, meta)
        return self._info(session_id, path, meta)

    def delete(self, session_id: str) -> None:
        path = self._path(session_id)
        if path.exists():
            path.unlink()
