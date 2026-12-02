from __future__ import annotations

import shutil
import unittest
import uuid
from pathlib import Path

import numpy as np

from serial_seedata.config import format_value
from serial_seedata.csv_import import CsvImportError, parse_export_csv
from serial_seedata.data_store import (
    DataStore,
    compare_series,
    downsample_window,
    parse_serial_line,
    series_payload,
)
from serial_seedata.exporters import export_csv
from serial_seedata.history_store import HistoryStore

ROOT = Path(__file__).resolve().parent.parent


def _temp_dir() -> Path:
    base = ROOT / ".tmp" / "tests"
    base.mkdir(parents=True, exist_ok=True)
    path = base / f"case-{uuid.uuid4().hex[:8]}"
    path.mkdir(parents=True)
    return path


class ParserTests(unittest.TestCase):
    def test_basic_csv(self):
        self.assertEqual(parse_serial_line("12,3,4,21,23,4,1"), (12, 3, 4, 21, 23, 4, 1))

    def test_floats_and_negative(self):
        self.assertEqual(parse_serial_line(" -1.5, +2.25, .5, 1e-3 "), (-1.5, 2.25, 0.5, 0.001))

    def test_mixed_separators(self):
        self.assertEqual(parse_serial_line("1;2\t3|4,5"), (1, 2, 3, 4, 5))

    def test_labels(self):
        self.assertEqual(parse_serial_line("S1:1.2, S2=3.4"), (1.2, 3.4))

    def test_empty_and_comment(self):
        self.assertIsNone(parse_serial_line(""))
        self.assertIsNone(parse_serial_line("   "))
        self.assertIsNone(parse_serial_line("# 1,2,3"))
        self.assertIsNone(parse_serial_line("hello world"))

    def test_partial_junk(self):
        self.assertEqual(parse_serial_line("1, nope, 2"), (1, 2))

    def test_non_finite_rejected(self):
        self.assertEqual(parse_serial_line("nan, inf, 3"), (3,))


