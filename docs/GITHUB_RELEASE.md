# GitHub Release 文案

> 用法：把下面内容粘贴到 GitHub Releases 的说明里；图片与文档链接已按仓库地址填写，可在 Release 页面直接显示。  
> 标题建议：**Serial Seedata 2.0.0 — 把串口数据变成可读波形**

## 仓库信息（About 栏）

**Description：**

> Portable open-source serial waveform workbench for electronics and hardware debugging: multi-channel live plots, point-to-point error comparison, history split view, CSV import/export, and read-only web access.

**Topics：**

```text
serial  uart  oscilloscope  pid  electronics  hardware-debugging
data-visualization  fastapi  react  canvas  electron  arm64
```

---

## Serial Seedata 2.0.0

**把串口数据流，变成一眼能读懂的波形。**

Serial Seedata 是一个开源、面向 **电子信息、硬件调试、PID 整定、传感器与电机波形分析** 的串口波形调试台。插上串口，它把多通道数据实时画成曲线，专门用来看数据随时间的变化：圈区间、点对点看两路误差、保存当前数据、实时与历史同屏对比，还能通过 Web 把界面共享给平板、手机或其他终端，随走随看。

<img src="https://raw.githubusercontent.com/Yu-Sea/Serial_Seedata/main/docs/screenshots/main-light.png" alt="Serial Seedata 实时串口波形" width="900">

### 这次发布有什么

- **实时多通道波形**：最多 16 通道 × 100,000 样本滚动缓冲，500 点默认窗口，最新数据贴右边缘平滑推进。
- **专门看曲线变化**：拖动、滚轮缩放、双击回到实时；空格按当前缩放暂停/恢复，不重置视窗。
- **圈区间，点对点看误差**：两次点击设置起点/终点，圆点可左右拖动；区间卡给出平均/最大/当前误差，详细对比里悬停可看每个采样点的 A、B 和差值。
- **删除区间**：区间分析卡内“删除该区间数据”，二次确认；实时缓冲和历史会话都支持。图表右键只取消选区，不误删。
- **保存当前数据，历史对比**：当前缓冲保存为压缩历史会话，和实时曲线上下分屏，同一条时间轴前后对照。
- **历史导入 / 导出**：导入与导出一致的 UTF-8 CSV（`sample,S1,S2,…`），最多 100,000 行 / 16 通道；支持区间删除、整条会话删除和重命名。
- **Web 随走随看**：桌面设置里打开局域网共享，平板、手机或其他终端用浏览器访问只读界面；不装客户端，不暴露写操作。
- **完全便携**：设置、历史、导出、Electron 缓存都在程序文件夹的 `data/`；不写注册表、不写 AppData，复制文件夹就能带走。
- **深色 / 浅色**：默认暖纸浅色，深色为蓝紫电光；自托管字体、无外网依赖。

### 下载

| 平台 | 文件 | SHA256 |
|---|---|---|
| Windows 10/11 x64 | `SerialSeedata-2.0.0-windows-x64.zip` | `2F1EE39102ACBE3E59A73615BA02C392E2E3A9EE4EA364FCCA7660EBE5DAFAE5` |
| Linux ARM64 源码包 | `SerialSeedata-2.0.0-linux-arm64-source.tar.gz` | `7EA1B26FFF50534546BC7B730E8EDD641DBFD13D603A60CE4239AA631F5FCDD7` |

Windows 解压到桌面或用户目录，双击 `SerialSeedata.exe`。如果双击没有反应，运行 `Debug-Start.cmd` 查看错误。

Linux ARM64（Ubuntu 22.04+ / Debian 12+，`uname -m` 为 `aarch64`）：

```bash
tar -xzf SerialSeedata-2.0.0-linux-arm64-source.tar.gz
cd SerialSeedata-2.0.0-linux-arm64
chmod +x scripts/*.sh
./scripts/setup_linux_arm64.sh
./scripts/run_linux.sh
```

> Linux 包是源码包：PyInstaller / Electron 无法从 Windows 交叉编译 ARM64 后端，必须在目标板或同架构机器上构建。脚本会在有 Xwayland 时自动使用 `--ozone-platform=x11`，避免部分开发板 Wayland 后端卡在启动画面。

### 界面

| 蓝紫深色 | 区间与误差 |
|---|---|
| <img src="https://raw.githubusercontent.com/Yu-Sea/Serial_Seedata/main/docs/screenshots/main-dark.png" width="440"> | <img src="https://raw.githubusercontent.com/Yu-Sea/Serial_Seedata/main/docs/screenshots/range-dark.png" width="440"> |

| 详细误差对比 | 实时 / 历史分屏 |
|---|---|
| <img src="https://raw.githubusercontent.com/Yu-Sea/Serial_Seedata/main/docs/screenshots/error-detail.png" width="440"> | <img src="https://raw.githubusercontent.com/Yu-Sea/Serial_Seedata/main/docs/screenshots/split-dark.png" width="440"> |

| 历史会话与导入 | 平板只读 Web |
|---|---|
| <img src="https://raw.githubusercontent.com/Yu-Sea/Serial_Seedata/main/docs/screenshots/history-dark.png" width="440"> | <img src="https://raw.githubusercontent.com/Yu-Sea/Serial_Seedata/main/docs/screenshots/tablet-web.png" width="440"> |

### 文档

- [使用文档](https://github.com/Yu-Sea/Serial_Seedata/blob/main/docs/USAGE.md)：安装、连接、选区/删除、历史、导入导出、Web、快捷键、常见问题
- [HTTP API](https://github.com/Yu-Sea/Serial_Seedata/blob/main/docs/API.md)：只读接口、桌面写接口、数据格式
- [README](https://github.com/Yu-Sea/Serial_Seedata/blob/main/README.md)：功能总览、构建与打包

### 说明

- Windows 便携包未签名，SmartScreen 可能提示；这是未购买代码签名证书时的正常现象。
- 只读 Web 默认监听 `0.0.0.0`，请只在可信局域网使用，不要把端口直接暴露到公网。
- 串口固定 8N1；通道名固定 `S1…S16`；历史会话最多 30 条。
- 历史区间删除不能删空整条会话；要清空记录请直接删除会话。

如果这个工具对你的硬件调试有帮助，欢迎 Star、提 Issue，或者把它带到你的下一块开发板上。
