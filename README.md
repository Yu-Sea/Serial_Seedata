# Serial Seedata

**把串口数据流，变成一眼能读懂的波形。**

Serial Seedata 是一个面向 **电子信息、硬件调试、PID 整定、传感器与电机波形分析** 的串口波形调试台。它把串口数据流变成可读曲线，专门用来看数据随时间的变化：多通道实时绘制、圈选区间、点对点查看两路误差、保存当前数据、实时与历史同屏对比；还能通过 Web 把同一份界面共享给平板、手机或其他终端，随走随看。

它不依赖云端，不写注册表，不做账号体系。设置、历史、导出和 Electron 缓存全部在程序文件夹的 `data/` 里，复制整个文件夹就能带走。

![version](https://img.shields.io/badge/version-2.0.0-B96F32?style=flat-square)
![platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20ARM64-2A8FA8?style=flat-square)
![license](https://img.shields.io/badge/license-MIT-6B7280?style=flat-square)

<p align="center">
  <img src="docs/screenshots/main-light.png" alt="Serial Seedata 实时串口波形界面" width="920">
</p>
<p align="center"><sub>默认暖纸浅色 · 5 通道实时曲线 · 500 点窗口跟随</sub></p>

## 它适合什么场景

- **嵌入式 / 机器人调试**：PID 阶跃、电机电流、IMU 姿态、传感器噪声，直接看曲线形状。
- **多通道串口协议**：最多 16 通道、100,000 样本滚动缓冲，不把整块数据重绘到 Canvas。
- **现场演示 / 教学**：桌面端打开“局域网共享”，平板或手机浏览器只读查看，不装客户端。
- **需要留痕的调试**：把当前缓冲保存成压缩历史会话，之后重新打开、分屏对照或导出 CSV。

## 一条典型调试链路

1. **接上串口，实时看变化**：选串口和波特率，多通道曲线从右侧流入；拖动、缩放、双击回到实时，先看整体趋势。
2. **圈出关键区间，点对点看误差**：两下点出起点终点，拖动圆点微调；区间卡直接给出平均/最大/当前误差，详细对比里悬停可看每个采样点的 A、B 和差值。
3. **保存当前数据，和历史对比**：把当前缓冲存成历史会话，在调试页和实时曲线上下分屏；同一条时间轴，前后对照 PID 阶跃、电机启动或传感器漂移。
4. **带到另一块屏幕**：打开局域网共享，平板、手机或其他终端用浏览器访问只读 Web，随走随看；也可以导出 CSV 做进一步分析。

## 界面

| 蓝紫深色 | 区间与误差 |
|---|---|
| ![蓝紫深色](docs/screenshots/main-dark.png) | ![区间分析](docs/screenshots/range-dark.png) |

| 右侧信息卡 | 详细误差对比 |
|---|---|
| ![信息抽屉](docs/screenshots/drawer-light.png) | ![误差对比](docs/screenshots/error-detail.png) |

| 实时 / 历史分屏 | 历史会话库 |
|---|---|
| ![历史分屏](docs/screenshots/split-dark.png) | ![历史页](docs/screenshots/history-dark.png) |

| 平板 / 手机只读 Web |
|---|
| ![平板布局](docs/screenshots/tablet-web.png) |

完整操作说明见 **[使用文档](docs/USAGE.md)**。

## 主要能力

- **串口热插拔**：后台线程读取，默认自动重连；USB 串口拔出后等待，重新插入同一端口自动恢复。
- **最多 16 通道 × 100,000 样本**：`float32` 固定容量滚动缓冲，只在内存中保留。
- **高 DPI Canvas 曲线**：至少 2× 后备像素、圆角连接、亚像素坐标；1× 屏幕上也没有明显阶梯感。
- **500 点默认窗口**：最新数据贴右边缘滚动；数据不足一个窗口时也固定从右边缘开始向左增长；拖动/缩放自动暂停跟随，拖回右侧或点“回到实时”恢复。
- **区间标记**：单击设置起点，第二次单击设置终点，第三次单击清除并重新设置起点；竖线、区间底色、样本数一目了然。
- **区间拖动与删除**：起点/终点可长按左右拖动（桌面与只读 Web 都可拖）；右键任意位置清空选区；删除只从区间卡内的“删除该区间数据”按钮进入二次确认。
- **区间误差比**：起点、终点、平均 |误差|、最大 |误差|、当前误差，保留两位小数，并绘制区间误差趋势。
- **历史对照分屏**：实时曲线向上缩一半，下方选择任意历史会话；拖动中间分隔条调整比例。
- **可拖拽通道浮层**：右上角通道卡可拖动、可缩成小标签，不再为它预留图表右侧空白；单个眼睛控制显隐。
- **同层右侧信息卡**：打开后压缩实时曲线宽度，不再覆盖最新数据。
- **历史会话**：保存当前数据为压缩 `.npz`，最多 30 条；支持打开、导入、重命名、删除、导出；导入格式与导出的 CSV 完全一致。
- **只读 Web 模式**：FastAPI 直接托管同一份 React 构建产物，平板优先布局；拖动区间、缩放、查看都可用；连接、保存、导入、导出、删除等写操作在界面上隐藏，API 层也强制关闭。平板、手机或其他终端用浏览器打开即可随走随看。
- **桌面内置局域网共享**：设置里打开“局域网共享”后，桌面进程直接在同一进程内启动只读 Web，不需要另开终端；默认关闭，开关状态写入 `data/settings.json`，重启自动恢复。
- **深色/浅色主题**：默认暖纸浅色，深色为曜石蓝紫（电光蓝 × 紫罗兰）；无白色高光/反光层，自托管 Manrope / Newsreader 字体。
- **右侧信息抽屉**：一张不透明的大底板承载两张子卡，点击右侧居中的箭头滑出，宽度约 1/5；上半部分以聊天框展示最多 300 条原始串口消息，下半部分显示全部通道的当前/最高/平均值并可滚动。
- **区间详细误差对比**：区间卡可拖动；从区间卡或图表工具栏打开下方误差图，X 轴与实时曲线同步，支持数值/比例误差和绝对值模式；悬停可逐点查看当前样本的 A、B 和误差。
- **平滑实时推进**：曲线按数据帧间隔自适应平滑移动，数据过快时自动追赶，不会用固定速度拖出延迟。
- **空格跟踪**：按当前缩放开始/暂停实时跟踪，不会重置已经调好的缩放。
- **二次确认**：保存到历史、导出 CSV、删除区间都先弹出确认卡，导出可选择当前缓冲或当前区间。
- **完全便携**：设置、历史、导出、Electron 缓存全部位于程序目录的 `data/`；局域网共享开关也在 `data/settings.json`；删除程序文件夹即卸载。

## 技术栈

| 层 | 技术 |
|---|---|
| 渲染层 | React 19.3、TypeScript 7.0、Vite 8（Rolldown） |
| 样式 | 手写 CSS + CSS 变量主题，无 UI 组件库 |
| 图标/字体 | `lucide-react`、自托管 `@fontsource-variable` |
| 图表 | Canvas 2D + 设备像素比后备缓冲 + 可见窗口虚拟化 |
| 桌面 | Electron 45，`main.cjs` 负责后端进程、窗口、托盘、splash |
| 后端 | FastAPI、uvicorn、WebSocket、NumPy、pyserial |
| 存储 | 内存环形缓冲；历史会话为压缩 `.npz` + JSON 元数据 |
| Web | 同一份 `web/dist` 由 FastAPI 托管，只读 API |

## 快速开始

从 GitHub 获取源码：

```bash
git clone https://github.com/Yu-Sea/Serial_Seedata.git
cd Serial_Seedata
```

仓库只保留源码、依赖清单和文档；构建产物、便携包、本地数据和演示视频都不纳入版本控制。

### Windows 10/11

要求：Python 3.10+、Node.js 20.19+（推荐 22 LTS）。

```bat
scripts\setup_windows.bat
scripts\run_windows.bat
```

或手动：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
npm install
npm run build:web
npm run start
```

`npm run start` 会启动 Electron；Electron 自动拉起本地 FastAPI 服务，不需要另开终端。

### Ubuntu 22.04+ ARM64（Orange Pi 5 Pro / RDK S100）

由于 PyInstaller/Electron 不能从 Windows 交叉编译 Linux ARM64，Linux 发布以源码包形式提供，在目标板或同架构机器上一次构建：

```bash
tar -xzf SerialSeedata-2.0.0-linux-arm64-source.tar.gz
cd SerialSeedata-2.0.0-linux-arm64
chmod +x scripts/*.sh
./scripts/setup_linux_arm64.sh
./scripts/run_linux.sh
```

Linux 不是只有 Web 模式：`run_linux.sh` 启动完整 Electron 桌面，`run_linux_web.sh` 才是无窗口只读 Web。桌面版在设置里开启“局域网共享”后，也会自动提供 Web，不需要再开第二个进程。

`run_linux.sh` 在 ARM64 默认传入 `--no-sandbox`，以兼容部分关闭 user namespace 的开发板；若系统支持 Chromium 沙盒，可设 `SERIAL_SEEDATA_NO_SANDBOX=0`。

有 Xwayland 时，启动脚本会显式使用 `--ozone-platform=x11`。RDK S100 等开发板的 Electron Wayland 后端会卡在启动画面，X11 可以正常进入界面。需要强制 Wayland 时：

```bash
SERIAL_SEEDATA_OZONE_PLATFORM=wayland ./scripts/run_linux.sh
```

需要在板子上生成可分发的预构建包：

```bash
./scripts/package_linux_arm64.sh
# release/SerialSeedata-2.0.0-linux-arm64.tar.gz
```

生成的包内 `run.sh` 默认 `--no-sandbox`，并会在有 Xwayland 时自动加 `--ozone-platform=x11`；双击等效于 `./run.sh`。

安装脚本会安装 Electron 运行库、中文字体、Node.js 22（如版本不足）、Python venv、前端依赖并构建界面。ARM64 上默认设置 `SERIAL_SEEDATA_NO_SANDBOX=1`，避免部分开发板关闭 user namespace 时 Electron 无法启动；这只关闭 Chromium 的 OS 沙盒，`contextIsolation` 与本地令牌仍然启用。

可选桌面图标：

```bash
./scripts/install_linux_desktop.sh
```

### 只读 Web / 平板

日常使用桌面应用时，直接在设置里打开 **局域网共享**，桌面进程会自动监听 `0.0.0.0:8765`，不需要再运行下面的脚本。

只有希望**不启动桌面窗口、只跑 Web 服务**时才使用独立模式：

```bash
./scripts/run_linux_web.sh      # 默认 0.0.0.0:8765
```

Windows：

```bat
scripts\run_web_windows.bat
```

平板访问 `http://开发板局域网IP:8765`。该模式不提供连接串口、保存、导出、重命名或删除接口，只展示主机上正在运行的实时数据与历史记录。

Web UI 是响应式布局，但以平板横屏为主要目标：左侧图标导航、顶部横向工具栏、曲线占据绝大部分画面。

## 开发

```bash
npm run dev:desktop     # Vite + Electron + 自动启动本地后端
npm run dev:web         # 只启动 Vite（需要另开 npm run dev:backend）
npm run build:web       # tsc -b + vite build
npm test                # Python API / 存储测试
```

- Vite 默认 `5173`；如被占用：`SERIAL_SEEDATA_WEB_PORT=5174 npm run dev:desktop`。
- 开发模式后端固定 `8799`，Vite 代理 `/api`；可用 `SERIAL_SEEDATA_DEV_API_PORT` 修改。
- Vite 开发页如果没有桌面令牌，会自然降级为只读；Electron 会把一次性令牌交换成 HttpOnly Cookie。
- 生产/便携版由 Electron 随机端口启动内嵌后端，界面和 API 同源。

## 区间操作

1. **第一次单击曲线**：在该 X 位置放置电光蓝“起点”竖线，并暂停跟随。
2. **第二次单击**：放置紫色“终点”竖线，自动显示区间底色、样本数和误差分析卡。
3. **第三次单击**：清除前两个标记，并以新位置重新开始设置起点。
4. `Esc`、分析卡右上角 `×`，或在图表上 **右键** 都会清除选区。
5. 拖动空白区域平移，滚轮缩放，双击回到实时。
6. 选区完成后，拖动起点/终点上方的圆点可左右调整；快速单击圆点会以该点重新开始选区。
7. 删除区间只从区间分析卡的 **“删除该区间数据”** 按钮进入，二次确认后生效；图表右键只取消选区，不删除数据。

区间分析卡支持：

- A/B 通道选择；
- 基准 `A`、`B`、`对称 max(|A|,|B|)`；
- 平均 |误差|、最大 |误差|、当前误差（保留两位小数）；
- 区间误差趋势缩略图；
- 有效样本对与分母≈0 的跳过数量；
- **删除该区间数据**（实时缓冲和历史会话都支持）。

误差率定义为：

```text
(B - A) / denominator × 100%
```

## 详细误差对比

区间分析卡右上角的 **详细对比** 和工具栏里常驻的 **详细对比** 都会在实时曲线下方打开误差图：

- 误差定义：`B - A`；默认 `A=S1`、`B=S2`；
- **数值误差**使用原始数值差；**比例误差**使用 `(B - A) / |A| × 100%`，并跳过 A 接近 0 的样本；
- 勾选 **绝对**后只显示 `|B-A|`，Y=0 作为最底边；不勾选时 Y=0 居中，正误差向上、负误差向下；
- X 轴与上方实时曲线完全共享；在误差图上拖动或滚轮缩放也会同步上方曲线；
- 区间卡本身可拖动，限制在图表卡片内部。

## 历史会话与导入

- **保存**：调试页 `Ctrl+S` 或“保存”，把当前缓冲写成一条压缩历史会话；最多 30 条。
- **打开**：历史页左侧选择会话，查看完整曲线、区间统计和误差比。
- **导入**：历史页工具栏“导入”，选择与导出格式一致的 UTF-8 CSV（`sample,S1,S2,…`）；导入新建会话，不覆盖现有会话。
- **删除区间**：在历史会话里选好区间后，用区间卡的“删除该区间数据”；不能把整条会话删空。
- **删除会话**：历史页工具栏垃圾桶，二次确认。
- **导出**：历史页“导出”整条会话；调试页可导出当前缓冲或当前区间。

导入限制：最多 16 通道、100,000 行、32 MB；`sample` 列按行顺序重新编号；`nan`/空值按缺失处理。详见 [使用文档](docs/USAGE.md)。

## 历史分屏

拖动中间分隔条时只移动一条**预览线**，不实时重排两张曲线图；松手后才提交新比例，因此分界线紧跟鼠标，不会因为两张 Canvas 同时重绘而变慢。

## 右侧信息卡

- 右侧是一个与实时曲线**同层**的卡片：打开后实时曲线缩窄，右侧卡占用空间，不再覆盖最新数据。
- 第一张卡是 **串口消息**：按聊天框展示原始串口行，包括无法解析成曲线的文本行；后端用 `deque(maxlen=300)` 保留最近 300 条，新的顶掉旧的。
- 第二张卡是 **曲线数据**：全部通道的当前值、最高值、平均值，数据来自整个 100,000 行缓冲；超出高度时用滚动列表查看。
- 通道浮层可拖拽、可收起；关闭时实时曲线恢复全宽；桌面和只读 Web 都可用。

## 局域网共享

桌面模式不再要求额外启动 Web 服务：

1. 打开设置，找到 **局域网共享**；
2. 开启后，桌面进程内部会监听 `0.0.0.0:8765`，设置卡会显示当前 URL，可直接复制；
3. 平板/手机在同一局域网打开 `http://电脑IP:8765` 即可，界面与桌面端一致，但只能查看；
4. 关闭开关会立即释放端口；开关状态保存在 `data/settings.json`，下次启动自动恢复；
5. 端口被占用时会在 8765–8789 内寻找空闲端口，并在设置里显示实际地址。

这个内置监听器与 `--mode web` 是同一套只读实现：串口控制、清空、保存、导入、导出、重命名、删除全部返回 403。Windows 首次开启时如果弹出防火墙提示，需要允许专用网络访问。

## 命令行入口

Linux 和 Windows 都可以直接运行：

```bash
python -m serial_seedata.server --mode desktop --host 127.0.0.1 --port 8799
python -m serial_seedata.server --mode web --host 0.0.0.0 --port 8765
```

`--mode desktop` 是完整桌面 API（写操作需要桌面令牌），`--mode web` 是独立只读 Web。桌面模式开启局域网共享后，不需要再执行第二条 `--mode web`。

分母按基准选择 `|A|`、`|B|` 或 `max(|A|, |B|)`。均值与最大值使用绝对值。

## 数据与限制

| 项目 | 上限 |
|---|---|
| 实时缓冲 | 100,000 样本 × 16 通道 |
| 默认视窗 | 500 样本（可在设置中改为 250 / 500 / 1,000 / 2,000） |
| 历史会话 | 30 条，仅手动保存 |
| CSV 导出 | 100,000 行，仅表头和数值 |
| CSV 导入 | 100,000 行 / 16 通道 / 32 MB |
| 串口消息 | 最近 300 条原始行，仅内存 |
| 历史分屏 | 同一时间显示实时 + 一条历史会话 |

解析器接受逗号、空格、分号、Tab、`|` 分隔的数字，也接受 `S1:1.2`、`S2=3.4` 这类标签；单行超过 16 列会被截断并提示。

## 便携数据目录

```text
<程序文件夹>/
└── data/
    ├── settings.json         # 局域网共享开关 / 端口
    ├── history/              # .npz 历史会话
    ├── exports/              # 生成/导出的 CSV
    └── runtime/
        ├── window.json       # 窗口位置
        └── electron/         # Electron localStorage / 缓存
```

- 不写 Windows 注册表，不写 `%APPDATA%\SerialSeedata`，不写运行日志。
- 可通过 `SERIAL_SEEDATA_DATA_DIR` 覆盖数据目录（测试或自定义便携目录）。
- 删除整个程序文件夹即可清除全部历史和设置。
- Linux 如装过桌面入口，另外删除 `~/.local/share/applications/serial-seedata.desktop` 和对应图标；不要卸载系统共享的 Electron 运行库。

## HTTP API

桌面模式：

- 绑定 `127.0.0.1`；
- 启动时生成一次性桌面令牌，Electron 通过 URL 交给渲染层并立即换成 HttpOnly Cookie；
- 只有持有该 Cookie 的请求可以调用写接口。

Web 模式：

- `--mode web`，绑定 `0.0.0.0`；
- 所有写接口直接返回 403；
- 仅开放只读数据、历史、对比、WebSocket 与文档。

常用端点（完整文档见 `http://<host>:8765/api/docs`）：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1` | API 索引与能力说明 |
| GET | `/api/v1/session` | 桌面/只读能力、数据目录、上限 |
| GET | `/api/v1/ports` | 串口列表 |
| GET | `/api/v1/live/state` | 连接状态、统计、通道名 |
| GET | `/api/v1/live/samples` | 按绝对样本号取窗口/降采样数据 |
| GET | `/api/v1/live/latest` | 最近 N 个样本 |
| GET | `/api/v1/messages` | 最近 300 条原始串口消息 |
| GET | `/api/v1/live/channel-stats` | 全缓冲通道当前/最高/平均 |
| GET | `/api/v1/settings/lan` | 局域网共享状态（桌面） |
| POST | `/api/v1/settings/lan` | 开启/关闭局域网共享（桌面） |
| WS | `/api/v1/live/stream` | 初始快照 + 增量行 |
| GET | `/api/v1/history` | 历史会话列表 |
| GET | `/api/v1/history/{id}` | 会话元数据 |
| GET | `/api/v1/history/{id}/samples` | 历史窗口 |
| GET | `/api/v1/compare/live` | 实时区间误差率 |
| GET | `/api/v1/compare/history/{id}` | 历史区间误差率 |
| POST | `/api/v1/serial/connect` | 桌面专用 |
| POST | `/api/v1/live/save` | 桌面专用 |
| POST | `/api/v1/live/export` | 桌面专用 |
| POST | `/api/v1/live/delete-range` | 桌面专用，删除实时区间 |
| POST | `/api/v1/history/import` | 桌面专用，导入导出格式 CSV |
| POST/DELETE | `/api/v1/history/...` | 桌面专用，重命名/删除/区间删除/导出 |

示例：

```bash
curl http://127.0.0.1:8765/api/v1/live/state
curl "http://127.0.0.1:8765/api/v1/live/samples?start=1200&end=1700&maxPoints=1000"
curl "http://127.0.0.1:8765/api/v1/compare/live?a=0&b=1&baseline=A&start=1200&end=1700"
```

`/api/v1` 已按未来 Agent 工具对接的需要设计：读接口稳定、返回 JSON、支持绝对样本区间与降采样；后续可以在此基础上增加 API Key、专用工具清单或 MCP 适配，而不需要改动 UI。

更多说明见 [docs/API.md](docs/API.md)。

## 构建与打包

Windows 便携 ZIP：

```powershell
scripts\package_windows.ps1
```

产物：`release/SerialSeedata-2.0.0-windows-x64.zip`。内部结构：

```text
SerialSeedata.exe
resources/app/         # Electron main/preload/splash
resources/backend/     # PyInstaller 后端（含 web/dist）
data/                  # 首次启动创建
```

Linux ARM64 便携 tar.gz（必须在 ARM64 机器上执行）：

```bash
./scripts/package_linux_arm64.sh
```

PyInstaller 无法从 Windows 交叉编译 Linux ARM 后端；Linux 包必须在目标架构上生成。

## 性能说明

- 实时图只把当前视窗附近的数据送入 Canvas，不把 100,000 行整块重绘；
- 拖拽/缩放时只保留可见窗口，并在服务端按需降采样；
- 实时流使用 WS 增量行，避免每帧重传完整窗口；
- Windows 桌面 Canvas 使用 2× 后备像素；Linux/ARM 自动切换低功耗模式：原生分辨率 Canvas、关闭毛玻璃/重阴影、停掉常驻装饰动画，并用 requestAnimationFrame 合并拖动重绘；
- Electron 在 Linux ARM64 默认关闭硬件加速，避免 Mali 驱动差异导致崩溃；确认驱动稳定后可设 `SERIAL_SEEDATA_GPU=1` 再试；
- 历史页最多 4,000 个降采样点，区间误差在客户端基于当前窗口计算。

如果 Electron 二进制下载缓慢，可在 `npm install` 前设置镜像：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
```

在低性能 ARM 板上，建议保持默认 500 点视窗；如果仍有压力，可在设置中降低到 250 点，或收起通道浮层。

## 安全

- 写接口需要桌面应用签发的一次性令牌；Web 只读模式在服务端拒绝全部写操作。
- Electron 开启 `contextIsolation`、`sandbox`、禁用 `nodeIntegration`；外链通过系统浏览器打开。
- 只读 Web 模式默认绑定 `0.0.0.0`，请仅在可信局域网使用；不要把端口直接暴露到公网。
- Windows 便携 ZIP 未签名，SmartScreen 可能提示；这是未购买代码签名证书时的正常现象。

## 项目结构

```text
serial_seedata/
├── serial_seedata/        # FastAPI 后端、串口、存储、历史、导出
├── web/                   # React 19 + TypeScript + Vite
│   ├── src/chart/         # Canvas 渲染与坐标数学
│   ├── src/components/    # 图表、图例、区间卡、对话框
│   ├── src/pages/         # 调试 / 历史
│   └── src/styles/        # 设计变量与响应式布局
├── desktop/               # Electron main/preload/splash/assets
├── packaging/             # PyInstaller 后端 spec
├── scripts/               # 安装、运行、打包
├── tests/                 # 后端 API / 存储测试
└── docs/                  # 截图、使用文档与 API 文档
```

## 已知限制

- 串口固定 8N1，暂不支持流控、校验位和停止位设置。
- 通道名固定 `S1…S16`，暂不支持重命名。
- 区间分析是“同一会话内的两个通道”；跨实时/历史的逐点误差率不在当前范围内。
- 只读 Web 没有身份认证，依赖局域网边界；公网部署前应加反向代理认证。
- Linux ARM 的真实帧率仍建议在目标板上用实际串口数据验证。

## License

MIT。见 [LICENSE](LICENSE)。
