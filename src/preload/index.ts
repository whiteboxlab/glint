import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/channels';
import type {
  AppConfig,
  CaptureSource,
  DisplayInfo,
  HotkeyRegisterResult,
  RecordingMeta,
  RegionRect,
  SaveRecordingPayload,
  SaveRecordingResult,
  SessionSyncState,
  SystemAudioEndpointStatus,
  SystemCapabilities,
  WindowAction
} from '../shared/types';

export interface GlintBridge {
  getCapabilities: () => Promise<SystemCapabilities>;
  windowMinimize: () => Promise<void>;
  windowMaximizeToggle: () => Promise<boolean>;
  windowIsMaximized: () => Promise<boolean>;
  onWindowMaximizedChange: (listener: (maximized: boolean) => void) => () => void;
  windowClose: () => Promise<void>;
  windowShowMain: () => Promise<void>;
  windowHideToBar: () => Promise<void>;
  floatingBarShow: () => Promise<void>;
  floatingBarHide: () => Promise<void>;
  floatingBarToggle: () => Promise<boolean>;
  floatingBarMove: (dx: number, dy: number) => void;
  floatingBarMinimizeToTray: () => Promise<boolean>;
  dismissFloatingBarHint: () => Promise<boolean>;
  onFloatingBarHintState: (listener: (show: boolean) => void) => () => void;

  getConfig: () => Promise<AppConfig>;
  updateConfig: (patch: Partial<AppConfig>) => Promise<AppConfig>;
  pickSaveDir: () => Promise<string | null>;
  resetHotkeys: () => Promise<AppConfig>;

  listSources: (filter?: 'all' | 'screen' | 'window') => Promise<CaptureSource[]>;
  listDisplays: () => Promise<DisplayInfo[]>;
  prepareDisplaySelect: (sourceId: string, withSystemAudio: boolean) => Promise<boolean>;
  startRegionSelect: (payload?: { displayId?: string; initialRect?: RegionRect | null }) => Promise<boolean>;
  onRegionInit: (listener: (payload: { displayId: string; bx: number; by: number; bw: number; bh: number; sf: number; initial: { x: number; y: number; w: number; h: number } | null }) => void) => () => void;
  confirmRegion: (rect: RegionRect) => Promise<boolean>;
  cancelRegion: () => Promise<boolean>;
  showRegionFrame: (rect: RegionRect, recording: boolean) => Promise<boolean>;
  hideRegionFrame: () => Promise<boolean>;

  getSystemAudioStatus: () => Promise<SystemAudioEndpointStatus>;

  beginRecording: (ext?: string) => Promise<{ sessionId: string; tempPath: string }>;
  appendChunk: (sessionId: string, chunk: Uint8Array) => Promise<number>;
  finishRecording: (payload: SaveRecordingPayload) => Promise<SaveRecordingResult>;
  discardRecording: (sessionId: string) => Promise<boolean>;

  listLibrary: () => Promise<RecordingMeta[]>;
  renameRecording: (filePath: string, newName: string) => Promise<{ ok: boolean; newPath?: string; newFilename?: string; error?: string }>;
  trashRecording: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
  revealRecording: (filePath: string) => Promise<boolean>;
  openRecordingFile: (filePath: string) => Promise<string>;
  openSaveDir: () => Promise<string>;
  copyFilePath: (filePath: string) => Promise<boolean>;
  getMediaUrl: (filePath: string) => Promise<string>;

  pushSyncState: (state: SessionSyncState) => void;
  dispatchRemoteAction: (action: WindowAction) => Promise<boolean>;

  onSyncState: (listener: (state: SessionSyncState) => void) => () => void;
  onRemoteAction: (listener: (action: WindowAction) => void) => () => void;
  onSaveProgress: (listener: (progress: { percent: number; phase: string }) => void) => () => void;
  getHotkeyStatus: () => Promise<HotkeyRegisterResult>;
  onHotkeyStatus: (listener: (result: HotkeyRegisterResult) => void) => () => void;
  onRegionSelected: (listener: (rect: RegionRect | null) => void) => () => void;
  onCaptureRecover: (listener: (reason: string) => void) => () => void;

