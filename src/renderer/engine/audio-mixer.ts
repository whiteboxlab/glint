import { AUDIO_METER_FLOOR_DB } from '../../shared/constants';
import { dbToNormalized, rmsToDb } from '../../shared/utils';

export interface MeterLevels {
  systemDb: number;
  systemPeakDb: number;
  systemNorm: number;
  micDb: number;
  micPeakDb: number;
  micNorm: number;
}

interface ChannelNodes {
  source: MediaStreamAudioSourceNode;
  gain: GainNode;
  analyser: AnalyserNode;
  buffer: Float32Array<ArrayBuffer>;
}

/**
 * Dual-channel WebAudio mixer & true dBFS meter.
 * Connects system loopback and microphone directly via MediaStreamAudioSourceNode
 * (never routing through a <video> element, which causes silent loopback on Electron/Windows).
 * Supports click-free live muting during recording without breaking MediaRecorder tracks.
 */
export class AudioMixerEngine {
  private ctx: AudioContext | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private keepAliveOsc: OscillatorNode | null = null;

  private systemNodes: ChannelNodes | null = null;
  private micNodes: ChannelNodes | null = null;

  private systemEnabled = true;
  private micEnabled = false;

  private sysSmoothDb = AUDIO_METER_FLOOR_DB;
  private sysPeakDb = AUDIO_METER_FLOOR_DB;
  private sysPeakHoldFrames = 0;

  private micSmoothDb = AUDIO_METER_FLOOR_DB;
  private micPeakDb = AUDIO_METER_FLOOR_DB;
  private micPeakHoldFrames = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -6;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.12;

      this.destination = this.ctx.createMediaStreamDestination();
      this.compressor.connect(this.destination);

      // Inaudible -120dB keep-alive keeps MediaStreamDestination pumping timestamps
      // even when both channels are temporarily muted mid-recording
      const osc = this.ctx.createOscillator();
      const tinyGain = this.ctx.createGain();
      osc.frequency.value = 20;
      tinyGain.gain.value = 0.000001;
      osc.connect(tinyGain);
      tinyGain.connect(this.destination);
      osc.start();
      this.keepAliveOsc = osc;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private detachChannel(nodes: ChannelNodes | null): void {
    if (!nodes) return;
    try {
      nodes.source.disconnect();
      nodes.gain.disconnect();
      nodes.analyser.disconnect();
    } catch {
      // ignore
    }
  }

  setSystemAudioTrack(track: MediaStreamTrack | null, enabled: boolean): void {
    this.systemEnabled = enabled;
    this.detachChannel(this.systemNodes);
    this.systemNodes = null;

    if (!track || track.readyState !== 'live') {
      this.sysSmoothDb = AUDIO_METER_FLOOR_DB;
      this.sysPeakDb = AUDIO_METER_FLOOR_DB;
      return;
    }

    const ctx = this.ensureContext();
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const gain = ctx.createGain();
    gain.gain.value = enabled ? 1 : 0;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0;

    source.connect(gain);
    gain.connect(analyser);
    if (this.compressor) {
      analyser.connect(this.compressor);
    }

    this.systemNodes = {
      source,
      gain,
      analyser,
      buffer: new Float32Array(new ArrayBuffer(analyser.fftSize * 4))
    };
  }

  setMicrophoneTrack(track: MediaStreamTrack | null, enabled: boolean): void {
    this.micEnabled = enabled;
    this.detachChannel(this.micNodes);
    this.micNodes = null;

    if (!track || track.readyState !== 'live') {
      this.micSmoothDb = AUDIO_METER_FLOOR_DB;
      this.micPeakDb = AUDIO_METER_FLOOR_DB;
      return;
    }

    const ctx = this.ensureContext();
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const gain = ctx.createGain();
    gain.gain.value = enabled ? 1 : 0;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0;

    source.connect(gain);
    gain.connect(analyser);
    if (this.compressor) {
      analyser.connect(this.compressor);
    }

    this.micNodes = {
      source,
      gain,
      analyser,
      buffer: new Float32Array(new ArrayBuffer(analyser.fftSize * 4))
    };
  }

