# Serial Seedata API

Base URL 在桌面模式为随机 `127.0.0.1` 端口；Web 模式默认 `http://<host>:8765`。桌面模式开启“局域网共享”后，还会在同一进程内额外监听 `0.0.0.0:8765`（端口被占用时自动顺延），提供只读界面。所有业务端点位于 `/api/v1` 下，交互式文档：

- Swagger UI：`/api/docs`
- OpenAPI JSON：`/api/openapi.json`

## 能力模型

启动模式决定能力：

| 模式 | 绑定 | 写操作 | 典型用途 |
|---|---|---|---|
| `desktop` | `127.0.0.1` | 需要桌面令牌 Cookie | Electron 桌面应用 |
| `desktop` + 局域网共享 | 额外 `0.0.0.0:8765` | 该监听器全部拒绝（403） | 平板/手机只读查看 |
| `web` | `0.0.0.0` | 全部拒绝（403） | 独立 Web 部署 |

桌面模式启动时打印：

```text
SERIAL_SEEDATA_READY {"event":"ready","url":"http://127.0.0.1:PORT","token":"…","mode":"desktop","lanShare":{"enabled":false,"running":false}}
```

渲染层把 `?desktop_token=…` 交给：

```http
POST /api/v1/session/desktop
Content-Type: application/json

{"token": "…"}
```

成功后会设置 HttpOnly、SameSite=Strict 的 `seedata_desktop` Cookie。之后所有写请求自动携带该 Cookie。Web 模式调用该端点返回 403。

> 未来接入 Agent 工具时，建议只依赖 `GET` 端点；不要把桌面写令牌放进工具配置。

## 元数据

### `GET /api/health`

```json
{"ok": true, "app": "Serial Seedata", "version": "2.0.0", "mode": "web", "apiVersion": "v1"}
```

### `GET /api/v1`

返回 API 索引、文档地址和能力说明。

### `GET /api/v1/session`

```json
{
  "desktop": false,
  "readOnly": true,
  "mode": "web",
  "dataDir": "…/data",
  "capabilities": {
    "serialControl": false,
    "clear": false,
    "save": false,
    "export": false,
    "historyEdit": false,
    "historyImport": false,
    "historyView": true,
    "liveStream": true,
    "range": true,
    "rangeDelete": false,
    "compare": true,
    "historySplit": true,
    "lanShare": false
  },
  "limits": {"maxSamples": 100000, "maxHistorySessions": 30, "maxExportRows": 100000}
}
```

## 局域网共享

桌面模式内嵌一个只读 Web 服务，不需要另外运行 `--mode web`。开关默认关闭，状态写入程序目录 `data/settings.json`，下次启动自动恢复。

### `GET /api/v1/settings/lan`（桌面）

```json
{
  "enabled": true,
  "running": true,
  "port": 8765,
  "url": "http://192.168.1.20:8765",
  "host": "0.0.0.0",
  "readOnly": true,
  "error": null
}
```

### `POST /api/v1/settings/lan`（桌面）

```json
{"enabled": true}
```

开启后立即在当前桌面进程内启动监听；关闭立即释放端口。若 8765 被占用，会在 8765–8789 内寻找空闲端口并写回设置。列表中的 `readOnly` 监听器与独立 `--mode web` 一样：串口控制、清空、保存、导出、重命名、删除全部返回 403。

## 串口

### `GET /api/v1/ports?refresh=true`

```json
{"ports": [{"device": "COM3", "label": "COM3 · USB-SERIAL CH340", "description": "USB-SERIAL CH340", "hwid": "USB VID:PID=1A86:7523"}]}
```

### `POST /api/v1/serial/connect`（桌面）

```json
{"port": "COM3", "baud": 115200, "autoReconnect": true}
```

### `POST /api/v1/serial/disconnect`（桌面）

### `POST /api/v1/demo` / `POST /api/v1/demo/stop`（桌面）

