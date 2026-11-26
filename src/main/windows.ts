import path from 'path';
import { app, BrowserWindow, screen } from 'electron';
import type { DisplayInfo, RegionRect, ThemeMode } from '../shared/types';

export interface WindowManagerOptions {
  preloadPath: string;
  rendererUrl?: string;
  rendererHtmlPath: string;
  iconPath: string;
  isSelftest?: boolean;
}

export class WindowManager {
  private readonly opts: WindowManagerOptions;
  public mainWindow: BrowserWindow | null = null;
  public floatingBar: BrowserWindow | null = null;
  public regionOverlay: BrowserWindow | null = null;
  public regionFrame: BrowserWindow | null = null;
  private lastBarPosition: { x: number; y: number } | null = null;
  private isQuitting = false;

  constructor(opts: WindowManagerOptions) {
    this.opts = opts;
  }

  setQuitting(value: boolean): void {
    this.isQuitting = value;
  }

  private buildRouteUrl(route: string, query?: Record<string, string>): string {
    const params = new URLSearchParams(query || {});
    const qs = params.toString();
    const hash = qs ? `#/${route}?${qs}` : `#/${route}`;
    if (this.opts.rendererUrl) {
      return `${this.opts.rendererUrl}${hash}`;
    }
    const fileUrl = `file://${path.resolve(this.opts.rendererHtmlPath).replace(/\\/g, '/')}`;
    return `${fileUrl}${hash}`;
  }

  createMainWindow(theme: ThemeMode): BrowserWindow {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.show();
      this.mainWindow.focus();
      return this.mainWindow;
    }

    const win = new BrowserWindow({
      title: 'Glint',
      width: 1080,
      height: 690,
      minWidth: 940,
      minHeight: 600,
      frame: false,
      show: false,
      backgroundColor: theme === 'dark' ? '#111214' : '#F5F5F7',
      icon: this.opts.iconPath,
      webPreferences: {
        preload: this.opts.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false
      }
    });

    win.once('ready-to-show', () => {
      if (!this.opts.isSelftest) {
        win.show();
      } else {
        win.showInactive();
      }
    });

    win.on('closed', () => {
      this.mainWindow = null;
      this.destroyAuxiliaryWindows();
    });

