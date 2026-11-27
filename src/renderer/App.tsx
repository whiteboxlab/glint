import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AUDIO_METER_FLOOR_DB, DEFAULT_CONFIG } from '../shared/constants';
import type {
  AppConfig,
  CaptureMode,
  CaptureSource,
  HotkeyRegisterResult,
  RecordingMeta,
  RecordingState,
  RegionRect,
  SystemAudioEndpointStatus,
  SystemCapabilities,
  WindowAction
} from '../shared/types';
import {
  acquireDesktopStream,
  acquireMicrophoneStream,
  listAudioInputDevices,
  stopMediaStream,
  type AudioDeviceOption
} from './engine/capture';
import { createVideoPipeline, type VideoPipelineHandle } from './engine/crop-pipeline';
import { AudioMixerEngine, type MeterLevels } from './engine/audio-mixer';
import { RecorderClient } from './engine/recorder-client';
import { playGentleTestChime } from './engine/audio-check';
import { TitleBar } from './components/TitleBar';
import { SourcePicker } from './components/SourcePicker';
import { CountdownOverlay } from './components/CountdownOverlay';
import { ConfirmDialog } from './components/Dialog';
import { ToastStack, type ToastMessage } from './components/Toast';
import {
  IconFilmLibrary,
  IconMoon,
  IconRecordCircle,
  IconSettings,
  IconSun
} from './components/Icons';
import { StudioView, type AudioCheckStatus } from './views/StudioView';
import { LibraryView } from './views/LibraryView';
import { SettingsView } from './views/SettingsView';
import { FloatingBar } from './views/FloatingBar';
import { RegionSelector } from './views/RegionSelector';
import { RegionFrame } from './views/RegionFrame';
import { SelftestView } from './views/SelftestView';

type NavTab = 'studio' | 'library' | 'settings';

const DEMO_LIBRARY: RecordingMeta[] = [
  {
    id: 'demo-1',
    filename: '产品原型交互走查_1126.mp4',
    filePath: 'D:\\Recordings\\产品原型交互走查_1126.mp4',
    sizeBytes: 19_293_798,
    durationSec: 134,
    width: 1920,
    height: 1080,
    createdAt: Date.now() - 25 * 60 * 1000
  },
  {
    id: 'demo-2',
    filename: '接口并发排查演示_1125.mp4',
    filePath: 'D:\\Recordings\\接口并发排查演示_1125.mp4',
    sizeBytes: 48_444_211,
    durationSec: 337,
    width: 2560,
    height: 1440,
    createdAt: Date.now() - 22 * 3600 * 1000
  },
  {
    id: 'demo-3',
    filename: '悬浮条动效细节_1124.mp4',
    filePath: 'D:\\Recordings\\悬浮条动效细节_1124.mp4',
    sizeBytes: 8_283_750,
    durationSec: 48,
    width: 1280,
    height: 720,
    createdAt: Date.now() - 48 * 3600 * 1000
  }
];

const DEMO_SOURCES: CaptureSource[] = [
  {
    id: 'screen:0:0',
    name: '主屏幕',
    kind: 'screen',
    displayId: '0',
    thumbnailDataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#ECEEF2"/><rect x="24" y="18" width="272" height="144" rx="8" fill="#FFFFFF" stroke="#D2D6E0"/></svg>'
      ),
    scaleFactor: 1.5
  },
  {
    id: 'window:101:0',
    name: 'Glint 工作台预览',
    kind: 'window',
    thumbnailDataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#ECEEF2"/><rect x="44" y="24" width="232" height="132" rx="8" fill="#FFFFFF" stroke="#D2D6E0"/></svg>'
      )
  }
];

const INITIAL_METERS: MeterLevels = {
  systemDb: AUDIO_METER_FLOOR_DB,
  systemPeakDb: AUDIO_METER_FLOOR_DB,
  systemNorm: 0,
  micDb: AUDIO_METER_FLOOR_DB,
  micPeakDb: AUDIO_METER_FLOOR_DB,
  micNorm: 0
};

const INITIAL_ENDPOINT_STATUS: SystemAudioEndpointStatus = {
  muted: false,
  volumePercent: 100,
  effectivelySilent: false,
  consoleId: '',
  consoleName: '',
  commId: '',
  commName: '',
  splitDevice: false
};

