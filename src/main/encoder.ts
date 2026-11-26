import { spawn, execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { alignEven, parseFfmpegTimeToSeconds } from '../shared/utils';

const nodeRequire = createRequire(import.meta.url);

export interface FfmpegResolution {
  path: string | null;
  source: 'bundled' | 'system' | 'none';
}

export interface EncodeOptions {
  inputPath: string;
  outputPath: string;
  videoCodec: 'h264' | 'vp9' | 'vp8' | 'unknown';
  hasAudio: boolean;
  durationSec: number;
  targetWidth?: number;
  targetHeight?: number;
  preferHardware: boolean;
  onProgress?: (percent: number, phase: string) => void;
}

export interface EncodeResult {
  fastRemux: boolean;
  encoderUsed: string;
}

export interface MediaProbeInfo {
  durationSec: number;
  width: number;
  height: number;
}

let cachedResolution: FfmpegResolution | null = null;
let cachedHwEncoders: string[] | null = null;

/**
 * Resolves FFmpeg binary: prefers bundled ffmpeg-static (including asar.unpacked),
 * then falls back to system PATH ffmpeg.
 */
export function resolveFfmpeg(): FfmpegResolution {
  if (cachedResolution) return cachedResolution;

  try {
    const rawPath: string | null = nodeRequire('ffmpeg-static');
    if (rawPath) {
      const unpackedPath = rawPath.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
      if (fs.existsSync(unpackedPath)) {
        cachedResolution = { path: unpackedPath, source: 'bundled' };
        return cachedResolution;
      }
      if (fs.existsSync(rawPath)) {
        cachedResolution = { path: rawPath, source: 'bundled' };
        return cachedResolution;
      }
    }
  } catch {
    // ffmpeg-static unavailable
  }

  // Fallback to system ffmpeg
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  try {
    const out = execFileSync(cmd, ['ffmpeg'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    const first = out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find((s) => s.length > 0 && fs.existsSync(s));
    if (first) {
      cachedResolution = { path: first, source: 'system' };
      return cachedResolution;
    }
  } catch {
    // not found on PATH
  }

  cachedResolution = { path: null, source: 'none' };
  return cachedResolution;
}

/**
 * Probes which hardware H.264 encoders are compiled into this FFmpeg binary.
 */
export function detectHardwareEncoders(ffmpegPath?: string | null): string[] {
  if (cachedHwEncoders) return cachedHwEncoders;
  const bin = ffmpegPath ?? resolveFfmpeg().path;
  if (!bin) return [];

  try {
    const output = execFileSync(bin, ['-hide_banner', '-encoders'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000
    });
    const candidates =
      process.platform === 'darwin'
        ? ['h264_videotoolbox']
        : ['h264_nvenc', 'h264_qsv', 'h264_amf'];
    cachedHwEncoders = candidates.filter((enc) => new RegExp(`\\b${enc}\\b`).test(output));
    return cachedHwEncoders;
  } catch {
    cachedHwEncoders = [];
    return [];
  }
}

/**
 * Builds deterministic FFmpeg arguments for fast-remux or transcoding.
 */
export function buildFfmpegArgs(options: {
  inputPath: string;
  outputPath: string;
  fastRemux: boolean;
  videoEncoder: string;
  hasAudio: boolean;
  targetWidth?: number;
  targetHeight?: number;
}): string[] {
  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'info', '-i', options.inputPath];

  if (options.fastRemux) {
    args.push('-c:v', 'copy');
  } else {
    const vfParts: string[] = [];
    if (options.targetWidth && options.targetHeight) {
      const w = alignEven(options.targetWidth, 2);
      const h = alignEven(options.targetHeight, 2);
      vfParts.push(`scale=${w}:${h}:flags=lanczos`);
    } else {
      // Ensure even dimensions for YUV420p compatibility
      vfParts.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    }
    args.push('-vf', vfParts.join(','));
    args.push('-c:v', options.videoEncoder);

    if (options.videoEncoder === 'h264_nvenc') {
      args.push('-preset', 'p4', '-rc', 'vbr', '-cq', '21', '-pix_fmt', 'yuv420p');
    } else if (options.videoEncoder === 'h264_qsv') {
      args.push('-preset', 'fast', '-global_quality', '21', '-pix_fmt', 'nv12');
    } else if (options.videoEncoder === 'h264_amf') {
      args.push('-quality', 'balanced', '-rc', 'cqp', '-qp_i', '21', '-qp_p', '21', '-pix_fmt', 'yuv420p');
    } else if (options.videoEncoder === 'h264_videotoolbox') {
      args.push('-q:v', '65', '-pix_fmt', 'yuv420p');
    } else {
      args.push('-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p');
    }
  }

  if (options.hasAudio) {
    args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
  } else {
    args.push('-an');
  }

  args.push('-movflags', '+faststart', options.outputPath);
  return args;
}

function runFfmpegProcess(
  ffmpegPath: string,
  args: string[],
  durationSec: number,
  phase: string,
  onProgress?: (percent: number, phase: string) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { windowsHide: true });
    let stderrTail = '';

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderrTail = (stderrTail + text).slice(-2400);
      if (onProgress && durationSec > 0.2) {
        const lines = text.split(/[\r\n]+/);
        for (const line of lines) {
          const sec = parseFfmpegTimeToSeconds(line);
          if (sec !== null) {
            const pct = Math.max(2, Math.min(98, Math.round((sec / durationSec) * 100)));
            onProgress(pct, phase);
          }
        }
      }
    });

    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`FFmpeg exited with code ${code}: ${stderrTail.trim().slice(-400)}`));
      }
    });
  });
}

