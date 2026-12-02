"""Lean CSV export."""

from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path

import numpy as np

from .config import MAX_EXPORT_ROWS


def default_export_name(prefix: str = "serial_data") -> str:
    return f"{prefix}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"


def safe_filename(name: str, fallback: str = "session") -> str:
    clean = re.sub(r'[\\/:*?"<>|]+', "_", str(name or "")).strip(" .")
    clean = " ".join(clean.split())
    return (clean or fallback)[:80]


def export_csv(
    path: str | Path,
    data: np.ndarray,
    channel_names: tuple[str, ...] | list[str],
    max_rows: int = MAX_EXPORT_ROWS,
    start_index: int = 0,
) -> int:
    array = np.asarray(data, dtype=np.float64)
    if array.ndim != 2 or array.shape[0] == 0 or array.shape[1] == 0:
        raise ValueError("没有可导出的数据")
    if array.shape[0] > max_rows:
        array = array[-max_rows:]
        start_index += int(np.asarray(data).shape[0] - max_rows)
    columns = min(array.shape[1], len(channel_names), 64)
    array = array[:, :columns]
    names = [str(name) for name in channel_names[:columns]]
    indices = np.arange(start_index, start_index + array.shape[0], dtype=np.float64)
    table = np.column_stack((indices, array))
    header = "sample," + ",".join(names)
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    with open(target, "w", encoding="utf-8", newline="") as handle:
        np.savetxt(
            handle,
            table,
            delimiter=",",
            header=header,
            comments="",
            fmt="%.6g",
        )
    return int(array.shape[0])