const INITIAL_AUDIO_CHECK: AudioCheckStatus = {
  running: false,
  system: 'idle',
  mic: 'idle'
};

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function getRoute(): string {
  const hash = window.location.hash.replace(/^#\/?/, '');
  const qIdx = hash.indexOf('?');
  return (qIdx >= 0 ? hash.slice(0, qIdx) : hash) || 'main';
}

const MainApp: React.FC = () => {
  const isBrowserDemo = !window.glint;

  const [navTab, setNavTab] = useState<NavTab>('studio');
  const [config, setConfig] = useState<AppConfig>({
    ...DEFAULT_CONFIG,
    saveDir: 'D:\\Recordings'
  });
  const [configReady, setConfigReady] = useState(isBrowserDemo);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(
    isBrowserDemo
      ? {
          ffmpegPath: 'bundled',
          ffmpegSource: 'bundled',
          hwEncoders: ['h264_nvenc'],
          platform: 'win32',
          appVersion: '1.0.0'
        }
      : null
  );
  const [isMaximized, setIsMaximized] = useState(false);

  // Capture & Preview
  const [captureMode, setCaptureMode] = useState<CaptureMode>('screen');
  const [sources, setSources] = useState<CaptureSource[]>(isBrowserDemo ? DEMO_SOURCES : []);
  const [selectedSource, setSelectedSource] = useState<CaptureSource | null>(
    isBrowserDemo ? DEMO_SOURCES[0] : null
  );
  const [regionRect, setRegionRect] = useState<RegionRect | null>(null);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [sourcePickerTab, setSourcePickerTab] = useState<'screen' | 'window'>('screen');
  const [sourcesLoading, setSourcesLoading] = useState(false);

  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const [previewSize, setPreviewSize] = useState<{ w: number; h: number }>(
    isBrowserDemo ? { w: 2560, h: 1440 } : { w: 0, h: 0 }
  );
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  // Audio & Metering
  const [micDevices, setMicDevices] = useState<AudioDeviceOption[]>([
    { deviceId: 'default', label: '系统默认麦克风' }
  ]);
  const [meters, setMeters] = useState<MeterLevels>(
    isBrowserDemo
      ? {
          systemDb: -18,
          systemPeakDb: -12,
          systemNorm: 0.66,
          micDb: AUDIO_METER_FLOOR_DB,
          micPeakDb: AUDIO_METER_FLOOR_DB,
          micNorm: 0
        }
      : INITIAL_METERS
  );
  const [audioEndpoint, setAudioEndpoint] = useState<SystemAudioEndpointStatus>(
    INITIAL_ENDPOINT_STATUS
  );
  const [audioCheck, setAudioCheck] = useState<AudioCheckStatus>(INITIAL_AUDIO_CHECK);

  // Recording Lifecycle
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [countdownLeft, setCountdownLeft] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [saveProgress, setSaveProgress] = useState(0);
  const [savePhase, setSavePhase] = useState('');

  // Library
  const [libraryItems, setLibraryItems] = useState<RecordingMeta[]>(
    isBrowserDemo ? DEMO_LIBRARY : []
  );
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [selectedLibraryId, setSelectedLibraryId] = useState<string | null>(
    isBrowserDemo ? DEMO_LIBRARY[0].id : null
  );

  // Feedback & Dialogs
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyRegisterResult>({ ok: true, failed: [] });

  // Mutable engine refs
  const rawDesktopStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const pipelineRef = useRef<VideoPipelineHandle | null>(null);
  const pipelineKeyRef = useRef<string>('');
  const mixerRef = useRef<AudioMixerEngine>(new AudioMixerEngine());
  const recorderRef = useRef<RecorderClient>(new RecorderClient());
  const countdownTimerRef = useRef<number | null>(null);
  const lastConsoleIdRef = useRef<string>('');
  const audioCheckTokenRef = useRef<number>(0);
  const audioCheckResetTimerRef = useRef<number | null>(null);

  // Latest state refs for remote hotkey & floating-bar actions
  const stateRef = useRef({
    recordingState,
    config,
    captureMode,
    selectedSource,
    regionRect,
    audioEndpoint
  });
  stateRef.current = {
    recordingState,
    config,
    captureMode,
    selectedSource,
    regionRect,
    audioEndpoint
  };

  const pushToast = useCallback(
    (
      text: string,
      tone: ToastMessage['tone'] = 'info',
      action?: { label: string; onClick: () => void }
    ) => {
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [
        ...prev.slice(-3),
        { id, text, tone, actionLabel: action?.label, onAction: action?.onClick }
      ]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Apply theme attribute to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', config.theme);
  }, [config.theme]);

  // Initial load: config, capabilities, sources, library, audio devices
  const refreshLibrary = useCallback(
    async (preferFilePath?: string): Promise<RecordingMeta[]> => {
      if (!window.glint) return DEMO_LIBRARY;
      setLibraryLoading(true);
      try {
        const list = await window.glint.listLibrary();
        setLibraryItems(list);
        setSelectedLibraryId((prev) => {
          if (preferFilePath) {
            const matched = list.find((i) => i.filePath === preferFilePath);
            if (matched) return matched.id;
          }
          if (prev && list.some((i) => i.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
        return list;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '读取录像目录失败', 'error');
        return [];
      } finally {
        setLibraryLoading(false);
      }
    },
    [pushToast]
  );

  const refreshSources = useCallback(
    async (filter: 'all' | 'screen' | 'window' = 'all'): Promise<CaptureSource[]> => {
      if (!window.glint) return DEMO_SOURCES;
      setSourcesLoading(true);
      try {
        const fetched = await window.glint.listSources(filter);
        setSources((prev) => {
          if (filter === 'all') return fetched;
          const kept = prev.filter((s) => s.kind !== filter);
          return filter === 'screen' ? [...fetched, ...kept] : [...kept, ...fetched];
        });
        return fetched;
      } catch {
        pushToast('获取可用屏幕和窗口失败', 'error');
        return [];
      } finally {
        setSourcesLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    if (!window.glint) return;
    let mounted = true;

    void (async () => {
      try {
        const [cfg, caps, maxState, screenSources, devices, hkStatus] = await Promise.all([
          window.glint!.getConfig(),
          window.glint!.getCapabilities(),
          window.glint!.windowIsMaximized(),
          window.glint!.listSources('screen'),
          listAudioInputDevices(),
          window.glint!.getHotkeyStatus()
        ]);
        if (!mounted) return;
        setConfig(cfg);
        setCapabilities(caps);
        setIsMaximized(maxState);
        setSources(screenSources);
        setMicDevices(devices);
        setHotkeyStatus(hkStatus);

        const defaultScreen =
          screenSources.find((s) => s.kind === 'screen') || screenSources[0] || null;
        setSelectedSource(defaultScreen);
        setConfigReady(true);

        // Pre-warm window thumbnails & library quietly after first screen frame is up
        void refreshLibrary();
        window.setTimeout(() => {
          if (mounted) void refreshSources('window');
        }, 650);
      } catch (err) {
        if (mounted) {
          setConfigReady(true);
          pushToast(err instanceof Error ? err.message : '初始化配置失败', 'error');
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, [pushToast, refreshLibrary, refreshSources]);

  // Rebuild cropped/scaled video pipeline only when effective transform parameters actually change
  const rebuildVideoPipeline = useCallback(
    (
      rawStream: MediaStream | null,
      mode: CaptureMode,
      region: RegionRect | null,
      resolution: AppConfig['resolution'],
      fps: number,
      force = false
    ) => {
      if (!rawStream) {
        pipelineRef.current?.dispose();
        pipelineRef.current = null;
        pipelineKeyRef.current = '';
        setPreviewStream(null);
        setPreviewSize({ w: 0, h: 0 });
        return;
      }

      const vTrack = rawStream.getVideoTracks()[0];
      if (!vTrack || vTrack.readyState !== 'live') {
        pipelineRef.current?.dispose();
        pipelineRef.current = null;
        pipelineKeyRef.current = '';
        setPreviewStream(null);
        return;
      }

      const activeRegion = mode === 'region' ? region : null;
      const regionKey = activeRegion
        ? `${activeRegion.displayId}:${activeRegion.x},${activeRegion.y},${activeRegion.width}x${activeRegion.height}`
        : 'full';
      const nextKey = `${vTrack.id}|${regionKey}|${resolution}|${fps}`;

      if (!force && pipelineKeyRef.current === nextKey && pipelineRef.current) {
        return;
      }

      pipelineRef.current?.dispose();
      pipelineRef.current = null;
      pipelineKeyRef.current = nextKey;

      const pipe = createVideoPipeline({
        sourceTrack: vTrack,
        region: activeRegion,
        resolution,
        fps
      });
      pipelineRef.current = pipe;
      setPreviewStream(pipe.stream);
      setPreviewSize({ w: pipe.outputWidth, h: pipe.outputHeight });
    },
    []
  );

  // Acquire live preview stream whenever source or required system audio changes (only while idle)
  const connectDesktopPreview = useCallback(
    async (
      source: CaptureSource | null,
      withSystemAudio: boolean,
      mode: CaptureMode,
      region: RegionRect | null,
      resolution: AppConfig['resolution'],
      fps: number
    ) => {
      if (!window.glint || !source) return;
      setPreviewError(null);

      // Tear down old desktop stream cleanly
      pipelineRef.current?.dispose();
      pipelineRef.current = null;
      stopMediaStream(rawDesktopStreamRef.current);
      rawDesktopStreamRef.current = null;

      try {
        const res = await acquireDesktopStream({
          sourceId: source.id,
          withSystemAudio,
          fps
        });
        rawDesktopStreamRef.current = res.stream;

        const sysTrack = res.stream.getAudioTracks()[0] ?? null;
        mixerRef.current.setSystemAudioTrack(sysTrack, withSystemAudio);

        const vTrack = res.stream.getVideoTracks()[0];
        if (vTrack) {
          vTrack.onended = () => {
            if (stateRef.current.recordingState === 'idle') {
              setPreviewStream(null);
              setPreviewError('画面源已关闭，请重新选择');
            }
          };
        }

        rebuildVideoPipeline(res.stream, mode, region, resolution, fps, true);
      } catch (err) {
        setPreviewStream(null);
        setPreviewError(err instanceof Error ? err.message : '无法捕获所选画面');
      }
    },
    [rebuildVideoPipeline]
  );

  // Trigger desktop preview connection once config & initial source are ready
  useEffect(() => {
    if (!configReady || isBrowserDemo || !selectedSource) return;
    if (stateRef.current.recordingState !== 'idle') return;
    void connectDesktopPreview(
      selectedSource,
      config.systemAudio,
      captureMode,
      regionRect,
      config.resolution,
      config.fps
    );
  }, [
    configReady,
    isBrowserDemo,
    selectedSource?.id,
    config.fps,
    reconnectNonce
  ]);

  // Re-wire crop/scale pipeline when region or resolution changes (no need to re-request desktop stream!)
  useEffect(() => {
    if (!configReady || isBrowserDemo) return;
    if (stateRef.current.recordingState !== 'idle') return;
    if (rawDesktopStreamRef.current) {
      rebuildVideoPipeline(
        rawDesktopStreamRef.current,
        captureMode,
        regionRect,
        config.resolution,
        config.fps
      );
    }
  }, [captureMode, regionRect, config.resolution, config.fps, configReady, isBrowserDemo, rebuildVideoPipeline]);

  // Manage microphone stream lifecycle
  useEffect(() => {
    if (!configReady || isBrowserDemo) return;
    let cancelled = false;

    const syncMic = async () => {
      if (!config.micAudio) {
        mixerRef.current.setMicEnabled(false);
        if (stateRef.current.recordingState === 'idle') {
          mixerRef.current.setMicrophoneTrack(null, false);
          stopMediaStream(micStreamRef.current);
          micStreamRef.current = null;
        }
        return;
      }

      // If already holding a live mic track during recording, just unmute seamlessly
      if (micStreamRef.current && stateRef.current.recordingState !== 'idle') {
        mixerRef.current.setMicEnabled(true);
        return;
      }

      stopMediaStream(micStreamRef.current);
      micStreamRef.current = null;

      try {
        const stream = await acquireMicrophoneStream({
          deviceId: config.micDeviceId,
          noiseSuppression: config.micNoiseSuppression
        });
        if (cancelled) {
          stopMediaStream(stream);
          return;
        }
        micStreamRef.current = stream;
        const micTrack = stream.getAudioTracks()[0] ?? null;
        mixerRef.current.setMicrophoneTrack(micTrack, true);

        // Refresh device labels now that mic permission is granted
        const devices = await listAudioInputDevices();
        if (!cancelled) setMicDevices(devices);
      } catch {
        if (!cancelled) {
          pushToast('无法打开麦克风，请检查系统麦克风权限或设备连接', 'error');
          setConfig((prev) => ({ ...prev, micAudio: false }));
          void window.glint?.updateConfig({ micAudio: false });
        }
      }
    };

    void syncMic();
    return () => {
      cancelled = true;
    };
  }, [configReady, isBrowserDemo, config.micAudio, config.micDeviceId, config.micNoiseSuppression, pushToast]);

  // Monitor Windows CoreAudio default/communications endpoints & auto-reconnect on headphone swap
  useEffect(() => {
    if (!window.glint || !configReady) return;
    let active = true;

    const pollAudioEndpoint = async () => {
      if (!active) return;
      try {
        const status = await window.glint!.getSystemAudioStatus();
        if (!active) return;
        setAudioEndpoint(status);

        const prevId = lastConsoleIdRef.current;
        if (status.consoleId) {
          lastConsoleIdRef.current = status.consoleId;
        }

        // Auto-adapt when user plugs/unplugs headphones or switches Windows playback device
        if (prevId && status.consoleId && prevId !== status.consoleId) {
          void listAudioInputDevices().then((devs) => {
            if (active) setMicDevices(devs);
          });
          const st = stateRef.current;
          if (st.recordingState === 'idle' && st.config.systemAudio && st.selectedSource) {
            void connectDesktopPreview(
              st.selectedSource,
              true,
              st.captureMode,
              st.regionRect,
              st.config.resolution,
              st.config.fps
            );
            const label = status.consoleName ? `（${status.consoleName}）` : '';
            pushToast(`音频输出已切换${label}，系统声音已自动适配`, 'info');
          }
        }
      } catch {
        // ignore transient query error
      }
    };

    void pollAudioEndpoint();
    const timer = window.setInterval(() => void pollAudioEndpoint(), 2600);

    const onDeviceChange = () => {
      void listAudioInputDevices().then((devs) => {
        if (active) setMicDevices(devs);
      });
      void pollAudioEndpoint();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    return () => {
      active = false;
      window.clearInterval(timer);
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
    };
  }, [configReady, connectDesktopPreview, pushToast]);

  // Continuous 20Hz metering + timer + FloatingBar state sync
  useEffect(() => {
    if (isBrowserDemo) return;
    const timer = window.setInterval(() => {
      const lvl = mixerRef.current.sampleLevels();
      setMeters(lvl);

      const st = stateRef.current;
      const nextElapsed =
        st.recordingState === 'recording' || st.recordingState === 'paused'
          ? recorderRef.current.getElapsedMs()
          : 0;
      if (st.recordingState === 'recording' || st.recordingState === 'paused') {
        setElapsedMs(nextElapsed);
      }

      window.glint?.pushSyncState({
        state: st.recordingState,
        elapsedMs: nextElapsed,
        countdownLeft,
        systemAudio: st.config.systemAudio,
        micAudio: st.config.micAudio,
        systemMasterMuted: st.audioEndpoint.effectivelySilent,
        systemLevel: lvl.systemNorm,
        micLevel: lvl.micNorm,
        saveProgress,
        savePhase
      });
    }, 65);
    return () => window.clearInterval(timer);
  }, [isBrowserDemo, countdownLeft, saveProgress, savePhase]);

  // Cleanup media resources on unmount
  useEffect(() => {
    return () => {
      audioCheckTokenRef.current += 1;
      if (audioCheckResetTimerRef.current) window.clearTimeout(audioCheckResetTimerRef.current);
      if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
      pipelineRef.current?.dispose();
      mixerRef.current.dispose();
      stopMediaStream(rawDesktopStreamRef.current);
      stopMediaStream(micStreamRef.current);
    };
  }, []);

  const cancelAudioCheck = useCallback(() => {
    audioCheckTokenRef.current += 1;
    if (audioCheckResetTimerRef.current) {
      window.clearTimeout(audioCheckResetTimerRef.current);
      audioCheckResetTimerRef.current = null;
    }
    setAudioCheck(INITIAL_AUDIO_CHECK);
  }, []);

  const runAudioCheck = useCallback(async () => {
    if (audioCheck.running) {
      cancelAudioCheck();
      return;
    }

    const st = stateRef.current;
    if (st.recordingState !== 'idle') return;
    if (!st.config.systemAudio && !st.config.micAudio) {
      pushToast('请先开启系统声音或麦克风再试音', 'info');
      return;
    }

    if (audioCheckResetTimerRef.current) {
      window.clearTimeout(audioCheckResetTimerRef.current);
      audioCheckResetTimerRef.current = null;
    }

    const token = ++audioCheckTokenRef.current;

    if (isBrowserDemo) {
      setAudioCheck({
        running: false,
        system: st.config.systemAudio ? 'ok' : 'idle',
        mic: st.config.micAudio ? 'ok' : 'idle'
      });
      return;
    }

    let sysState: AudioCheckStatus['system'] = 'idle';
    let micState: AudioCheckStatus['mic'] = 'idle';

    // Always pull live OS audio status first so we never rely on stale cached mute state
    let liveEndpoint = stateRef.current.audioEndpoint;
    if (window.glint && st.config.systemAudio) {
      try {
        liveEndpoint = await window.glint.getSystemAudioStatus();
        if (audioCheckTokenRef.current !== token) return;
        setAudioEndpoint(liveEndpoint);
      } catch {
        // fall back to last known status
      }
    }

    // 1. Test system loopback with gentle chime (skip immediately if OS is muted or at 0% volume)
    if (st.config.systemAudio) {
      if (liveEndpoint.effectivelySilent) {
        sysState = 'fail';
        pushToast(
          liveEndpoint.muted
            ? '电脑当前已静音，请先取消系统静音后再测试系统声音'
            : '电脑系统音量为 0%，请先调高音量后再测试系统声音',
          'error'
        );
        setAudioCheck({ running: Boolean(st.config.micAudio), system: sysState, mic: 'idle' });
      } else {
        sysState = 'testing';
        setAudioCheck({ running: true, system: 'testing', mic: 'idle' });

        let peakSysDb = AUDIO_METER_FLOOR_DB;
        let stoppedSampling = false;
        const sampleLoop = (async () => {
          while (!stoppedSampling && audioCheckTokenRef.current === token) {
            const lvl = mixerRef.current.sampleLevels();
            if (lvl.systemDb > peakSysDb) peakSysDb = lvl.systemDb;
            await sleepMs(45);
          }
        })();

        try {
          await playGentleTestChime();
          await sleepMs(260);
        } catch {
          // ignore audio playback error
        }
        stoppedSampling = true;
        await sampleLoop;

        if (audioCheckTokenRef.current !== token) return;

        if (peakSysDb > -44) {
          sysState = 'ok';
        } else {
          sysState = 'fail';
          if (liveEndpoint.splitDevice) {
            pushToast(
              `系统音未收到信号：当前通话输出（${liveEndpoint.commName || '耳机通话'}）与默认输出不一致`,
              'error'
            );
          } else {
            pushToast('未收到系统声音，已尝试自动重连输出设备，请确认耳机为系统默认播放设备', 'error');
            if (st.selectedSource) {
              void connectDesktopPreview(
                st.selectedSource,
                true,
                st.captureMode,
                st.regionRect,
                st.config.resolution,
                st.config.fps
              );
            }
          }
        }
        setAudioCheck({ running: Boolean(st.config.micAudio), system: sysState, mic: 'idle' });
      }
    }

    // 2. Test microphone by listening briefly for voice input (auto-completes immediately when heard)
    if (st.config.micAudio && audioCheckTokenRef.current === token) {
      micState = 'listening';
      setAudioCheck({ running: true, system: sysState, mic: 'listening' });

      let heardMic = false;
      const deadline = Date.now() + 3400;
      while (Date.now() < deadline && audioCheckTokenRef.current === token) {
        const lvl = mixerRef.current.sampleLevels();
        if (lvl.micDb > -42) {
          heardMic = true;
          break;
        }
        await sleepMs(60);
      }

      if (audioCheckTokenRef.current !== token) return;
      micState = heardMic ? 'ok' : 'fail';
      if (!heardMic) {
        pushToast('未检测到麦克风声音，请靠近麦克风说话或切换输入设备', 'error');
      }
    }

    if (audioCheckTokenRef.current !== token) return;
    setAudioCheck({ running: false, system: sysState, mic: micState });

    const allCheckedOk =
      (!st.config.systemAudio || sysState === 'ok') &&
      (!st.config.micAudio || micState === 'ok');
    if (allCheckedOk) {
      const label =
        st.config.systemAudio && st.config.micAudio
          ? '系统声音与麦克风均已收音，可以放心开始录制'
          : st.config.systemAudio
            ? '系统声音已收音，可以放心开始录制'
            : '麦克风已收音，可以放心开始录制';
      pushToast(label, 'success');
    }

    audioCheckResetTimerRef.current = window.setTimeout(() => {
      if (audioCheckTokenRef.current === token) {
        setAudioCheck(INITIAL_AUDIO_CHECK);
      }
    }, 5000);
  }, [audioCheck.running, cancelAudioCheck, connectDesktopPreview, isBrowserDemo, pushToast]);

  const updateConfig = useCallback(async (patch: Partial<AppConfig>) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      hotkeys: patch.hotkeys ? { ...prev.hotkeys, ...patch.hotkeys } : prev.hotkeys
    }));
    if (window.glint) {
      const updated = await window.glint.updateConfig(patch);
      setConfig(updated);
    }
  }, []);

  const toggleSystemAudio = useCallback(() => {
    const st = stateRef.current;
    const next = !st.config.systemAudio;
    void updateConfig({ systemAudio: next });

    if (st.recordingState === 'recording' || st.recordingState === 'paused') {
      mixerRef.current.setSystemEnabled(next);
      return;
    }

    const hasTrack = (rawDesktopStreamRef.current?.getAudioTracks().length ?? 0) > 0;
    if (next && !hasTrack && st.selectedSource) {
      void connectDesktopPreview(
        st.selectedSource,
        true,
        st.captureMode,
        st.regionRect,
        st.config.resolution,
        st.config.fps
      );
    } else {
      mixerRef.current.setSystemEnabled(next);
    }
  }, [updateConfig, connectDesktopPreview]);

  const toggleMicAudio = useCallback(() => {
    const next = !stateRef.current.config.micAudio;
    void updateConfig({ micAudio: next });
  }, [updateConfig]);

  // Begin actual MediaRecorder after countdown completes
  const beginCaptureNow = useCallback(async () => {
    const st = stateRef.current;
    if (!window.glint) {
      pushToast('演示模式仅用于界面预览', 'info');
      return;
    }

    setRecordingState('starting');
    try {
      const videoTrack = pipelineRef.current?.stream.getVideoTracks()[0];
      if (!videoTrack || videoTrack.readyState !== 'live') {
        throw new Error('当前预览画面不可用，请重新选择录制源');
      }

      const mixedAudioTrack =
        st.config.systemAudio || st.config.micAudio
          ? mixerRef.current.getMixedAudioTrack()
          : null;

      const composedStream = new MediaStream(
        mixedAudioTrack ? [videoTrack, mixedAudioTrack] : [videoTrack]
      );

      await recorderRef.current.start({
        stream: composedStream,
        resolution: st.config.resolution,
        fps: st.config.fps,
        hasAudio: Boolean(mixedAudioTrack)
      });

      setElapsedMs(0);
      setRecordingState('recording');

      if (st.captureMode === 'region' && st.regionRect && st.config.showRegionFrame) {
        await window.glint.showRegionFrame(st.regionRect, true);
      }

      if (st.config.autoHideMainWindow) {
        await window.glint.windowHideToBar();
      } else {
        await window.glint.floatingBarShow();
      }
    } catch (err) {
      setRecordingState('idle');
      pushToast(err instanceof Error ? err.message : '启动录制失败', 'error');
    }
  }, [pushToast]);

  const startRecording = useCallback(() => {
    const st = stateRef.current;
    if (st.recordingState !== 'idle') return;
    cancelAudioCheck();

    if (st.captureMode === 'region' && !st.regionRect) {
      pushToast('请先框选需要录制的屏幕区域', 'info');
      void window.glint?.startRegionSelect();
      return;
    }

    // Non-blocking heads-up if recording starts while OS speaker is muted or 0%
    if (st.config.systemAudio && st.audioEndpoint.effectivelySilent) {
      pushToast(
        st.audioEndpoint.muted
          ? '提示：电脑当前已静音，恢复音量后可正常收录系统声音'
          : '提示：电脑音量为 0%，调高音量后可正常收录系统声音',
        'info'
      );
    }

    if (st.config.countdown > 0 && window.glint) {
      setRecordingState('countdown');
      let left = st.config.countdown;
      setCountdownLeft(left);
      countdownTimerRef.current = window.setInterval(() => {
        left -= 1;
        if (left <= 0) {
          if (countdownTimerRef.current) {
            window.clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
          }
          setCountdownLeft(0);
          void beginCaptureNow();
        } else {
          setCountdownLeft(left);
        }
      }, 1000);
    } else {
      void beginCaptureNow();
    }
  }, [beginCaptureNow, cancelAudioCheck, pushToast]);

  const cancelCountdown = useCallback(() => {
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdownLeft(0);
    setRecordingState('idle');
  }, []);

  const pauseResume = useCallback(() => {
    const st = stateRef.current.recordingState;
    if (st === 'recording') {
      recorderRef.current.pause();
      setRecordingState('paused');
    } else if (st === 'paused') {
      recorderRef.current.resume();
      setRecordingState('recording');
    }
  }, []);

  const stopAndSave = useCallback(async () => {
    const st = stateRef.current.recordingState;
    if (st !== 'recording' && st !== 'paused') return;

    setRecordingState('saving');
    setSaveProgress(8);
    setSavePhase('正在整理录制流');
    await window.glint?.hideRegionFrame();

    const result = await recorderRef.current.stopAndSave();

    setRecordingState('idle');
    setElapsedMs(0);
    setSaveProgress(0);
    setSavePhase('');
    await window.glint?.floatingBarHide();
    await window.glint?.windowShowMain();

    if (result.ok && result.filePath) {
      await refreshLibrary(result.filePath);
      setNavTab('library');
      const modeTag = result.fastRemux ? '极速直出' : '已保存';
      pushToast(`${modeTag} ${result.filename}`, 'success');
    } else {
      pushToast(result.error || '保存录像失败', 'error');
    }
  }, [pushToast, refreshLibrary]);

  const discardRecording = useCallback(async () => {
    await window.glint?.hideRegionFrame();
    await recorderRef.current.discard();
    setRecordingState('idle');
    setElapsedMs(0);
    await window.glint?.floatingBarHide();
    await window.glint?.windowShowMain();
    pushToast('已放弃本次录制', 'info');
  }, [pushToast]);

  const startRegionSelect = useCallback(async () => {
    if (!window.glint) {
      pushToast('桌面端支持全屏拖拽框选录制区域', 'info');
      return;
    }
    if (stateRef.current.recordingState !== 'idle') return;
    const displayId = stateRef.current.selectedSource?.displayId;
    await window.glint.startRegionSelect({
      displayId,
      initialRect: stateRef.current.regionRect
    });
  }, [pushToast]);

  const changeCaptureMode = useCallback(
    (mode: CaptureMode) => {
      if (stateRef.current.recordingState !== 'idle') return;

      if (mode === 'window') {
        if (selectedSource?.kind === 'window') {
          setCaptureMode('window');
        } else {
          // Open picker immediately (0ms lag, zero preview flicker); refresh thumbnails in background
          setSourcePickerTab('window');
          setSourcePickerOpen(true);
          void refreshSources('window');
        }
        return;
      }

      if (mode === 'screen') {
        setCaptureMode('screen');
        const firstScreen = sources.find((s) => s.kind === 'screen');
        if (firstScreen && selectedSource?.kind !== 'screen') {
          setSelectedSource(firstScreen);
        } else if (!firstScreen) {
          void refreshSources('screen').then((list) => {
            if (list[0]) setSelectedSource(list[0]);
          });
        }
        return;
      }

      if (mode === 'region') {
        if (!regionRect) {
          // Launch pre-warmed region overlay directly without perturbing current preview
          void startRegionSelect();
        } else {
          setCaptureMode('region');
          const matchedScreen = sources.find(
            (s) => s.kind === 'screen' && s.displayId === regionRect.displayId
          );
          if (matchedScreen && matchedScreen.id !== selectedSource?.id) {
            setSelectedSource(matchedScreen);
          }
        }
      }
    },
    [refreshSources, selectedSource, sources, regionRect, startRegionSelect]
  );

  // Subscribe to IPC events from main process / floating bar / hotkeys / region overlay
  useEffect(() => {
    if (!window.glint) return;

    const unsubProgress = window.glint.onSaveProgress(({ percent, phase }) => {
      setSaveProgress(percent);
      setSavePhase(phase);
    });

    const unsubMax = window.glint.onWindowMaximizedChange((maximized) => {
      setIsMaximized(maximized);
    });

    const unsubRecover = window.glint.onCaptureRecover(async () => {
      mixerRef.current.ensureResumed();
      const st = stateRef.current;
      if (st.recordingState !== 'idle') return;

      // Refresh live screen/window list and reconnect stale DXGI/WGC stream after hibernate/unlock
      const list = await refreshSources(st.captureMode === 'window' ? 'window' : 'screen');
      const cur = st.selectedSource;
      if (cur && list.some((s) => s.id === cur.id)) {
        setReconnectNonce((n) => n + 1);
      } else {
        const fallback = list.find((s) => s.kind === 'screen') || list[0] || null;
        if (fallback) {
          setSelectedSource(fallback);
          setReconnectNonce((n) => n + 1);
        }
      }

      // Also restore microphone track if Windows closed the audio device during hibernate
      if (st.config.micAudio) {
        const micTrack = micStreamRef.current?.getAudioTracks()[0];
        if (!micTrack || micTrack.readyState !== 'live') {
          stopMediaStream(micStreamRef.current);
          micStreamRef.current = null;
          try {
            const freshMic = await acquireMicrophoneStream({
              deviceId: st.config.micDeviceId,
              noiseSuppression: st.config.micNoiseSuppression
            });
            micStreamRef.current = freshMic;
            mixerRef.current.setMicrophoneTrack(freshMic.getAudioTracks()[0] ?? null, true);
          } catch {
            // ignore if mic unplugged
          }
        }
      }
    });

    const unsubHotkey = window.glint.onHotkeyStatus((res) => {
      setHotkeyStatus(res);
      if (!res.ok && res.failed.length > 0) {
        const first = res.failed[0];
        pushToast(`快捷键 ${first.accelerator} 注册失败：${first.reason}`, 'error', {
          label: '去修改',
          onClick: () => setNavTab('settings')
        });
      }
    });

    const unsubRegion = window.glint.onRegionSelected(async (rect) => {
      if (!rect) return;
      setRegionRect(rect);
      setCaptureMode('region');

      // Reuse already-selected screen source seamlessly if it matches target display
      const cur = stateRef.current.selectedSource;
      if (cur && cur.kind === 'screen' && cur.displayId === rect.displayId) {
        return;
      }

      const list = await refreshSources('screen');
      const targetScreen =
        list.find((s) => s.kind === 'screen' && s.displayId === rect.displayId) ||
        list.find((s) => s.kind === 'screen');
      if (targetScreen) {
        setSelectedSource(targetScreen);
      }
    });

    const unsubAction = window.glint.onRemoteAction((action: WindowAction) => {
      const curState = stateRef.current.recordingState;
      if (action === 'toggle-record') {
        if (curState === 'idle') startRecording();
        else if (curState === 'countdown') cancelCountdown();
        else if (curState === 'recording' || curState === 'paused') void stopAndSave();
      } else if (action === 'pause-resume') {
        pauseResume();
      } else if (action === 'stop-save') {
        void stopAndSave();
      } else if (action === 'toggle-sys-audio') {
        toggleSystemAudio();
      } else if (action === 'toggle-mic-audio') {
        toggleMicAudio();
      } else if (action === 'select-region') {
        void startRegionSelect();
      }
    });

    return () => {
      unsubProgress();
      unsubMax();
      unsubRecover();
      unsubHotkey();
      unsubRegion();
      unsubAction();
    };
  }, [
    pushToast,
    refreshSources,
    startRecording,
    cancelCountdown,
    stopAndSave,
    pauseResume,
    toggleSystemAudio,
    toggleMicAudio,
    startRegionSelect
  ]);

  const handleCloseWindow = () => {
    if (recordingState === 'recording' || recordingState === 'paused') {
      setCloseConfirmOpen(true);
      return;
    }
    void window.glint?.windowClose();
  };

  return (
    <div className="app-shell">
      <TitleBar
        recordingState={recordingState}
        elapsedMs={elapsedMs}
        isMaximized={isMaximized}
        onMinimize={() => void window.glint?.windowMinimize()}
        onMaximizeToggle={async () => {
          const next = await window.glint?.windowMaximizeToggle();
          if (typeof next === 'boolean') setIsMaximized(next);
        }}
        onClose={handleCloseWindow}
      />

      <div className="workspace-body">
        {/* Left Navigation Sidebar */}
        <nav className="sidebar" aria-label="主导航">
          <div className="nav-group">
            <button
              type="button"
              className={`nav-item${navTab === 'studio' ? ' active' : ''}`}
              onClick={() => setNavTab('studio')}
            >
              <IconRecordCircle size={16} />
              <span>录制</span>
            </button>
            <button
              type="button"
              className={`nav-item${navTab === 'library' ? ' active' : ''}`}
              onClick={() => {
                setNavTab('library');
                void refreshLibrary();
              }}
            >
              <IconFilmLibrary size={16} />
              <span>录像库</span>
              {libraryItems.length > 0 && (
                <span className="nav-count tabular-nums">{libraryItems.length}</span>
              )}
            </button>
            <button
              type="button"
              className={`nav-item${navTab === 'settings' ? ' active' : ''}`}
              onClick={() => setNavTab('settings')}
            >
              <IconSettings size={16} />
              <span>设置</span>
            </button>
          </div>

          <div className="sidebar-footer">
            <button
              type="button"
              className="sidebar-util-btn"
              onClick={() =>
                void updateConfig({ theme: config.theme === 'light' ? 'dark' : 'light' })
              }
            >
              {config.theme === 'light' ? <IconMoon size={15} /> : <IconSun size={15} />}
              <span>{config.theme === 'light' ? '深色外观' : '浅色外观'}</span>
            </button>
          </div>
        </nav>

        {/* Main Content Area */}
        <main className="main-stage">
          {navTab === 'studio' && (
            <StudioView
              config={config}
              captureMode={captureMode}
              selectedSource={selectedSource}
              regionRect={regionRect}
              previewStream={previewStream}
              previewWidth={previewSize.w}
              previewHeight={previewSize.h}
              previewError={previewError}
              isBrowserDemo={isBrowserDemo}
              recordingState={recordingState}
              elapsedMs={elapsedMs}
              saveProgress={saveProgress}
              savePhase={savePhase}
              meters={meters}
              audioEndpoint={audioEndpoint}
              audioCheck={audioCheck}
              toggleHotkeyConflict={
                hotkeyStatus.failed.find((f) => f.action === 'toggleRecord')?.reason || null
              }
              micDevices={micDevices}
              onChangeMode={(m) => changeCaptureMode(m)}
              onOpenSourcePicker={(tab) => {
                setSourcePickerTab(tab);
                setSourcePickerOpen(true);
                void refreshSources(tab);
              }}
              onStartRegionSelect={() => void startRegionSelect()}
              onUpdateConfig={(patch) => void updateConfig(patch)}
              onToggleSystemAudio={toggleSystemAudio}
              onToggleMicAudio={toggleMicAudio}
              onRunAudioCheck={() => void runAudioCheck()}
              onOpenSettings={() => setNavTab('settings')}
              onPickSaveDir={async () => {
                const picked = await window.glint?.pickSaveDir();
                if (picked) {
                  setConfig((prev) => ({ ...prev, saveDir: picked }));
                  pushToast('保存目录已更新', 'success');
                  void refreshLibrary();
                }
              }}
              onOpenSaveDir={() => void window.glint?.openSaveDir()}
              onHideToFloatingBar={() => void window.glint?.windowHideToBar()}
              onStartRecord={startRecording}
              onPauseResume={pauseResume}
              onStopSave={() => void stopAndSave()}
              onDiscardRecord={() => void discardRecording()}
            />
          )}

          {navTab === 'library' && (
            <LibraryView
              items={libraryItems}
              loading={libraryLoading}
              selectedId={selectedLibraryId}
              onSelect={setSelectedLibraryId}
              onRefresh={() => void refreshLibrary()}
              onOpenSaveDir={() => void window.glint?.openSaveDir()}
              onOpenExternal={(p) => void window.glint?.openRecordingFile(p)}
              onReveal={(p) => void window.glint?.revealRecording(p)}
              onCopyPath={(p) => {
                void window.glint?.copyFilePath(p);
                pushToast('已复制文件路径', 'success');
              }}
              onRename={async (filePath, newName) => {
                if (!window.glint) return;
                const res = await window.glint.renameRecording(filePath, newName);
                if (res.ok) {
                  pushToast(`已重命名为 ${res.newFilename}`, 'success');
                  await refreshLibrary();
                } else {
                  pushToast(res.error || '重命名失败', 'error');
                }
              }}
              onTrash={async (filePath) => {
                if (!window.glint) return;
                const res = await window.glint.trashRecording(filePath);
                if (res.ok) {
                  pushToast('已移入系统回收站', 'info');
                  await refreshLibrary();
                } else {
                  pushToast(res.error || '移入回收站失败', 'error');
                }
              }}
            />
          )}

          {navTab === 'settings' && (
            <SettingsView
              config={config}
              capabilities={capabilities}
              hotkeyStatus={hotkeyStatus}
              onUpdateConfig={(patch) => void updateConfig(patch)}
              onPickSaveDir={async () => {
                const picked = await window.glint?.pickSaveDir();
                if (picked) {
                  setConfig((prev) => ({ ...prev, saveDir: picked }));
                  pushToast('默认保存目录已更新', 'success');
                }
              }}
              onResetHotkeys={async () => {
                if (window.glint) {
                  const next = await window.glint.resetHotkeys();
                  setConfig(next);
                  pushToast('全局快捷键已恢复默认', 'success');
                }
              }}
            />
          )}
        </main>
      </div>

      <SourcePicker
        open={sourcePickerOpen}
        initialTab={sourcePickerTab}
        sources={sources}
        selectedId={selectedSource?.id ?? null}
        loading={sourcesLoading}
        onRefresh={(kind) => void refreshSources(kind || sourcePickerTab)}
        onSelect={(src) => {
          setSelectedSource(src);
          setCaptureMode(src.kind === 'window' ? 'window' : 'screen');
          setReconnectNonce((n) => n + 1);
        }}
        onClose={() => setSourcePickerOpen(false)}
      />

      <CountdownOverlay secondsLeft={countdownLeft} onCancel={cancelCountdown} />

      <ConfirmDialog
        open={closeConfirmOpen}
        title="正在录制中"
        description="关闭窗口将会停止当前录制。你可以先保存视频，或直接放弃并退出。"
        confirmLabel="保存并退出"
        cancelLabel="继续录制"
        onCancel={() => setCloseConfirmOpen(false)}
        onConfirm={async () => {
          setCloseConfirmOpen(false);
          await stopAndSave();
          await window.glint?.windowClose();
        }}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};

export const App: React.FC = () => {
  const [route, setRoute] = useState(getRoute);

  useEffect(() => {
    const onHash = () => setRoute(getRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (route === 'floating-bar') return <FloatingBar />;
  if (route === 'region-selector') return <RegionSelector />;
  if (route === 'region-frame') return <RegionFrame />;
  if (route === 'selftest') return <SelftestView />;
  return <MainApp />;
};
