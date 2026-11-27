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

- **Zero External Dependencies**: Ships with bundled FFmpeg. H.264 streams take a zero-reencode fast-remux path (`-c:v copy` with `+faststart`) for instant MP4 export, and automatically probe GPU encoders (NVENC / QSV / AMF) with software fallback when transcoding is required.
- **Screen, Window, and Custom Region Capture**: Drag to frame any region with 8 resize handles and `16:9 / 9:16 / 1:1` aspect presets, DPI-aligned across scaled displays. An optional click-through perimeter frame highlights the capture area without appearing in the final video.
- **One-Click Pre-flight Audio Check**: Plays a gentle chime to verify live OS loopback signal and listens briefly for voice input on the microphone, giving immediate visual confirmation before you start recording.
- **Headphone Auto-Adapt & Dual-Channel Mixer**: Independent toggles and 18-segment logarithmic dBFS meters for OS loopback system audio and microphone input, with device picker, noise suppression, and click-free mid-recording muting. Automatically reconnects when headphones are plugged or switched, and flags OS mute, 0% volume, or Bluetooth Hands-Free output splits.
- **Capture-Protected Floating Bar & Smart Tray**: Excluded from desktop capture via `setContentProtection`. Drag anywhere or minimize silently into the system tray—clicking the tray icon while recording toggles only the floating bar and never pops up the full window into the capture.
- **Auto-Recovery After Sleep or Lock Screen**: Automatically rebuilds desktop capture and resumes the audio context after Windows hibernate, sleep resume, screen unlock, or monitor layout changes.
- **Instant Library Review & Context Menu**: Automatically opens the Library view with the newly saved MP4 ready to play. Right-click any recording to open in an external player, reveal in folder, copy path, rename, or move to Recycle Bin cleanly without Windows file-lock errors.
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
