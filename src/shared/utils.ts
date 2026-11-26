import { AUDIO_METER_FLOOR_DB, MIN_REGION_SIZE, RESOLUTION_MAX_HEIGHT } from './constants';
import type { ResolutionPreset } from './types';

/**
 * Aligns a positive dimension down to an even integer (required by H.264 / YUV420p).
 */
export function alignEven(value: number, min = 2): number {
  const safe = Math.max(min, Math.floor(Number.isFinite(value) ? value : min));
  const even = safe % 2 === 0 ? safe : safe - 1;
  return Math.max(min % 2 === 0 ? min : min + 1, even);
}

/**
 * Clamps a rectangular crop box inside the source bounds and ensures even dimensions.
 */
export function clampCropRect(
  rect: { x: number; y: number; width: number; height: number },
  maxWidth: number,
  maxHeight: number,
  minSize = MIN_REGION_SIZE
): { x: number; y: number; width: number; height: number } {
  const boundW = alignEven(Math.max(minSize, maxWidth), 2);
  const boundH = alignEven(Math.max(minSize, maxHeight), 2);
  const x = Math.max(0, Math.min(boundW - minSize, Math.round(rect.x)));
  const y = Math.max(0, Math.min(boundH - minSize, Math.round(rect.y)));
  const availW = boundW - x;
  const availH = boundH - y;
  const width = alignEven(Math.min(availW, Math.max(minSize, Math.round(rect.width))), 2);
  const height = alignEven(Math.min(availH, Math.max(minSize, Math.round(rect.height))), 2);
  return { x, y, width, height };
}

/**
 * Computes aspect-ratio-preserving even output dimensions for a resolution preset.
 */
export function computeTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  preset: ResolutionPreset
): { width: number; height: number; scaled: boolean } {
  const w = alignEven(srcWidth, 2);
  const h = alignEven(srcHeight, 2);
  const maxH = RESOLUTION_MAX_HEIGHT[preset];
  if (!maxH || h <= maxH) {
    return { width: w, height: h, scaled: false };
  }
  const ratio = maxH / h;
  return {
    width: alignEven(Math.round(w * ratio), 2),
    height: alignEven(maxH, 2),
    scaled: true
  };
}

/**
 * Formats duration in milliseconds as MM:SS or HH:MM:SS.
 */
export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Formats duration in seconds cleanly for library cards.
 */
export function formatDurationSec(seconds: number): string {
  return formatDuration(Math.max(0, seconds) * 1000);
}

/**
 * Formats bytes into human-readable string (KB / MB / GB).
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${idx === 0 ? Math.round(val) : val.toFixed(val >= 100 ? 0 : 1)} ${units[idx]}`;
}

/**
 * Generates a timestamped default filename without illegal path chars.
 */
export function generateDefaultFilename(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate())
  ].join('-') + '_' + [
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds())
  ].join('-');
  return `Glint_${stamp}.mp4`;
}

/**
 * Sanitizes a user-provided video filename and guarantees a .mp4 suffix.
 */
export function sanitizeFilename(raw: string, fallbackDate = new Date()): string {
  const stripped = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
  if (!stripped) {
    return generateDefaultFilename(fallbackDate);
  }
  const base = stripped.toLowerCase().endsWith('.mp4') ? stripped : `${stripped}.mp4`;
  return base.slice(0, 180);
}

/**
 * Converts linear audio RMS (0..1) to dBFS clamped at floorDb.
 */
export function rmsToDb(rms: number, floorDb = AUDIO_METER_FLOOR_DB): number {
  if (!Number.isFinite(rms) || rms <= 1e-6) return floorDb;
  const db = 20 * Math.log10(rms);
  return Math.max(floorDb, Math.min(0, db));
}

/**
 * Maps dBFS value in [floorDb, 0] to a normalized [0, 1] gauge level.
 */
export function dbToNormalized(db: number, floorDb = AUDIO_METER_FLOOR_DB): number {
  if (!Number.isFinite(db) || db <= floorDb) return 0;
  if (db >= 0) return 1;
  return (db - floorDb) / (0 - floorDb);
}

/**
 * Clamps aspect ratio for preview frame container to prevent extreme slim/tall distortion.
 */
export function clampPreviewAspect(width: number, height: number): number {
  if (!width || !height || width <= 0 || height <= 0) return 16 / 9;
  const raw = width / height;
  return Math.max(1.0, Math.min(2.5, raw));
}

/**
 * Parses `time=HH:MM:SS.xx` from ffmpeg stderr output into seconds.
 */
export function parseFfmpegTimeToSeconds(line: string): number | null {
  const match = line.match(/time=(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const frac = match[4] ? Number(`0.${match[4]}`) : 0;
  return hours * 3600 + minutes * 60 + seconds + frac;
}

/**
 * Formats an Electron accelerator string into compact readable key labels.
 */
export function formatAccelerator(accel: string): string {
  if (!accel) return '未设置';
  return accel
    .replace(/CommandOrControl/g, 'Ctrl')
    .replace(/\+/g, ' + ');
}

/**
 * Formats epoch timestamp cleanly for library items (MM-DD HH:mm).
 */
export function formatShortDateTime(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  const datePart = sameYear
    ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${datePart} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
