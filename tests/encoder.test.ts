import { describe, expect, it } from 'vitest';
import { buildFfmpegArgs, resolveFfmpeg } from '../src/main/encoder';

describe('main/encoder', () => {
  it('resolves bundled ffmpeg-static binary cleanly', () => {
    const resolved = resolveFfmpeg();
    expect(resolved.path).toBeTruthy();
    expect(['bundled', 'system']).toContain(resolved.source);
  });

  it('builds zero-reencode fast-remux arguments when source is H.264', () => {
    const args = buildFfmpegArgs({
      inputPath: 'in.webm',
      outputPath: 'out.mp4',
      fastRemux: true,
      videoEncoder: 'copy',
      hasAudio: true
    });
    expect(args).toContain('-c:v');
    expect(args[args.indexOf('-c:v') + 1]).toBe('copy');
    expect(args).toContain('-c:a');
    expect(args[args.indexOf('-c:a') + 1]).toBe('aac');
    expect(args).toContain('+faststart');
    expect(args[args.length - 1]).toBe('out.mp4');
  });

  it('builds even-aligned scaling & hardware NVENC args cleanly', () => {
    const args = buildFfmpegArgs({
      inputPath: 'in.webm',
      outputPath: 'out.mp4',
      fastRemux: false,
      videoEncoder: 'h264_nvenc',
      hasAudio: false,
      targetWidth: 1281,
      targetHeight: 721
    });
    expect(args).toContain('scale=1280:720:flags=lanczos');
    expect(args).toContain('h264_nvenc');
    expect(args).toContain('-an');
  });

  it('builds libx264 software fallback args with trunc even guard', () => {
    const args = buildFfmpegArgs({
      inputPath: 'in.webm',
      outputPath: 'out.mp4',
      fastRemux: false,
      videoEncoder: 'libx264',
      hasAudio: true
    });
    expect(args).toContain('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    expect(args).toContain('libx264');
    expect(args).toContain('veryfast');
  });
});
