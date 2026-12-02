"""Threaded serial and demo sources.

The Qt signal layer is intentionally gone. This module only owns the reader
threads and calls into ``LiveService`` while holding its lock; HTTP / WebSocket
delivery is handled by FastAPI.
"""

from __future__ import annotations

import math
import re
import threading
import time
from dataclasses import dataclass

import serial
from serial.tools import list_ports

from .config import BAUD_RATES


@dataclass(frozen=True)
class PortInfo:
    device: str
    description: str
    hwid: str

    @property
    def display(self) -> str:
        desc = (self.description or "").strip()
        if not desc or desc.lower() == "n/a":
            return self.device
        if self.device in desc:
            return desc
        return f"{self.device} · {desc}"

    def as_dict(self) -> dict[str, str]:
        return {
            "device": self.device,
            "label": self.display,
            "description": self.description,
            "hwid": self.hwid,
        }


def _natural_key(value: str):
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r"(\d+)", value)]


def list_serial_ports() -> list[PortInfo]:
    ports: list[PortInfo] = []
    try:
        for port in list_ports.comports():
            ports.append(PortInfo(port.device, port.description or "", port.hwid or ""))
    except Exception:
        return []
    ports.sort(key=lambda item: _natural_key(item.device))
    return ports


def friendly_serial_error(exc: BaseException, port: str) -> str:
    text = str(exc).strip() or exc.__class__.__name__
    lower = text.lower()
    if "permission" in lower or "access is denied" in lower or "拒绝访问" in text:
        return (
            f"{port} 无访问权限。Linux 请把用户加入 dialout 组后重新登录："
            "sudo usermod -aG dialout $USER"
        )
    if "busy" in lower or "being used" in lower or "占用" in text:
        return f"{port} 已被其它程序占用，请关闭占用该串口的程序后重试。"
    if "could not open port" in lower or "cannot find" in lower or "file not found" in lower:
        return f"{port} 不存在或已拔出，等待设备重新接入。"
    return f"{port} · {text}"


class _Reader(threading.Thread):
    """Read complete lines and hand them to the live service in batches."""

    def __init__(self, service: "SerialService", port: str, baudrate: int, auto_reconnect: bool):
        super().__init__(name=f"serial-{port}", daemon=True)
        self.service = service
        self.port = str(port)
        self.baudrate = int(baudrate)
        self.auto_reconnect = bool(auto_reconnect)
        self.stop_event = threading.Event()
        self.serial: serial.Serial | None = None

    def stop(self) -> None:
        self.stop_event.set()

    def _sleep(self, seconds: float) -> None:
        end = time.monotonic() + seconds
        while not self.stop_event.is_set() and time.monotonic() < end:
            time.sleep(min(0.08, max(0.0, end - time.monotonic())))

    def run(self) -> None:
        first_attempt = True
        while not self.stop_event.is_set():
            if first_attempt:
                self.service._set_state("connecting", self.port, self.port, self.baudrate)
                first_attempt = False
            try:
                self.serial = serial.Serial(
                    port=self.port,
                    baudrate=self.baudrate,
                    timeout=0.05,
                    write_timeout=0.5,
                )
                try:
                    self.serial.reset_input_buffer()
                except Exception:
                    pass
            except Exception as exc:
                self.serial = None
                if self.stop_event.is_set():
                    break
                detail = friendly_serial_error(exc, self.port)
                if self.auto_reconnect:
                    self.service._set_state("waiting", detail, self.port, self.baudrate)
                    self._sleep(1.1)
                    continue
                self.service._set_state("disconnected", detail, self.port, self.baudrate)
                return

            self.service._set_state("connected", f"{self.port} · {self.baudrate} baud", self.port, self.baudrate)
            error_text = ""
            try:
                error_text = self._read_loop()
            finally:
                try:
                    if self.serial is not None:
                        self.serial.close()
                except Exception:
                    pass
                self.serial = None

            if self.stop_event.is_set():
                return
            if self.auto_reconnect:
                self.service._set_state(
                    "waiting",
                    f"{self.port} 连接中断，等待重新接入…" if not error_text else error_text,
                    self.port,
                    self.baudrate,
                )
                self._sleep(1.1)
            else:
                self.service._set_state(
                    "disconnected", error_text or f"{self.port} 已断开", self.port, self.baudrate
                )
                return

    def _read_loop(self) -> str:
        assert self.serial is not None
        buffer = bytearray()
        pending: list[str] = []
        last_emit = time.monotonic()
        last_data = time.monotonic()
        try:
            while not self.stop_event.is_set():
                try:
                    waiting = self.serial.in_waiting
                except Exception:
                    waiting = 0
                chunk = self.serial.read(waiting if waiting else 1)
                now = time.monotonic()
                if chunk:
                    buffer.extend(chunk)
                    last_data = now
                    while True:
                        newline = buffer.find(b"\n")
                        if newline < 0:
                            break
                        raw = bytes(buffer[:newline])
                        del buffer[: newline + 1]
                        line = raw.decode("utf-8", errors="replace").strip("\r")
                        if line:
                            pending.append(line)
                            if len(pending) >= 2000:
                                self.service._ingest(pending)
                                pending = []
                                last_emit = now
                    if len(buffer) > 65536:
                        buffer.clear()
                # Firmware without newlines: treat a quiet fragment as one frame.
                if buffer and now - last_data >= 0.25:
                    line = bytes(buffer).decode("utf-8", errors="replace").strip("\r")
                    buffer.clear()
                    if line:
                        pending.append(line)
                    last_data = now
                if pending and (now - last_emit >= 0.03 or len(pending) >= 2000):
                    self.service._ingest(pending)
                    pending = []
                    last_emit = now
        except Exception as exc:
            if pending:
                self.service._ingest(pending)
                pending = []
            if self.stop_event.is_set():
                return ""
            return friendly_serial_error(exc, self.port)
        finally:
            if pending:
                self.service._ingest(pending)
            if buffer and not self.stop_event.is_set():
                line = bytes(buffer).decode("utf-8", errors="replace").strip("\r")
                if line:
                    self.service._ingest([line])
        return ""


