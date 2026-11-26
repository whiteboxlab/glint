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

  init(iconPath: string, callbacks: TrayCallbacks): void {
    this.normalIconPath = iconPath;
    this.callbacks = callbacks;

    const image = this.loadTrayIcon(iconPath);
    this.tray = new Tray(image);
    this.tray.setToolTip('Glint 录屏');
    this.tray.on('click', () => callbacks.showMain());
    this.refreshMenu();
  }

  updateState(state: RecordingState): void {
    if (this.state === state) return;
    this.state = state;
    if (this.tray) {
      const tip =
        state === 'recording'
          ? 'Glint — 正在录制'
          : state === 'paused'
            ? 'Glint — 已暂停录制'
            : state === 'saving'
              ? 'Glint — 正在导出 MP4'
              : 'Glint 录屏';
      this.tray.setToolTip(tip);
    }
    this.refreshMenu();
  }

  private refreshMenu(): void {
    if (!this.tray || !this.callbacks) return;
    const cb = this.callbacks;
    const isBusy = this.state === 'recording' || this.state === 'paused';

    const menu = Menu.buildFromTemplate([
      { label: '显示 Glint 主窗口', click: () => cb.showMain() },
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
      { label: '显示 / 隐藏悬浮条', click: () => cb.toggleFloatingBar() },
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
    // Clean fallback 16x16 PNG data URL if icon not generated yet
    const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 256 256"><rect x="16" y="16" width="224" height="224" rx="60" fill="#E11D48"/><path d="M186.5 134 A59 59 0 1 1 122 69.5" stroke="#FFFFFF" stroke-width="24" stroke-linecap="round" fill="none"/><circle cx="128" cy="128" r="22" fill="#FFFFFF"/><path d="M174 52 C175.8 70.5 185.5 80.2 204 82 C185.5 83.8 175.8 93.5 174 112 C172.2 93.5 162.5 83.8 144 82 C162.5 80.2 172.2 70.5 174 52 Z" fill="#FFFFFF"/></svg>`;
    return nativeImage.createFromDataURL(
      `data:image/svg+xml;base64,${Buffer.from(fallbackSvg).toString('base64')}`
    );
  }

  dispose(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
    this.normalIconPath = '';
  }

  getIconPath(): string {
    return this.normalIconPath;
  }
}
