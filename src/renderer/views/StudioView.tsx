import React, { useEffect, useRef } from 'react';
import {
  clampPreviewAspect,
  formatAccelerator,
  formatDuration
} from '../../shared/utils';
import type {
  AppConfig,
  CaptureMode,
  CaptureSource,
  CountdownSeconds,
  FrameRateOption,
  RecordingState,
  RegionRect,
  ResolutionPreset,
  SystemAudioEndpointStatus
} from '../../shared/types';
import type { AudioDeviceOption } from '../engine/capture';
import type { MeterLevels } from '../engine/audio-mixer';
import { AudioMeter } from '../components/AudioMeter';

export type AudioChannelCheckState = 'idle' | 'testing' | 'listening' | 'ok' | 'fail';

export interface AudioCheckStatus {
  running: boolean;
  system: AudioChannelCheckState;
  mic: AudioChannelCheckState;
}
import {
  IconAppWindow,
  IconCrop,
  IconFolder,
  IconMic,
  IconMonitor,
  IconPause,
  IconPillBar,
  IconPlay,
  IconSpeaker
} from '../components/Icons';
import { SelectMenu } from '../components/SelectMenu';
import { Tooltip } from '../components/Tooltip';

interface StudioViewProps {
  config: AppConfig;
  captureMode: CaptureMode;
  selectedSource: CaptureSource | null;
  regionRect: RegionRect | null;
  previewStream: MediaStream | null;
  previewWidth: number;
  previewHeight: number;
  previewError: string | null;
  isBrowserDemo?: boolean;
  recordingState: RecordingState;
  elapsedMs: number;
  saveProgress: number;
  savePhase: string;
  meters: MeterLevels;
  audioEndpoint: SystemAudioEndpointStatus;
  audioCheck: AudioCheckStatus;
  toggleHotkeyConflict: string | null;
  micDevices: AudioDeviceOption[];
  onChangeMode: (mode: CaptureMode) => void;
  onOpenSourcePicker: (tab: 'screen' | 'window') => void;
  onStartRegionSelect: () => void;
  onUpdateConfig: (patch: Partial<AppConfig>) => void;
  onToggleSystemAudio: () => void;
  onToggleMicAudio: () => void;
  onRunAudioCheck: () => void;
  onOpenSettings: () => void;
  onPickSaveDir: () => void;
  onOpenSaveDir: () => void;
  onHideToFloatingBar: () => void;
  onStartRecord: () => void;
  onPauseResume: () => void;
  onStopSave: () => void;
  onDiscardRecord: () => void;
}

