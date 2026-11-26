import fs from 'fs';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';
import { app, dialog, ipcMain, powerSaveBlocker } from 'electron';
import { IPC } from '../shared/channels';
import { DEFAULT_HOTKEYS } from '../shared/constants';
import { generateDefaultFilename, sanitizeFilename } from '../shared/utils';
import type {
  AppConfig,
  HotkeyRegisterResult,
  RegionRect,
  SaveRecordingPayload,
  SaveRecordingResult,
  SessionSyncState,
  SystemCapabilities,
  WindowAction
} from '../shared/types';
import { ConfigStore } from './store';
import { ChunkRecorder } from './recorder';
import { detectHardwareEncoders, exportToMp4, resolveFfmpeg } from './encoder';
import { DisplayManager } from './display';
import { RecordingLibrary } from './library';
import { HotkeyManager } from './hotkeys';
import { WindowManager } from './windows';
import { TrayManager } from './tray';
import { SystemAudioMuteWatcher } from './audio-status';

export interface IpcContext {
  store: ConfigStore;
  recorder: ChunkRecorder;
  display: DisplayManager;
  library: RecordingLibrary;
  hotkeys: HotkeyManager;
  windows: WindowManager;
  tray: TrayManager;
  audioMuteWatcher: SystemAudioMuteWatcher;
  onSelftestReport?: (report: Record<string, unknown>) => void;
}

