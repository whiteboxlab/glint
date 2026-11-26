import { describe, expect, it } from 'vitest';
import { parseCoreAudioLine, SystemAudioMuteWatcher } from '../src/main/audio-status';

function encode(s: string): string {
  return Buffer.from(s, 'utf8').toString('base64');
}

describe('main/audio-status parseCoreAudioLine', () => {
  it('parses normal single output endpoint cleanly', () => {
    const id = '{0.0.0.00000000}.{abc-123}';
    const line = `0|68|${encode(id)}|${encode('扬声器 (Realtek Audio)')}|${encode(id)}|${encode('扬声器 (Realtek Audio)')}`;
    const res = parseCoreAudioLine(line);
    expect(res).toEqual({
      muted: false,
      volumePercent: 68,
      effectivelySilent: false,
      consoleId: id,
      consoleName: '扬声器 (Realtek Audio)',
      commId: id,
      commName: '扬声器 (Realtek Audio)',
      splitDevice: false
    });
  });

  it('flags effectivelySilent when unmuted but master volume is 0%', () => {
    const id = '{0.0.0.00000000}.{vol-zero}';
    const line = `0|0|${encode(id)}|${encode('扬声器')}|${encode(id)}|${encode('扬声器')}`;
    const res = parseCoreAudioLine(line);
    expect(res?.muted).toBe(false);
    expect(res?.volumePercent).toBe(0);
    expect(res?.effectivelySilent).toBe(true);
  });

  it('detects muted master endpoint and Bluetooth Stereo vs Hands-Free split', () => {
    const stereoId = '{0.0.0.00000000}.{stereo-1}';
    const hfpId = '{0.0.0.00000000}.{hfp-2}';
    const line = `1|50|${encode(stereoId)}|${encode('耳机 (AirPods Stereo)')}|${encode(hfpId)}|${encode('头戴式耳机 (AirPods Hands-Free)')}`;
    const res = parseCoreAudioLine(line);
    expect(res?.muted).toBe(true);
    expect(res?.effectivelySilent).toBe(true);
    expect(res?.splitDevice).toBe(true);
    expect(res?.consoleName).toBe('耳机 (AirPods Stereo)');
    expect(res?.commName).toBe('头戴式耳机 (AirPods Hands-Free)');
  });

  it('returns null on malformed lines', () => {
    expect(parseCoreAudioLine('READY')).toBeNull();
    expect(parseCoreAudioLine('0|only-two')).toBeNull();
  });

  it('reads Windows CoreAudio mute and scalar volume stably without mutating them', async () => {
    if (process.platform !== 'win32') return;
    const watcher = new SystemAudioMuteWatcher();
    try {
      const first = await watcher.getStatus();
      const second = await watcher.getStatus();
      expect(typeof first.muted).toBe('boolean');
      expect(first.volumePercent).toBeGreaterThanOrEqual(0);
      expect(first.volumePercent).toBeLessThanOrEqual(100);
      expect(second.muted).toBe(first.muted);
      expect(second.volumePercent).toBe(first.volumePercent);
      expect(first.consoleId.length).toBeGreaterThan(0);
    } finally {
      watcher.dispose();
    }
  });
});
