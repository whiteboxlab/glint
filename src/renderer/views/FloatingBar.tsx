import React, { useEffect, useRef, useState } from 'react';
import { formatDuration } from '../../shared/utils';
import type { SessionSyncState, WindowAction } from '../../shared/types';
import {
  IconMic,
  IconPause,
  IconPlay,
  IconRestore,
  IconSpeaker
} from '../components/Icons';

const INITIAL_STATE: SessionSyncState = {
  state: typeof window !== 'undefined' && !window.glint ? 'recording' : 'idle',
  elapsedMs: typeof window !== 'undefined' && !window.glint ? 88_000 : 0,
  countdownLeft: 0,
  systemAudio: true,
  micAudio: typeof window !== 'undefined' && !window.glint,
  systemMasterMuted: false,
  systemLevel: typeof window !== 'undefined' && !window.glint ? 0.68 : 0,
  micLevel: typeof window !== 'undefined' && !window.glint ? 0.42 : 0,
  saveProgress: 0,
  savePhase: ''
};

export const FloatingBar: React.FC = () => {
  const [sync, setSync] = useState<SessionSyncState>(INITIAL_STATE);
  const draggingRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0
  });

  useEffect(() => {
    document.documentElement.classList.add('transparent-page');
    const unsub = window.glint?.onSyncState((next) => setSync(next));
    return () => {
      document.documentElement.classList.remove('transparent-page');
      unsub?.();
    };
  }, []);

  const dispatch = (action: WindowAction) => {
    void window.glint?.dispatchRemoteAction(action);
  };

  const onMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    draggingRef.current = { active: true, lastX: e.screenX, lastY: e.screenY };

    const onMove = (ev: MouseEvent) => {
      if (!draggingRef.current.active) return;
      const dx = ev.screenX - draggingRef.current.lastX;
      const dy = ev.screenY - draggingRef.current.lastY;
      if (dx !== 0 || dy !== 0) {
        draggingRef.current.lastX = ev.screenX;
        draggingRef.current.lastY = ev.screenY;
        window.glint?.floatingBarMove(dx, dy);
      }
    };

    const onUp = () => {
      draggingRef.current.active = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const isBusy = sync.state === 'recording' || sync.state === 'paused';
  const combinedLevel = Math.max(
    sync.systemAudio ? sync.systemLevel : 0,
    sync.micAudio ? sync.micLevel : 0
  );

  const barHeights = [
    Math.max(3, Math.round(combinedLevel * 13)),
    Math.max(3, Math.round(Math.min(1, combinedLevel * 1.25) * 16)),
    Math.max(3, Math.round(combinedLevel * 11))
  ];

  const statusText =
    sync.state === 'countdown'
      ? `倒计时 ${sync.countdownLeft}`
      : sync.state === 'starting'
        ? '启动中'
        : sync.state === 'saving'
          ? `封装 ${sync.saveProgress}%`
          : formatDuration(sync.elapsedMs);

  return (
    <div className="floating-bar-root">
      <div className="floating-pill" onMouseDown={onMouseDown}>
        <span
          className={`live-dot${
            sync.state === 'recording'
              ? ' recording'
              : sync.state === 'paused' || sync.state === 'starting'
                ? ' paused'
                : ''
          }`}
          style={sync.state === 'idle' ? { background: '#71717a' } : undefined}
        />

        <span className="pill-timer tabular-nums">{statusText}</span>

        <div className="pill-meters" aria-hidden="true">
          {barHeights.map((h, i) => (
            <span key={i} className="pill-meter-col" style={{ height: h }} />
          ))}
        </div>

        <span className="pill-divider" />

        <button
          type="button"
          className={`pill-btn${sync.systemAudio ? '' : ' muted'}`}
          aria-label={sync.systemAudio ? '静音系统声音' : '开启系统声音'}
          onClick={() => dispatch('toggle-sys-audio')}
        >
          <IconSpeaker size={15} muted={!sync.systemAudio} />
        </button>

        <button
          type="button"
          className={`pill-btn${sync.micAudio ? '' : ' muted'}`}
          aria-label={sync.micAudio ? '静音麦克风' : '开启麦克风'}
          onClick={() => dispatch('toggle-mic-audio')}
        >
          <IconMic size={15} muted={!sync.micAudio} />
        </button>

        <span className="pill-divider" />

        {isBusy ? (
          <>
            <button
              type="button"
              className="pill-btn"
              aria-label={sync.state === 'paused' ? '继续录制' : '暂停录制'}
              onClick={() => dispatch('pause-resume')}
            >
              {sync.state === 'paused' ? <IconPlay size={14} /> : <IconPause size={14} />}
            </button>

            <button
              type="button"
              className="pill-stop-btn"
              onClick={() => dispatch('stop-save')}
            >
              <span style={{ width: 8, height: 8, borderRadius: 2, background: '#ffffff' }} />
              <span>完成</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            className="pill-stop-btn"
            disabled={sync.state === 'saving' || sync.state === 'starting'}
            onClick={() => dispatch('toggle-record')}
          >
            <span style={{ width: 8, height: 8, borderRadius: 99, background: '#ffffff' }} />
            <span>开始</span>
          </button>
        )}

        <button
          type="button"
          className="pill-btn"
          aria-label="展开主窗口"
          onClick={() => dispatch('restore-main')}
        >
          <IconRestore size={15} />
        </button>
      </div>
    </div>
  );
};
