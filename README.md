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

- **开箱即用，零外部环境配置**：内置 FFmpeg 封装组件，无需用户手动安装转码工具。H.264 源流自动走零重编码极速封装（`-c:v copy`），点完停止就能很快拿到标准 MP4；需要重编码时自动探测显卡加速（NVENC / QSV / AMF），异常自动回退软件编码。
- **整屏、窗口、框选区域三模式**：全屏拖拽框选任意区域，带八方向微调手柄与 `16:9 / 9:16 / 1:1` 比例预设，按真实比例自动适配高分屏 DPI 缩放。区域录制支持在屏幕外圈显示鼠标穿透边界框，不会录进成片。
- **录前一键「试音检查」**：点击试音后自动播放柔和双音校验系统回环是否真收到声压，开了麦克风还会顺带进入说话检测，开口即变绿「已收音」，避免录完半小时才发现没声音。
- **耳机热适配与双轨独立混音**：系统声音（OS Loopback 直采）与麦克风各自独立开关和 18 段对数 dBFS 实时音量表，支持多麦克风切换与语音降噪，录制中途可无缝静音不断流。插拔耳机或切换输出设备时自动静默重连，并实时识别系统静音、音量为 0% 以及蓝牙通话输出分流状态。
- **隐身悬浮条与防误弹托盘交互**：悬浮条启用系统级捕获保护（`setContentProtection`），绝不会出现在录制的画面里。支持自由拖动与一键缩小进系统托盘——录制或暂停期间单击托盘图标只会显示/隐藏隐身悬浮条，不会误弹完整主窗口入镜。
- **休眠 / 锁屏唤醒防黑屏自愈**：电脑休眠、睡眠唤醒、锁屏解锁或显示器切换后，自动重建桌面采集流并唤醒音频上下文，不用重启软件。
- **录完直进录像库与右键管理**：保存成功后自动跳到录像库并选中刚刚录好的 MP4 直接回放；素材列表支持右键菜单（外部播放器打开、在文件夹中定位、复制文件路径、重命名、移入回收站），删除当前播放文件前自动释放句柄防占用报错。
- **浅色瓷白 / 纯净暗色双主题**：无广告、无水印、无账号登录，全部数据仅保存在本地。

<p align="center">
  <img src="docs/ui-dark.png" alt="Glint 深色工作台" width="92%" />
</p>

---

## 默认快捷键

可在应用「设置 → 全局快捷键」中自由修改或一键恢复默认（已避开飞书、微信常用截图录屏热键）：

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
