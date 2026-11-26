import React from 'react';
import { IconClose } from './Icons';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastStack: React.FC<ToastStackProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((item) => (
        <div key={item.id} className={`toast-item ${item.tone}`}>
          <span>{item.text}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {item.actionLabel && item.onAction && (
              <button
                type="button"
                className="soft-btn"
                style={{ height: 26, padding: '0 8px', fontSize: 12 }}
                onClick={() => {
                  item.onAction?.();
                  onDismiss(item.id);
                }}
              >
                {item.actionLabel}
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              style={{ width: 24, height: 24 }}
              aria-label="关闭通知"
              onClick={() => onDismiss(item.id)}
            >
              <IconClose size={13} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
