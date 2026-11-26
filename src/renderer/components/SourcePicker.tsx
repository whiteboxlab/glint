import React, { useEffect, useMemo, useState } from 'react';
import type { CaptureSource } from '../../shared/types';
import { IconAppWindow, IconClose, IconMonitor, IconRefresh } from './Icons';

interface SourcePickerProps {
  open: boolean;
  initialTab: 'screen' | 'window';
  sources: CaptureSource[];
  selectedId: string | null;
  loading: boolean;
  onRefresh: (kind?: 'screen' | 'window') => void;
  onSelect: (source: CaptureSource) => void;
  onClose: () => void;
}

export const SourcePicker: React.FC<SourcePickerProps> = ({
  open,
  initialTab,
  sources,
  selectedId,
  loading,
  onRefresh,
  onSelect,
  onClose
}) => {
  const [tab, setTab] = useState<'screen' | 'window'>(initialTab);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setQuery('');
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sources.filter((s) => {
      if (s.kind !== tab) return false;
      if (!q) return true;
      return s.name.toLowerCase().includes(q);
    });
  }, [sources, tab, query]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-panel"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="选择录制画面"
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <h3 className="modal-title">选择录制画面</h3>
            <div className="segmented">
              <button
                type="button"
                className={`segmented-btn${tab === 'screen' ? ' active' : ''}`}
                onClick={() => {
                  setTab('screen');
                  onRefresh('screen');
                }}
              >
                <IconMonitor size={14} />
                <span>整个屏幕</span>
              </button>
              <button
                type="button"
                className={`segmented-btn${tab === 'window' ? ' active' : ''}`}
                onClick={() => {
                  setTab('window');
                  onRefresh('window');
                }}
              >
                <IconAppWindow size={14} />
                <span>应用窗口</span>
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="soft-btn"
              onClick={() => onRefresh(tab)}
              disabled={loading}
            >
              <IconRefresh size={14} />
              <span>刷新</span>
            </button>
            <button type="button" className="icon-btn" aria-label="关闭窗口" onClick={onClose}>
              <IconClose size={15} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {tab === 'window' && (
            <input
              type="text"
              className="text-input"
              placeholder="输入窗口标题筛选"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}

          {filtered.length === 0 ? (
            <div style={{ padding: '36px 12px', textAlign: 'center', color: 'var(--text-muted)' }}>
              {loading ? '正在获取可用画面...' : '暂无可捕获的画面，点击刷新重试'}
            </div>
          ) : (
            <div className="source-grid">
              {filtered.map((src) => {
                const isSelected = src.id === selectedId;
                return (
                  <button
                    key={src.id}
                    type="button"
                    className={`source-tile${isSelected ? ' selected' : ''}`}
                    onClick={() => {
                      onSelect(src);
                      onClose();
                    }}
                  >
                    <img className="source-thumb" src={src.thumbnailDataUrl} alt={src.name} />
                    <div className="source-tile-name">
                      {src.appIconDataUrl ? (
                        <img
                          src={src.appIconDataUrl}
                          alt=""
                          style={{ width: 16, height: 16, flexShrink: 0, borderRadius: 3 }}
                        />
                      ) : src.kind === 'screen' ? (
                        <IconMonitor size={15} />
                      ) : (
                        <IconAppWindow size={15} />
                      )}
                      <span>{src.name}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
