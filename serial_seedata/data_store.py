"""Parsing, bounded storage and range maths for serial samples."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Iterable, Sequence

import numpy as np

from .config import MAX_CHANNELS, MAX_SAMPLES

_TOKEN_SPLIT = re.compile(r"[\s,;|]+")
_NUMBER = re.compile(
    r"^[+-]?(?:(?:\d+(?:\.\d*)?)|(?:\.\d+))(?:[eE][+-]?\d+)?$"
)


def parse_serial_line(line: str) -> tuple[float, ...] | None:
    """Parse one plotter line.

    Numbers may be separated by comma, semicolon, pipe, tab or whitespace.
    A line is accepted when it contains at least one finite number. Tokens
    such as ``S1:`` are ignored, which makes simple labelled output usable,
    while arbitrary text-only lines are rejected.
    """

    if not line:
        return None
    stripped = line.strip()
    if not stripped or stripped.startswith("#"):
        return None
    values: list[float] = []
    for token in _TOKEN_SPLIT.split(stripped):
        if not token:
            continue
        # Tolerate "label=1.23" / "S1:1.23" without accepting junk.
        candidate = token.rsplit("=", 1)[-1].rsplit(":", 1)[-1]
        if not _NUMBER.fullmatch(candidate):
            continue
        try:
            number = float(candidate)
        except ValueError:
            continue
        if math.isfinite(number):
            values.append(number)
    return tuple(values) if values else None


@dataclass
class AppendResult:
    accepted: int = 0
    parse_errors: int = 0
    dropped: int = 0
    overflow_channels: int = 0


class DataStore:
    """A fixed-capacity, rolling buffer of float32 samples.

    The array stays compact (oldest samples are shifted out in chunks), so
    plotting and exporting use cheap contiguous slices. ``first_index`` is an
    absolute, monotonically increasing sample number that lets several clients
    keep their view stable while old rows roll off.
    """

    def __init__(self, capacity: int = MAX_SAMPLES, max_channels: int = MAX_CHANNELS):
        self.capacity = max(1, int(capacity))
        self.max_channels = max(1, int(max_channels))
        self._data = np.full((self.capacity, self.max_channels), np.nan, dtype=np.float32)
        self.used = 0
        self.n_channels = 0
        self.total_received = 0
        self.dropped = 0
        self.parse_errors = 0
        self.overflow_channels = 0
        self.first_index = 0
        self.version = 0
        self.epoch = 0

    # ------------------------------------------------------------------ data
    @property
    def names(self) -> tuple[str, ...]:
        return tuple(f"S{i + 1}" for i in range(self.n_channels))

    @property
    def next_index(self) -> int:
        return self.first_index + self.used

    def data(self) -> np.ndarray:
        return self._data[: self.used, : self.n_channels]

    def last_values(self) -> np.ndarray:
        if self.used == 0 or self.n_channels == 0:
            return np.empty(0, dtype=np.float32)
        return self._data[self.used - 1, : self.n_channels]

    def append_lines(self, lines: Iterable[str]) -> AppendResult:
        result = AppendResult()
        rows: list[tuple[float, ...]] = []
        for line in lines:
            values = parse_serial_line(line)
            if values is None:
                result.parse_errors += 1
                continue
            rows.append(values)
        if result.parse_errors:
            self.parse_errors += result.parse_errors

        if not rows:
            return result

        # Discard a whole prefix if the incoming batch is larger than capacity.
        if len(rows) >= self.capacity:
            skipped = len(rows) - self.capacity
            rows = rows[skipped:]
            self.first_index += self.used + skipped
            self.dropped += self.used + skipped
            self.total_received += skipped
            result.dropped += self.used + skipped
            self.used = 0
            self._data.fill(np.nan)

        count = len(rows)
        width = max(len(values) for values in rows)
        if width > self.max_channels:
            self.overflow_channels += 1
            result.overflow_channels += 1
            width = self.max_channels

        matrix = np.full((count, self.max_channels), np.nan, dtype=np.float32)
        for row_index, values in enumerate(rows):
            if not values:
                continue
            values = values[: self.max_channels]
            matrix[row_index, : len(values)] = values

        needed = self.used + count - self.capacity
        if needed > 0:
            # Drop a little extra so the expensive shift happens rarely.
            drop = min(self.used, max(needed, self.capacity // 5))
            keep = self.used - drop
            if keep:
                self._data[:keep] = self._data[drop : self.used].copy()
            self._data[keep : self.used] = np.nan
            self.used = keep
            self.first_index += drop
            self.dropped += drop
            result.dropped += drop

        start = self.used
        self._data[start : start + count] = matrix
        self.used += count
        self.n_channels = max(self.n_channels, width)
        self.total_received += count
        result.accepted = count
        self.version += 1
        return result

    def clear(self) -> None:
        if self.used:
            self._data[: self.used] = np.nan
        self.used = 0
        self.n_channels = 0
        self.total_received = 0
        self.dropped = 0
        self.parse_errors = 0
        self.overflow_channels = 0
        self.first_index = 0
        self.version += 1
        self.epoch += 1

    def delete_range(self, start: int, end: int) -> int:
        """Remove a half-open absolute sample range and compact the buffer.

        Sample numbers following the removed block are renumbered so the
        store remains contiguous. Callers should drop any selection that
        referred to the old absolute indices.
        """

        if self.used == 0:
            return 0
        first = self.first_index
        last = self.next_index
        start_i = max(first, min(int(start), last))
        end_i = max(first, min(int(end), last))
        if end_i <= start_i:
            return 0
        offset = start_i - first
        count = end_i - start_i
        keep = self.used - offset - count
        if keep > 0:
            self._data[offset : offset + keep] = self._data[offset + count : self.used].copy()
        self._data[self.used - count : self.used] = np.nan
        self.used -= count
        self.total_received = max(0, self.total_received - count)
        if self.used == 0:
            self.n_channels = 0
        self.version += 1
        self.epoch += 1
        return int(count)

    def snapshot(self) -> tuple[np.ndarray, tuple[str, ...]]:
        return self.data().copy(), self.names

    def stats(self) -> dict[str, int]:
        return {
            "used": self.used,
            "capacity": self.capacity,
            "channels": self.n_channels,
            "total": self.total_received,
            "dropped": self.dropped,
            "parse_errors": self.parse_errors,
            "overflow_channels": self.overflow_channels,
            "first_index": self.first_index,
            "next_index": self.next_index,
            "revision": self.version,
            "epoch": self.epoch,
        }

    # --------------------------------------------------------------- windows
    def resolve_window(
        self,
        start: int | None,
        end: int | None,
        limit: int,
    ) -> tuple[int, int]:
        """Clamp an absolute sample range and ensure it is at most ``limit``."""

        if self.used == 0:
            return self.next_index, self.next_index
        first = self.first_index
        last = self.next_index
        if start is None and end is None:
            return max(first, last - limit), last
        if start is None:
            start = (end if end is not None else last) - limit
        if end is None:
            end = start + limit
        start = max(first, min(int(start), last))
        end = max(first, min(int(end), last))
        if end <= start:
            end = min(last, start + 1)
        if end - start > limit:
            end = start + limit
        return start, end

    def slice_window(
        self,
        start: int,
        end: int,
        channel_indices: Sequence[int] | None = None,
    ) -> tuple[np.ndarray, np.ndarray, list[str]]:
        """Return absolute x values and a (rows, channels) float32 matrix."""

        start = max(self.first_index, min(int(start), self.next_index))
        end = max(start, min(int(end), self.next_index))
        offset = start - self.first_index
        count = end - start
        block = self._data[offset : offset + count]
        names = list(self.names)
        if channel_indices is None:
            selected = list(range(self.n_channels))
        else:
            selected = [index for index in channel_indices if 0 <= index < self.n_channels]
        if not selected:
            selected = list(range(self.n_channels))
        values = block[:, selected]
        x = np.arange(start, end, dtype=np.int64)
        return x, np.ascontiguousarray(values), [names[index] for index in selected]

    def window_version(self) -> int:
        return self.version


def downsample_window(
    x: np.ndarray,
    values: np.ndarray,
    max_points: int,
) -> tuple[np.ndarray, np.ndarray]:
    """Downsample while retaining local peaks.

    The series is split into buckets. Each bucket contributes the first, last,
    minimum and maximum rows (deduplicated and kept in x order). This is much
    more faithful than a stride for overview charts while still being O(n).
    """

    rows = int(values.shape[0])
    if rows <= max_points or max_points <= 4:
        return x, values
    buckets = max(1, max_points // 4)
    edges = np.linspace(0, rows, buckets + 1, dtype=np.int64)
    picked: list[int] = []
    for bucket in range(buckets):
        lo = int(edges[bucket])
        hi = int(edges[bucket + 1])
        if hi <= lo:
            continue
        block = values[lo:hi]
        finite = np.isfinite(block)
        if not finite.any():
            picked.append(lo)
            continue
        # Rank rows by how extreme they are in any channel.
        score = np.where(finite, np.abs(block), -np.inf).max(axis=1)
        local = int(np.argmax(score))
        bucket_rows = [lo, hi - 1, lo + local]
        if block.shape[0] > 2:
            low = int(np.argmin(np.where(finite, block, np.inf).max(axis=1)))
            bucket_rows.append(lo + low)
        picked.extend(bucket_rows)
    picked_arr = np.unique(np.clip(np.asarray(picked, dtype=np.int64), 0, rows - 1))
    return x[picked_arr], values[picked_arr]


@dataclass
class CompareResult:
    samples: int = 0
    valid_samples: int = 0
    skipped_zero: int = 0
    a_label: str = ""
    b_label: str = ""
    current_a: float = math.nan
    current_b: float = math.nan
    current_diff: float = math.nan
    current_rate: float = math.nan
    mean_abs_rate: float = math.nan
    max_abs_rate: float = math.nan
    mean_abs_diff: float = math.nan
    max_abs_diff: float = math.nan
    rate_series: np.ndarray = field(default_factory=lambda: np.empty(0, dtype=np.float32))


def compare_series(
    data: np.ndarray,
    index_a: int,
    index_b: int,
    labels: Sequence[str],
    baseline: str = "A",
) -> CompareResult:
    """Compare two columns.

    ``rate`` is signed: ``(B - A) / denominator * 100``. The denominator is
    ``abs(A)``, ``abs(B)`` or ``max(abs(A), abs(B))``. Mean/max figures use
    the absolute rate. Samples whose denominator is effectively zero are
    excluded from the rate figures but still count as valid pairs.
    """

    data = np.asarray(data)
    if data.ndim != 2 or data.shape[0] == 0:
        return CompareResult(
            a_label=labels[index_a] if index_a < len(labels) else "A",
            b_label=labels[index_b] if index_b < len(labels) else "B",
        )
    if not (0 <= index_a < data.shape[1] and 0 <= index_b < data.shape[1]):
        return CompareResult()
    a = data[:, index_a].astype(np.float64, copy=False)
    b = data[:, index_b].astype(np.float64, copy=False)
    valid = np.isfinite(a) & np.isfinite(b)

    if baseline == "B":
        denominator = np.abs(b)
    elif baseline == "SYM":
        denominator = np.maximum(np.abs(a), np.abs(b))
    else:
        denominator = np.abs(a)

    with np.errstate(divide="ignore", invalid="ignore"):
        diff = b - a
        rate = np.where(valid & (denominator > 1e-12), diff / denominator * 100.0, np.nan)
        abs_rate = np.abs(rate)
        abs_diff = np.abs(diff)

    valid_indices = np.flatnonzero(valid)
    if valid_indices.size == 0:
        return CompareResult(
            samples=int(data.shape[0]),
            a_label=labels[index_a] if index_a < len(labels) else "A",
            b_label=labels[index_b] if index_b < len(labels) else "B",
            rate_series=rate.astype(np.float32),
        )

    last = int(valid_indices[-1])
    finite_rate = abs_rate[np.isfinite(abs_rate)]
    finite_diff = abs_diff[np.isfinite(abs_diff)]
    return CompareResult(
        samples=int(data.shape[0]),
        valid_samples=int(valid_indices.size),
        skipped_zero=int(np.count_nonzero(valid & (denominator <= 1e-12))),
        a_label=labels[index_a] if index_a < len(labels) else "A",
        b_label=labels[index_b] if index_b < len(labels) else "B",
        current_a=float(a[last]),
        current_b=float(b[last]),
        current_diff=float(diff[last]),
        current_rate=float(rate[last]) if np.isfinite(rate[last]) else math.nan,
        mean_abs_rate=float(np.mean(finite_rate)) if finite_rate.size else math.nan,
        max_abs_rate=float(np.max(finite_rate)) if finite_rate.size else math.nan,
        mean_abs_diff=float(np.mean(finite_diff)) if finite_diff.size else math.nan,
        max_abs_diff=float(np.max(finite_diff)) if finite_diff.size else math.nan,
        rate_series=rate.astype(np.float32),
    )


def series_payload(
    x: np.ndarray,
    values: np.ndarray,
    names: Sequence[str],
    *,
    max_points: int,
) -> dict:
    """Convert a window to the compact JSON shape shared by the API and UI."""

    if values.shape[0] > max_points:
        x, values = downsample_window(x, values, max_points)
    series = []
    for index, name in enumerate(names):
        column = values[:, index]
        series.append(
            {
                "name": str(name),
                "values": [
                    None if not math.isfinite(float(value)) else round(float(value), 9)
                    for value in column
                ],
            }
        )
    return {
        "x": [int(value) for value in x],
        "series": series,
    }
