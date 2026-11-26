import { AUDIO_BITRATE_BPS, VIDEO_BITRATE_BPS } from '../../shared/constants';
import type { ResolutionPreset, SaveRecordingResult } from '../../shared/types';

export interface SelectedFormat {
  mimeType: string;
  containerExt: 'mp4' | 'webm';
  videoCodec: 'h264' | 'vp9' | 'vp8' | 'unknown';
}

export function pickBestRecorderFormat(hasAudio: boolean): SelectedFormat {
  const candidates: SelectedFormat[] = hasAudio
    ? [
        { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', containerExt: 'mp4', videoCodec: 'h264' },
        { mimeType: 'video/webm;codecs=h264,opus', containerExt: 'webm', videoCodec: 'h264' },
        { mimeType: 'video/webm;codecs=vp9,opus', containerExt: 'webm', videoCodec: 'vp9' },
        { mimeType: 'video/webm;codecs=vp8,opus', containerExt: 'webm', videoCodec: 'vp8' },
        { mimeType: 'video/webm', containerExt: 'webm', videoCodec: 'unknown' }
      ]
    : [
        { mimeType: 'video/mp4;codecs=avc1.42E01E', containerExt: 'mp4', videoCodec: 'h264' },
        { mimeType: 'video/webm;codecs=h264', containerExt: 'webm', videoCodec: 'h264' },
        { mimeType: 'video/webm;codecs=vp9', containerExt: 'webm', videoCodec: 'vp9' },
        { mimeType: 'video/webm;codecs=vp8', containerExt: 'webm', videoCodec: 'vp8' },
        { mimeType: 'video/webm', containerExt: 'webm', videoCodec: 'unknown' }
      ];

  for (const item of candidates) {
    try {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(item.mimeType)) {
        return item;
      }
    } catch {
      // ignore unsupported query
    }
  }
  return { mimeType: '', containerExt: 'webm', videoCodec: 'unknown' };
}

export class RecorderClient {
  private mediaRecorder: MediaRecorder | null = null;
  private sessionId: string | null = null;
  private format: SelectedFormat = { mimeType: '', containerExt: 'webm', videoCodec: 'unknown' };
  private hasAudio = false;
  private fps = 60;
  private startedAt = 0;
  private pausedAccumMs = 0;
  private pauseStartedAt: number | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private chunkErrors: string[] = [];

  async start(options: {
    stream: MediaStream;
    resolution: ResolutionPreset;
    fps: number;
    hasAudio: boolean;
  }): Promise<{ sessionId: string; format: SelectedFormat }> {
    if (!window.glint) {
      throw new Error('桌面录制桥接不可用');
    }

    this.hasAudio = options.hasAudio && options.stream.getAudioTracks().length > 0;
    this.fps = options.fps;
    this.format = pickBestRecorderFormat(this.hasAudio);
    this.chunkErrors = [];
    this.writeChain = Promise.resolve();

    const { sessionId } = await window.glint.beginRecording(this.format.containerExt);
    this.sessionId = sessionId;

    const recorderOptions: MediaRecorderOptions = {
      videoBitsPerSecond: VIDEO_BITRATE_BPS[options.resolution]
    };
    if (this.hasAudio) {
      recorderOptions.audioBitsPerSecond = AUDIO_BITRATE_BPS;
    }
    if (this.format.mimeType) {
      recorderOptions.mimeType = this.format.mimeType;
    }

    const recorder = new MediaRecorder(options.stream, recorderOptions);
    this.mediaRecorder = recorder;

    recorder.ondataavailable = (event: BlobEvent) => {
      if (!event.data || event.data.size === 0 || !this.sessionId) return;
      const sid = this.sessionId;
      const blob = event.data;
      this.writeChain = this.writeChain.then(async () => {
        try {
          const buf = new Uint8Array(await blob.arrayBuffer());
          if (buf.byteLength > 0) {
            await window.glint!.appendChunk(sid, buf);
          }
        } catch (err) {
          this.chunkErrors.push(err instanceof Error ? err.message : String(err));
        }
      });
    };

    recorder.onerror = () => {
      this.chunkErrors.push('录制编码器发生异常');
    };

    this.startedAt = performance.now();
    this.pausedAccumMs = 0;
    this.pauseStartedAt = null;
    recorder.start(500);

    return { sessionId, format: this.format };
  }

  pause(): void {
    if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
      this.mediaRecorder.pause();
      this.pauseStartedAt = performance.now();
    }
  }

  resume(): void {
    if (this.mediaRecorder && this.mediaRecorder.state === 'paused') {
      if (this.pauseStartedAt !== null) {
        this.pausedAccumMs += performance.now() - this.pauseStartedAt;
        this.pauseStartedAt = null;
      }
      this.mediaRecorder.resume();
    }
  }

  getElapsedMs(): number {
    if (!this.startedAt) return 0;
    const now = this.pauseStartedAt ?? performance.now();
    return Math.max(0, Math.round(now - this.startedAt - this.pausedAccumMs));
  }

  async stopAndSave(filename?: string): Promise<SaveRecordingResult> {
    const recorder = this.mediaRecorder;
    const sessionId = this.sessionId;
    const durationMs = this.getElapsedMs();

    this.mediaRecorder = null;
    this.sessionId = null;

    if (!recorder || !sessionId || !window.glint) {
      return { ok: false, error: '当前没有进行中的录制会话' };
    }

    if (recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 4000);
        recorder.addEventListener(
          'stop',
          () => {
            window.clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
        try {
          recorder.requestData();
        } catch {
          // ignore
        }
        recorder.stop();
      });
    }

    // Wait for every buffered chunk (including final stop flush) to land on disk
    await this.writeChain;

    if (this.chunkErrors.length > 0) {
      await window.glint.discardRecording(sessionId);
      return { ok: false, error: `录制写入出错：${this.chunkErrors[0]}` };
    }

    return window.glint.finishRecording({
      sessionId,
      filename,
      durationMs,
      mimeType: this.format.mimeType,
      videoCodec: this.format.videoCodec,
      hasAudio: this.hasAudio,
      fps: this.fps
    });
  }

  async discard(): Promise<void> {
    const recorder = this.mediaRecorder;
    const sessionId = this.sessionId;
    this.mediaRecorder = null;
    this.sessionId = null;

    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    await this.writeChain.catch(() => undefined);
    if (sessionId && window.glint) {
      await window.glint.discardRecording(sessionId);
    }
  }
}
