import type { AppConfig, HotkeyConfig, ResolutionPreset } from './types';

export const DEFAULT_HOTKEYS: HotkeyConfig = {
  toggleRecord: 'Alt+Shift+G',
  pauseResume: 'Alt+Shift+P',
  toggleFloatingBar: 'Alt+Shift+H',
  selectRegion: 'Alt+Shift+X'
};

export const DEFAULT_CONFIG: AppConfig = {
  saveDir: '',
  resolution: 'original',
  fps: 60,
  countdown: 3,
  systemAudio: true,
  micAudio: false,
  micDeviceId: 'default',
  micNoiseSuppression: true,
  showCursor: true,
  autoHideMainWindow: true,
  showRegionFrame: true,
  openFolderAfterSave: false,
  preferHardwareEncoder: true,
  theme: 'light',
  hotkeys: { ...DEFAULT_HOTKEYS },
  seenFloatingBarHint: false,
  seenTrayMinimizeHint: false
};

export const RESOLUTION_MAX_HEIGHT: Record<ResolutionPreset, number | null> = {
  original: null,
  '1080p': 1080,
  '720p': 720
};

export const VIDEO_BITRATE_BPS: Record<ResolutionPreset, number> = {
  original: 12_000_000,
  '1080p': 8_000_000,
  '720p': 4_500_000
};

export const AUDIO_BITRATE_BPS = 192_000;
export const AUDIO_METER_FLOOR_DB = -54;
export const DISPLAY_SELECT_TTL_MS = 10_000;
export const MIN_REGION_SIZE = 64;