启动/停止 5 通道内置合成信号，适合演示和 UI 测试。

## 实时数据

### `GET /api/v1/live/state`

```json
{
  "status": "connected",
  "port": "COM3",
  "baud": 115200,
  "connected": true,
  "stats": {
    "used": 12034,
    "capacity": 100000,
    "channels": 5,
    "total": 12034,
    "parse_errors": 0,
    "first_index": 0,
    "next_index": 12034,
    "revision": 883
  },
  "channels": [{"index": 0, "name": "S1"}],
  "lastValues": [1.25, -0.4],
  "limits": {"maxApiSamples": 4000, "snapshotSamples": 2400}
}
```

### `GET /api/v1/live/samples`

查询参数：

| 参数 | 说明 |
|---|---|
| `start` / `end` | 绝对样本号，缺省为最近窗口 |
| `limit` | 无 `start/end` 时的窗口长度，默认 500 |
| `maxPoints` | 返回点数上限，默认/最大 4,000 |
| `channels` | 逗号分隔通道下标，如 `0,2,4` |

返回按列组织的数组，缺失值为 `null`：

```json
{
  "x": [1200, 1201, 1202],
  "series": [{"name": "S1", "values": [1.2, 1.3, 1.4]}],
  "channels": [{"index": 0, "name": "S1"}],
  "start": 1200,
  "end": 1203,
  "firstIndex": 0,
  "nextIndex": 12034,
  "revision": 883
}
```

历史降采样保留局部极值，不会简单等距抽稀掉尖峰。

### `GET /api/v1/live/latest?limit=500`

### `GET /api/v1/messages?after=0&limit=300`

原始串口行（包括无法解析成曲线的文本行）的有界缓存，最多 300 条，新消息会顶掉最旧的一条。`after` 是消息 ID 游标，适合抽屉/Agent 增量拉取。

```json
{
  "messages": [
    {"id": 128, "text": "12,3,4,21,23,4,1", "time": "2026-11-14T01:20:05+08:00"}
  ],
  "seq": 128,
  "count": 300,
  "max": 300
}
```

### `GET /api/v1/live/channel-stats`

对当前实时缓冲的所有通道计算当前值、最小值、最高值、平均值和有效点数。数据来自整个 100,000 行滚动缓冲，而不是仅当前视窗。

```json
{
  "channels": [
    {
      "index": 0,
      "name": "S1",
      "current": 1.25,
      "min": -2.5,
      "max": 5.6,
      "mean": 0.82,
      "count": 120344
    }
  ],
  "used": 100000,
  "timestamp": "2026-11-14T01:20:05+08:00"
}
```

### `WebSocket /api/v1/live/stream`

连接后先收到：

```json
{"type": "snapshot", "state": {…}, "window": {"x": [], "series": []}}
```

后续增量：

```json
{"type": "append", "x": [12034, 12035], "series": [{"name": "S1", "values": [1.2, 1.3]}], "state": {…}}
```

如果客户端游标已被缓冲区淘汰，服务端会重新发送 `snapshot`。客户端可发送文本 `ping`，服务端会回复 `{"type":"pong"}`。

## 历史会话

### `GET /api/v1/history`

```json
{
  "sessions": [{
    "id": "20261113_205123_fa37e0",
    "name": "PID 阶跃对照",
    "createdAt": "2026-11-13T20:51:23+08:00",
    "samples": 2311,
    "channels": 5,
    "channelNames": ["S1", "S2", "S3", "S4", "S5"],
    "sizeBytes": 43516,
    "sizeLabel": "42 KB",
    "port": "DEMO",
    "baud": 0
  }],
  "count": 1,
  "max": 30,
  "totalBytes": 43516
}
```

### `GET /api/v1/history/{id}`

### `GET /api/v1/history/{id}/samples`

参数同 `/live/samples`，但 `start/end` 是会话内相对样本号。

### 桌面写操作

