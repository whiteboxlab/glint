import { alignEven, clampCropRect, computeTargetDimensions } from '../../shared/utils';
import type { RegionRect, ResolutionPreset } from '../../shared/types';

interface TrackProcessorConstructor {
  new (init: { track: MediaStreamTrack }): {
    readable: ReadableStream<VideoFrame>;
  };
}

interface TrackGeneratorConstructor {
  new (init: { kind: 'video' }): MediaStreamTrack & {
    writable: WritableStream<VideoFrame>;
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
  const ratioX = region.displayWidth > 0 ? frameWidth / region.displayWidth : region.scaleFactor || 1;
  const ratioY = region.displayHeight > 0 ? frameHeight / region.displayHeight : region.scaleFactor || 1;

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
 * Driven by WebCodecs MediaStreamTrackProcessor so frames keep flowing smoothly at 60fps even when
 * the main window is hidden behind the Floating Bar (where requestAnimationFrame would stall).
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

  const win = window as unknown as {
    MediaStreamTrackProcessor?: TrackProcessorConstructor;
    MediaStreamTrackGenerator?: TrackGeneratorConstructor;
  };

  if (win.MediaStreamTrackProcessor && win.MediaStreamTrackGenerator) {
    const processor = new win.MediaStreamTrackProcessor({ track: sourceTrack });
    const generator = new win.MediaStreamTrackGenerator({ kind: 'video' });
    const reader = processor.readable.getReader();
    const writer = generator.writable.getWriter();

    let stopped = false;
    let offscreen: OffscreenCanvas | null = null;
    let ctx: OffscreenCanvasRenderingContext2D | null = null;

    const ensureCanvas = (w: number, h: number) => {
      if (!offscreen || offscreen.width !== w || offscreen.height !== h) {
        offscreen = new OffscreenCanvas(w, h);
        ctx = offscreen.getContext('2d', { alpha: false, desynchronized: true });
      }
      return { offscreen, ctx };
    };

    const pump = async () => {
      try {
        while (!stopped) {
          const { done, value: frame } = await reader.read();
          if (done || !frame) break;
          if (stopped) {
            frame.close();
            break;
          }

          const fw = frame.displayWidth || frame.codedWidth;
          const fh = frame.displayHeight || frame.codedHeight;
          const crop = region
            ? mapRegionToFramePixels(region, fw, fh)
            : { x: 0, y: 0, width: alignEven(fw, 2), height: alignEven(fh, 2) };
          const outDim = computeTargetDimensions(crop.width, crop.height, resolution);

          // Fast GPU visibleRect crop when no scaling is needed
          if (!outDim.scaled && region) {
            try {
              const cropped = new VideoFrame(frame, {
                visibleRect: {
                  x: alignEven(crop.x, 0),
                  y: alignEven(crop.y, 0),
                  width: outDim.width,
                  height: outDim.height
                },
                timestamp: frame.timestamp,
                duration: frame.duration ?? undefined
              });
              frame.close();
              await writer.write(cropped);
              continue;
            } catch {
              // Fall through to OffscreenCanvas if frame format disallows odd visibleRect
            }
          }

          const { offscreen: canvas, ctx: context } = ensureCanvas(outDim.width, outDim.height);
          if (context && canvas) {
            context.drawImage(
              frame,
              crop.x,
              crop.y,
              crop.width,
              crop.height,
              0,
              0,
              outDim.width,
              outDim.height
            );
            const transformed = new VideoFrame(canvas, {
              timestamp: frame.timestamp,
              duration: frame.duration ?? undefined
            });
            frame.close();
            await writer.write(transformed);
          } else {
            frame.close();
          }
        }
      } catch {
        // Stream ended or cancelled cleanly
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // ignore
        }
        try {
          await writer.close();
        } catch {
          // ignore
        }
      }
    };

    void pump();

    return {
      stream: new MediaStream([generator]),
      outputWidth: target.width,
      outputHeight: target.height,
      usesTransform: true,
      dispose: () => {
        stopped = true;
        void reader.cancel().catch(() => undefined);
        try {
          generator.stop();
        } catch {
          // ignore
        }
      }
    };
  }

  // Fallback path: hidden <video> + <canvas> + interval ticker
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([sourceTrack]);
  void video.play().catch(() => undefined);

  const canvas = document.createElement('canvas');
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext('2d', { alpha: false });

  const intervalMs = Math.max(12, Math.round(1000 / fps));
  const timer = window.setInterval(() => {
    if (!ctx || video.readyState < 2) return;
    const vw = video.videoWidth || rawW;
    const vh = video.videoHeight || rawH;
    const crop = region
      ? mapRegionToFramePixels(region, vw, vh)
      : { x: 0, y: 0, width: vw, height: vh };
    ctx.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
  }, intervalMs);

  const outStream = canvas.captureStream(fps);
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