  // Selftest helpers
  selftestPlayTone: (durationSec?: number) => Promise<boolean>;
  selftestStopTone: () => Promise<boolean>;
  selftestReport: (report: Record<string, unknown>) => Promise<boolean>;
}

const api: GlintBridge = {
  getCapabilities: () => ipcRenderer.invoke(IPC.APP_CAPABILITIES),
  windowMinimize: () => ipcRenderer.invoke(IPC.WINDOW_MINIMIZE),
  windowMaximizeToggle: () => ipcRenderer.invoke(IPC.WINDOW_MAXIMIZE_TOGGLE),
  windowIsMaximized: () => ipcRenderer.invoke(IPC.WINDOW_IS_MAXIMIZED),
  onWindowMaximizedChange: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, maximized: boolean) => listener(maximized);
    ipcRenderer.on(IPC.WINDOW_MAXIMIZED_EVENT, handler);
    return () => ipcRenderer.removeListener(IPC.WINDOW_MAXIMIZED_EVENT, handler);
  },
  windowClose: () => ipcRenderer.invoke(IPC.WINDOW_CLOSE),
  windowShowMain: () => ipcRenderer.invoke(IPC.WINDOW_SHOW_MAIN),
  windowHideToBar: () => ipcRenderer.invoke(IPC.WINDOW_HIDE_TO_BAR),
  floatingBarShow: () => ipcRenderer.invoke(IPC.FLOATING_BAR_SHOW),
  floatingBarHide: () => ipcRenderer.invoke(IPC.FLOATING_BAR_HIDE),
  floatingBarToggle: () => ipcRenderer.invoke(IPC.FLOATING_BAR_TOGGLE),
  floatingBarMove: (dx, dy) => ipcRenderer.send(IPC.FLOATING_BAR_MOVE, { dx, dy }),
  floatingBarMinimizeToTray: () => ipcRenderer.invoke(IPC.FLOATING_BAR_MINIMIZE_TO_TRAY),
  dismissFloatingBarHint: () => ipcRenderer.invoke(IPC.FLOATING_BAR_HINT_DISMISS),
  onFloatingBarHintState: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, show: boolean) => listener(show);
    ipcRenderer.on(IPC.FLOATING_BAR_HINT_STATE, handler);
    return () => ipcRenderer.removeListener(IPC.FLOATING_BAR_HINT_STATE, handler);
  },

  getConfig: () => ipcRenderer.invoke(IPC.CONFIG_GET),
  updateConfig: (patch) => ipcRenderer.invoke(IPC.CONFIG_UPDATE, patch),
  pickSaveDir: () => ipcRenderer.invoke(IPC.CONFIG_PICK_DIR),
  resetHotkeys: () => ipcRenderer.invoke(IPC.CONFIG_RESET_HOTKEYS),

  listSources: (filter) => ipcRenderer.invoke(IPC.SOURCES_LIST, filter),
  listDisplays: () => ipcRenderer.invoke(IPC.DISPLAYS_LIST),
  prepareDisplaySelect: (sourceId, withSystemAudio) =>
    ipcRenderer.invoke(IPC.DISPLAY_PREPARE_SELECT, { sourceId, withSystemAudio }),
  startRegionSelect: (payload) => ipcRenderer.invoke(IPC.REGION_START_SELECT, payload),
  onRegionInit: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, payload: { displayId: string; bx: number; by: number; bw: number; bh: number; sf: number; initial: { x: number; y: number; w: number; h: number } | null }) =>
      listener(payload);
    ipcRenderer.on(IPC.REGION_INIT_EVENT, handler);
    return () => ipcRenderer.removeListener(IPC.REGION_INIT_EVENT, handler);
  },
  confirmRegion: (rect) => ipcRenderer.invoke(IPC.REGION_CONFIRM, rect),
  cancelRegion: () => ipcRenderer.invoke(IPC.REGION_CANCEL),
  showRegionFrame: (rect, recording) =>
    ipcRenderer.invoke(IPC.REGION_FRAME_SHOW, { rect, recording }),
  hideRegionFrame: () => ipcRenderer.invoke(IPC.REGION_FRAME_HIDE),

  getSystemAudioStatus: () => ipcRenderer.invoke(IPC.AUDIO_SYSTEM_MUTE_STATUS),

  beginRecording: (ext) => ipcRenderer.invoke(IPC.REC_BEGIN, ext),
  appendChunk: (sessionId, chunk) => ipcRenderer.invoke(IPC.REC_CHUNK, { sessionId, chunk }),
  finishRecording: (payload) => ipcRenderer.invoke(IPC.REC_FINISH, payload),
  discardRecording: (sessionId) => ipcRenderer.invoke(IPC.REC_DISCARD, sessionId),

  listLibrary: () => ipcRenderer.invoke(IPC.LIBRARY_LIST),
  renameRecording: (filePath, newName) =>
    ipcRenderer.invoke(IPC.LIBRARY_RENAME, { filePath, newName }),
  trashRecording: (filePath) => ipcRenderer.invoke(IPC.LIBRARY_TRASH, filePath),
  revealRecording: (filePath) => ipcRenderer.invoke(IPC.LIBRARY_REVEAL, filePath),
  openRecordingFile: (filePath) => ipcRenderer.invoke(IPC.LIBRARY_OPEN_FILE, filePath),
  openSaveDir: () => ipcRenderer.invoke(IPC.LIBRARY_OPEN_DIR),
  copyFilePath: (filePath) => ipcRenderer.invoke(IPC.LIBRARY_COPY_PATH, filePath),
  getMediaUrl: (filePath) => ipcRenderer.invoke(IPC.LIBRARY_GET_MEDIA_URL, filePath),

  pushSyncState: (state) => ipcRenderer.send(IPC.SYNC_STATE_PUSH, state),
  dispatchRemoteAction: (action) => ipcRenderer.invoke(IPC.REMOTE_ACTION_DISPATCH, action),

  onSyncState: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, state: SessionSyncState) => listener(state);
    ipcRenderer.on(IPC.SYNC_STATE_EVENT, handler);
    return () => ipcRenderer.removeListener(IPC.SYNC_STATE_EVENT, handler);
  },
  onRemoteAction: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, action: WindowAction) => listener(action);
    ipcRenderer.on(IPC.REMOTE_ACTION_EVENT, handler);
    return () => ipcRenderer.removeListener(IPC.REMOTE_ACTION_EVENT, handler);
  },
  onSaveProgress: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, progress: { percent: number; phase: string }) =>
      listener(progress);
    ipcRenderer.on(IPC.REC_SAVE_PROGRESS, handler);
    return () => ipcRenderer.removeListener(IPC.REC_SAVE_PROGRESS, handler);
  },
  getHotkeyStatus: () => ipcRenderer.invoke(IPC.HOTKEY_STATUS_GET),
  onHotkeyStatus: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, result: HotkeyRegisterResult) => listener(result);
    ipcRenderer.on(IPC.HOTKEY_STATUS_EVENT, handler);
    return () => ipcRenderer.removeListener(IPC.HOTKEY_STATUS_EVENT, handler);
  },
  onRegionSelected: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, rect: RegionRect | null) => listener(rect);
    ipcRenderer.on(IPC.REGION_SELECTED_EVENT, handler);
    return () => ipcRenderer.removeListener(IPC.REGION_SELECTED_EVENT, handler);
  },
  onCaptureRecover: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, reason: string) => listener(reason);
    ipcRenderer.on(IPC.SYSTEM_CAPTURE_RECOVER, handler);
    return () => ipcRenderer.removeListener(IPC.SYSTEM_CAPTURE_RECOVER, handler);
  },

  selftestPlayTone: (durationSec) => ipcRenderer.invoke(IPC.SELFTEST_PLAY_TONE, durationSec),
  selftestStopTone: () => ipcRenderer.invoke(IPC.SELFTEST_STOP_TONE),
  selftestReport: (report) => ipcRenderer.invoke(IPC.SELFTEST_REPORT, report)
};

contextBridge.exposeInMainWorld('glint', api);
