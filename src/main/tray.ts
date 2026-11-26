import { Menu, Tray, nativeImage } from 'electron';
import fs from 'fs';
import type { RecordingState } from '../shared/types';

export interface TrayCallbacks {
  showMain: () => void;
  toggleRecord: () => void;
  pauseResume: () => void;
  toggleFloatingBar: () => void;
  quit: () => void;
}

export class TrayManager {
  private tray: Tray | null = null;
  private state: RecordingState = 'idle';
  private callbacks: TrayCallbacks | null = null;
  private normalIconPath = '';
  private normalImage: Electron.NativeImage | null = null;
  private recordingImage: Electron.NativeImage | null = null;

  init(iconPath: string, callbacks: TrayCallbacks): void {
    this.normalIconPath = iconPath;
    this.callbacks = callbacks;

    this.normalImage = this.loadTrayIcon(iconPath);
    this.recordingImage = this.buildRecordingTrayIcon();

    this.tray = new Tray(this.normalImage);
    this.tray.setToolTip('Glint 录屏（单击打开主窗口）');

    // Context-aware left click:
    // While recording or paused, clicking the tray toggles the capture-protected floating bar ONLY
    // (never pops up the full main window into the recorded screen!).
    this.tray.on('click', () => {
      if (this.state === 'recording' || this.state === 'paused') {
        callbacks.toggleFloatingBar();
      } else {
        callbacks.showMain();
      }
    });

    this.refreshMenu();
  }

  updateState(state: RecordingState): void {
    if (this.state === state) return;
    this.state = state;
    if (this.tray) {
      const isLive = state === 'recording' || state === 'paused';
      if (isLive && this.recordingImage) {
        this.tray.setImage(this.recordingImage);
      } else if (this.normalImage) {
        this.tray.setImage(this.normalImage);
      }

      const tip =
        state === 'recording'
          ? 'Glint 录制中（单击显示 / 隐藏隐身悬浮条）'
          : state === 'paused'
            ? 'Glint 已暂停（单击显示 / 隐藏隐身悬浮条）'
            : state === 'saving'
              ? 'Glint 正在封装 MP4'
              : 'Glint 录屏（单击打开主窗口）';
      this.tray.setToolTip(tip);
    }
    this.refreshMenu();
  }

  showSilentNotice(title: string, content: string): void {
    if (!this.tray || process.platform !== 'win32') return;
    try {
      this.tray.displayBalloon({
        title,
        content,
        iconType: 'none',
        noSound: true,
        respectQuietTime: true
      });
    } catch {
      // ignore on platforms without balloon support
    }
  }

  private refreshMenu(): void {
    if (!this.tray || !this.callbacks) return;
    const cb = this.callbacks;
    const isBusy = this.state === 'recording' || this.state === 'paused';

    const menu = Menu.buildFromTemplate([
      {
        label: '显示 / 隐藏隐身悬浮条',
        click: () => cb.toggleFloatingBar()
      },
      {
        label: isBusy ? '展开完整主窗口' : '显示主窗口',
        click: () => cb.showMain()
      },
      { type: 'separator' },
      {
        label: isBusy ? '停止并保存录制' : '开始录制',
        click: () => cb.toggleRecord()
      },
      {
        label: this.state === 'paused' ? '继续录制' : '暂停录制',
        enabled: isBusy,
        click: () => cb.pauseResume()
      },
      { type: 'separator' },
      { label: '退出 Glint', click: () => cb.quit() }
    ]);
    this.tray.setContextMenu(menu);
  }

  private loadTrayIcon(iconPath: string): Electron.NativeImage {
    if (iconPath && fs.existsSync(iconPath)) {
      const img = nativeImage.createFromPath(iconPath);
      if (!img.isEmpty()) {
        return img.resize({ width: 16, height: 16 });
      }
    }
    const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 256 256"><rect x="16" y="16" width="224" height="224" rx="60" fill="#E11D48"/><path d="M186.5 134 A59 59 0 1 1 122 69.5" stroke="#FFFFFF" stroke-width="24" stroke-linecap="round" fill="none"/><circle cx="128" cy="128" r="22" fill="#FFFFFF"/><path d="M174 52 C175.8 70.5 185.5 80.2 204 82 C185.5 83.8 175.8 93.5 174 112 C172.2 93.5 162.5 83.8 144 82 C162.5 80.2 172.2 70.5 174 52 Z" fill="#FFFFFF"/></svg>`;
    return nativeImage.createFromDataURL(
      `data:image/svg+xml;base64,${Buffer.from(fallbackSvg).toString('base64')}`
    );
  }

  private buildRecordingTrayIcon(): Electron.NativeImage {
    const recSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="#E11D48"/><circle cx="16" cy="16" r="6" fill="#FFFFFF"/></svg>`;
    return nativeImage
      .createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(recSvg).toString('base64')}`)
      .resize({ width: 16, height: 16 });
  }

  dispose(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
    this.normalIconPath = '';
    this.normalImage = null;
    this.recordingImage = null;
  }

  getIconPath(): string {
    return this.normalIconPath;
  }
}