  setSystemEnabled(enabled: boolean): void {
    this.systemEnabled = enabled;
    if (this.systemNodes && this.ctx) {
      this.systemNodes.gain.gain.setTargetAtTime(enabled ? 1 : 0, this.ctx.currentTime, 0.015);
    }
  }

  setMicEnabled(enabled: boolean): void {
    this.micEnabled = enabled;
    if (this.micNodes && this.ctx) {
      this.micNodes.gain.gain.setTargetAtTime(enabled ? 1 : 0, this.ctx.currentTime, 0.015);
    }
  }

  getMixedAudioTrack(): MediaStreamTrack | null {
    if (!this.systemNodes && !this.micNodes) return null;
    this.ensureContext();
    return this.destination?.stream.getAudioTracks()[0] ?? null;
  }

  hasAnySource(): boolean {
    return Boolean(this.systemNodes || this.micNodes);
  }

  ensureResumed(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
  }

  private sampleRmsDb(nodes: ChannelNodes | null, active: boolean): number {
    if (!nodes || !active) return AUDIO_METER_FLOOR_DB;
    nodes.analyser.getFloatTimeDomainData(nodes.buffer);
    let sumSq = 0;
    for (let i = 0; i < nodes.buffer.length; i++) {
      const s = nodes.buffer[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / nodes.buffer.length);
    return rmsToDb(rms, AUDIO_METER_FLOOR_DB);
  }

  sampleLevels(): MeterLevels {
    const rawSys = this.sampleRmsDb(this.systemNodes, this.systemEnabled);
    const rawMic = this.sampleRmsDb(this.micNodes, this.micEnabled);

    // Fast attack, smooth ballistic release
    const attack = 0.65;
    const release = 0.16;

    this.sysSmoothDb =
      rawSys > this.sysSmoothDb
        ? this.sysSmoothDb + (rawSys - this.sysSmoothDb) * attack
        : this.sysSmoothDb + (rawSys - this.sysSmoothDb) * release;

    if (this.sysSmoothDb >= this.sysPeakDb) {
      this.sysPeakDb = this.sysSmoothDb;
      this.sysPeakHoldFrames = 24;
    } else if (this.sysPeakHoldFrames > 0) {
      this.sysPeakHoldFrames -= 1;
    } else {
      this.sysPeakDb = Math.max(AUDIO_METER_FLOOR_DB, this.sysPeakDb - 0.9);
    }

    this.micSmoothDb =
      rawMic > this.micSmoothDb
        ? this.micSmoothDb + (rawMic - this.micSmoothDb) * attack
        : this.micSmoothDb + (rawMic - this.micSmoothDb) * release;

    if (this.micSmoothDb >= this.micPeakDb) {
      this.micPeakDb = this.micSmoothDb;
      this.micPeakHoldFrames = 24;
    } else if (this.micPeakHoldFrames > 0) {
      this.micPeakHoldFrames -= 1;
    } else {
      this.micPeakDb = Math.max(AUDIO_METER_FLOOR_DB, this.micPeakDb - 0.9);
    }

    return {
      systemDb: this.sysSmoothDb,
      systemPeakDb: this.sysPeakDb,
      systemNorm: dbToNormalized(this.sysSmoothDb, AUDIO_METER_FLOOR_DB),
      micDb: this.micSmoothDb,
      micPeakDb: this.micPeakDb,
      micNorm: dbToNormalized(this.micSmoothDb, AUDIO_METER_FLOOR_DB)
    };
  }

  dispose(): void {
    this.detachChannel(this.systemNodes);
    this.detachChannel(this.micNodes);
    this.systemNodes = null;
    this.micNodes = null;
    if (this.keepAliveOsc) {
      try {
        this.keepAliveOsc.stop();
        this.keepAliveOsc.disconnect();
      } catch {
        // ignore
      }
      this.keepAliveOsc = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.destination = null;
    this.compressor = null;
  }
}