/**
 * Exports a recorded temp stream to a universally compatible fast-start MP4.
 * Automatically tries zero-reencode fast remux for H.264 sources, or hardware encoder with libx264 fallback.
 */
export async function exportToMp4(options: EncodeOptions): Promise<EncodeResult> {
  const { path: ffmpegPath } = resolveFfmpeg();
  if (!ffmpegPath) {
    throw new Error('未找到内置或系统 FFmpeg，无法导出 MP4');
  }

  fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });
  const canFastRemux = options.videoCodec === 'h264' && !options.targetWidth && !options.targetHeight;

  if (canFastRemux) {
    options.onProgress?.(10, '极速封装 MP4');
    try {
      const args = buildFfmpegArgs({
        inputPath: options.inputPath,
        outputPath: options.outputPath,
        fastRemux: true,
        videoEncoder: 'copy',
        hasAudio: options.hasAudio
      });
      await runFfmpegProcess(ffmpegPath, args, options.durationSec, '极速封装 MP4', options.onProgress);
      options.onProgress?.(100, '保存完成');
      return { fastRemux: true, encoderUsed: 'copy' };
    } catch {
      // Fall through cleanly to transcode if container timestamps or codec profile dislike direct copy
    }
  }

  const encoderQueue: string[] = [];
  if (options.preferHardware) {
    encoderQueue.push(...detectHardwareEncoders(ffmpegPath));
  }
  encoderQueue.push('libx264');

  let lastError: unknown;
  for (const encoder of encoderQueue) {
    const label = encoder === 'libx264' ? '正在导出 MP4' : `硬件加速导出 (${encoder.replace('h264_', '').toUpperCase()})`;
    options.onProgress?.(6, label);
    const args = buildFfmpegArgs({
      inputPath: options.inputPath,
      outputPath: options.outputPath,
      fastRemux: false,
      videoEncoder: encoder,
      hasAudio: options.hasAudio,
      targetWidth: options.targetWidth,
      targetHeight: options.targetHeight
    });
    try {
      await runFfmpegProcess(ffmpegPath, args, options.durationSec, label, options.onProgress);
      options.onProgress?.(100, '保存完成');
      return { fastRemux: false, encoderUsed: encoder };
    } catch (err) {
      lastError = err;
      // Remove partial output before trying next encoder
      try {
        if (fs.existsSync(options.outputPath)) fs.unlinkSync(options.outputPath);
      } catch {
        // ignore
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('导出 MP4 失败');
}

/**
 * Extracts duration & dimensions from an MP4 using ffmpeg -i stderr parsing (avoids needing a separate ffprobe binary).
 */
export async function probeVideoMeta(filePath: string): Promise<MediaProbeInfo> {
  const { path: ffmpegPath } = resolveFfmpeg();
  if (!ffmpegPath || !fs.existsSync(filePath)) {
    return { durationSec: 0, width: 0, height: 0 };
  }

  return new Promise((resolve) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-i', filePath], { windowsHide: true });
    let stderr = '';
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    const finish = () => {
      let durationSec = 0;
      let width = 0;
      let height = 0;
      const durMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?/);
      if (durMatch) {
        durationSec =
          Number(durMatch[1]) * 3600 +
          Number(durMatch[2]) * 60 +
          Number(durMatch[3]) +
          (durMatch[4] ? Number(`0.${durMatch[4]}`) : 0);
      }
      const videoLine = stderr
        .split(/\r?\n/)
        .find((line) => line.includes('Video:'));
      if (videoLine) {
        const resMatch = videoLine.match(/,\s*(\d{2,5})x(\d{2,5})\b/);
        if (resMatch) {
          width = Number(resMatch[1]);
          height = Number(resMatch[2]);
        }
      }
      resolve({ durationSec, width, height });
    };
    proc.on('close', finish);
    proc.on('error', () => resolve({ durationSec: 0, width: 0, height: 0 }));
  });
}

/**
 * Generates a lightweight JPEG thumbnail data URL from an MP4 file.
 */
export async function extractVideoThumbnail(filePath: string): Promise<string | undefined> {
  const { path: ffmpegPath } = resolveFfmpeg();
  if (!ffmpegPath || !fs.existsSync(filePath)) return undefined;

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    const proc = spawn(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        '0.3',
        '-i',
        filePath,
        '-frames:v',
        '1',
        '-vf',
        'scale=480:-2',
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        '-q:v',
        '6',
        'pipe:1'
      ],
      { windowsHide: true }
    );
    proc.stdout.on('data', (d: Buffer) => chunks.push(d));
    proc.on('close', (code) => {
      if (code === 0 && chunks.length > 0) {
        const buf = Buffer.concat(chunks);
        resolve(`data:image/jpeg;base64,${buf.toString('base64')}`);
      } else {
        resolve(undefined);
      }
    });
    proc.on('error', () => resolve(undefined));
  });
}

export function resetFfmpegCacheForTest(): void {
  cachedResolution = null;
  cachedHwEncoders = null;
}
