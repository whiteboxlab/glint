import React from 'react';
import { formatDuration } from '../../shared/utils';
import type { RecordingState } from '../../shared/types';
import { GlintLogo, IconClose, IconMaximize, IconMinimize, IconUnmaximize } from './Icons';
import { Tooltip } from './Tooltip';

interface TitleBarProps {
  recordingState: RecordingState;
  elapsedMs: number;
  isMaximized: boolean;
  onMinimize: () => void;
  onMaximizeToggle: () => void;
  onClose: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  recordingState,
  elapsedMs,
  isMaximized,
  onMinimize,
  onMaximizeToggle,
  onClose
}) => {
  const showLive = recordingState === 'recording' || recordingState === 'paused';

  return (
    <header className="titlebar">
      <div className="titlebar-brand">
        <GlintLogo size={20} />
        <span>Glint</span>
      </div>

      {showLive && (
        <div className="titlebar-status">
          <span className={`live-dot ${recordingState}`} />
          <span>{recordingState === 'paused' ? '已暂停' : '录制中'}</span>
          <span className="tabular-nums">{formatDuration(elapsedMs)}</span>
        </div>
      )}

      <div className="titlebar-controls">
        <Tooltip label="最小化" side="bottom">
          <button type="button" className="win-btn" aria-label="最小化窗口" onClick={onMinimize}>
            <IconMinimize size={14} />
          </button>
        </Tooltip>
        <Tooltip label={isMaximized ? '向下还原' : '最大化'} side="bottom">
          <button
            type="button"
            className="win-btn"
            aria-label={isMaximized ? '向下还原窗口' : '最大化窗口'}
            onClick={onMaximizeToggle}
          >
            {isMaximized ? <IconUnmaximize size={13} /> : <IconMaximize size={12} />}
          </button>
        </Tooltip>
        <Tooltip label="关闭" side="bottom">
          <button type="button" className="win-btn close" aria-label="关闭窗口" onClick={onClose}>
            <IconClose size={14} />
          </button>
        </Tooltip>
      </div>
    </header>
  );
};
