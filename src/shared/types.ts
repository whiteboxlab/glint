export type CaptureMode = 'screen' | 'window' | 'region';
export type ResolutionPreset = 'original' | '1080p' | '720p';
export type FrameRateOption = 30 | 60;
export type CountdownSeconds = 0 | 3 | 5;
export type ThemeMode = 'light' | 'dark';
export type RecordingState =
  | 'idle'
  | 'countdown'
  | 'starting'
  | 'recording'
  | 'paused'
  | 'saving';

export interface RegionRect {
  /** Logical CSS pixel X relative to the target display origin */
  x: number;
  /** Logical CSS pixel Y relative to the target display origin */
  y: number;
  /** Logical CSS pixel width */
  width: number;
  /** Logical CSS pixel height */
  height: number;
  /** Display ID string from Electron screen API */
  displayId: string;
  /** Display bounds X in global virtual screen coordinates */
  displayBoundsX: number;
  /** Display bounds Y in global virtual screen coordinates */
  displayBoundsY: number;
  /** Display logical width */
  displayWidth: number;
  /** Display logical height */
  displayHeight: number;
  /** Display device scale factor (DPI) */
  scaleFactor: number;
}

export interface DisplayInfo {
  id: string;
  sourceId: string;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
  isPrimary: boolean;
}

export interface CaptureSource {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  displayId?: string;
  thumbnailDataUrl: string;
  appIconDataUrl?: string;
  bounds?: { x: number; y: number; width: number; height: number };
  scaleFactor?: number;
}

export interface HotkeyConfig {
  toggleRecord: string;
  pauseResume: string;
  toggleFloatingBar: string;
  selectRegion: string;
}

export interface AppConfig {
  saveDir: string;
  resolution: ResolutionPreset;
  fps: FrameRateOption;
  countdown: CountdownSeconds;
  systemAudio: boolean;
  micAudio: boolean;
  micDeviceId: string;
  micNoiseSuppression: boolean;
  showCursor: boolean;
  autoHideMainWindow: boolean;
  showRegionFrame: boolean;
  openFolderAfterSave: boolean;
  preferHardwareEncoder: boolean;
  theme: ThemeMode;
  hotkeys: HotkeyConfig;
  seenFloatingBarHint?: boolean;
  seenTrayMinimizeHint?: boolean;
}

export interface RecordingMeta {
  id: string;
  filename: string;
  filePath: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  createdAt: number;
  thumbnailDataUrl?: string;
}

export interface SessionSyncState {
  state: RecordingState;
  elapsedMs: number;
  countdownLeft: number;
  systemAudio: boolean;
  micAudio: boolean;
  systemMasterMuted: boolean;
  systemLevel: number;
  micLevel: number;
  saveProgress: number;
  savePhase: string;
}

export interface SaveRecordingPayload {
  sessionId: string;
  filename?: string;
  durationMs: number;
  mimeType: string;
  videoCodec: 'h264' | 'vp9' | 'vp8' | 'unknown';
  hasAudio: boolean;
  targetWidth?: number;
  targetHeight?: number;
  fps: number;
}

export interface SaveRecordingResult {
  ok: boolean;
  filePath?: string;
  filename?: string;
  sizeBytes?: number;
  durationSec?: number;
  fastRemux?: boolean;
  encoderUsed?: string;
  error?: string;
}

export interface HotkeyRegisterResult {
  ok: boolean;
  failed: Array<{
    action: keyof HotkeyConfig;
    accelerator: string;
    reason: string;
  }>;
}

export interface SystemAudioEndpointStatus {
  muted: boolean;
  volumePercent: number;
  effectivelySilent: boolean;
  consoleId: string;
  consoleName: string;
  commId: string;
  commName: string;
  splitDevice: boolean;
}

export interface SystemCapabilities {
  ffmpegPath: string | null;
  ffmpegSource: 'bundled' | 'system' | 'none';
  hwEncoders: string[];
  platform: NodeJS.Platform;
  appVersion: string;
}

export type WindowAction =
  | 'toggle-record'
  | 'pause-resume'
  | 'stop-save'
  | 'toggle-sys-audio'
  | 'toggle-mic-audio'
  | 'restore-main'
  | 'select-region';
