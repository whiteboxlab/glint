import { describe, expect, it } from 'vitest';
import {
  alignEven,
  clampCropRect,
  clampPreviewAspect,
  computeTargetDimensions,
  dbToNormalized,
  formatAccelerator,
  formatBytes,
  formatDuration,
  generateDefaultFilename,
  parseFfmpegTimeToSeconds,
  rmsToDb,
  sanitizeFilename
} from '../src/shared/utils';

describe('shared/utils', () => {
  it('aligns numbers down to even integers cleanly', () => {
    expect(alignEven(1920)).toBe(1920);
    expect(alignEven(1921)).toBe(1920);
    expect(alignEven(1, 2)).toBe(2);
    expect(alignEven(NaN, 2)).toBe(2);
  });

  it('clamps crop rect within bounds and enforces even dimensions', () => {
    const out = clampCropRect({ x: -12, y: 100, width: 501, height: 303 }, 1920, 1080);
    expect(out).toEqual({ x: 0, y: 100, width: 500, height: 302 });

    const edge = clampCropRect({ x: 1890, y: 1050, width: 200, height: 200 }, 1920, 1080);
    expect(edge.x + edge.width).toBeLessThanOrEqual(1920);
    expect(edge.y + edge.height).toBeLessThanOrEqual(1080);
    expect(edge.width % 2).toBe(0);
    expect(edge.height % 2).toBe(0);
  });

  it('computes resolution presets preserving aspect ratio and even dimensions', () => {
    expect(computeTargetDimensions(2560, 1440, 'original')).toEqual({
      width: 2560,
      height: 1440,
      scaled: false
    });
    expect(computeTargetDimensions(2560, 1440, '1080p')).toEqual({
      width: 1920,
      height: 1080,
      scaled: true
    });
    expect(computeTargetDimensions(1920, 1080, '720p')).toEqual({
      width: 1280,
      height: 720,
      scaled: true
    });
    // Does not upscale small sources
    expect(computeTargetDimensions(800, 600, '1080p')).toEqual({
      width: 800,
      height: 600,
      scaled: false
    });
  });

  it('formats durations and byte sizes accurately', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(65_000)).toBe('01:05');
    expect(formatDuration(3_661_000)).toBe('01:01:01');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024 * 1024 * 12.5)).toBe('12.5 MB');
  });

  it('sanitizes filenames and preserves .mp4 extension', () => {
    expect(sanitizeFilename('测试:视频/demo*1')).toBe('测试视频demo1.mp4');
    expect(sanitizeFilename('already.mp4')).toBe('already.mp4');
    const fixedDate = new Date(2026, 10, 26, 9, 5, 3);
    expect(generateDefaultFilename(fixedDate)).toBe('Glint_2026-11-26_09-05-03.mp4');
    expect(sanitizeFilename('   ', fixedDate)).toBe('Glint_2026-11-26_09-05-03.mp4');
  });

  it('computes logarithmic dBFS metering and normalized gauge levels', () => {
    expect(rmsToDb(0)).toBe(-54);
    expect(rmsToDb(1)).toBe(0);
    expect(rmsToDb(0.1)).toBeCloseTo(-20, 1);
    expect(dbToNormalized(-54)).toBe(0);
    expect(dbToNormalized(0)).toBe(1);
    expect(dbToNormalized(-27)).toBeCloseTo(0.5, 2);
  });

  it('clamps preview aspect ratio and parses ffmpeg progress time', () => {
    expect(clampPreviewAspect(1920, 1080)).toBeCloseTo(1.777, 2);
    expect(clampPreviewAspect(400, 1200)).toBe(1.0);
    expect(clampPreviewAspect(4000, 1000)).toBe(2.5);
    expect(parseFfmpegTimeToSeconds('frame= 120 fps= 60 q=21.0 size= 256kB time=00:01:05.50 bitrate=300kbits/s')).toBeCloseTo(65.5, 2);
    expect(parseFfmpegTimeToSeconds('no timestamp here')).toBeNull();
    expect(formatAccelerator('CommandOrControl+Shift+R')).toBe('Ctrl + Shift + R');
  });
});
