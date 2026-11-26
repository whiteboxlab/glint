import React, { useEffect } from 'react';

interface CountdownOverlayProps {
  secondsLeft: number;
  onCancel: () => void;
}

export const CountdownOverlay: React.FC<CountdownOverlayProps> = ({ secondsLeft, onCancel }) => {
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [secondsLeft, onCancel]);

  if (secondsLeft <= 0) return null;

  return (
    <div className="countdown-overlay" role="dialog" aria-modal="true" aria-label="开始录制倒计时">
      <div className="countdown-circle tabular-nums">{secondsLeft}</div>
      <button
        type="button"
        className="soft-btn"
        style={{ height: 34, padding: '0 16px', background: 'var(--bg-surface)' }}
        onClick={onCancel}
      >
        取消录制
      </button>
    </div>
  );
};
