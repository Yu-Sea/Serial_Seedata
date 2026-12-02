from __future__ import annotations

import shutil
import time
import unittest
import uuid
from pathlib import Path

from serial_seedata.service import LiveService

ROOT = Path(__file__).resolve().parent.parent


class LiveServiceTests(unittest.TestCase):
    def setUp(self):
        base = ROOT / ".tmp" / "tests"
        base.mkdir(parents=True, exist_ok=True)
        self.tmp = base / f"svc-{uuid.uuid4().hex[:8]}"
        self.tmp.mkdir(parents=True)
        self.service = LiveService(data_dir=self.tmp)

    def tearDown(self):
        self.service.shutdown()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_ingest_window_and_clear(self):
        self.service._ingest([f"{i},{i * 2},{i * 3}" for i in range(50)])
        state = self.service.state()
        self.assertEqual(state["stats"]["used"], 50)
        self.assertEqual(state["stats"]["first_index"], 0)
        self.assertEqual(state["stats"]["next_index"], 50)
        self.assertEqual(state["channels"][0], {"index": 0, "name": "S1"})

        window = self.service.window(10, 20, max_points=20)
        self.assertEqual(window["start"], 10)
        self.assertEqual(window["end"], 20)
        self.assertEqual(window["x"][0], 10)
        self.assertEqual(window["x"][-1], 19)
        self.assertEqual(window["series"][2]["values"][0], 30.0)

        subset = self.service.window(0, 50, channels=[2, 0], max_points=50)
        self.assertEqual([item["index"] for item in subset["channels"]], [2, 0])
        self.assertEqual([item["name"] for item in subset["series"]], ["S3", "S1"])

        messages = self.service.messages(0)
        self.assertEqual(messages["count"], 50)
        self.assertEqual(messages["seq"], 50)
        self.assertEqual(messages["messages"][0]["text"], "0,0,0")
        self.assertEqual(messages["messages"][-1]["id"], 50)

        self.service.clear()
        state = self.service.state()
        self.assertEqual(state["stats"]["used"], 0)
        self.assertEqual(state["stats"]["next_index"], 0)
        # Clearing the numeric buffer does not erase the raw serial chat log.
        self.assertEqual(self.service.messages(0)["count"], 50)

    def test_message_ring_is_bounded_and_channel_stats(self):
        self.service._ingest([f"T{i}:{i}" for i in range(350)])
        payload = self.service.messages(0)
        self.assertEqual(payload["max"], 300)
        self.assertEqual(payload["count"], 300)
        self.assertEqual(payload["messages"][0]["id"], 51)
        self.assertEqual(payload["messages"][-1]["id"], 350)
        tail = self.service.messages(340)
        self.assertEqual(len(tail["messages"]), 10)
        self.assertEqual(tail["messages"][-1]["text"], "T349:349")

        stats = self.service.channel_stats()
        self.assertEqual(len(stats["channels"]), 1)
        channel = stats["channels"][0]
        self.assertAlmostEqual(channel["current"], 349.0)
        self.assertAlmostEqual(channel["max"], 349.0)
        self.assertAlmostEqual(channel["mean"], 174.5)

    def test_demo_starts_and_stops_cleanly(self):
        self.service.demo()
        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            state = self.service.state()
            if state["stats"]["used"] >= 5:
                break
            time.sleep(0.05)
        state = self.service.state()
        self.assertEqual(state["status"], "demo")
        self.assertGreaterEqual(state["stats"]["used"], 5)
        self.service.stop_demo()
        self.service.disconnect()
        state = self.service.state()
        self.assertEqual(state["status"], "disconnected")
        self.assertFalse(state["connected"])

    def test_save_history_and_compare(self):
        self.service._ingest([f"{10 + i},{12 + i},{8 + i}" for i in range(20)])
        saved = self.service.save_history("测试区间")
        self.assertEqual(saved["name"], "测试区间")
        listing = self.service.list_history()
        self.assertEqual(listing["count"], 1)
        session_id = saved["id"]
        history_window = self.service.history_window(session_id, 0, 10, max_points=10)
        self.assertEqual(len(history_window["x"]), 10)
        compare = self.service.compare_live(0, 1, "A", 0, 20)
        self.assertEqual(compare["validSamples"], 20)
        self.assertAlmostEqual(compare["currentRate"], (31 - 29) / 29 * 100, places=4)


if __name__ == "__main__":
    unittest.main()
