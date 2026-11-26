import { alignEven, clampCropRect, computeTargetDimensions } from '../../shared/utils';
import type { RegionRect, ResolutionPreset } from '../../shared/types';

interface TrackProcessorConstructor {
  new (init: { track: MediaStreamTrack }): {
    readable: ReadableStream<VideoFrame>;
  };
}

export interface VideoPipelineHandle {
  stream: MediaStream;
  outputWidth: number;
  outputHeight: number;
  usesTransform: boolean;
  dispose: () => void;
}

export interface VideoPipelineOptions {
  sourceTrack: MediaStreamTrack;
  region: RegionRect | null;
  resolution: ResolutionPreset;
  fps: number;
}

/**
 * Computes the crop rectangle in actual video frame pixel coordinates.
 * Normalizes against logical display dimensions so Windows 125%/150%/200% DPI scaling stays pixel-accurate.
 */
export function mapRegionToFramePixels(
  region: RegionRect,
  frameWidth: number,
  frameHeight: number
): { x: number; y: number; width: number; height: number } {
  const ratioX =
    region.displayWidth > 0 ? frameWidth / region.displayWidth : region.scaleFactor || 1;
  const ratioY =
    region.displayHeight > 0 ? frameHeight / region.displayHeight : region.scaleFactor || 1;

  return clampCropRect(
    {
      x: region.x * ratioX,
      y: region.y * ratioY,
      width: region.width * ratioX,
      height: region.height * ratioY
    },
    frameWidth,
    frameHeight
  );
}

/**
 * Builds a real-time video pipeline that crops to RegionRect and/or scales to ResolutionPreset.
 * Pulls frames directly from MediaStreamTrackProcessor (immune to hidden-window rAF throttling)
 * and renders into an HTMLCanvasElement stream (100% compatible with Chromium MediaRecorder H.264/VP9/VP8).
 */
export function createVideoPipeline(options: VideoPipelineOptions): VideoPipelineHandle {
  const { sourceTrack, region, resolution, fps } = options;
  const settings = sourceTrack.getSettings();
  const rawW = alignEven(settings.width || 1920, 2);
  const rawH = alignEven(settings.height || 1080, 2);

  const initialCrop = region ? mapRegionToFramePixels(region, rawW, rawH) : null;
  const srcW = initialCrop ? initialCrop.width : rawW;
  const srcH = initialCrop ? initialCrop.height : rawH;
  const target = computeTargetDimensions(srcW, srcH, resolution);

  // Zero overhead passthrough when recording full frame at original resolution
  if (!region && !target.scaled) {
    return {
      stream: new MediaStream([sourceTrack]),
      outputWidth: rawW,
      outputHeight: rawH,
      usesTransform: false,
      dispose: () => undefined
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  const outStream = canvas.captureStream(fps);
  const outTrack = outStream.getVideoTracks()[0] as MediaStreamTrack & {
    requestFrame?: () => void;
  };

  const win = window as unknown as {
    MediaStreamTrackProcessor?: TrackProcessorConstructor;
  };

  if (win.MediaStreamTrackProcessor && ctx) {
    const processor = new win.MediaStreamTrackProcessor({ track: sourceTrack });
    const reader = processor.readable.getReader();
    let stopped = false;

    const pump = async () => {
      try {
        while (!stopped) {
          const { done, value: frame } = await reader.read();
          if (done || !frame) break;
          if (stopped) {
            frame.close();
            break;
          }

          const fw = frame.displayWidth || frame.codedWidth || rawW;
          const fh = frame.displayHeight || frame.codedHeight || rawH;
          const crop = region
            ? mapRegionToFramePixels(region, fw, fh)
            : { x: 0, y: 0, width: alignEven(fw, 2), height: alignEven(fh, 2) };
          const outDim = computeTargetDimensions(crop.width, crop.height, resolution);

          if (canvas.width !== outDim.width || canvas.height !== outDim.height) {
            canvas.width = outDim.width;
            canvas.height = outDim.height;
          }

          ctx.drawImage(
            frame,
            crop.x,
            crop.y,
            crop.width,
            crop.height,
            0,
            0,
            canvas.width,
            canvas.height
          );
          frame.close();
          outTrack?.requestFrame?.();
        }
      } catch {
        // Stream ended cleanly
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // ignore
        }
      }
    };

    void pump();

    return {
      stream: outStream,
      outputWidth: target.width,
      outputHeight: target.height,
      usesTransform: true,
      dispose: () => {
        stopped = true;
        void reader.cancel().catch(() => undefined);
        for (const t of outStream.getTracks()) {
          try {
            t.stop();
          } catch {
            // ignore
          }
        }
      }
    };
  }

  // Fallback path: hidden <video> + interval ticker
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([sourceTrack]);
  void video.play().catch(() => undefined);

  const intervalMs = Math.max(16, Math.round(1000 / fps));
  const timer = window.setInterval(() => {
    if (!ctx || video.readyState < 2) return;
    const vw = video.videoWidth || rawW;
    const vh = video.videoHeight || rawH;
    const crop = region
      ? mapRegionToFramePixels(region, vw, vh)
      : { x: 0, y: 0, width: vw, height: vh };
    ctx.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
    outTrack?.requestFrame?.();
  }, intervalMs);

  return {
    stream: outStream,
    outputWidth: target.width,
    outputHeight: target.height,
    usesTransform: true,
    dispose: () => {
      window.clearInterval(timer);
      video.srcObject = null;
      for (const t of outStream.getTracks()) {
        try {
          t.stop();
        } catch {
          // ignore
        }
      }
    }
  };
}
