import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatBytes, formatDurationSec, formatShortDateTime } from '../../shared/utils';
import type { RecordingMeta } from '../../shared/types';
import { ConfirmDialog, RenameDialog } from '../components/Dialog';
import {
  IconCopy,
  IconEdit,
  IconExternalOpen,
  IconFilmLibrary,
  IconFolder,
  IconRefresh,
  IconTrash
} from '../components/Icons';
import { Tooltip } from '../components/Tooltip';

interface LibraryViewProps {
  items: RecordingMeta[];
  loading: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRefresh: () => void;
  onOpenSaveDir: () => void;
  onOpenExternal: (filePath: string) => void;
  onReveal: (filePath: string) => void;
  onCopyPath: (filePath: string) => void;
  onRename: (filePath: string, newName: string) => Promise<void>;
  onTrash: (filePath: string) => Promise<void>;
}

interface ContextMenuState {
  item: RecordingMeta;
  x: number;
  y: number;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  items,
  loading,
  selectedId,
  onSelect,
  onRefresh,
  onOpenSaveDir,
  onOpenExternal,
  onReveal,
  onCopyPath,
  onRename,
  onTrash
}) => {
  const [mediaUrl, setMediaUrl] = useState<string>('');
  const [renameTarget, setRenameTarget] = useState<RecordingMeta | null>(null);
  const [trashTarget, setTrashTarget] = useState<RecordingMeta | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const activeItem = items.find((item) => item.id === selectedId) || items[0] || null;

  useEffect(() => {
    let cancelled = false;
    if (!activeItem || !window.glint) {
      setMediaUrl('');
      return;
    }
    void window.glint.getMediaUrl(activeItem.filePath).then((url) => {
      if (!cancelled) setMediaUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [activeItem?.filePath]);

  // Dismiss context menu on outside click, Escape, scroll, or window blur
  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setContextMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    const onDismiss = () => setContextMenu(null);

    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onDismiss, true);
    window.addEventListener('blur', onDismiss);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onDismiss, true);
      window.removeEventListener('blur', onDismiss);
    };
  }, [contextMenu]);

  const openItemContextMenu = (e: React.MouseEvent, item: RecordingMeta) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect(item.id);
    const estW = 190;
    const estH = 205;
    const x = Math.max(8, Math.min(window.innerWidth - estW - 8, e.clientX));
    const y = Math.max(8, Math.min(window.innerHeight - estH - 8, e.clientY));
    setContextMenu({ item, x, y });
  };

  /**
   * Releases active <video> file handle before deleting or renaming on Windows
   * so shell.trashItem / fs.renameSync never hit EBUSY file-lock errors.
   */
  const releaseMediaHandleIfActive = async (targetPath: string) => {
    if (activeItem?.filePath === targetPath) {
      setMediaUrl('');
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.removeAttribute('src');
        videoRef.current.load();
      }
      await new Promise((r) => window.setTimeout(r, 90));
    }
  };

  return (
    <div className="library-layout">
      {/* Left List */}
      <section className="library-list-panel">
        <div className="panel-header">
          <h2 className="panel-title">录像库 ({items.length})</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <Tooltip label="打开保存目录">
              <button type="button" className="icon-btn" aria-label="打开保存目录" onClick={onOpenSaveDir}>
                <IconFolder size={15} />
              </button>
            </Tooltip>
            <Tooltip label="刷新列表">
              <button
                type="button"
                className="icon-btn"
                aria-label="刷新录像列表"
                disabled={loading}
                onClick={onRefresh}
              >
                <IconRefresh size={15} />
              </button>
            </Tooltip>
          </div>
        </div>

        <div className="library-scroll">
          {items.length === 0 ? (
            <div style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
              {loading ? '正在读取录像目录...' : '还没有保存的 MP4 录像'}
            </div>
          ) : (
            items.map((item) => {
              const isSelected = activeItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`recording-row${isSelected ? ' selected' : ''}`}
                  onClick={() => onSelect(item.id)}
                  onContextMenu={(e) => openItemContextMenu(e, item)}
                >
                  {item.thumbnailDataUrl ? (
                    <img className="recording-thumb" src={item.thumbnailDataUrl} alt="" />
                  ) : (
                    <div
                      className="recording-thumb"
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}
                    >
                      <IconFilmLibrary size={18} />
                    </div>
                  )}
                  <div className="recording-info">
                    <span className="recording-name">{item.filename}</span>
                    <div className="recording-sub tabular-nums">
                      <span>{formatDurationSec(item.durationSec)}</span>
                      <span>{formatBytes(item.sizeBytes)}</span>
                      <span>{formatShortDateTime(item.createdAt)}</span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right Preview Player */}
      <section className="library-player-panel">
        {activeItem ? (
          <>
            <div className="player-stage">
              {mediaUrl ? (
                <video
                  ref={videoRef}
                  key={mediaUrl}
                  className="player-video"
                  src={mediaUrl}
                  controls
                  playsInline
                />
              ) : (
                <div className="preview-empty">
                  <div className="preview-empty-icon">
                    <IconFilmLibrary size={22} />
                  </div>
                  <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                    {activeItem.filename}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    桌面端可直接回放本地 MP4 文件
                  </div>
                </div>
              )}
            </div>

            <div className="player-actions">
              <div className="player-header-row">
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 600,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    minWidth: 0,
                    flex: 1
                  }}
                >
                  {activeItem.filename}
                </div>

                <div className="player-btn-group">
                  <button type="button" className="soft-btn" onClick={() => onReveal(activeItem.filePath)}>
                    <IconFolder size={14} />
                    <span>定位文件</span>
                  </button>
                  <button type="button" className="soft-btn" onClick={() => onCopyPath(activeItem.filePath)}>
                    <IconCopy size={14} />
                    <span>复制路径</span>
                  </button>
                  <button type="button" className="soft-btn" onClick={() => setRenameTarget(activeItem)}>
                    <IconEdit size={14} />
                    <span>重命名</span>
                  </button>
                  <Tooltip label="移入回收站">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="将录像移入回收站"
                      style={{ color: 'var(--accent-record-text)' }}
                      onClick={() => setTrashTarget(activeItem)}
                    >
                      <IconTrash size={15} />
                    </button>
                  </Tooltip>
                </div>
              </div>

              <div className="player-meta-row tabular-nums">
                {activeItem.width > 0 && (
                  <span>
                    {activeItem.width} × {activeItem.height}
                  </span>
                )}
                <span>{formatDurationSec(activeItem.durationSec)}</span>
                <span>{formatBytes(activeItem.sizeBytes)}</span>
                <span>{formatShortDateTime(activeItem.createdAt)}</span>
              </div>
            </div>
          </>
        ) : (
          <div className="preview-empty">
            <div className="preview-empty-icon">
              <IconFilmLibrary size={24} />
            </div>
            <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
              录制完成后会显示在这里
            </div>
          </div>
        )}
      </section>

      {/* Right-click Context Menu for Recording Items */}
      {contextMenu &&
        createPortal(
          <div
            ref={menuRef}
            className="context-menu-portal"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            role="menu"
          >
            <button
              type="button"
              role="menuitem"
              className="context-menu-item"
              onClick={() => {
                const fp = contextMenu.item.filePath;
                setContextMenu(null);
                onOpenExternal(fp);
              }}
            >
              <IconExternalOpen size={14} />
              <span>外部播放器打开</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="context-menu-item"
              onClick={() => {
                const fp = contextMenu.item.filePath;
                setContextMenu(null);
                onReveal(fp);
              }}
            >
              <IconFolder size={14} />
              <span>在文件夹中定位</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="context-menu-item"
              onClick={() => {
                const fp = contextMenu.item.filePath;
                setContextMenu(null);
                onCopyPath(fp);
              }}
            >
              <IconCopy size={14} />
              <span>复制文件路径</span>
            </button>

            <div className="context-menu-sep" />

            <button
              type="button"
              role="menuitem"
              className="context-menu-item"
              onClick={() => {
                const target = contextMenu.item;
                setContextMenu(null);
                setRenameTarget(target);
              }}
            >
              <IconEdit size={14} />
              <span>重命名</span>
            </button>

            <div className="context-menu-sep" />

            <button
              type="button"
              role="menuitem"
              className="context-menu-item danger"
              onClick={() => {
                const target = contextMenu.item;
                setContextMenu(null);
                setTrashTarget(target);
              }}
            >
              <IconTrash size={14} />
              <span>删除（移入回收站）</span>
            </button>
          </div>,
          document.body
        )}

      <RenameDialog
        open={Boolean(renameTarget)}
        initialName={renameTarget?.filename || ''}
        onCancel={() => setRenameTarget(null)}
        onConfirm={async (nextName) => {
          if (!renameTarget) return;
          const target = renameTarget;
          setRenameTarget(null);
          await releaseMediaHandleIfActive(target.filePath);
          await onRename(target.filePath, nextName);
        }}
      />

      <ConfirmDialog
        open={Boolean(trashTarget)}
        title="移入回收站"
        description={`确定将「${trashTarget?.filename || ''}」移入系统回收站吗？`}
        confirmLabel="移入回收站"
        danger
        onCancel={() => setTrashTarget(null)}
        onConfirm={async () => {
          if (!trashTarget) return;
          const target = trashTarget;
          setTrashTarget(null);
          await releaseMediaHandleIfActive(target.filePath);
          await onTrash(target.filePath);
        }}
      />
    </div>
  );
};
