from __future__ import annotations

import os
import shutil
import time
import unittest
import uuid
from pathlib import Path

from fastapi.testclient import TestClient

import serial_seedata.config as config
from serial_seedata.api import create_app
from serial_seedata.service import LiveService

ROOT = Path(__file__).resolve().parent.parent


class ApiTests(unittest.TestCase):
    def setUp(self):
        base = ROOT / ".tmp" / "tests"
        base.mkdir(parents=True, exist_ok=True)
        self.tmp = base / f"api-{uuid.uuid4().hex[:8]}"
        self.tmp.mkdir(parents=True)
        self._old_data_dir = os.environ.get("SERIAL_SEEDATA_DATA_DIR")
        os.environ["SERIAL_SEEDATA_DATA_DIR"] = str(self.tmp)
        config._cached_data_dir = None

    def tearDown(self):
        if self._old_data_dir is None:
            os.environ.pop("SERIAL_SEEDATA_DATA_DIR", None)
        else:
            os.environ["SERIAL_SEEDATA_DATA_DIR"] = self._old_data_dir
        config._cached_data_dir = None
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_desktop_range_delete_and_import(self):
        token = "test-range-token-1234567890"
        service = LiveService(data_dir=self.tmp)
        service.store.append_lines([f"{index},{index * 2}" for index in range(6)])
        app = create_app(mode="desktop", data_dir=self.tmp, service=service, desktop_token=token)
        with TestClient(app) as client:
            exchanged = client.post("/api/v1/session/desktop", json={"token": token})
            self.assertEqual(exchanged.status_code, 200)

            deleted = client.post(
                "/api/v1/live/delete-range", json={"start": 1, "end": 3}
            )
            self.assertEqual(deleted.status_code, 200)
            self.assertEqual(deleted.json()["deleted"], 2)
            self.assertEqual(deleted.json()["state"]["stats"]["used"], 4)
            self.assertEqual(deleted.json()["state"]["stats"]["epoch"], 1)

            window = client.get("/api/v1/live/samples?limit=10").json()
            self.assertEqual(window["x"], [0, 1, 2, 3])
            self.assertEqual(window["series"][0]["values"], [0, 3, 4, 5])

            saved = client.post("/api/v1/live/save", json={"name": "删除测试"})
            session_id = saved.json()["session"]["id"]
            self.assertEqual(saved.json()["session"]["samples"], 4)

            range_deleted = client.post(
                f"/api/v1/history/{session_id}/delete-range",
                json={"start": 1, "end": 2},
            )
            self.assertEqual(range_deleted.status_code, 200)
            self.assertEqual(range_deleted.json()["deleted"], 1)
            self.assertEqual(range_deleted.json()["session"]["samples"], 3)

            imported = client.post(
                "/api/v1/history/import?name=导入测试",
                content="sample,S1,S2\n0,1,2\n1,3,4\n",
                headers={"Content-Type": "text/csv"},
            )
            self.assertEqual(imported.status_code, 200)
            self.assertEqual(imported.json()["rows"], 2)
            self.assertEqual(imported.json()["session"]["channels"], 2)
            self.assertEqual(imported.json()["session"]["name"], "导入测试")

            listing = client.get("/api/v1/history").json()
            self.assertEqual(listing["count"], 2)
            imported_id = imported.json()["session"]["id"]
            self.assertEqual(client.delete(f"/api/v1/history/{imported_id}").status_code, 200)
            self.assertEqual(client.get("/api/v1/history").json()["count"], 1)

    def test_web_mode_is_read_only(self):
        service = LiveService(data_dir=self.tmp)
        app = create_app(mode="web", data_dir=self.tmp, service=service)
        with TestClient(app) as client:
            health = client.get("/api/health")
            self.assertEqual(health.status_code, 200)
            self.assertEqual(health.json()["mode"], "web")

            session = client.get("/api/v1/session").json()
            self.assertTrue(session["readOnly"])
            self.assertFalse(session["desktop"])
            self.assertEqual(session["capabilities"]["serialControl"], False)
            self.assertEqual(session["capabilities"]["historyView"], True)

            denied = client.post("/api/v1/serial/disconnect")
            self.assertEqual(denied.status_code, 403)
            denied = client.post("/api/v1/demo")
            self.assertEqual(denied.status_code, 403)
            denied = client.post("/api/v1/live/clear")
            self.assertEqual(denied.status_code, 403)
            denied = client.post("/api/v1/live/export", json={})
            self.assertEqual(denied.status_code, 403)
            denied = client.delete("/api/v1/history/anything")
            self.assertEqual(denied.status_code, 403)
            denied = client.post("/api/v1/live/delete-range", json={"start": 0, "end": 1})
            self.assertEqual(denied.status_code, 403)
            denied = client.post(
                "/api/v1/history/import?name=x",
                content="sample,S1\n0,1\n",
                headers={"Content-Type": "text/csv"},
            )
            self.assertEqual(denied.status_code, 403)
            denied = client.post(
                "/api/v1/history/anything/delete-range",
                json={"start": 0, "end": 1},
            )
            self.assertEqual(denied.status_code, 403)

            window = client.get("/api/v1/live/samples?limit=200").json()
            self.assertEqual(window["x"], [])
            self.assertEqual(window["series"], [])
            self.assertEqual(client.get("/api/v1/messages").json()["count"], 0)
            self.assertEqual(client.get("/api/v1/live/channel-stats").json()["channels"], [])

            index = client.get("/")
            self.assertEqual(index.status_code, 200)
            self.assertIn("Serial Seedata", index.text)
            self.assertEqual(client.get("/api/docs").status_code, 200)
            self.assertEqual(client.get("/api/openapi.json").status_code, 200)

            with client.websocket_connect("/api/v1/live/stream") as websocket:
                snapshot = websocket.receive_json()
                self.assertEqual(snapshot["type"], "snapshot")
                self.assertEqual(snapshot["state"]["stats"]["used"], 0)

    def test_desktop_token_controls_and_full_flow(self):
        token = "test-desktop-token-1234567890"
        service = LiveService(data_dir=self.tmp)
        app = create_app(mode="desktop", data_dir=self.tmp, service=service, desktop_token=token)
        with TestClient(app) as client:
            session = client.get("/api/v1/session").json()
            self.assertTrue(session["readOnly"])

            bad = client.post("/api/v1/session/desktop", json={"token": "wrong-token"})
            self.assertEqual(bad.status_code, 403)
            denied = client.post("/api/v1/demo")
            self.assertEqual(denied.status_code, 403)

            exchanged = client.post("/api/v1/session/desktop", json={"token": token})
            self.assertEqual(exchanged.status_code, 200)
            self.assertTrue(exchanged.json()["desktop"])
            session = client.get("/api/v1/session").json()
            self.assertFalse(session["readOnly"])
            self.assertTrue(session["desktop"])

            demo = client.post("/api/v1/demo")
            self.assertEqual(demo.status_code, 200)
            self.assertEqual(demo.json()["status"], "demo")

            deadline = time.monotonic() + 4.0
            used = 0
            while time.monotonic() < deadline:
                state = client.get("/api/v1/live/state").json()
                used = state["stats"]["used"]
                if used >= 8:
                    break
                time.sleep(0.06)
            self.assertGreaterEqual(used, 8)

            window = client.get("/api/v1/live/samples?limit=50&maxPoints=50").json()
            self.assertGreater(len(window["x"]), 0)
            self.assertEqual(len(window["series"]), 5)
            self.assertEqual(window["channels"][0]["index"], 0)

            subset = client.get(
                "/api/v1/live/samples?limit=12&channels=1,3"
            ).json()
            self.assertEqual([item["index"] for item in subset["channels"]], [1, 3])
            self.assertEqual([item["name"] for item in subset["series"]], ["S2", "S4"])
            self.assertEqual(len(subset["series"]), 2)
            self.assertEqual(len(subset["series"][0]["values"]), len(subset["x"]))

            messages = client.get("/api/v1/messages?limit=300").json()
            self.assertGreater(messages["count"], 0)
            self.assertEqual(messages["max"], 300)
            self.assertEqual(messages["messages"][-1]["id"], messages["seq"])
            self.assertIn(",", messages["messages"][-1]["text"])

            channel_stats = client.get("/api/v1/live/channel-stats").json()
            self.assertEqual(len(channel_stats["channels"]), 5)
            self.assertGreater(channel_stats["channels"][0]["count"], 0)
            self.assertIsNotNone(channel_stats["channels"][0]["max"])
            self.assertIsNotNone(channel_stats["channels"][0]["mean"])

            compare = client.get("/api/v1/compare/live?a=0&b=1&baseline=A").json()
            self.assertGreater(compare["validSamples"], 0)
            self.assertIn("meanAbsRate", compare)

            saved = client.post("/api/v1/live/save", json={"name": "API 测试"})
            self.assertEqual(saved.status_code, 200)
            session_id = saved.json()["session"]["id"]
            self.assertEqual(saved.json()["session"]["name"], "API 测试")

            listing = client.get("/api/v1/history").json()
            self.assertEqual(listing["count"], 1)
            self.assertEqual(listing["sessions"][0]["id"], session_id)

            detail = client.get(f"/api/v1/history/{session_id}").json()
            self.assertGreater(detail["samples"], 0)
            history_window = client.get(
                f"/api/v1/history/{session_id}/samples?maxPoints=100"
            ).json()
            self.assertGreater(len(history_window["x"]), 0)
            history_compare = client.get(
                f"/api/v1/compare/history/{session_id}?a=0&b=1"
            ).json()
            self.assertGreater(history_compare["validSamples"], 0)

            renamed = client.post(
                f"/api/v1/history/{session_id}/rename", json={"name": "改名后"}
            )
            self.assertEqual(renamed.json()["session"]["name"], "改名后")

            exported = client.post("/api/v1/live/export", json={})
            self.assertEqual(exported.status_code, 200)
            export_info = exported.json()
            self.assertTrue(Path(export_info["path"]).is_file())
            self.assertGreater(export_info["rows"], 0)
            download = client.get(export_info["downloadUrl"])
            self.assertEqual(download.status_code, 200)
            self.assertIn("sample,S1", download.text)

            deleted = client.delete(f"/api/v1/history/{session_id}")
            self.assertEqual(deleted.status_code, 200)
            self.assertEqual(client.get("/api/v1/history").json()["count"], 0)

            stopped = client.post("/api/v1/demo/stop")
            self.assertEqual(stopped.status_code, 200)

    def test_exported_csv_range_indices(self):
        service = LiveService(data_dir=self.tmp)
        service._ingest([f"{i},{i * 2}" for i in range(20)])
        app = create_app(mode="desktop", data_dir=self.tmp, service=service, desktop_token="x" * 20)
        with TestClient(app) as client:
            client.post("/api/v1/session/desktop", json={"token": "x" * 20})
            result = client.post("/api/v1/live/export", json={"start": 12, "end": 16}).json()
            text = Path(result["path"]).read_text(encoding="utf-8").splitlines()
            self.assertEqual(text[0], "sample,S1,S2")
            self.assertEqual(text[1], "12,12,24")
            self.assertEqual(text[-1], "15,15,30")


if __name__ == "__main__":
    unittest.main()