class DataStoreTests(unittest.TestCase):
    def test_append_and_channels(self):
        store = DataStore(capacity=10, max_channels=4)
        result = store.append_lines(["1,2", "3,4,5"])
        self.assertEqual(result.accepted, 2)
        self.assertEqual(store.used, 2)
        self.assertEqual(store.n_channels, 3)
        self.assertEqual(store.names, ("S1", "S2", "S3"))
        np.testing.assert_allclose(store.data()[1, :], [3, 4, 5])
        self.assertTrue(np.isnan(store.data()[0, 2]))

    def test_overflow_drops_oldest_and_tracks_absolute_indices(self):
        store = DataStore(capacity=5, max_channels=2)
        store.append_lines([f"{i},{i * 2}" for i in range(7)])
        self.assertEqual(store.used, 5)
        self.assertEqual(store.total_received, 7)
        self.assertEqual(store.first_index, 2)
        self.assertEqual(store.next_index, 7)
        np.testing.assert_allclose(store.data()[:, 0], [2, 3, 4, 5, 6])
        x, values, names = store.slice_window(4, 7)
        self.assertEqual(x.tolist(), [4, 5, 6])
        self.assertEqual(values.shape, (3, 2))
        self.assertEqual(names, ["S1", "S2"])

    def test_rolling_keeps_latest(self):
        store = DataStore(capacity=100, max_channels=2)
        for i in range(60):
            store.append_lines([f"{i},{i}"])
        for i in range(60, 130):
            store.append_lines([f"{i},{i}"])
        self.assertLessEqual(store.used, 100)
        self.assertEqual(store.data()[-1, 0], 129)
        self.assertEqual(store.data()[0, 0], 40)
        self.assertGreater(store.dropped, 0)
        self.assertEqual(store.first_index + store.used, store.next_index)

    def test_clear_resets_indices(self):
        store = DataStore(capacity=10, max_channels=2)
        store.append_lines(["1,2", "bad", "3,4"])
        store.clear()
        self.assertEqual(store.used, 0)
        self.assertEqual(store.n_channels, 0)
        self.assertEqual(store.parse_errors, 0)
        self.assertEqual(store.first_index, 0)
        self.assertEqual(store.next_index, 0)

    def test_delete_range_compacts_and_renumbers(self):
        store = DataStore(capacity=10, max_channels=2)
        store.append_lines([f"{index},{index * 10}" for index in range(6)])
        deleted = store.delete_range(2, 4)
        self.assertEqual(deleted, 2)
        self.assertEqual(store.used, 4)
        self.assertEqual(store.next_index, 4)
        self.assertEqual(store.total_received, 4)
        np.testing.assert_allclose(store.data()[:, 0], [0, 1, 4, 5])
        x, values, _ = store.slice_window(0, 4)
        self.assertEqual(x.tolist(), [0, 1, 2, 3])
        np.testing.assert_allclose(values[:, 1], [0, 10, 40, 50])

    def test_delete_range_clamps_and_handles_empty_result(self):
        store = DataStore(capacity=10, max_channels=2)
        store.append_lines(["1,2", "3,4", "5,6"])
        self.assertEqual(store.delete_range(8, 12), 0)
        self.assertEqual(store.delete_range(1, 99), 2)
        self.assertEqual(store.used, 1)
        self.assertEqual(store.delete_range(0, 1), 1)
        self.assertEqual(store.used, 0)
        self.assertEqual(store.n_channels, 0)

    def test_capacity_truncates_wide_rows(self):
        store = DataStore(capacity=10, max_channels=3)
        store.append_lines(["1,2,3,4,5"])
        self.assertEqual(store.n_channels, 3)
        np.testing.assert_allclose(store.data()[0], [1, 2, 3])
        self.assertEqual(store.overflow_channels, 1)

    def test_downsample_keeps_peaks_and_payload_shape(self):
        x = np.arange(5000, dtype=np.int64)
        values = np.column_stack(
            (np.sin(x / 100.0), np.where(x == 2333, 99.0, 0.0))
        ).astype(np.float32)
        dx, dv = downsample_window(x, values, 400)
        self.assertLessEqual(len(dx), 400)
        self.assertEqual(len(dx), dv.shape[0])
        self.assertTrue(np.any(dv[:, 1] == 99.0))
        payload = series_payload(dx, dv, ["S1", "S2"], max_points=400)
        self.assertEqual(len(payload["x"]), len(payload["series"][0]["values"]))
        self.assertEqual(payload["series"][0]["name"], "S1")

    def test_small_values_keep_precision(self):
        x = np.arange(3, dtype=np.int64)
        values = np.array([[1e-7], [2e-7], [3e-7]], dtype=np.float32)
        payload = series_payload(x, values, ["S1"], max_points=10)
        self.assertAlmostEqual(payload["series"][0]["values"][0], 1e-7, places=12)


class CompareTests(unittest.TestCase):
    def setUp(self):
        self.data = np.array(
            [[10.0, 12.0], [0.0, 5.0], [-10.0, 10.0]], dtype=np.float32
        )
        self.labels = ("S1", "S2")

    def test_relative_a(self):
        result = compare_series(self.data, 0, 1, self.labels, "A")
        self.assertEqual(result.valid_samples, 3)
        self.assertEqual(result.skipped_zero, 1)
        self.assertAlmostEqual(result.current_diff, 20.0)
        self.assertAlmostEqual(result.current_rate, 200.0)
        self.assertAlmostEqual(result.mean_abs_rate, 110.0)
        self.assertAlmostEqual(result.max_abs_rate, 200.0)

    def test_relative_b(self):
        result = compare_series(self.data, 0, 1, self.labels, "B")
        self.assertAlmostEqual(result.current_rate, 200.0)
        self.assertAlmostEqual(result.mean_abs_rate, 105.55555555555554)

    def test_symmetric(self):
        data = np.array([[0.0, 5.0], [10.0, 0.0]], dtype=np.float32)
        result = compare_series(data, 0, 1, self.labels, "SYM")
        self.assertAlmostEqual(result.mean_abs_rate, 100.0)
        self.assertAlmostEqual(result.max_abs_rate, 100.0)
        self.assertEqual(result.skipped_zero, 0)

    def test_empty(self):
        result = compare_series(np.empty((0, 2), dtype=np.float32), 0, 1, self.labels)
        self.assertEqual(result.valid_samples, 0)
        self.assertTrue(np.isnan(result.current_rate))


