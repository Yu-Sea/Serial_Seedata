from __future__ import annotations

import shutil
import unittest
import uuid
from pathlib import Path

import httpx

from serial_seedata.lan_share import LanShareManager
from serial_seedata.service import LiveService
from serial_seedata.settings_store import SettingsStore

ROOT = Path(__file__).resolve().parent.parent


class LanShareTests(unittest.TestCase):
    def setUp(self):
        base = ROOT / ".tmp" / "tests"
        base.mkdir(parents=True, exist_ok=True)
        self.tmp = base / f"lan-{uuid.uuid4().hex[:8]}"
        self.tmp.mkdir(parents=True)
        self.service = LiveService(data_dir=self.tmp)
        self.settings = SettingsStore(self.tmp / "settings.json")
        self.manager = None

    def tearDown(self):
        if self.manager is not None:
            self.manager.shutdown()
        self.service.shutdown()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_lan_toggle_starts_shared_read_only_server_and_persists(self):
        self.settings.set_lan(False, 18987)
        manager = LanShareManager(self.service, self.settings)
        self.manager = manager
        status = manager.start()
        self.assertTrue(status["running"], status)
        self.assertIsNotNone(status["url"])
        port = status["port"]
        self.assertTrue(self.settings.lan_share)
        self.assertEqual(self.settings.lan_port, port)

        base = f"http://127.0.0.1:{port}"
        session = httpx.get(f"{base}/api/v1/session", timeout=4).json()
        self.assertTrue(session["readOnly"])
        self.assertFalse(session["desktop"])
        self.assertEqual(session["mode"], "web")
        self.assertEqual(httpx.get(f"{base}/", timeout=4).status_code, 200)
        self.assertEqual(httpx.post(f"{base}/api/v1/demo", timeout=4).status_code, 403)

        stopped = manager.set_enabled(False)
        self.assertFalse(stopped["running"])
        self.assertFalse(self.settings.lan_share)

        # A new manager with the persisted enable flag should come up on its
        # own when the desktop backend starts again.
        self.settings.set_lan(True, 18988)
        second = LanShareManager(self.service, self.settings)
        self.manager = second
        status = second.start_if_enabled()
        self.assertTrue(status["running"], status)
        self.assertTrue(self.settings.lan_share)
        second.shutdown()
        self.manager = None

    def test_settings_file_round_trip(self):
        self.settings.set_lan(True, 19001)
        loaded = SettingsStore(self.tmp / "settings.json")
        self.assertTrue(loaded.lan_share)
        self.assertEqual(loaded.lan_port, 19001)
        loaded.set_lan(False)
        self.assertFalse(SettingsStore(self.tmp / "settings.json").lan_share)


if __name__ == "__main__":
    unittest.main()