export function registerIpcHandlers(ctx: IpcContext): {
  applyHotkeys: () => void;
  cleanup: () => void;
} {
  let powerBlockerId: number | null = null;
  let lastSyncState: SessionSyncState = {
    state: 'idle',
    elapsedMs: 0,
    countdownLeft: 0,
    systemAudio: ctx.store.get().systemAudio,
    micAudio: ctx.store.get().micAudio,
    systemMasterMuted: false,
    systemLevel: 0,
    micLevel: 0,
    saveProgress: 0,
    savePhase: ''
  };
  let selftestToneProc: ChildProcess | null = null;
  let lastHotkeyResult: HotkeyRegisterResult = { ok: true, failed: [] };

  const setPowerBlocker = (active: boolean) => {
    if (active && powerBlockerId === null) {
      powerBlockerId = powerSaveBlocker.start('prevent-display-sleep');
    } else if (!active && powerBlockerId !== null) {
      if (powerSaveBlocker.isStarted(powerBlockerId)) {
        powerSaveBlocker.stop(powerBlockerId);
      }
      powerBlockerId = null;
    }
  };

  const dispatchActionToMain = (action: WindowAction) => {
    const win = ctx.windows.mainWindow;
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC.REMOTE_ACTION_EVENT, action);
    }
  };

  const applyHotkeys = () => {
    let cfg = ctx.store.get();
    const handlers = {
      toggleRecord: () => dispatchActionToMain('toggle-record'),
      pauseResume: () => dispatchActionToMain('pause-resume'),
      toggleFloatingBar: () => {
        ctx.windows.toggleFloatingBar(!ctx.store.get().seenFloatingBarHint);
      },
      selectRegion: () => dispatchActionToMain('select-region')
    };

    let res = ctx.hotkeys.apply(cfg.hotkeys, handlers);

    // Auto-migrate legacy defaults (Alt+Shift+R / Alt+Shift+A) if occupied by apps like Feishu/Lark
    if (!res.ok) {
      const nextHotkeys = { ...cfg.hotkeys };
      let migrated = false;
      for (const item of res.failed) {
        if (item.action === 'toggleRecord' && item.accelerator.toLowerCase() === 'alt+shift+r') {
          nextHotkeys.toggleRecord = DEFAULT_HOTKEYS.toggleRecord;
          migrated = true;
        }
        if (item.action === 'selectRegion' && item.accelerator.toLowerCase() === 'alt+shift+a') {
          nextHotkeys.selectRegion = DEFAULT_HOTKEYS.selectRegion;
          migrated = true;
        }
      }
      if (migrated) {
        cfg = ctx.store.update({ hotkeys: nextHotkeys });
        res = ctx.hotkeys.apply(cfg.hotkeys, handlers);
      }
    }

    lastHotkeyResult = res;
    if (ctx.windows.mainWindow && !ctx.windows.mainWindow.isDestroyed()) {
      ctx.windows.mainWindow.webContents.send(IPC.HOTKEY_STATUS_EVENT, res);
    }
  };

  ipcMain.handle(IPC.HOTKEY_STATUS_GET, () => lastHotkeyResult);

  // App capabilities
  ipcMain.handle(IPC.APP_CAPABILITIES, (): SystemCapabilities => {
    const resolved = resolveFfmpeg();
    return {
      ffmpegPath: resolved.path,
      ffmpegSource: resolved.source,
      hwEncoders: detectHardwareEncoders(resolved.path),
      platform: process.platform,
      appVersion: app.getVersion()
    };
  });

  // Window controls
  ipcMain.handle(IPC.WINDOW_MINIMIZE, () => {
    ctx.windows.mainWindow?.minimize();
  });

  ipcMain.handle(IPC.WINDOW_MAXIMIZE_TOGGLE, () => {
    const win = ctx.windows.mainWindow;
    if (!win || win.isDestroyed()) return false;
    if (win.isMaximized()) {
      win.unmaximize();
      return false;
    }
    win.maximize();
    return true;
  });

  ipcMain.handle(IPC.WINDOW_IS_MAXIMIZED, () => {
    return ctx.windows.mainWindow?.isMaximized() ?? false;
  });

  ipcMain.handle(IPC.WINDOW_CLOSE, () => {
    ctx.windows.mainWindow?.close();
  });

  ipcMain.handle(IPC.WINDOW_SHOW_MAIN, () => {
    ctx.windows.showMainWindow();
  });

  ipcMain.handle(IPC.WINDOW_HIDE_TO_BAR, () => {
    const showHint = !ctx.store.get().seenFloatingBarHint;
    ctx.windows.hideMainWindowToBar(showHint);
    const bar = ctx.windows.floatingBar;
    if (bar && !bar.isDestroyed()) {
      setTimeout(() => {
        if (!bar.isDestroyed()) {
          bar.webContents.send(IPC.SYNC_STATE_EVENT, lastSyncState);
        }
      }, 100);
    }
  });

  ipcMain.handle(IPC.FLOATING_BAR_SHOW, () => {
    const showHint = !ctx.store.get().seenFloatingBarHint;
    ctx.windows.showFloatingBar(showHint);
    const bar = ctx.windows.floatingBar;
    if (bar && !bar.isDestroyed()) {
      setTimeout(() => {
        if (!bar.isDestroyed()) {
          bar.webContents.send(IPC.SYNC_STATE_EVENT, lastSyncState);
        }
      }, 120);
    }
  });

  ipcMain.handle(IPC.FLOATING_BAR_HIDE, () => {
    ctx.windows.hideFloatingBar();
  });

  ipcMain.handle(IPC.FLOATING_BAR_MINIMIZE_TO_TRAY, () => {
    ctx.windows.hideFloatingBar();
    const cfg = ctx.store.get();
    if (!cfg.seenTrayMinimizeHint) {
      ctx.store.update({ seenTrayMinimizeHint: true });
      const hk = cfg.hotkeys.toggleFloatingBar.replace(/\+/g, ' + ');
      ctx.tray.showSilentNotice(
        '隐身悬浮条已缩小到系统托盘',
        `单击右下角 Glint 托盘图标，或按 ${hk} 可随时呼回（录制中不会弹出完整窗口）。`
      );
    }
    return true;
  });

  ipcMain.handle(IPC.FLOATING_BAR_HINT_DISMISS, () => {
    ctx.store.update({ seenFloatingBarHint: true });
    ctx.windows.setFloatingBarHintExpanded(false);
    return true;
  });

  ipcMain.handle(IPC.FLOATING_BAR_TOGGLE, () => {
    const visible = ctx.windows.toggleFloatingBar(!ctx.store.get().seenFloatingBarHint);
    if (visible && ctx.windows.floatingBar && !ctx.windows.floatingBar.isDestroyed()) {
      ctx.windows.floatingBar.webContents.send(IPC.SYNC_STATE_EVENT, lastSyncState);
    }
    return visible;
  });

  ipcMain.on(IPC.FLOATING_BAR_MOVE, (_e, delta: { dx: number; dy: number }) => {
    const bar = ctx.windows.floatingBar;
    if (!bar || bar.isDestroyed()) return;
    const [x, y] = bar.getPosition();
    bar.setPosition(Math.round(x + delta.dx), Math.round(y + delta.dy));
  });

  // Config
  ipcMain.handle(IPC.CONFIG_GET, () => ctx.store.get());

  ipcMain.handle(IPC.CONFIG_UPDATE, (_e, patch: Partial<AppConfig>) => {
    const prev = ctx.store.get();
    const next = ctx.store.update(patch);
    if (patch.theme && patch.theme !== prev.theme && ctx.windows.mainWindow && !ctx.windows.mainWindow.isDestroyed()) {
      ctx.windows.mainWindow.setBackgroundColor(patch.theme === 'dark' ? '#111214' : '#F5F5F7');
    }
    if (patch.hotkeys) {
      applyHotkeys();
    }
    return next;
  });

  ipcMain.handle(IPC.CONFIG_RESET_HOTKEYS, () => {
    const next = ctx.store.resetHotkeys();
    applyHotkeys();
    return next;
  });

  ipcMain.handle(IPC.CONFIG_PICK_DIR, async () => {
    const win = ctx.windows.mainWindow;
    const opts: Electron.OpenDialogOptions = {
      title: '选择录像保存目录',
      defaultPath: ctx.store.get().saveDir,
      properties: ['openDirectory', 'createDirectory']
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    const chosen = res.filePaths[0];
    ctx.store.update({ saveDir: chosen });
    return chosen;
  });

  // Sources, Displays & Region
  ipcMain.handle(IPC.SOURCES_LIST, (_e, filter?: 'all' | 'screen' | 'window') => {
    return ctx.display.listCaptureSources(ctx.windows.getAllWindows(), filter || 'all');
  });

  ipcMain.handle(IPC.DISPLAYS_LIST, () => {
    return ctx.display.listDisplays();
  });

  ipcMain.handle(
    IPC.DISPLAY_PREPARE_SELECT,
    (_e, payload: { sourceId: string; withSystemAudio: boolean }) => {
      ctx.display.prepareSelection(payload.sourceId, payload.withSystemAudio);
      return true;
    }
  );

  ipcMain.handle(
    IPC.REGION_START_SELECT,
    (_e, payload?: { displayId?: string; initialRect?: RegionRect | null }) => {
      const displays = ctx.display.listDisplaysFast();
      const target =
        displays.find((d) => d.id === payload?.displayId) ||
        displays.find((d) => d.isPrimary) ||
        displays[0];
      if (!target) return false;
      ctx.windows.openRegionSelector(target, payload?.initialRect);
      return true;
    }
  );

  ipcMain.handle(IPC.REGION_CONFIRM, (_e, rect: RegionRect) => {
    ctx.windows.closeRegionSelector();
    if (ctx.windows.mainWindow && !ctx.windows.mainWindow.isDestroyed()) {
      ctx.windows.mainWindow.webContents.send(IPC.REGION_SELECTED_EVENT, rect);
      ctx.windows.showMainWindow();
    }
    return true;
  });

  ipcMain.handle(IPC.REGION_CANCEL, () => {
    ctx.windows.closeRegionSelector();
    if (ctx.windows.mainWindow && !ctx.windows.mainWindow.isDestroyed()) {
      ctx.windows.mainWindow.webContents.send(IPC.REGION_SELECTED_EVENT, null);
      ctx.windows.showMainWindow();
    }
    return true;
  });

  ipcMain.handle(IPC.REGION_FRAME_SHOW, (_e, payload: { rect: RegionRect; recording: boolean }) => {
    ctx.windows.showRegionFrame(payload.rect, payload.recording);
    return true;
  });

  ipcMain.handle(IPC.REGION_FRAME_HIDE, () => {
    ctx.windows.hideRegionFrame();
    return true;
  });

  // System master audio mute & endpoint status check
  ipcMain.handle(IPC.AUDIO_SYSTEM_MUTE_STATUS, async () => {
    return ctx.audioMuteWatcher.getStatus();
  });

  // Recording session lifecycle
  ipcMain.handle(IPC.REC_BEGIN, (_e, ext?: string) => {
    setPowerBlocker(true);
    return ctx.recorder.begin(ext || 'webm');
  });

  ipcMain.handle(IPC.REC_CHUNK, async (_e, payload: { sessionId: string; chunk: Uint8Array }) => {
    return ctx.recorder.append(payload.sessionId, payload.chunk);
  });

  ipcMain.handle(IPC.REC_DISCARD, async (_e, sessionId: string) => {
    setPowerBlocker(false);
    await ctx.recorder.discard(sessionId);
    return true;
  });

  ipcMain.handle(
    IPC.REC_FINISH,
    async (_e, payload: SaveRecordingPayload): Promise<SaveRecordingResult> => {
      setPowerBlocker(false);
      let tempPath = '';
      try {
        const finished = await ctx.recorder.finish(payload.sessionId);
        tempPath = finished.tempPath;

        const cfg = ctx.store.get();
        const saveDir = ctx.store.ensureSaveDir(cfg.saveDir);
        const filename = payload.filename
          ? sanitizeFilename(payload.filename)
          : generateDefaultFilename();
        let outputPath = path.join(saveDir, filename);

        // Deduplicate filename if collision exists
        if (fs.existsSync(outputPath)) {
          const parsed = path.parse(filename);
          let seq = 2;
          while (fs.existsSync(path.join(saveDir, `${parsed.name}_${seq}${parsed.ext}`))) {
            seq += 1;
          }
          outputPath = path.join(saveDir, `${parsed.name}_${seq}${parsed.ext}`);
        }

        const broadcastProgress = (percent: number, phase: string) => {
          const msg = { percent, phase };
          if (ctx.windows.mainWindow && !ctx.windows.mainWindow.isDestroyed()) {
            ctx.windows.mainWindow.webContents.send(IPC.REC_SAVE_PROGRESS, msg);
          }
          if (ctx.windows.floatingBar && !ctx.windows.floatingBar.isDestroyed()) {
            ctx.windows.floatingBar.webContents.send(IPC.REC_SAVE_PROGRESS, msg);
          }
        };

        const encodeRes = await exportToMp4({
          inputPath: tempPath,
          outputPath,
          videoCodec: payload.videoCodec,
          hasAudio: payload.hasAudio,
          durationSec: Math.max(0.5, payload.durationMs / 1000),
          targetWidth: payload.targetWidth,
          targetHeight: payload.targetHeight,
          preferHardware: cfg.preferHardwareEncoder,
          onProgress: broadcastProgress
        });

        const finalStat = fs.statSync(outputPath);
        if (finalStat.size <= 0) {
          throw new Error('导出的 MP4 文件为空');
        }

        // Clean up temp part only after verified final output
        try {
          fs.unlinkSync(tempPath);
        } catch {
          // ignore
        }

        ctx.library.invalidate(outputPath);
        if (cfg.openFolderAfterSave) {
          ctx.library.reveal(outputPath);
        }

        return {
          ok: true,
          filePath: outputPath,
          filename: path.basename(outputPath),
          sizeBytes: finalStat.size,
          durationSec: payload.durationMs / 1000,
          fastRemux: encodeRes.fastRemux,
          encoderUsed: encodeRes.encoderUsed
        };
      } catch (err) {
        // Keep temp file on failure? Only if non-empty, otherwise unlink
        if (tempPath && fs.existsSync(tempPath)) {
          try {
            if (fs.statSync(tempPath).size === 0) fs.unlinkSync(tempPath);
          } catch {
            // ignore
          }
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : '导出保存失败'
        };
      }
    }
  );

  // Library management
  ipcMain.handle(IPC.LIBRARY_LIST, () => {
    return ctx.library.list(ctx.store.get().saveDir);
  });

  ipcMain.handle(IPC.LIBRARY_RENAME, (_e, payload: { filePath: string; newName: string }) => {
    return ctx.library.rename(payload.filePath, payload.newName);
  });

  ipcMain.handle(IPC.LIBRARY_TRASH, (_e, filePath: string) => {
    return ctx.library.trash(filePath);
  });

  ipcMain.handle(IPC.LIBRARY_REVEAL, (_e, filePath: string) => {
    return ctx.library.reveal(filePath);
  });

  ipcMain.handle(IPC.LIBRARY_OPEN_DIR, () => {
    return ctx.library.openDir(ctx.store.get().saveDir);
  });

  ipcMain.handle(IPC.LIBRARY_COPY_PATH, (_e, filePath: string) => {
    ctx.library.copyPath(filePath);
    return true;
  });

  ipcMain.handle(IPC.LIBRARY_GET_MEDIA_URL, (_e, filePath: string) => {
    const encoded = Buffer.from(filePath, 'utf8').toString('base64url');
    return `glint-media://video/${encoded}`;
  });

  // Live state sync (MainWindow -> Main -> FloatingBar & Tray)
  ipcMain.on(IPC.SYNC_STATE_PUSH, (_e, sync: SessionSyncState) => {
    lastSyncState = sync;
    ctx.tray.updateState(sync.state);
    const bar = ctx.windows.floatingBar;
    if (bar && !bar.isDestroyed()) {
      bar.webContents.send(IPC.SYNC_STATE_EVENT, sync);
    }
  });

  ipcMain.handle(IPC.REMOTE_ACTION_DISPATCH, (_e, action: WindowAction) => {
    if (action === 'restore-main') {
      ctx.windows.showMainWindow();
      return true;
    }
    dispatchActionToMain(action);
    return true;
  });

  // Automated selftest audio tone generator (uses bundled ffmpeg or system ffplay if available)
  ipcMain.handle(IPC.SELFTEST_PLAY_TONE, (_e, durationSec = 5) => {
    if (selftestToneProc) {
      try {
        selftestToneProc.kill();
      } catch {
        // ignore
      }
      selftestToneProc = null;
    }
    // Generate a clean 440Hz audible test tone via Windows PowerShell SoundPlayer (zero external ffplay dependency!)
    if (process.platform === 'win32') {
      const secs = Math.max(1, Math.min(12, Math.round(durationSec)));
      const script = `
        $sr = 44100; $dur = ${secs}; $samples = $sr * $dur;
        $ms = New-Object System.IO.MemoryStream;
        $bw = New-Object System.IO.BinaryWriter($ms);
        $bw.Write([Text.Encoding]::ASCII.GetBytes('RIFF'));
        $bw.Write([int](36 + $samples * 2));
        $bw.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt '));
        $bw.Write([int]16); $bw.Write([int16]1); $bw.Write([int16]1);
        $bw.Write([int]$sr); $bw.Write([int]($sr * 2)); $bw.Write([int16]2); $bw.Write([int16]16);
        $bw.Write([Text.Encoding]::ASCII.GetBytes('data'));
        $bw.Write([int]($samples * 2));
        for ($i = 0; $i -lt $samples; $i++) {
          $val = [int16]([Math]::Sin(2 * [Math]::PI * 440 * $i / $sr) * 9000);
          $bw.Write($val);
        }
        $ms.Position = 0;
        $player = New-Object System.Media.SoundPlayer($ms);
        $player.PlaySync();
      `;
      const encoded = Buffer.from(script, 'utf16le').toString('base64');
      selftestToneProc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        { windowsHide: true }
      );
      selftestToneProc.on('exit', () => {
        selftestToneProc = null;
      });
    }
    return true;
  });

  ipcMain.handle(IPC.SELFTEST_STOP_TONE, () => {
    if (selftestToneProc) {
      try {
        selftestToneProc.kill();
      } catch {
        // ignore
      }
      selftestToneProc = null;
    }
    return true;
  });

  ipcMain.handle(IPC.SELFTEST_REPORT, (_e, report: Record<string, unknown>) => {
    ctx.onSelftestReport?.(report);
    return true;
  });

  const cleanup = () => {
    setPowerBlocker(false);
    if (selftestToneProc) {
      try {
        selftestToneProc.kill();
      } catch {
        // ignore
      }
      selftestToneProc = null;
    }
  };

  return { applyHotkeys, cleanup };
}
