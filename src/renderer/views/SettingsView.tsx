import React, { useEffect, useState } from 'react';
import { formatAccelerator } from '../../shared/utils';
import type {
  AppConfig,
  HotkeyConfig,
  HotkeyRegisterResult,
  SystemCapabilities,
  ThemeMode
} from '../../shared/types';
import { IconFolder } from '../components/Icons';

interface SettingsViewProps {
  config: AppConfig;
  capabilities: SystemCapabilities | null;
  hotkeyStatus: HotkeyRegisterResult;
  onUpdateConfig: (patch: Partial<AppConfig>) => void;
  onPickSaveDir: () => void;
  onResetHotkeys: () => void;
}

const HOTKEY_LABELS: Array<{ key: keyof HotkeyConfig; label: string; hint: string }> = [
  { key: 'toggleRecord', label: '开始 / 停止录制', hint: '随时一键开录或保存当前录像' },
  { key: 'pauseResume', label: '暂停 / 继续录制', hint: '录制中暂停并无缝接续同一条视频' },
  { key: 'toggleFloatingBar', label: '显示 / 隐藏悬浮条', hint: '隐身悬浮条不会出现在录制画面内' },
  { key: 'selectRegion', label: '框选录制区域', hint: '快速唤起全屏区域选框' }
];

function keyEventToAccelerator(e: KeyboardEvent): string | null {
  const ignored = new Set(['Control', 'Shift', 'Alt', 'Meta']);
  if (ignored.has(e.key)) return null;

  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('CommandOrControl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');

  if (mods.length === 0) return null;

  let key = e.key;
  if (key.length === 1) {
    key = key.toUpperCase();
  } else if (key === ' ') {
    key = 'Space';
  } else if (key.startsWith('Arrow')) {
    key = key.replace('Arrow', '');
  }

  return [...mods, key].join('+');
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  config,
  capabilities,
  hotkeyStatus,
  onUpdateConfig,
  onPickSaveDir,
  onResetHotkeys
}) => {
  const [capturingKey, setCapturingKey] = useState<keyof HotkeyConfig | null>(null);

  useEffect(() => {
    if (!capturingKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setCapturingKey(null);
        return;
      }
      const accel = keyEventToAccelerator(e);
      if (!accel) return;
      onUpdateConfig({
        hotkeys: {
          ...config.hotkeys,
          [capturingKey]: accel
        }
      });
      setCapturingKey(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [capturingKey, config.hotkeys, onUpdateConfig]);

  const encoderSummary = capabilities
    ? capabilities.hwEncoders.length > 0
      ? capabilities.hwEncoders.map((e) => e.replace('h264_', '').toUpperCase()).join(' / ')
      : '软件高效编码'
    : '检测中';

  return (
    <div className="settings-scroll">
      <div className="settings-container">
        {/* General & Recording Behavior */}
        <section className="settings-card">
          <div className="settings-card-header">
            <h2 className="settings-card-title">录制与保存</h2>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-label">默认保存目录</span>
              <span className="settings-row-hint">{config.saveDir}</span>
            </div>
            <button type="button" className="soft-btn" onClick={onPickSaveDir}>
              <IconFolder size={14} />
              <span>更改目录</span>
            </button>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-label">开录自动切为隐身悬浮条</span>
              <span className="settings-row-hint">开始录制后隐藏主窗，仅留隐身悬浮条（不会录进画面）</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.autoHideMainWindow}
              aria-label="开关开录自动切为隐身悬浮条"
              className={`toggle${config.autoHideMainWindow ? ' on' : ''}`}
              onClick={() => onUpdateConfig({ autoHideMainWindow: !config.autoHideMainWindow })}
            >
              <span className="toggle-thumb" />
            </button>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-label">区域录制显示边界框</span>
              <span className="settings-row-hint">录制框选区域时在屏幕标注范围，绝不录进画面</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.showRegionFrame}
              aria-label="开关区域录制边界框"
              className={`toggle${config.showRegionFrame ? ' on' : ''}`}
              onClick={() => onUpdateConfig({ showRegionFrame: !config.showRegionFrame })}
            >
              <span className="toggle-thumb" />
            </button>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-label">保存后自动打开文件夹</span>
              <span className="settings-row-hint">导出 MP4 完成后直接在资源管理器中高亮文件</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.openFolderAfterSave}
              aria-label="开关保存后自动打开文件夹"
              className={`toggle${config.openFolderAfterSave ? ' on' : ''}`}
              onClick={() => onUpdateConfig({ openFolderAfterSave: !config.openFolderAfterSave })}
            >
              <span className="toggle-thumb" />
            </button>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-label">硬件编码加速</span>
              <span className="settings-row-hint">重编码时优先调用显卡加速，异常自动回退软件编码</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.preferHardwareEncoder}
              aria-label="开关硬件编码加速"
              className={`toggle${config.preferHardwareEncoder ? ' on' : ''}`}
              onClick={() => onUpdateConfig({ preferHardwareEncoder: !config.preferHardwareEncoder })}
            >
              <span className="toggle-thumb" />
            </button>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-label">界面外观</span>
              <span className="settings-row-hint">选择浅色瓷白或纯净暗色工作台</span>
            </div>
            <div className="chip-group">
              {(['light', 'dark'] as ThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`chip-btn${config.theme === mode ? ' active' : ''}`}
                  onClick={() => onUpdateConfig({ theme: mode })}
                >
                  {mode === 'light' ? '浅色' : '深色'}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Global Hotkeys */}
        <section className="settings-card">
          <div className="settings-card-header">
            <h2 className="settings-card-title">全局快捷键</h2>
            <button type="button" className="soft-btn" style={{ height: 28, fontSize: 12 }} onClick={onResetHotkeys}>
              恢复默认
            </button>
          </div>

          {HOTKEY_LABELS.map((item) => {
            const isListening = capturingKey === item.key;
            const conflict = hotkeyStatus.failed.find((f) => f.action === item.key);
            return (
              <div key={item.key} className="settings-row">
                <div className="settings-row-info">
                  <span className="settings-row-label">{item.label}</span>
                  <span
                    className="settings-row-hint"
                    style={conflict ? { color: 'var(--accent-record-text)' } : undefined}
                  >
                    {conflict ? `${conflict.accelerator} ${conflict.reason}，请点击右侧重设` : item.hint}
                  </span>
                </div>
                <button
                  type="button"
                  className={`hotkey-capture-btn${isListening ? ' listening' : ''}`}
                  style={
                    !isListening && conflict
                      ? { borderColor: 'var(--accent-record)', color: 'var(--accent-record-text)' }
                      : undefined
                  }
                  onClick={() => setCapturingKey(isListening ? null : item.key)}
                >
                  {isListening ? '请按下组合键...' : formatAccelerator(config.hotkeys[item.key])}
                </button>
              </div>
            );
          })}
        </section>

        {/* Runtime Status */}
        <section className="settings-card">
          <div className="settings-card-header">
            <h2 className="settings-card-title">运行环境</h2>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-label">MP4 封装组件</span>
              <span className="settings-row-hint">开箱即用，无需额外安装外部依赖</span>
            </div>
            <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--status-ok)' }}>
              {capabilities?.ffmpegSource === 'bundled'
                ? '已内置就绪'
                : capabilities?.ffmpegSource === 'system'
                  ? '系统环境就绪'
                  : '未就绪'}
            </span>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-label">可用加速引擎</span>
              <span className="settings-row-hint">Glint v{capabilities?.appVersion || '1.0.0'}</span>
            </div>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{encoderSummary}</span>
          </div>
        </section>
      </div>
    </div>
  );
};