class SerialService:
    """Own the serial reader state and the optional synthetic source."""

    def __init__(self, ingest, set_state):
        self._ingest_callback = ingest
        self._state_callback = set_state
        self._lock = threading.RLock()
        self._reader: _Reader | None = None
        self._demo_thread: threading.Thread | None = None
        self._demo_stop = threading.Event()
        self._state = "disconnected"
        self._detail = "选择串口后点击连接"
        self._port = ""
        self._baud = 115200
        self._auto_reconnect = True
        self._ports_cache: list[PortInfo] = []
        self._ports_cache_time = 0.0
        self._framing_errors = 0

    # ----------------------------------------------------------------- state
    def snapshot(self) -> dict:
        with self._lock:
            return {
                "status": self._state,
                "detail": self._detail,
                "port": self._port,
                "baud": self._baud,
                "autoReconnect": self._auto_reconnect,
                "connected": self._state in ("connected", "demo"),
                "demo": self._state == "demo",
                "framingErrors": self._framing_errors,
            }

    def _set_state(
        self,
        state: str,
        detail: str,
        port: str | None = None,
        baud: int | None = None,
    ) -> None:
        with self._lock:
            self._state = state
            self._detail = detail or ""
            if port is not None:
                self._port = port
            if baud is not None:
                self._baud = int(baud)
        self._state_callback()

    def _ingest(self, lines: list[str]) -> None:
        if not lines:
            return
        self._ingest_callback(lines)

    # ----------------------------------------------------------------- ports
    def ports(self, force: bool = False) -> list[PortInfo]:
        now = time.monotonic()
        with self._lock:
            if not force and now - self._ports_cache_time < 2.0 and self._ports_cache:
                return list(self._ports_cache)
        ports = list_serial_ports()
        with self._lock:
            self._ports_cache = ports
            self._ports_cache_time = now
        return list(ports)

    # -------------------------------------------------------------- lifecycle
    def connect(self, port: str, baud: int, auto_reconnect: bool = True) -> None:
        port = str(port).strip()
        if not port:
            raise ValueError("请选择一个串口")
        if not 300 <= int(baud) <= 4_000_000:
            raise ValueError("波特率无效，应为 300 – 4,000,000")
        self.stop_demo()
        self.disconnect(join=True)
        reader = _Reader(self, port, int(baud), bool(auto_reconnect))
        with self._lock:
            self._reader = reader
            self._state = "connecting"
            self._detail = f"{port} · {baud} baud"
            self._port = port
            self._baud = int(baud)
            self._auto_reconnect = bool(auto_reconnect)
        self._state_callback()
        reader.start()

    def disconnect(self, join: bool = True) -> None:
        with self._lock:
            reader = self._reader
            self._reader = None
            if reader is None:
                was_demo = self._state == "demo"
                self._state = "disconnected"
                self._detail = "选择串口后点击连接"
                self._port = ""
                if was_demo:
                    self._state_callback()
                return
        reader.stop()
        if join and reader.is_alive():
            reader.join(timeout=2.5)
        with self._lock:
            self._state = "disconnected"
            self._detail = "选择串口后点击连接"
        self._state_callback()

    def shutdown(self) -> None:
        self.stop_demo()
        self.disconnect(join=True)

    # ------------------------------------------------------------------ demo
    def start_demo(self) -> None:
        self.disconnect(join=True)
        self.stop_demo()
        with self._lock:
            self._state = "demo"
            self._detail = "演示数据 · 内置信号源"
            self._port = "DEMO"
            self._baud = 0
        self._state_callback()
        self._demo_stop = threading.Event()
        thread = threading.Thread(target=self._demo_loop, name="demo-source", daemon=True)
        self._demo_thread = thread
        thread.start()

    def stop_demo(self) -> None:
        self._demo_stop.set()
        thread = self._demo_thread
        self._demo_thread = None
        if thread is not None and thread.is_alive():
            thread.join(timeout=1.0)

    def _demo_loop(self) -> None:
        phase = 0.0
        started = time.monotonic()
        while not self._demo_stop.is_set():
            phase += 0.11
            row = (
                2.5 * math.sin(phase) + 0.035 * math.sin(phase * 9.7),
                1.8 * math.cos(phase * 0.72) + 0.03 * math.sin(phase * 7.1),
                0.9 * math.sin(phase * 2.2) + 0.018 * math.cos(phase * 13.0),
                4.2 + 1.4 * math.sin(phase * 0.18 + 0.7),
                1.1 * math.sin(phase * 1.6) * math.cos(phase * 0.21),
            )
            self._ingest([",".join(f"{value:.6f}" for value in row)])
            target = started + (phase / 0.11) * 0.045
            self._demo_stop.wait(max(0.0, target - time.monotonic()))

    @property
    def baud_rates(self) -> list[int]:
        return list(BAUD_RATES)
