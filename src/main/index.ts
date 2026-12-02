import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { app, powerMonitor, protocol, screen } from 'electron';
import { ConfigStore } from './store';
import { ChunkRecorder } from './recorder';
import { DisplayManager } from './display';
import { RecordingLibrary } from './library';
import { HotkeyManager } from './hotkeys';
import { WindowManager, getDefaultIconPath } from './windows';
import { TrayManager } from './tray';
import { SystemAudioMuteWatcher } from './audio-status';
import { registerIpcHandlers } from './ipc';
import { IPC } from '../shared/channels';

const isSelftest = process.argv.includes('--selftest');

// Register streaming media protocol for smooth in-app MP4 playback & seeking
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'glint-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true
    }
  }
]);

if (process.platform === 'win32') {
  app.setAppUserModelId('com.whiteboxlab.glint');
}

// Enforce single instance during normal use (bypass during automated selftest)
const gotLock = isSelftest ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let windows: WindowManager | null = null;
let hotkeys: HotkeyManager | null = null;
let tray: TrayManager | null = null;
let audioMuteWatcher: SystemAudioMuteWatcher | null = null;
let recorder: ChunkRecorder | null = null;
let cleanupIpc: (() => void) | null = null;

function registerMediaProtocol(): void {
  protocol.handle('glint-media', (request) => {
    try {
      const url = new URL(request.url);
      const token = url.pathname.replace(/^\/+/, '');
      const filePath = Buffer.from(token, 'base64url').toString('utf8');
      if (!filePath || !fs.existsSync(filePath)) {
        return new Response('Not found', { status: 404 });
      }

      const stat = fs.statSync(filePath);
      const total = stat.size;
      const rangeHeader = request.headers.get('range');

      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
        const start = match && match[1] ? Number(match[1]) : 0;
        const end = match && match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
        if (start >= total || start > end) {
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': `bytes */${total}` }
          });
        }
        const nodeStream = fs.createReadStream(filePath, { start, end });
        const webStream = Readable.toWeb(nodeStream) as ReadableStream;
        return new Response(webStream, {
          status: 206,
          headers: {
            'Content-Type': 'video/mp4',
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes'
          }
        });
      }

      const nodeStream = fs.createReadStream(filePath);
      const webStream = Readable.toWeb(nodeStream) as ReadableStream;
      return new Response(webStream, {
        status: 200,
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Length': String(total),
          'Accept-Ranges': 'bytes'
        }
      });
    } catch {
      return new Response('Error reading media', { status: 500 });
    }
  });
}

app.on('second-instance', () => {
  windows?.showMainWindow();
});

app.whenReady().then(() => {
  registerMediaProtocol();

  const userDataDir = isSelftest
    ? path.join(os.tmpdir(), `glint-selftest-profile-${process.pid}`)
    : app.getPath('userData');
  const videosDir = isSelftest
    ? path.join(os.tmpdir(), `glint-selftest-out-${process.pid}`)
    : app.getPath('videos');
  const store = new ConfigStore({ userDataDir, videosDir });
  if (isSelftest) {
    store.update({ saveDir: videosDir });
  }
  const cfg = store.get();

  recorder = new ChunkRecorder(path.join(userDataDir, 'temp-recordings'));
  recorder.cleanupOrphans();

  const display = new DisplayManager();
  display.installDisplayMediaHandler();

  const library = new RecordingLibrary();
  hotkeys = new HotkeyManager();
  tray = new TrayManager();
  audioMuteWatcher = new SystemAudioMuteWatcher();

  const preloadJs = path.join(__dirname, '../preload/index.js');
  const preloadCjs = path.join(__dirname, '../preload/index.cjs');
  const preloadPath = fs.existsSync(preloadJs) ? preloadJs : preloadCjs;
  const rendererHtmlPath = path.join(__dirname, '../renderer/index.html');
  const rendererUrl = process.env['ELECTRON_RENDERER_URL'];
  const iconPath = getDefaultIconPath();

  windows = new WindowManager({
    preloadPath,
    rendererUrl,
    rendererHtmlPath,
    iconPath,
    isSelftest
  });

  const { applyHotkeys, cleanup } = registerIpcHandlers({
    store,
    recorder,
    display,
    library,
    hotkeys,
    windows,
    tray,
    audioMuteWatcher,
    onSelftestReport: (report) => {
      const reportPath = path.join(process.cwd(), 'selftest-result.json');
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
      const ok = Boolean(report.ok);
      console.log(`[Glint Selftest] ${ok ? 'PASS' : 'FAIL'} -> ${reportPath}`);
      setTimeout(() => {
        windows?.setQuitting(true);
        app.exit(ok ? 0 : 1);
      }, 250);
    }
  });
  cleanupIpc = cleanup;

  const mainWin = windows.createMainWindow(cfg.theme);

  if (!isSelftest) {
    // Background pre-warm region selector & floating bar shortly after main window appears
    mainWin.once('ready-to-show', () => {
      setTimeout(() => {
        windows?.prewarmRegionSelector();
        windows?.ensureFloatingBar();
      }, 450);
    });

    // Auto-recover desktop capture after OS hibernate/sleep resume, screen unlock, or display reset
    let recoverTimer: NodeJS.Timeout | null = null;
    const scheduleCaptureRecovery = (reason: string) => {
      if (recoverTimer) clearTimeout(recoverTimer);
      recoverTimer = setTimeout(() => {
        recoverTimer = null;
        if (windows?.mainWindow && !windows.mainWindow.isDestroyed()) {
          windows.mainWindow.webContents.send(IPC.SYSTEM_CAPTURE_RECOVER, reason);
        }
      }, 650);
    };

    powerMonitor.on('resume', () => scheduleCaptureRecovery('resume'));
    powerMonitor.on('unlock-screen', () => scheduleCaptureRecovery('unlock-screen'));
    screen.on('display-added', () => scheduleCaptureRecovery('display-added'));
    screen.on('display-removed', () => scheduleCaptureRecovery('display-removed'));
    screen.on('display-metrics-changed', () => scheduleCaptureRecovery('display-metrics-changed'));

    applyHotkeys();
    tray.init(iconPath, {
      showMain: () => windows?.showMainWindow(),
      toggleRecord: () => mainWin.webContents.send(IPC.REMOTE_ACTION_EVENT, 'toggle-record'),
      pauseResume: () => mainWin.webContents.send(IPC.REMOTE_ACTION_EVENT, 'pause-resume'),
      toggleFloatingBar: () => {
        windows?.toggleFloatingBar(!store.get().seenFloatingBarHint);
      },
      quit: () => {
        windows?.setQuitting(true);
        app.quit();
      }
    });
  }
});

app.on('before-quit', () => {
  windows?.setQuitting(true);
  hotkeys?.unregisterAll();
  audioMuteWatcher?.dispose();
  tray?.dispose();
  cleanupIpc?.();
  void recorder?.discardAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