export const StudioView: React.FC<StudioViewProps> = ({
  config,
  captureMode,
  selectedSource,
  regionRect,
  previewStream,
  previewWidth,
  previewHeight,
  previewError,
  isBrowserDemo,
  recordingState,
  elapsedMs,
  saveProgress,
  savePhase,
  meters,
  audioEndpoint,
  audioCheck,
  toggleHotkeyConflict,
  micDevices,
  onChangeMode,
  onOpenSourcePicker,
  onStartRegionSelect,
  onUpdateConfig,
  onToggleSystemAudio,
  onToggleMicAudio,
  onRunAudioCheck,
  onOpenSettings,
  onPickSaveDir,
  onOpenSaveDir,
  onHideToFloatingBar,
  onStartRecord,
  onPauseResume,
  onStopSave,
  onDiscardRecord
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (previewStream) {
      if (el.srcObject !== previewStream) {
        el.srcObject = previewStream;
      }
      void el.play().catch(() => undefined);
    } else {
      el.srcObject = null;
    }
  }, [previewStream]);

  const isRecording = recordingState === 'recording' || recordingState === 'paused';
  const isBusy = recordingState !== 'idle';
  const aspect = clampPreviewAspect(previewWidth, previewHeight);

  const sourceChipText =
    captureMode === 'region'
      ? regionRect
        ? `自定义区域 ${regionRect.width}×${regionRect.height}`
        : '框选屏幕区域'
      : selectedSource?.name || '选择画面';

  const formatChannelReadout = (
    db: number,
    active: boolean,
    check: AudioChannelCheckState,
    isSystemChannel: boolean
  ): { text: string; cls: string; tip?: string } => {
    if (!active) return { text: '关闭', cls: '' };
    if (check === 'testing') return { text: '测试音中', cls: 'warn' };
    if (check === 'listening') return { text: '请说句话', cls: 'warn' };
    if (check === 'ok') return { text: '已收音', cls: 'ok' };
    if (check === 'fail') {
      if (isSystemChannel && audioEndpoint.effectivelySilent) {
        return {
          text: audioEndpoint.muted ? '系统静音' : '音量 0%',
          cls: 'fail',
          tip: audioEndpoint.muted
            ? '电脑扬声器已静音，恢复音量后即可收录电脑声音'
            : '电脑系统音量为 0%，调高音量后即可收录电脑声音'
        };
      }
      return { text: '未收音', cls: 'fail' };
    }
    if (isSystemChannel && audioEndpoint.effectivelySilent) {
      return {
        text: audioEndpoint.muted ? '系统静音' : '音量 0%',
        cls: 'warn',
        tip: audioEndpoint.muted
          ? '电脑扬声器已静音，恢复音量后即可收录电脑声音'
          : '电脑系统音量为 0%，调高音量后即可收录电脑声音'
      };
    }
    if (isSystemChannel && audioEndpoint.splitDevice) {
      return {
        text: '输出分流',
        cls: 'warn',
        tip: `通话输出（${audioEndpoint.commName || '通信设备'}）与默认输出（${audioEndpoint.consoleName || '默认设备'}）不同，会议软件建议设为一致`
      };
    }
    if (db <= -53) return { text: '无声', cls: '' };
    return { text: `${Math.round(db)} dB`, cls: '' };
  };

  const sysReadout = formatChannelReadout(meters.systemDb, config.systemAudio, audioCheck.system, true);
  const micReadout = formatChannelReadout(meters.micDb, config.micAudio, audioCheck.mic, false);

  return (
    <div className="studio-layout">
      {/* Left Stage: Mode Switcher + Live Preview */}
      <section className="stage-column">
        <div className="stage-toolbar">
          <div className="segmented" role="tablist" aria-label="录制模式">
            <button
              type="button"
              role="tab"
              aria-selected={captureMode === 'screen'}
              className={`segmented-btn${captureMode === 'screen' ? ' active' : ''}`}
              disabled={isBusy}
              onClick={() => onChangeMode('screen')}
            >
              <IconMonitor size={15} />
              <span>整屏</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={captureMode === 'window'}
              className={`segmented-btn${captureMode === 'window' ? ' active' : ''}`}
              disabled={isBusy}
              onClick={() => onChangeMode('window')}
            >
              <IconAppWindow size={15} />
              <span>窗口</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={captureMode === 'region'}
              className={`segmented-btn${captureMode === 'region' ? ' active' : ''}`}
              disabled={isBusy}
              onClick={() => onChangeMode('region')}
            >
              <IconCrop size={15} />
              <span>区域</span>
            </button>
          </div>

          <button
            type="button"
            className="source-chip-btn"
            disabled={isBusy}
            onClick={() => {
              if (captureMode === 'region') {
                onStartRegionSelect();
              } else {
                onOpenSourcePicker(captureMode === 'window' ? 'window' : 'screen');
              }
            }}
          >
            {captureMode === 'region' ? (
              <IconCrop size={15} />
            ) : captureMode === 'window' ? (
              <IconAppWindow size={15} />
            ) : (
              <IconMonitor size={15} />
            )}
            <span className="source-chip-label">{sourceChipText}</span>
          </button>
        </div>

        <div className="preview-card">
          <div className="preview-frame-wrap">
            <div className="preview-viewport" style={{ aspectRatio: String(aspect) }}>
              {previewStream ? (
                <video ref={videoRef} className="preview-video" muted playsInline autoPlay />
              ) : isBrowserDemo ? (
                <svg
                  viewBox="0 0 960 540"
                  style={{ width: '100%', height: '100%', display: 'block' }}
                  aria-label="实时取景画面预览"
                >
                  <rect width="960" height="540" fill="#E9ECF2" />
                  <rect x="64" y="48" width="832" height="444" rx="14" fill="#FFFFFF" stroke="#D7DBE4" strokeWidth="2" />
                  <rect x="64" y="48" width="832" height="40" rx="14" fill="#F4F5F8" />
                  <circle cx="90" cy="68" r="5" fill="#D1D5DE" />
                  <circle cx="108" cy="68" r="5" fill="#D1D5DE" />
                  <circle cx="126" cy="68" r="5" fill="#D1D5DE" />
                  <rect x="96" y="116" width="220" height="340" rx="10" fill="#F6F7FA" />
                  <rect x="116" y="140" width="128" height="12" rx="6" fill="#D4D8E2" />
                  <rect x="116" y="170" width="170" height="30" rx="6" fill="#18181B" />
                  <rect x="116" y="212" width="150" height="24" rx="6" fill="#E6E9F0" />
                  <rect x="116" y="248" width="160" height="24" rx="6" fill="#E6E9F0" />
                  <rect x="340" y="116" width="524" height="196" rx="10" fill="#F8F9FB" stroke="#E5E7EE" strokeWidth="1.5" />
                  <rect x="366" y="144" width="180" height="16" rx="6" fill="#272A32" />
                  <rect x="366" y="176" width="320" height="11" rx="5" fill="#C7CCD8" />
                  <rect x="366" y="200" width="260" height="11" rx="5" fill="#D8DCE6" />
                  <rect x="366" y="242" width="112" height="34" rx="8" fill="#E11D48" />
                  <rect x="340" y="332" width="252" height="124" rx="10" fill="#F8F9FB" stroke="#E5E7EE" strokeWidth="1.5" />
                  <rect x="612" y="332" width="252" height="124" rx="10" fill="#F8F9FB" stroke="#E5E7EE" strokeWidth="1.5" />
                </svg>
              ) : (
                <div className="preview-empty">
                  <div className="preview-empty-icon">
                    <IconMonitor size={22} />
                  </div>
                  <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                    {previewError || '正在连接实时画面'}
                  </div>
                  <button
                    type="button"
                    className="soft-btn"
                    onClick={() => onOpenSourcePicker(captureMode === 'window' ? 'window' : 'screen')}
                  >
                    重新选择画面
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="preview-meta-bar">
            <div className="preview-meta-group">
              <span className="meta-datum tabular-nums">
                {previewWidth > 0 ? `输出 ${previewWidth} × ${previewHeight}` : '等待画面'}
              </span>
              <span className="meta-datum tabular-nums">{config.fps} fps</span>
              {isRecording && (
                <span className="meta-datum tabular-nums" style={{ color: 'var(--accent-record-text)', fontWeight: 600 }}>
                  {recordingState === 'paused' ? '已暂停' : '录制中'} {formatDuration(elapsedMs)}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {captureMode === 'region' && !isBusy && (
                <button type="button" className="soft-btn" onClick={onStartRegionSelect}>
                  <IconCrop size={14} />
                  <span>重选区域</span>
                </button>
              )}
              <Tooltip label={`切为隐身悬浮条，不会录进视频 (${formatAccelerator(config.hotkeys.toggleFloatingBar)})`}>
                <button type="button" className="soft-btn" onClick={onHideToFloatingBar}>
                  <IconPillBar size={14} />
                  <span>隐身悬浮条</span>
                </button>
              </Tooltip>
            </div>
          </div>
        </div>
      </section>

      {/* Right Control Deck */}
      <aside className="control-deck">
        <div className="deck-surface">
          {/* Audio Controls */}
          <div className="deck-section">
            <div className="section-heading">
              <span>声音通道</span>
              {!isBusy && (
                <Tooltip label="播放提示音并监听说话，确认声音真的能录进去">
                  <button
                    type="button"
                    className={`check-btn${audioCheck.running ? ' active' : ''}`}
                    disabled={!config.systemAudio && !config.micAudio}
                    onClick={onRunAudioCheck}
                  >
                    <span>{audioCheck.running ? '停止试音' : '试音检查'}</span>
                  </button>
                </Tooltip>
              )}
            </div>

            <div className="audio-channel">
              <div className="audio-row">
                <div className="audio-label">
                  <IconSpeaker size={16} muted={!config.systemAudio} />
                  <span>系统声音</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {sysReadout.tip ? (
                    <Tooltip label={sysReadout.tip}>
                      <span className={`audio-db-label tabular-nums ${sysReadout.cls}`} style={{ cursor: 'help' }}>
                        {sysReadout.text}
                      </span>
                    </Tooltip>
                  ) : (
                    <span className={`audio-db-label tabular-nums ${sysReadout.cls}`}>
                      {sysReadout.text}
                    </span>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.systemAudio}
                    aria-label="开关系统声音"
                    className={`toggle${config.systemAudio ? ' on' : ''}`}
                    onClick={onToggleSystemAudio}
                  >
                    <span className="toggle-thumb" />
                  </button>
                </div>
              </div>
              <AudioMeter db={meters.systemDb} active={config.systemAudio} />
            </div>

            <div className="audio-channel">
              <div className="audio-row">
                <div className="audio-label">
                  <IconMic size={16} muted={!config.micAudio} />
                  <span>麦克风</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className={`audio-db-label tabular-nums ${micReadout.cls}`}>
                    {micReadout.text}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.micAudio}
                    aria-label="开关麦克风"
                    className={`toggle${config.micAudio ? ' on' : ''}`}
                    onClick={onToggleMicAudio}
                  >
                    <span className="toggle-thumb" />
                  </button>
                </div>
              </div>
              <AudioMeter db={meters.micDb} active={config.micAudio} />

              {config.micAudio && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 2 }}>
                  <SelectMenu
                    ariaLabel="选择麦克风设备"
                    value={config.micDeviceId}
                    disabled={isBusy}
                    options={micDevices.map((d) => ({ value: d.deviceId, label: d.label }))}
                    onChange={(deviceId) => onUpdateConfig({ micDeviceId: deviceId })}
                  />
                  <div className="param-row">
                    <span className="param-label">语音降噪</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={config.micNoiseSuppression}
                      aria-label="开关麦克风降噪"
                      disabled={isBusy}
                      className={`toggle${config.micNoiseSuppression ? ' on' : ''}`}
                      onClick={() => onUpdateConfig({ micNoiseSuppression: !config.micNoiseSuppression })}
                    >
                      <span className="toggle-thumb" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Output Parameters */}
          <div className="deck-section">
            <div className="section-heading">
              <span>画面与倒计时</span>
            </div>

            <div className="param-row">
              <span className="param-label">分辨率</span>
              <div className="chip-group">
                {(['original', '1080p', '720p'] as ResolutionPreset[]).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={isBusy}
                    className={`chip-btn${config.resolution === preset ? ' active' : ''}`}
                    onClick={() => onUpdateConfig({ resolution: preset })}
                  >
                    {preset === 'original' ? '原始' : preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="param-row">
              <span className="param-label">帧率</span>
              <div className="chip-group">
                {([30, 60] as FrameRateOption[]).map((fps) => (
                  <button
                    key={fps}
                    type="button"
                    disabled={isBusy}
                    className={`chip-btn tabular-nums${config.fps === fps ? ' active' : ''}`}
                    onClick={() => onUpdateConfig({ fps })}
                  >
                    {fps} fps
                  </button>
                ))}
              </div>
            </div>

            <div className="param-row">
              <span className="param-label">倒计时</span>
              <div className="chip-group">
                {([0, 3, 5] as CountdownSeconds[]).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={isBusy}
                    className={`chip-btn${config.countdown === sec ? ' active' : ''}`}
                    onClick={() => onUpdateConfig({ countdown: sec })}
                  >
                    {sec === 0 ? '关闭' : `${sec} 秒`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Save Destination */}
          <div className="deck-section">
            <div className="section-heading">
              <span>保存目录</span>
              <button
                type="button"
                style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)' }}
                onClick={onOpenSaveDir}
              >
                打开
              </button>
            </div>

            <div className="path-row">
              <IconFolder size={15} />
              <Tooltip label={config.saveDir || 'D:\\Recordings'}>
                <span className="path-text">{config.saveDir || 'D:\\Recordings'}</span>
              </Tooltip>
              <button
                type="button"
                className="soft-btn"
                disabled={isBusy}
                style={{ height: 28, padding: '0 10px', fontSize: 12 }}
                onClick={onPickSaveDir}
              >
                更改
              </button>
            </div>
          </div>

          {/* Quick Behavior & Hotkey Hint */}
          <div className="deck-section">
            <div className="param-row">
              <span className="param-label">开录切为隐身悬浮条</span>
              <button
                type="button"
                role="switch"
                aria-checked={config.autoHideMainWindow}
                aria-label="开录切为隐身悬浮条"
                disabled={isBusy}
                className={`toggle${config.autoHideMainWindow ? ' on' : ''}`}
                onClick={() => onUpdateConfig({ autoHideMainWindow: !config.autoHideMainWindow })}
              >
                <span className="toggle-thumb" />
              </button>
            </div>
            <div className="param-row">
              <span className="param-label">开始 / 停止快捷键</span>
              <Tooltip
                label={
                  toggleHotkeyConflict
                    ? `${toggleHotkeyConflict}，点击前往设置修改`
                    : '点击前往设置修改快捷键'
                }
              >
                <button
                  type="button"
                  className={`hotkey-link-btn tabular-nums${toggleHotkeyConflict ? ' conflict' : ''}`}
                  onClick={onOpenSettings}
                >
                  {toggleHotkeyConflict
                    ? '快捷键冲突 点击修改'
                    : formatAccelerator(config.hotkeys.toggleRecord)}
                </button>
              </Tooltip>
            </div>
          </div>
        </div>

        {/* Primary Recording CTA */}
        <div className="record-cta-wrap">
          {recordingState === 'saving' ? (
            <div className="saving-progress-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 500 }}>
                <span>{savePhase || '正在封装 MP4'}</span>
                <span className="tabular-nums">{saveProgress}%</span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${Math.max(6, saveProgress)}%` }} />
              </div>
            </div>
          ) : isRecording ? (
            <>
              <div className="recording-controls-grid">
                <button type="button" className="secondary-cta" onClick={onPauseResume}>
                  {recordingState === 'paused' ? <IconPlay size={14} /> : <IconPause size={14} />}
                  <span>{recordingState === 'paused' ? '继续' : '暂停'}</span>
                </button>
                <button type="button" className="stop-cta" onClick={onStopSave}>
                  <span className="stop-square" />
                  <span>停止并保存</span>
                </button>
              </div>
              <button
                type="button"
                className="soft-btn"
                style={{ width: '100%', justifyContent: 'center', color: 'var(--text-secondary)' }}
                onClick={onDiscardRecord}
              >
                放弃本次录制
              </button>
            </>
          ) : (
            <Tooltip label={`快捷键 ${formatAccelerator(config.hotkeys.toggleRecord)}`}>
              <button
                type="button"
                className="record-cta"
                disabled={recordingState === 'starting' || (!previewStream && !isBrowserDemo)}
                onClick={onStartRecord}
              >
                <span className="record-cta-dot" />
                <span>{recordingState === 'starting' ? '正在启动' : '开始录制'}</span>
              </button>
            </Tooltip>
          )}
        </div>
      </aside>
    </div>
  );
};