    const route = this.opts.isSelftest ? 'selftest' : 'main';
    void win.loadURL(this.buildRouteUrl(route));
    this.mainWindow = win;
    return win;
  }

  showMainWindow(): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    if (this.mainWindow.isMinimized()) this.mainWindow.restore();
    this.mainWindow.show();
    this.mainWindow.focus();
  }

  hideMainWindowToBar(): void {
    this.showFloatingBar();
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.hide();
    }
  }

  ensureFloatingBar(): BrowserWindow {
    if (this.floatingBar && !this.floatingBar.isDestroyed()) {
      return this.floatingBar;
    }

    const primary = screen.getPrimaryDisplay().workArea;
    const width = 384;
    const height = 56;
    const defaultX = Math.round(primary.x + (primary.width - width) / 2);
    const defaultY = Math.round(primary.y + primary.height - height - 22);

    const pos = this.lastBarPosition || { x: defaultX, y: defaultY };

    const win = new BrowserWindow({
      title: 'Glint Bar',
      width,
      height,
      x: pos.x,
      y: pos.y,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      hasShadow: false,
      focusable: true,
      webPreferences: {
        preload: this.opts.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false
      }
    });

    // Exclude floating bar from all desktop capture streams (Windows & macOS)
    win.setContentProtection(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

    win.on('moved', () => {
      if (!win.isDestroyed()) {
        const [x, y] = win.getPosition();
        this.lastBarPosition = { x, y };
      }
    });

    win.on('close', (e) => {
      if (!this.isQuitting && this.mainWindow && !this.mainWindow.isDestroyed()) {
        e.preventDefault();
        win.hide();
      }
    });

    win.on('closed', () => {
      this.floatingBar = null;
    });

    void win.loadURL(this.buildRouteUrl('floating-bar'));
    this.floatingBar = win;
    return win;
  }

  showFloatingBar(): void {
    const win = this.ensureFloatingBar();
    win.setContentProtection(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    if (win.webContents.isLoading()) {
      win.once('ready-to-show', () => win.showInactive());
    } else {
      win.showInactive();
    }
  }

  hideFloatingBar(): void {
    if (this.floatingBar && !this.floatingBar.isDestroyed()) {
      this.floatingBar.hide();
    }
  }

  toggleFloatingBar(): boolean {
    if (this.floatingBar && !this.floatingBar.isDestroyed() && this.floatingBar.isVisible()) {
      this.floatingBar.hide();
      return false;
    }
    this.showFloatingBar();
    return true;
  }

  openRegionSelector(display: DisplayInfo, initialRect?: RegionRect | null): void {
    this.closeRegionSelector();

    const win = new BrowserWindow({
      title: 'Glint Region',
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      fullscreenable: false,
      hasShadow: false,
      enableLargerThanScreen: true,
      webPreferences: {
        preload: this.opts.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });

    win.setContentProtection(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setBounds(display.bounds);

    const query: Record<string, string> = {
      displayId: display.id,
      bx: String(display.bounds.x),
      by: String(display.bounds.y),
      bw: String(display.bounds.width),
      bh: String(display.bounds.height),
      sf: String(display.scaleFactor)
    };
    if (initialRect && initialRect.displayId === display.id) {
      query.rx = String(initialRect.x);
      query.ry = String(initialRect.y);
      query.rw = String(initialRect.width);
      query.rh = String(initialRect.height);
    }

    win.once('ready-to-show', () => {
      win.setBounds(display.bounds);
      win.show();
      win.focus();
    });

    win.on('closed', () => {
      this.regionOverlay = null;
    });

    void win.loadURL(this.buildRouteUrl('region-selector', query));
    this.regionOverlay = win;
  }

  closeRegionSelector(): void {
    if (this.regionOverlay && !this.regionOverlay.isDestroyed()) {
      this.regionOverlay.destroy();
    }
    this.regionOverlay = null;
  }

  showRegionFrame(rect: RegionRect, recording: boolean): void {
    this.hideRegionFrame();
    const pad = 4;
    const x = Math.round(rect.displayBoundsX + rect.x - pad);
    const y = Math.round(rect.displayBoundsY + rect.y - pad);
    const width = Math.round(rect.width + pad * 2);
    const height = Math.round(rect.height + pad * 2);

    const win = new BrowserWindow({
      title: 'Glint Frame',
      x,
      y,
      width,
      height,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: true,
      hasShadow: false,
      webPreferences: {
        preload: this.opts.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });

    win.setContentProtection(true);
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'screen-saver');

    void win.loadURL(
      this.buildRouteUrl('region-frame', {
        recording: recording ? '1' : '0',
        w: String(rect.width),
        h: String(rect.height)
      })
    );

    win.once('ready-to-show', () => {
      win.setBounds({ x, y, width, height });
      win.showInactive();
    });

    win.on('closed', () => {
      this.regionFrame = null;
    });
    this.regionFrame = win;
  }

  hideRegionFrame(): void {
    if (this.regionFrame && !this.regionFrame.isDestroyed()) {
      this.regionFrame.destroy();
    }
    this.regionFrame = null;
  }

  getAllWindows(): Array<BrowserWindow | null> {
    return [this.mainWindow, this.floatingBar, this.regionOverlay, this.regionFrame];
  }

  destroyAuxiliaryWindows(): void {
    this.closeRegionSelector();
    this.hideRegionFrame();
    if (this.floatingBar && !this.floatingBar.isDestroyed()) {
      this.floatingBar.destroy();
    }
    this.floatingBar = null;
  }
}

export function getDefaultIconPath(): string {
  const candidates = [
    path.join(app.getAppPath(), 'assets', 'icon-256.png'),
    path.join(process.resourcesPath, 'assets', 'icon-256.png')
  ];
  return candidates[0];
}
