import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, screen } from 'electron';
import { IPC } from '../shared/channels';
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
  private regionOverlayReady = false;
  private pendingRegionInit: Record<string, unknown> | null = null;
  private lastBarPosition: { x: number; y: number } | null = null;
  private barHasHintSpace = false;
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
      width: 1060,
      height: 670,
      minWidth: 940,
      minHeight: 620,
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

    win.on('maximize', () => {
      if (!win.isDestroyed()) {
        win.webContents.send(IPC.WINDOW_MAXIMIZED_EVENT, true);
      }
    });

    win.on('unmaximize', () => {
      if (!win.isDestroyed()) {
        win.webContents.send(IPC.WINDOW_MAXIMIZED_EVENT, false);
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

  hideMainWindowToBar(withHint = false): void {
    this.showFloatingBar(withHint);
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.hide();
    }
  }

  ensureFloatingBar(): BrowserWindow {
    if (this.floatingBar && !this.floatingBar.isDestroyed()) {
      return this.floatingBar;
    }

    const primary = screen.getPrimaryDisplay().workArea;
    const width = 424;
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
        // Store position normalized to the compact 56px pill origin
        this.lastBarPosition = { x, y: this.barHasHintSpace ? y + 36 : y };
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
      this.barHasHintSpace = false;
    });

    void win.loadURL(this.buildRouteUrl('floating-bar'));
    this.floatingBar = win;
    return win;
  }

  setFloatingBarHintExpanded(expanded: boolean): void {
    const win = this.floatingBar;
    if (!win || win.isDestroyed() || this.barHasHintSpace === expanded) return;
    const [x, y] = win.getPosition();
    const width = 424;
    const nextHeight = expanded ? 92 : 56;
    const nextY = expanded ? Math.max(0, y - 36) : y + 36;
    this.barHasHintSpace = expanded;
    win.setBounds({ x, y: nextY, width, height: nextHeight });
  }

  showFloatingBar(withHint = false): void {
    const win = this.ensureFloatingBar();
    win.setContentProtection(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    this.setFloatingBarHintExpanded(withHint);

    const deliverShow = () => {
      if (win.isDestroyed()) return;
      win.webContents.send(IPC.FLOATING_BAR_HINT_STATE, withHint);
      win.showInactive();
    };

    if (win.webContents.isLoading()) {
      win.once('ready-to-show', deliverShow);
    } else {
      deliverShow();
    }
  }

  hideFloatingBar(): void {
    if (this.floatingBar && !this.floatingBar.isDestroyed()) {
      this.floatingBar.hide();
    }
  }

  toggleFloatingBar(withHint = false): boolean {
    if (this.floatingBar && !this.floatingBar.isDestroyed() && this.floatingBar.isVisible()) {
      this.floatingBar.hide();
      return false;
    }
    this.showFloatingBar(withHint);
    return true;
  }

  /**
   * Pre-warms the hidden fullscreen region selector window in the background
   * so clicking "区域" opens instantaneously (<15ms) with zero cold-start jank.
   */
  prewarmRegionSelector(): void {
    if (this.opts.isSelftest) return;
    if (this.regionOverlay && !this.regionOverlay.isDestroyed()) return;

    const primary = screen.getPrimaryDisplay();
    const win = new BrowserWindow({
      title: 'Glint Region',
      x: primary.bounds.x,
      y: primary.bounds.y,
      width: primary.bounds.width,
      height: primary.bounds.height,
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
      show: false,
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

    this.regionOverlayReady = false;
    win.webContents.once('did-finish-load', () => {
      this.regionOverlayReady = true;
      if (this.pendingRegionInit && !win.isDestroyed()) {
        const payload = this.pendingRegionInit;
        this.pendingRegionInit = null;
        win.webContents.send(IPC.REGION_INIT_EVENT, payload);
        win.show();
        win.focus();
      }
    });

    win.on('close', (e) => {
      if (!this.isQuitting && this.mainWindow && !this.mainWindow.isDestroyed()) {
        e.preventDefault();
        win.hide();
      }
    });

    win.on('closed', () => {
      this.regionOverlay = null;
      this.regionOverlayReady = false;
      this.pendingRegionInit = null;
    });

    void win.loadURL(this.buildRouteUrl('region-selector'));
    this.regionOverlay = win;
  }

  openRegionSelector(display: DisplayInfo, initialRect?: RegionRect | null): void {
    this.prewarmRegionSelector();
    const win = this.regionOverlay;
    if (!win || win.isDestroyed()) return;

    const initPayload = {
      displayId: display.id,
      bx: display.bounds.x,
      by: display.bounds.y,
      bw: display.bounds.width,
      bh: display.bounds.height,
      sf: display.scaleFactor,
      initial:
        initialRect && initialRect.displayId === display.id
          ? {
              x: initialRect.x,
              y: initialRect.y,
              w: initialRect.width,
              h: initialRect.height
            }
          : null
    };

    win.setContentProtection(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setBounds(display.bounds);

    if (this.regionOverlayReady) {
      win.webContents.send(IPC.REGION_INIT_EVENT, initPayload);
      win.show();
      win.focus();
    } else {
      this.pendingRegionInit = initPayload;
    }
  }

  closeRegionSelector(): void {
    this.pendingRegionInit = null;
    if (this.regionOverlay && !this.regionOverlay.isDestroyed()) {
      this.regionOverlay.hide();
    }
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
    this.pendingRegionInit = null;
    if (this.regionOverlay && !this.regionOverlay.isDestroyed()) {
      this.regionOverlay.destroy();
    }
    this.regionOverlay = null;
    this.regionOverlayReady = false;
    this.hideRegionFrame();
    if (this.floatingBar && !this.floatingBar.isDestroyed()) {
      this.floatingBar.destroy();
    }
    this.floatingBar = null;
  }
}

export function getDefaultIconPath(): string {
  const filename = process.platform === 'win32' ? 'icon.ico' : 'icon-256.png';
  const appPath = app.getAppPath();
  const unpackedAppPath = appPath.replace(/app\.asar$/, 'app.asar.unpacked');
  const candidates = [
    path.join(unpackedAppPath, 'assets', filename),
    path.join(appPath, 'assets', filename),
    path.join(process.resourcesPath, 'assets', filename),
    path.join(appPath, 'assets', 'icon-256.png')
  ];
  return candidates.find((p) => fs.existsSync(p)) || candidates[0];
}
