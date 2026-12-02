"""FastAPI application: read-only web UI plus guarded desktop control API."""

from __future__ import annotations

import asyncio
import hmac
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import TYPE_CHECKING, Any, Sequence

from fastapi import (
    Depends,
    FastAPI,
    HTTPException,
    Query,
    Request,
    Response,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .config import (
    API_VERSION,
    APP_NAME,
    APP_VERSION,
    DEFAULT_PORT,
    DEFAULT_VIEW_SAMPLES,
    MAX_EXPORT_ROWS,
    MAX_HISTORY_SESSIONS,
    MAX_IMPORT_BYTES,
    MAX_SAMPLES,
    exports_dir,
    web_dist_dir,
)
from .service import LiveService

if TYPE_CHECKING:
    from .lan_share import LanShareManager

DESKTOP_COOKIE = "seedata_desktop"


# --------------------------------------------------------------------- models
class ConnectRequest(BaseModel):
    port: str = Field(min_length=1, max_length=260)
    baud: int = Field(default=115200, ge=300, le=4_000_000)
    autoReconnect: bool = True


class SaveRequest(BaseModel):
    name: str | None = Field(default=None, max_length=80)


class RenameRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class ExportRequest(BaseModel):
    start: int | None = None
    end: int | None = None
    name: str | None = Field(default=None, max_length=80)


class TokenRequest(BaseModel):
    token: str = Field(min_length=8, max_length=200)


class LanToggleRequest(BaseModel):
    enabled: bool


class RangeDeleteRequest(BaseModel):
    start: int = Field(ge=0)
    end: int = Field(ge=0)


# ------------------------------------------------------------------- helpers
def _parse_channels(raw: str | None) -> list[int] | None:
    if not raw:
        return None
    values: list[int] = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            index = int(part)
        except ValueError:
            continue
        if 0 <= index < 16:
            values.append(index)
    return values or None


def _desktop_cookie_valid(request: Request, token: str | None) -> bool:
    if not token:
        return False
    supplied = request.cookies.get(DESKTOP_COOKIE, "")
    if not supplied:
        supplied = request.headers.get("x-desktop-token", "")
    return hmac.compare_digest(supplied, token)


def create_app(
    *,
    mode: str = "desktop",
    desktop_token: str | None = None,
    data_dir: Path | None = None,
    service: LiveService | None = None,
    lan_manager: "LanShareManager | None" = None,
    owns_service: bool = True,
) -> FastAPI:
    if mode not in ("desktop", "web"):
        raise ValueError("mode must be 'desktop' or 'web'")
    live = service or LiveService(data_dir=data_dir)
    dist = web_dist_dir()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        yield
        if owns_service:
            live.shutdown()

    app = FastAPI(
        title=f"{APP_NAME} API",
        version=APP_VERSION,
        description=(
            "Serial Seedata 的只读数据 API。桌面模式还提供受本机令牌保护的写操作。"
            "后续 Agent 集成建议只依赖 /api/v1 下的 GET 端点。"
        ),
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )
    app.state.service = live
    app.state.mode = mode
    app.state.desktop_token = desktop_token
    app.state.dist = dist
    app.state.lan_manager = lan_manager
    app.add_middleware(GZipMiddleware, minimum_size=900)

    allowed_origins = [
        value.strip()
        for value in os.environ.get("SERIAL_SEEDATA_CORS", "").split(",")
        if value.strip()
    ]
    if allowed_origins:
        from fastapi.middleware.cors import CORSMiddleware

        app.add_middleware(
            CORSMiddleware,
            allow_origins=allowed_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    def is_desktop(request: Request) -> bool:
        return mode == "desktop" and _desktop_cookie_valid(request, desktop_token)

    def require_desktop(request: Request) -> None:
        if mode != "desktop":
            raise HTTPException(status_code=403, detail="Web 只读模式不开放此操作")
        if not is_desktop(request):
            raise HTTPException(
                status_code=403,
                detail="桌面控制通道未授权。请从 Serial Seedata 桌面应用打开。",
            )

    # --------------------------------------------------------------- misc
    @app.get("/api/health", tags=["meta"])
    def health() -> dict[str, Any]:
        return {
            "ok": True,
            "app": APP_NAME,
            "version": APP_VERSION,
            "mode": mode,
            "apiVersion": API_VERSION,
        }

    @app.get("/api/v1", tags=["meta"])
    def api_index(request: Request) -> dict[str, Any]:
        base = str(request.base_url).rstrip("/")
        return {
            "name": APP_NAME,
            "version": APP_VERSION,
            "apiVersion": API_VERSION,
            "mode": mode,
            "readOnly": not is_desktop(request),
            "documentation": f"{base}/api/docs",
            "endpoints": {
                "liveState": "/api/v1/live/state",
                "liveSamples": "/api/v1/live/samples?start=0&end=500&maxPoints=2000",
                "liveLatest": "/api/v1/live/latest?limit=500",
                "liveMessages": "/api/v1/messages?after=0&limit=300",
                "channelStats": "/api/v1/live/channel-stats",
                "liveStream": "ws://.../api/v1/live/stream",
                "history": "/api/v1/history",
                "historySamples": "/api/v1/history/{id}/samples?maxPoints=4000",
                "historyImport": "POST /api/v1/history/import?name=... (CSV body)",
                "lanShare": "/api/v1/settings/lan",
                "compareLive": "/api/v1/compare/live?a=0&b=1&baseline=A",
                "compareHistory": "/api/v1/compare/history/{id}?a=0&b=1",
                "ports": "/api/v1/ports",
            },
            "notes": [
                "Web 模式不提供写入、保存、导出或删除端点。",
                "桌面写操作需要桌面应用签发的 HttpOnly 本机会话。",
            ],
        }

    @app.get("/api/v1/session", tags=["meta"])
    def session(request: Request) -> dict[str, Any]:
        desktop = is_desktop(request)
        return {
            "app": APP_NAME,
            "appVersion": APP_VERSION,
            "apiVersion": API_VERSION,
            "mode": mode,
            "desktop": desktop,
            "readOnly": not desktop,
            "dataDir": str(live.history.root.parent),
            "startedAt": live.started_at.isoformat(timespec="seconds"),
            "capabilities": {
                "serialControl": desktop,
                "clear": desktop,
                "save": desktop,
                "export": desktop,
                "historyEdit": desktop,
                "historyImport": desktop,
                "historyView": True,
                "liveStream": True,
                "range": True,
                "rangeDelete": desktop,
                "compare": True,
                "historySplit": True,
                "lanShare": bool(desktop and lan_manager is not None),
            },
            "limits": {
                "maxSamples": MAX_SAMPLES,
                "maxHistorySessions": MAX_HISTORY_SESSIONS,
                "maxExportRows": MAX_EXPORT_ROWS,
            },
        }

    @app.get(
        "/api/v1/settings/lan",
        tags=["settings"],
        dependencies=[Depends(require_desktop)],
    )
    def lan_status() -> dict[str, Any]:
        if lan_manager is None:
            raise HTTPException(status_code=400, detail="当前服务不支持局域网共享")
        return lan_manager.status()

    @app.post(
        "/api/v1/settings/lan",
        tags=["settings"],
        dependencies=[Depends(require_desktop)],
    )
    def lan_toggle(payload: LanToggleRequest) -> dict[str, Any]:
        if lan_manager is None:
            raise HTTPException(status_code=400, detail="当前服务不支持局域网共享")
        return lan_manager.set_enabled(payload.enabled)

    @app.post("/api/v1/session/desktop", tags=["meta"])
    def exchange_desktop_token(payload: TokenRequest, response: Response) -> dict[str, Any]:
        if mode != "desktop":
            raise HTTPException(status_code=403, detail="Web 只读模式")
        if not desktop_token or not hmac.compare_digest(payload.token, desktop_token):
            raise HTTPException(status_code=403, detail="桌面令牌无效")
        response.set_cookie(
            DESKTOP_COOKIE,
            desktop_token,
            max_age=86_400,
            httponly=True,
            samesite="strict",
            path="/",
        )
        return {"desktop": True, "readOnly": False}

    @app.delete("/api/v1/session/desktop", tags=["meta"])
    def clear_desktop_session(response: Response) -> dict[str, bool]:
        response.delete_cookie(DESKTOP_COOKIE, path="/")
        return {"desktop": False}

    # --------------------------------------------------------------- serial
    @app.get("/api/v1/ports", tags=["serial"])
    def ports(refresh: bool = False) -> dict[str, Any]:
        return {"ports": live.ports(force=refresh)}

    @app.post("/api/v1/serial/connect", tags=["serial"], dependencies=[Depends(require_desktop)])
    def connect(payload: ConnectRequest) -> dict[str, Any]:
        try:
            live.connect(payload.port, payload.baud, payload.autoReconnect)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return live.state()

    @app.post("/api/v1/serial/disconnect", tags=["serial"], dependencies=[Depends(require_desktop)])
    def disconnect() -> dict[str, Any]:
        live.disconnect()
        return live.state()

    @app.post("/api/v1/demo", tags=["serial"], dependencies=[Depends(require_desktop)])
    def start_demo() -> dict[str, Any]:
        live.demo()
        return live.state()

    @app.post("/api/v1/demo/stop", tags=["serial"], dependencies=[Depends(require_desktop)])
    def stop_demo() -> dict[str, Any]:
        live.stop_demo()
        live.disconnect()
        return live.state()

    # ----------------------------------------------------------------- live
    @app.get("/api/v1/live/state", tags=["live"])
    def live_state() -> dict[str, Any]:
        return live.state()

    @app.get("/api/v1/live/samples", tags=["live"])
    def live_samples(
        start: int | None = None,
        end: int | None = None,
        limit: int = Query(default=DEFAULT_VIEW_SAMPLES, ge=1, le=MAX_SAMPLES),
        maxPoints: int = Query(default=4000, ge=8, le=4000),
        channels: str | None = None,
    ) -> dict[str, Any]:
        return live.window(
            start,
            end,
            limit=limit,
            max_points=maxPoints,
            channels=_parse_channels(channels),
        )

    @app.get("/api/v1/live/latest", tags=["live"])
    def live_latest(limit: int = Query(default=500, ge=1, le=4000)) -> dict[str, Any]:
        return live.latest(limit)

    @app.get("/api/v1/messages", tags=["live"])
    def live_messages(
        after: int = Query(default=0, ge=0),
        limit: int = Query(default=300, ge=1, le=300),
    ) -> dict[str, Any]:
        return live.messages(after=after, limit=limit)

    @app.get("/api/v1/live/channel-stats", tags=["live"])
    def live_channel_stats() -> dict[str, Any]:
        return live.channel_stats()

    @app.post("/api/v1/live/clear", tags=["live"], dependencies=[Depends(require_desktop)])
    def clear_live() -> dict[str, Any]:
        live.clear()
        return live.state()

    @app.post(
        "/api/v1/live/delete-range",
        tags=["live"],
        dependencies=[Depends(require_desktop)],
    )
    def delete_live_range(payload: RangeDeleteRequest) -> dict[str, Any]:
        deleted = live.delete_live_range(payload.start, payload.end)
        return {"deleted": int(deleted), "state": live.state()}

    @app.post("/api/v1/live/save", tags=["live"], dependencies=[Depends(require_desktop)])
    def save_live(payload: SaveRequest) -> dict[str, Any]:
        try:
            info = live.save_history(payload.name or "")
        except (RuntimeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"session": info}

    @app.post("/api/v1/live/export", tags=["live"], dependencies=[Depends(require_desktop)])
    def export_live(payload: ExportRequest) -> dict[str, Any]:
        try:
            return live.export_live(start=payload.start, end=payload.end, name=payload.name)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    # -------------------------------------------------------------- history
    @app.get("/api/v1/history", tags=["history"])
    def history() -> dict[str, Any]:
        return live.list_history()

    @app.post(
        "/api/v1/history/import",
        tags=["history"],
        dependencies=[Depends(require_desktop)],
    )
    async def import_history(
        request: Request,
        name: str | None = Query(default=None, max_length=120),
    ) -> dict[str, Any]:
        declared = request.headers.get("content-length")
        if declared:
            try:
                if int(declared) > MAX_IMPORT_BYTES:
                    raise HTTPException(status_code=413, detail="CSV 文件过大")
            except ValueError:
                pass
        raw = await request.body()
        if len(raw) > MAX_IMPORT_BYTES:
            raise HTTPException(status_code=413, detail="CSV 文件过大")
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise HTTPException(status_code=400, detail="CSV 必须是 UTF-8 编码") from exc
        try:
            return live.import_history(text, name)
        except (RuntimeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/v1/history/{session_id}", tags=["history"])
    def history_session(session_id: str) -> dict[str, Any]:
        try:
            return live.history_session(session_id)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail="会话不存在") from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/v1/history/{session_id}/samples", tags=["history"])
    def history_samples(
        session_id: str,
        start: int | None = None,
        end: int | None = None,
        limit: int | None = Query(default=None, ge=1, le=MAX_SAMPLES),
        maxPoints: int = Query(default=4000, ge=8, le=4000),
        channels: str | None = None,
    ) -> dict[str, Any]:
        try:
            return live.history_window(
                session_id,
                start,
                end,
                limit=limit,
                max_points=maxPoints,
                channels=_parse_channels(channels),
            )
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail="会话不存在") from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post(
        "/api/v1/history/{session_id}/delete-range",
        tags=["history"],
        dependencies=[Depends(require_desktop)],
    )
    def delete_history_range(session_id: str, payload: RangeDeleteRequest) -> dict[str, Any]:
        try:
            return live.delete_history_range(session_id, payload.start, payload.end)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail="会话不存在") from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post(
        "/api/v1/history/{session_id}/rename",
        tags=["history"],
        dependencies=[Depends(require_desktop)],
    )
    def rename_history(session_id: str, payload: RenameRequest) -> dict[str, Any]:
        try:
            return {"session": live.rename_history(session_id, payload.name)}
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail="会话不存在") from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.delete(
        "/api/v1/history/{session_id}",
        tags=["history"],
        dependencies=[Depends(require_desktop)],
    )
    def delete_history(session_id: str) -> dict[str, bool]:
        try:
            live.delete_history(session_id)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail="会话不存在") from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"deleted": True}

    @app.post(
        "/api/v1/history/{session_id}/export",
        tags=["history"],
        dependencies=[Depends(require_desktop)],
    )
    def export_history(session_id: str, payload: SaveRequest) -> dict[str, Any]:
        try:
            return live.export_history(session_id, payload.name)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail="会话不存在") from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    # ---------------------------------------------------------------- compare
    @app.get("/api/v1/compare/live", tags=["compare"])
    def compare_live(
        a: int = Query(ge=0, le=15),
        b: int = Query(ge=0, le=15),
        baseline: str = Query(default="A", pattern="^(A|B|SYM)$"),
        start: int | None = None,
        end: int | None = None,
    ) -> dict[str, Any]:
        try:
            return live.compare_live(a, b, baseline, start, end)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/v1/compare/history/{session_id}", tags=["compare"])
    def compare_history(
        session_id: str,
        a: int = Query(ge=0, le=15),
        b: int = Query(ge=0, le=15),
        baseline: str = Query(default="A", pattern="^(A|B|SYM)$"),
        start: int | None = None,
        end: int | None = None,
    ) -> dict[str, Any]:
        try:
            return live.compare_history(session_id, a, b, baseline, start, end)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail="会话不存在") from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    # ---------------------------------------------------------------- export
    @app.get(
        "/api/v1/exports/{filename}",
        tags=["export"],
        dependencies=[Depends(require_desktop)],
    )
    def download_export(filename: str) -> FileResponse:
        safe = Path(filename).name
        path = exports_dir() / safe
        if not path.is_file() or path.suffix.lower() != ".csv":
            raise HTTPException(status_code=404, detail="导出文件不存在")
        return FileResponse(path, media_type="text/csv; charset=utf-8", filename=safe)

    # ---------------------------------------------------------------- stream
    @app.websocket("/api/v1/live/stream")
    async def live_stream(websocket: WebSocket) -> None:
        await websocket.accept()
        try:
            initial = await asyncio.to_thread(live.snapshot, 2400)
            await websocket.send_json(initial)
            cursor = int(initial["state"]["stats"]["next_index"])
            last_state_rev = int(initial["state"]["revision"])
            last_epoch = int(initial["state"]["stats"].get("epoch", 0))
            heartbeat = 0
            while True:
                try:
                    message = await asyncio.wait_for(websocket.receive_text(), timeout=0.14)
                    if message == "ping":
                        await websocket.send_json({"type": "pong"})
                except asyncio.TimeoutError:
                    pass
                state = await asyncio.to_thread(live.state)
                epoch = int(state["stats"].get("epoch", 0))
                next_index = int(state["stats"]["next_index"])
                if epoch != last_epoch or next_index < cursor:
                    initial = await asyncio.to_thread(live.snapshot, 2400)
                    await websocket.send_json(initial)
                    cursor = int(initial["state"]["stats"]["next_index"])
                    last_state_rev = int(initial["state"]["revision"])
                    last_epoch = int(initial["state"]["stats"].get("epoch", 0))
                    continue
                if next_index > cursor:
                    payload = await asyncio.to_thread(live.append_since, cursor)
                    if payload is None:
                        initial = await asyncio.to_thread(live.snapshot, 2400)
                        await websocket.send_json(initial)
                        cursor = int(initial["state"]["stats"]["next_index"])
                        last_state_rev = int(initial["state"]["revision"])
                        last_epoch = int(initial["state"]["stats"].get("epoch", 0))
                    else:
                        await websocket.send_json(payload)
                        cursor = next_index
                        last_state_rev = int(state["revision"])
                        last_epoch = epoch
                elif int(state["revision"]) != last_state_rev:
                    await websocket.send_json({"type": "state", "state": state})
                    last_state_rev = int(state["revision"])
                else:
                    heartbeat += 1
                    if heartbeat >= 70:
                        heartbeat = 0
                        await websocket.send_json({"type": "heartbeat", "state": state})
        except WebSocketDisconnect:
            return
        except Exception:
            try:
                await websocket.close()
            except Exception:
                pass

    # --------------------------------------------------------------- static
    if dist is not None:
        assets = dist / "assets"
        if assets.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets)), name="assets")

        @app.get("/", include_in_schema=False)
        def index() -> FileResponse:
            return FileResponse(dist / "index.html")

        @app.get("/favicon.svg", include_in_schema=False)
        def favicon() -> FileResponse:
            path = dist / "favicon.svg"
            if path.is_file():
                return FileResponse(path)
            raise HTTPException(status_code=404)

        @app.get("/{path:path}", include_in_schema=False, response_model=None)
        def spa(path: str) -> FileResponse | HTMLResponse:
            if path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Not found")
            candidate = (dist / path).resolve()
            try:
                candidate.relative_to(dist.resolve())
            except ValueError:
                raise HTTPException(status_code=404) from None
            if candidate.is_file():
                return FileResponse(candidate)
            return FileResponse(dist / "index.html")
    else:

        @app.get("/", include_in_schema=False)
        def index_missing() -> HTMLResponse:
            return HTMLResponse(
                """
                <main style="font-family:system-ui;background:#0b0b0d;color:#eee;
                min-height:100vh;display:grid;place-content:center;text-align:center">
                  <h1 style="font-weight:600">Serial Seedata API</h1>
                  <p style="color:#aaa">前端尚未构建。运行 <code>npm run build:web</code>，
                  或使用 Vite 开发服务器 <code>npm run dev:web</code>。</p>
                  <p><a style="color:#FBC392" href="/api/docs">API 文档</a></p>
                </main>
                """
            )

    return app


# ``create_app`` is deliberately not called at import time: the server module
# builds exactly one LiveService per process. Tests and ASGI embedding can call
# the factory with an isolated data directory.
