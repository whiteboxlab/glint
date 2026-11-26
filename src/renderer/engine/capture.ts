export interface DesktopCaptureOptions {
  sourceId: string;
  withSystemAudio: boolean;
  fps: number;
}

export interface DesktopCaptureResult {
  stream: MediaStream;
  hasSystemAudio: boolean;
  actualSourceId: string;
  method: 'loopback' | 'gum-combined' | 'video-only';
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // ignore
    }
  }
}

/**
 * Verifies the requested desktop sourceId is still valid right before gUM acquisition.
 * Prevents Chromium desktop capturer error 263 (which crashes the renderer process on stale IDs).
 */
async function resolveLiveSourceId(preferredId: string): Promise<string> {
  if (!window.glint) return preferredId;
  const filter = preferredId.startsWith('window:') ? 'window' : 'screen';
  const sources = await window.glint.listSources(filter);
  if (sources.some((s) => s.id === preferredId)) {
    return preferredId;
  }
  const screens = filter === 'screen' ? sources : await window.glint.listSources('screen');
  return screens[0]?.id ?? sources[0]?.id ?? preferredId;
}

/**
 * Acquires desktop video + optional system loopback audio.
 * Strictly follows the proven fallback chain:
 *   1) setDisplayMediaRequestHandler(audio: 'loopback') -> getDisplayMedia
 *   2) Re-verified sourceId -> getUserMedia combined video + desktop audio
 *   3) Video-only fallback with 400ms retry
 * Never requests bare desktop audio without a video track.
 */
export async function acquireDesktopStream(
  options: DesktopCaptureOptions
): Promise<DesktopCaptureResult> {
  const { withSystemAudio, fps } = options;
  const liveSourceId = await resolveLiveSourceId(options.sourceId);

  // Attempt 1: Electron display media handler + native OS loopback audio
  if (window.glint && navigator.mediaDevices?.getDisplayMedia) {
    try {
      await window.glint.prepareDisplaySelect(liveSourceId, withSystemAudio);
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: fps, max: fps }
        },
        audio: withSystemAudio
      });

      const hasVideo = stream.getVideoTracks().length > 0;
      const hasAudio = stream.getAudioTracks().length > 0;
      if (hasVideo) {
        return {
          stream,
          hasSystemAudio: hasAudio,
          actualSourceId: liveSourceId,
          method: hasAudio || !withSystemAudio ? 'loopback' : 'video-only'
        };
      }
      stopMediaStream(stream);
    } catch {
      // Fall through to gUM fallback
    }
  }

  // Attempt 2: gUM combined (always paired with live video sourceId)
  const retrySourceId = await resolveLiveSourceId(liveSourceId);
  if (withSystemAudio) {
    try {
      const constraints = {
        audio: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: retrySourceId
          }
        },
        video: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: retrySourceId,
            maxFrameRate: fps
          }
        }
      } as unknown as MediaStreamConstraints;

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (stream.getVideoTracks().length > 0) {
        return {
          stream,
          hasSystemAudio: stream.getAudioTracks().length > 0,
          actualSourceId: retrySourceId,
          method: 'gum-combined'
        };
      }
      stopMediaStream(stream);
    } catch {
      await sleep(350);
    }
  }

  // Attempt 3: Pure video with verified sourceId
  const finalSourceId = await resolveLiveSourceId(retrySourceId);
  const videoOnlyConstraints = {
    audio: false,
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: finalSourceId,
        maxFrameRate: fps
      }
    }
  } as unknown as MediaStreamConstraints;

  const stream = await navigator.mediaDevices.getUserMedia(videoOnlyConstraints);
  return {
    stream,
    hasSystemAudio: false,
    actualSourceId: finalSourceId,
    method: 'video-only'
  };
}

/**
 * Acquires microphone audio stream with optional noise suppression.
 * Falls back gracefully to default microphone if the saved device was disconnected.
 */
export async function acquireMicrophoneStream(options: {
  deviceId: string;
  noiseSuppression: boolean;
}): Promise<MediaStream> {
  const baseAudio: MediaTrackConstraints = {
    echoCancellation: options.noiseSuppression,
    noiseSuppression: options.noiseSuppression,
    autoGainControl: true,
    channelCount: { ideal: 2 },
    sampleRate: { ideal: 48000 }
  };

  if (options.deviceId && options.deviceId !== 'default') {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { ...baseAudio, deviceId: { exact: options.deviceId } },
        video: false
      });
    } catch {
      // Selected device unavailable; fall back to default input
    }
  }

  return navigator.mediaDevices.getUserMedia({
    audio: baseAudio,
    video: false
  });
}

export async function listAudioInputDevices(): Promise<AudioDeviceOption[]> {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return [{ deviceId: 'default', label: '系统默认麦克风' }];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs = devices.filter((d) => d.kind === 'audioinput');
    const result: AudioDeviceOption[] = [{ deviceId: 'default', label: '系统默认麦克风' }];
    const seen = new Set<string>(['default', 'communications']);
    let anonIndex = 1;

    for (const dev of inputs) {
      if (!dev.deviceId || seen.has(dev.deviceId)) continue;
      seen.add(dev.deviceId);
      const cleanLabel = dev.label?.trim() || `麦克风设备 ${anonIndex++}`;
      result.push({ deviceId: dev.deviceId, label: cleanLabel });
    }
    return result;
  } catch {
    return [{ deviceId: 'default', label: '系统默认麦克风' }];
  }
}
