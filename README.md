# Glint

<p align="center">
  <img src="assets/icon-256.png" width="84" alt="Glint Logo" />
</p>

<p align="center">
  <strong>极简丝滑桌面录屏工具，开箱直出标准 MP4。</strong><br />
  Minimal, fluid desktop screen recorder with instant MP4 export.
</p>

<p align="center">
  简体中文 · <a href="./README.en.md">English</a>
</p>

<p align="center">
  <img src="docs/ui-light.png" alt="Glint 浅色工作台" width="92%" />
</p>

---

## 核心特性

- **开箱即用，零外部环境配置**：内置 FFmpeg 封装组件，无需用户手动安装转码工具；H.264 源流自动走零重编码极速封装（`-c:v copy`），停止录制即可快速落盘标准 MP4，并在需要重编码时自动探测显卡加速（NVENC / QSV / AMF）。
- **整屏、窗口、框选区域三模式**：支持全屏拖拽框选任意区域、八方向微调与 16:9 / 9:16 / 1:1 比例预设，自动适配 Windows 高分屏 DPI 缩放；录制区域时可在屏幕外圈显示鼠标穿透边界框，绝不录进成片。
- **双轨声音与实时 dBFS 电平表**：系统声音（OS Loopback 直采）与麦克风独立开关、独立 18 段对数 dBFS 实时音量表与峰值指示；支持多麦克风设备热切换与语音降噪，录制中途可无缝静音不断流。
- **系统静音主动预警**：开启系统声音时自动检测 Windows 主扬声器是否静音，避免录完才发现电脑一直处于静音状态。
- **隐身迷你悬浮条**：启用系统级捕获保护（`setContentProtection`），悬浮条永远不会出现在录制的视频画面里；可自由拖动，实时显示计时器、音量波动与暂停/继续/静音/完成控制。
- **内置录像库与本地回放**：支持录像列表缩略图预览、内置流式回放、一键定位文件、复制路径、重命名与安全移入回收站。
- **浅色瓷白 / 纯净暗色双主题**：无广告、无水印、无账号登录，全部数据只留在本地磁盘。

<p align="center">
  <img src="docs/ui-dark.png" alt="Glint 深色工作台" width="92%" />
</p>

---

## 默认快捷键

可在应用「设置 → 全局快捷键」中自由修改或一键恢复默认：

| 操作 | 默认快捷键 |
| --- | --- |
| 开始 / 停止录制 | `Alt + Shift + G` |
| 暂停 / 继续录制 | `Alt + Shift + P` |
| 显示 / 隐藏悬浮条 | `Alt + Shift + H` |
| 框选录制区域 | `Alt + Shift + X` |

---

## 安装与源码运行

### 直接安装（Windows）

前往 [Releases](https://github.com/whiteboxlab/glint/releases) 下载 `Glint-x.y.z-Setup.exe`，双击安装即可使用。

### 从源码运行

需要 Node.js 22+ 与 pnpm 10+：

```bash
git clone https://github.com/whiteboxlab/glint.git
cd glint
pnpm install
pnpm run dev
```

### 常用命令

```bash
pnpm run typecheck   # 主进程 / 渲染进程双端 TypeScript 类型检查
pnpm test            # 运行 Vitest 单元测试
pnpm run build       # 构建生产包
pnpm run selftest    # 启动真实 Electron 端到端录屏与音频自检
pnpm run dist        # 生成 Windows NSIS 安装包
```

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
