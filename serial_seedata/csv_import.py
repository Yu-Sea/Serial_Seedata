"""Import the same CSV shape produced by ``exporters.export_csv``."""

from __future__ import annotations

import csv
import io
import math

import numpy as np

from .config import MAX_CHANNELS, MAX_SAMPLES

_HEADER_FIRST = {
    "sample",
    "samples",
    "index",
    "x",
    "time",
    "timestamp",
    "时间",
    "样本",
}
_NAN_TEXT = {"", "-", "--", "—", "nan", "na", "null", "none"}


class CsvImportError(ValueError):
    """Raised when an imported CSV cannot be interpreted."""


def _cell_number(text: str) -> float:
    raw = str(text or "").strip()
    if raw.lower() in _NAN_TEXT:
        return math.nan
    try:
        value = float(raw)
    except ValueError:
        return math.nan
    return value if math.isfinite(value) else math.nan


def _cell_is_number(text: str) -> bool:
    raw = str(text or "").strip()
    if not raw:
        return False
    try:
        float(raw)
    except ValueError:
        return False
    return True


def parse_export_csv(text: str) -> tuple[np.ndarray, tuple[str, ...], int]:
    """Parse an exported CSV into ``(rows, channel_names, truncated)``.

    The first column is the sample number and is intentionally ignored: a
    history session is always addressed by its own 0-based row order. Channel
    names come from the header when present; otherwise columns become S1…Sn.
    """

    if not isinstance(text, str) or not text.strip():
        raise CsvImportError("CSV 文件为空")
    text = text.lstrip("\ufeff")

    rows = [row for row in csv.reader(io.StringIO(text)) if any(str(cell).strip() for cell in row)]
    if not rows:
        raise CsvImportError("CSV 文件没有数据行")

    first = rows[0]
    header = str(first[0]).strip().lower() if first else ""
    has_header = header in _HEADER_FIRST
    if has_header:
        names: list[str] = []
        for index, cell in enumerate(first[1 : MAX_CHANNELS + 1]):
            name = str(cell).strip() or f"S{index + 1}"
            names.append(name)
        data_rows = rows[1:]
    else:
        names = [f"S{index + 1}" for index in range(max(0, len(first) - 1))]
        data_rows = rows

    if not names:
        raise CsvImportError("CSV 没有通道列，至少需要 sample 加一列数据")

    values: list[list[float]] = []
    for line_number, row in enumerate(data_rows, start=2 if has_header else 1):
        if len(row) < 2:
            continue
        sample = str(row[0]).strip()
        if sample and not _cell_is_number(sample):
            if has_header:
                continue
            raise CsvImportError(f"第 {line_number} 行的 sample 不是数字")
        parsed = [_cell_number(cell) for cell in row[1 : 1 + len(names)]]
        if len(parsed) < len(names):
            parsed.extend([math.nan] * (len(names) - len(parsed)))
        if not any(math.isfinite(value) for value in parsed):
            continue
        values.append(parsed)

    if not values:
        raise CsvImportError("CSV 中没有可导入的数值行")

    truncated = 0
    if len(values) > MAX_SAMPLES:
        truncated = len(values) - MAX_SAMPLES
        values = values[-MAX_SAMPLES:]

    matrix = np.asarray(values, dtype=np.float32)
    return matrix, tuple(names), truncated
