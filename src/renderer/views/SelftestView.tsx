import React, { useEffect, useState } from 'react';
import { acquireDesktopStream, stopMediaStream } from '../engine/capture';
import { createVideoPipeline } from '../engine/crop-pipeline';
import { AudioMixerEngine } from '../engine/audio-mixer';
import { RecorderClient } from '../engine/recorder-client';
import type { RegionRect } from '../../shared/types';

interface StepLog {
  name: string;
  ok: boolean;
  detail: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const SelftestView: React.FC = () => {
  const [logs, setLogs] = useState<StepLog[]>([]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const steps: StepLog[] = [];
      const push = (name: string, ok: boolean, detail: string) => {
        steps.push({ name, ok, detail });
        if (!cancelled) setLogs([...steps]);
      };

      const bridge = window.glint;
      if (!bridge) {
        push('bridge', false, 'window.glint missing');
        return;
      }

      const mixer = new AudioMixerEngine();
      const recorder = new RecorderClient();
      let desktopStream: MediaStream | null = null;
      let disposePipe: (() => void) | null = null;
      const savedFiles: string[] = [];

      try {
        // 1. Capabilities
        const caps = await bridge.getCapabilities();
        push(
          'capabilities',
          Boolean(caps.ffmpegPath),
          `ffmpeg=${caps.ffmpegSource} hw=[${caps.hwEncoders.join(',')}]`
        );

        // 2. Source enumeration
        const sources = await bridge.listSources();
        const primaryScreen = sources.find((s) => s.kind === 'screen');
        push('sources', Boolean(primaryScreen), `count=${sources.length}`);
        if (!primaryScreen) throw new Error('No screen source available');

        // 3. System audio endpoint & mute status check
        const audioStatus = await bridge.getSystemAudioStatus();
        const muted = audioStatus.muted;
        push(
          'system-mute-query',
          true,
          `muted=${muted} split=${audioStatus.splitDevice} console="${audioStatus.consoleName}"`
        );

        // 4. Desktop loopback capture + live 440Hz WebAudio test tone RMS check
        const captured = await acquireDesktopStream({
          sourceId: primaryScreen.id,
          withSystemAudio: true,
          fps: 30
        });
        desktopStream = captured.stream;
        const sysTrack = desktopStream.getAudioTracks()[0] ?? null;
        mixer.setSystemAudioTrack(sysTrack, true);

        // Emit a brief, gentle 440Hz tone to system output so OS loopback captures real audio
        const toneCtx = new AudioContext();
        const osc = toneCtx.createOscillator();
        const gain = toneCtx.createGain();
        osc.frequency.value = 440;
        gain.gain.value = 0.08;
        osc.connect(gain);
        gain.connect(toneCtx.destination);
        osc.start();

        let peakSystemDb = -54;
        for (let i = 0; i < 16; i++) {
          await sleep(100);
          const lvl = mixer.sampleLevels();
          if (lvl.systemDb > peakSystemDb) peakSystemDb = lvl.systemDb;
        }
        push(
          'loopback-audio-capture',
          captured.hasSystemAudio && (muted || peakSystemDb > -45),
          `method=${captured.method} peakDb=${peakSystemDb.toFixed(1)}dB (muted=${muted})`
        );

        // 5. Fullscreen record + pause/resume + fast MP4 export
        const videoTrack = desktopStream.getVideoTracks()[0];
        const mixedAudio = mixer.getMixedAudioTrack();
        const recStream = new MediaStream(
          mixedAudio ? [videoTrack, mixedAudio] : [videoTrack]
        );
        const started = await recorder.start({
          stream: recStream,
          resolution: 'original',
          fps: 30,
          hasAudio: Boolean(mixedAudio)
        });
        await sleep(1500);
        recorder.pause();
        await sleep(450);
        recorder.resume();
        await sleep(1400);

        try {
          osc.stop();
          await toneCtx.close();
        } catch {
          // ignore
        }

        const saveFull = await recorder.stopAndSave('selftest-full.mp4');
        if (saveFull.filePath) savedFiles.push(saveFull.filePath);
        push(
          'record-full-mp4',
          saveFull.ok && (saveFull.sizeBytes || 0) > 10_000,
          `ok=${saveFull.ok} codec=${started.format.videoCodec} fastRemux=${saveFull.fastRemux} encoder=${saveFull.encoderUsed} bytes=${saveFull.sizeBytes} err=${saveFull.error || ''}`
        );

        // 6. Region crop pipeline real recording test (640x360 crop)
        const displays = await bridge.listDisplays();
        const d0 = displays[0];
        const region: RegionRect = {
          x: 120,
          y: 80,
          width: 640,
          height: 360,
          displayId: d0.id,
          displayBoundsX: d0.bounds.x,
          displayBoundsY: d0.bounds.y,
          displayWidth: d0.bounds.width,
          displayHeight: d0.bounds.height,
          scaleFactor: d0.scaleFactor
        };
        const pipe = createVideoPipeline({
          sourceTrack: videoTrack,
          region,
          resolution: 'original',
          fps: 30
        });
        disposePipe = pipe.dispose;
        await sleep(250);
        const croppedVideo = pipe.stream.getVideoTracks()[0];
        const recRegionStream = new MediaStream([croppedVideo]);
        await recorder.start({
          stream: recRegionStream,
          resolution: 'original',
          fps: 30,
          hasAudio: false
        });
        await sleep(1800);
        const saveRegion = await recorder.stopAndSave('selftest-region.mp4');
        if (saveRegion.filePath) savedFiles.push(saveRegion.filePath);
        push(
          'record-region-mp4',
          saveRegion.ok && (saveRegion.sizeBytes || 0) > 5_000,
          `ok=${saveRegion.ok} out=${pipe.outputWidth}x${pipe.outputHeight} bytes=${saveRegion.sizeBytes} err=${saveRegion.error || ''}`
        );

        // 7. Library listing verifies exported recordings appear
        const lib = await bridge.listLibrary();
        const foundFull = lib.find((m) => m.filePath === saveFull.filePath);
        const foundRegion = lib.find((m) => m.filePath === saveRegion.filePath);
        push(
          'library-probe',
          Boolean(foundFull && foundRegion),
          `full=${foundFull?.width}x${foundFull?.height} (${foundFull?.durationSec.toFixed(1)}s) region=${foundRegion?.width}x${foundRegion?.height}`
        );

        const allPassed = steps.every((s) => s.ok);
        await bridge.selftestReport({
          ok: allPassed,
          timestamp: new Date().toISOString(),
          peakSystemDb,
          systemMasterMuted: muted,
          savedFiles,
          steps
        });
      } catch (err) {
        push('exception', false, err instanceof Error ? err.message : String(err));
        await bridge.selftestReport({
          ok: false,
          timestamp: new Date().toISOString(),
          savedFiles,
          steps,
          error: err instanceof Error ? err.message : String(err)
        });
      } finally {
        await bridge.selftestStopTone().catch(() => undefined);
        disposePipe?.();
        mixer.dispose();
        stopMediaStream(desktopStream);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div style={{ padding: 24, fontFamily: 'var(--font-sans)' }}>
      <h2 style={{ margin: '0 0 12px' }}>Glint 端到端自动自检</h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {logs.map((l, idx) => (
          <div key={idx} style={{ fontSize: 13 }}>
            <strong>{l.ok ? '[PASS]' : '[FAIL]'}</strong> {l.name}: {l.detail}
          </div>
        ))}
      </div>
    </div>
  );
};
