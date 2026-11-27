import fs from 'fs';
import path from 'path';
import { Menu, Tray, nativeImage } from 'electron';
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

    const assetsDir = path.dirname(iconPath);
    const icoPath = path.join(assetsDir, 'icon.ico');
    const recIcoPath = path.join(assetsDir, 'tray-recording.ico');

    // Use native multi-size .ico on Windows so 100%/125%/150%/200% DPI renders razor-sharp
    this.normalImage = this.loadBestTrayImage(
      process.platform === 'win32' && fs.existsSync(icoPath) ? icoPath : iconPath
    );
    this.recordingImage =
      process.platform === 'win32' && fs.existsSync(recIcoPath)
        ? this.loadBestTrayImage(recIcoPath)
        : this.normalImage;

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
      if (isLive && this.recordingImage && !this.recordingImage.isEmpty()) {
        this.tray.setImage(this.recordingImage);
      } else if (this.normalImage && !this.normalImage.isEmpty()) {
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

  private loadBestTrayImage(filePath: string): Electron.NativeImage {
    if (filePath && fs.existsSync(filePath)) {
      const img = nativeImage.createFromPath(filePath);
      if (!img.isEmpty()) {
        // Keep full multi-size ICO intact on Windows (never downsample to blurry 16x16)
        if (filePath.toLowerCase().endsWith('.ico')) {
          return img;
        }
        return img.resize({ width: 32, height: 32, quality: 'best' });
      }
    }
    return nativeImage.createEmpty();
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
