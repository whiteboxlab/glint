# Glint

<p align="center">
  <img src="assets/icon-256.png" width="84" alt="Glint Logo" />
</p>

<p align="center">
  <strong>Minimal, fluid desktop screen recorder with instant MP4 export.</strong><br />
  极简丝滑桌面录屏工具，开箱直出标准 MP4。
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · English
</p>

<p align="center">
  <img src="docs/ui-light.png" alt="Glint Light Studio" width="92%" />
</p>

---

## Features

- **Zero External Dependencies**: Ships with bundled FFmpeg. H.264 capture streams take a zero-reencode fast-remux path (`-c:v copy` with `+faststart`) for instant MP4 export, and automatically probe hardware encoders (NVENC / QSV / AMF) when transcoding is needed.
- **Screen, Window, and Custom Region Capture**: Drag to frame any screen area with 8 resize handles and 16:9 / 9:16 / 1:1 aspect presets, automatically DPI-aligned across scaled displays. An optional click-through perimeter frame marks the recording boundary without ever appearing in the video.
- **Dual-Channel Audio & True dBFS Meters**: Independent toggles and 18-segment logarithmic dBFS meters with peak hold for both OS loopback system audio and microphone input. Supports input device selection, voice noise suppression, and click-free mid-recording muting.
- **System Master Mute Warning**: Automatically detects if the Windows master output endpoint is muted while system audio capture is enabled, preventing silent recordings before you hit start.
- **Capture-Protected Floating Pill**: Excluded from desktop capture via `setContentProtection`. Drag anywhere on screen for live timer, reactive level bars, mute toggles, pause/resume, and finish actions.
- **Built-in Library & Playback**: Browse saved MP4 recordings with instant thumbnails, smooth streaming playback, quick file reveal, path copy, rename, and safe move-to-trash.
- **Light & Dark Themes**: Local-first, no watermarks, no subscriptions, no telemetry.

<p align="center">
  <img src="docs/ui-dark.png" alt="Glint Dark Studio" width="92%" />
</p>

---

## Default Global Hotkeys

All shortcuts can be customized in **Settings → Global Hotkeys**:

| Action | Default Shortcut |
| --- | --- |
| Start / Stop Recording | `Alt + Shift + G` |
| Pause / Resume Recording | `Alt + Shift + P` |
| Show / Hide Floating Bar | `Alt + Shift + H` |
| Select Recording Region | `Alt + Shift + X` |

---

## Installation & Development

### Installer (Windows)

Download `Glint-x.y.z-Setup.exe` from [Releases](https://github.com/whiteboxlab/glint/releases) and run the installer.

### Run from Source

Requires Node.js 22+ and pnpm 10+:

```bash
git clone https://github.com/whiteboxlab/glint.git
cd glint
pnpm install
pnpm run dev
```

### Scripts

```bash
pnpm run typecheck   # Strict TypeScript checks (main + preload + renderer)
pnpm test            # Run Vitest unit test suites
pnpm run build       # Build production bundles
pnpm run selftest    # Run real Electron end-to-end capture & audio self-test
pnpm run dist        # Build Windows NSIS installer
```

---

## License

Released under the [MIT License](./LICENSE).