class HistoryTests(unittest.TestCase):
    def test_save_load_rename_delete(self):
        tmp = _temp_dir()
        try:
            store = HistoryStore(tmp)
            data = np.arange(30, dtype=np.float32).reshape(10, 3)
            info = store.save(data, ("S1", "S2", "S3"), "测试会话", "COM3", 115200)
            self.assertEqual(info.samples, 10)
            self.assertEqual(info.channels, 3)
            self.assertEqual(info.name, "测试会话")
            sessions = store.list_sessions()
            self.assertEqual(len(sessions), 1)
            loaded, loaded_info = store.load(info.session_id)
            np.testing.assert_allclose(loaded, data)
            self.assertEqual(loaded_info.channel_names, ("S1", "S2", "S3"))
            renamed = store.rename(info.session_id, "新名称")
            self.assertEqual(renamed.name, "新名称")
            self.assertEqual(store.list_sessions()[0].name, "新名称")
            store.delete(info.session_id)
            self.assertEqual(store.list_sessions(), [])
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_delete_range_from_session(self):
        tmp = _temp_dir()
        try:
            store = HistoryStore(tmp)
            data = np.arange(30, dtype=np.float32).reshape(10, 3)
            info = store.save(data, ("S1", "S2", "S3"), "区间删除")
            updated = store.delete_range(info.session_id, 2, 5)
            self.assertEqual(updated.samples, 7)
            loaded, loaded_info = store.load(info.session_id)
            self.assertEqual(loaded_info.samples, 7)
            np.testing.assert_allclose(
                loaded,
                np.concatenate((data[:2], data[5:]), axis=0),
            )
            with self.assertRaises(ValueError):
                store.delete_range(info.session_id, 0, 7)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_export_columns_and_cap(self):
        tmp = _temp_dir()
        try:
            path = tmp / "out.csv"
            data = np.array([[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]], dtype=np.float32)
            rows = export_csv(path, data, ("S1", "S2"), max_rows=2, start_index=8)
            self.assertEqual(rows, 2)
            text = path.read_text(encoding="utf-8").splitlines()
            self.assertEqual(text[0], "sample,S1,S2")
            self.assertEqual(len(text), 3)
            self.assertEqual(text[1], "9,3,4")
            self.assertEqual(text[2], "10,5,6")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_format_value(self):
        self.assertEqual(format_value(1.2300), "1.23")
        self.assertEqual(format_value(-0.0001), "-0.0001")
        self.assertEqual(format_value(0), "0")
        self.assertEqual(format_value(float("nan")), "—")


class CsvImportTests(unittest.TestCase):
    def test_round_trip_export_shape(self):
        text = "sample,S1,S2\n0,1.5,2.5\n1,3,4\n2,nan,6\n"
        data, names, truncated = parse_export_csv(text)
        self.assertEqual(names, ("S1", "S2"))
        self.assertEqual(data.shape, (3, 2))
        self.assertEqual(truncated, 0)
        np.testing.assert_allclose(data[0], [1.5, 2.5])
        self.assertTrue(np.isnan(data[2, 0]))
        self.assertEqual(data[2, 1], 6)

    def test_headerless_and_bom(self):
        text = "\ufeff0,1,2\n1,3,4\n"
        data, names, _ = parse_export_csv(text)
        self.assertEqual(names, ("S1", "S2"))
        np.testing.assert_allclose(data, [[1, 2], [3, 4]])

    def test_invalid_inputs(self):
        with self.assertRaises(CsvImportError):
            parse_export_csv("")
        with self.assertRaises(CsvImportError):
            parse_export_csv("sample\n0\n")
        with self.assertRaises(CsvImportError):
            parse_export_csv("sample,S1\nx,1\n")


if __name__ == "__main__":
    unittest.main()
