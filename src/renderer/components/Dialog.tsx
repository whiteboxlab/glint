import React, { useEffect, useState } from 'react';
import { IconClose } from './Icons';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  onConfirm,
  onCancel
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel, onConfirm]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div className="modal-panel compact" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h3 className="modal-title">{title}</h3>
          <button type="button" className="icon-btn" aria-label="关闭弹窗" onClick={onCancel}>
            <IconClose size={15} />
          </button>
        </div>
        <div className="modal-body">
          <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.6 }}>{description}</p>
        </div>
        <div className="modal-footer">
          <button type="button" className="soft-btn" style={{ height: 36, padding: '0 14px' }} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className={danger ? 'danger-btn' : 'primary-btn'} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

interface RenameDialogProps {
  open: boolean;
  initialName: string;
  onConfirm: (nextName: string) => void;
  onCancel: () => void;
}

export const RenameDialog: React.FC<RenameDialogProps> = ({
  open,
  initialName,
  onConfirm,
  onCancel
}) => {
  const [value, setValue] = useState(initialName);

  useEffect(() => {
    if (open) {
      setValue(initialName.replace(/\.mp4$/i, ''));
    }
  }, [open, initialName]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    onConfirm(value.trim());
  };

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <form className="modal-panel compact" onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="modal-header">
          <h3 className="modal-title">重命名录像</h3>
          <button type="button" className="icon-btn" aria-label="关闭弹窗" onClick={onCancel}>
            <IconClose size={15} />
          </button>
        </div>
        <div className="modal-body">
          <input
            type="text"
            className="text-input"
            value={value}
            autoFocus
            placeholder="输入新的录像文件名"
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <div className="modal-footer">
          <button type="button" className="soft-btn" style={{ height: 36, padding: '0 14px' }} onClick={onCancel}>
            取消
          </button>
          <button type="submit" className="primary-btn" disabled={!value.trim()}>
            保存名称
          </button>
        </div>
      </form>
    </div>
  );
};