- `POST /api/v1/history/{id}/rename` body `{"name":"…"}`
- `DELETE /api/v1/history/{id}`
- `POST /api/v1/history/{id}/export`
- `POST /api/v1/history/{id}/delete-range` body `{"start": 12, "end": 40}`：删除会话中的半开区间 `[start, end)`，返回 `{"deleted": 28, "session": {…}, "samples": …}`；不能删除整个会话。
- `POST /api/v1/history/import?name=…`：请求体是导出格式的 UTF-8 CSV（`sample,S1,S2,…`），返回 `{"session": {…}, "rows": …, "truncated": 0}`。导入创建新会话，最多 100,000 行、16 通道。

## 区间误差率

### `GET /api/v1/compare/live`

### `GET /api/v1/compare/history/{id}`

参数：

| 参数 | 说明 |
|---|---|
| `a` / `b` | 通道下标（0–15） |
| `baseline` | `A`、`B` 或 `SYM` |
| `start` / `end` | 绝对样本区间 |

```json
{
  "samples": 191,
  "validSamples": 191,
  "skippedZero": 0,
  "aLabel": "S1",
  "bLabel": "S2",
  "currentRate": -39.79,
  "meanAbsRate": 196.12,
  "maxAbsRate": 3121.52,
  "rate": [ … ],
  "x": [1809, 1810, …]
}
```

定义：

```text
rate = (B - A) / denominator * 100
denominator = |A| (baseline=A) | |B| (B) | max(|A|,|B|) (SYM)
```

`rate` 在响应中已按 4,000 点上限降采样；统计值仍基于完整区间。

## 保存与导出（桌面）

### `POST /api/v1/live/save`

```json
{"name": "PID 阶跃"}
```

### `POST /api/v1/live/export`

```json
{"start": 1200, "end": 1700, "name": "range.csv"}
```

返回 `path`、`filename`、`rows`、`downloadUrl`。CSV 表头为 `sample,S1,S2,…`，`sample` 使用绝对样本号。

### `POST /api/v1/live/delete-range`

```json
{"start": 1200, "end": 1700}
```

删除实时缓冲中的半开区间 `[start, end)`，返回 `{"deleted": 500, "state": {…}}`。剩余样本会重新连续编号；WebSocket 的 `stats.epoch` 变化时客户端会收到完整快照。

### `GET /api/v1/exports/{filename}`

仅桌面模式可下载。

## 只读 Web 的边界

在 `--mode web` 下，以下请求均返回 403：

- 串口连接/断开、演示信号；
- 清空缓冲；
- 保存历史；
- 导出 CSV；
- 历史重命名、删除、导出；
- 修改局域网共享开关。

只读模式仍可：

- 通过 WebSocket 接收实时数据；
- 读取实时状态、窗口、300 条原始消息；
- 读取全部通道的最高值/平均值统计；
- 读取历史列表、元数据、窗口；
- 计算区间误差率；
- 打开 `/api/docs`。

## 未来 Agent 集成建议

现有接口已具备 Agent 需要的基本稳定面：

1. `GET /api/v1/live/state` 获取当前连接与缓冲状态；
2. `GET /api/v1/live/samples` 按绝对区间取数据；
3. `GET /api/v1/messages` + `/live/channel-stats` 获取原始消息和全通道统计；
4. `GET /api/v1/history` + `/history/{id}/samples` 获取历史；
5. `GET /api/v1/compare/...` 直接获取区间误差统计；
6. `/api/v1` 返回机器可读的端点索引。

后续可以在不改动上述路径的情况下增加：

- API Key（Header 或反向代理层）；
- 每个会话的稳定下载 URL；
- SSE/WS 事件中的告警和解析错误；
- MCP server 包装上述读接口；
- 结构化 `/api/v1/tools` 清单。

## 错误格式

FastAPI 标准错误：

```json
{"detail": "无法识别的串口或设备已拔出"}
```

状态码：400 参数错误、403 只读/未授权、404 会话不存在、500 内部错误。
