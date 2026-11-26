import React, { useEffect, useMemo, useState } from 'react';
import { MIN_REGION_SIZE } from '../../shared/constants';
import { alignEven } from '../../shared/utils';
import type { RegionRect } from '../../shared/types';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

type DragKind =
  | 'create'
  | 'move'
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w';

function parseQuery(): {
  displayId: string;
  bx: number;
  by: number;
  bw: number;
  bh: number;
  sf: number;
  initial: Box | null;
} {
  const hash = window.location.hash;
  const qIndex = hash.indexOf('?');
  const params = new URLSearchParams(qIndex >= 0 ? hash.slice(qIndex + 1) : '');
  const bw = Number(params.get('bw')) || window.innerWidth;
  const bh = Number(params.get('bh')) || window.innerHeight;
  const rx = params.get('rx');
  const ry = params.get('ry');
  const rw = params.get('rw');
  const rh = params.get('rh');

  const initial =
    rx !== null && ry !== null && rw !== null && rh !== null
      ? { x: Number(rx), y: Number(ry), w: Number(rw), h: Number(rh) }
      : null;

  return {
    displayId: params.get('displayId') || '0',
    bx: Number(params.get('bx')) || 0,
    by: Number(params.get('by')) || 0,
    bw,
    bh,
    sf: Number(params.get('sf')) || window.devicePixelRatio || 1,
    initial
  };
}

export const RegionSelector: React.FC = () => {
  const [meta, setMeta] = useState(() => parseQuery());
  const [box, setBox] = useState<Box | null>(() => parseQuery().initial);
  const [drag, setDrag] = useState<{
    kind: DragKind;
    startX: number;
    startY: number;
    origin: Box;
  } | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('transparent-page');
    const unsub = window.glint?.onRegionInit((payload) => {
      setMeta({
        displayId: payload.displayId,
        bx: payload.bx,
        by: payload.by,
        bw: payload.bw,
        bh: payload.bh,
        sf: payload.sf,
        initial: payload.initial
      });
      setBox(payload.initial);
      setDrag(null);
    });
    return () => {
      document.documentElement.classList.remove('transparent-page');
      unsub?.();
    };
  }, []);

  const clampBox = (b: Box): Box => {
    const maxW = window.innerWidth;
    const maxH = window.innerHeight;
    const w = Math.max(MIN_REGION_SIZE, Math.min(maxW, Math.round(b.w)));
    const h = Math.max(MIN_REGION_SIZE, Math.min(maxH, Math.round(b.h)));
    const x = Math.max(0, Math.min(maxW - w, Math.round(b.x)));
    const y = Math.max(0, Math.min(maxH - h, Math.round(b.y)));
    return { x, y, w, h };
  };

  const confirm = (target?: Box | null) => {
    const cur = target || box;
    if (!cur || cur.w < MIN_REGION_SIZE || cur.h < MIN_REGION_SIZE) return;
    const clamped = clampBox(cur);
    const result: RegionRect = {
      x: clamped.x,
      y: clamped.y,
      width: alignEven(clamped.w, MIN_REGION_SIZE),
      height: alignEven(clamped.h, MIN_REGION_SIZE),
      displayId: meta.displayId,
      displayBoundsX: meta.bx,
      displayBoundsY: meta.by,
      displayWidth: meta.bw,
      displayHeight: meta.bh,
      scaleFactor: meta.sf
    };
    void window.glint?.confirmRegion(result);
  };

  const cancel = () => {
    void window.glint?.cancelRegion();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      } else if (e.key === 'Enter' && box) {
        e.preventDefault();
        confirm(box);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [box]);

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: MouseEvent) => {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      const o = drag.origin;

      if (drag.kind === 'create') {
        const x = Math.min(drag.startX, e.clientX);
        const y = Math.min(drag.startY, e.clientY);
        const w = Math.abs(e.clientX - drag.startX);
        const h = Math.abs(e.clientY - drag.startY);
        setBox({ x, y, w, h });
        return;
      }

      if (drag.kind === 'move') {
        setBox(clampBox({ x: o.x + dx, y: o.y + dy, w: o.w, h: o.h }));
        return;
      }

      let left = o.x;
      let top = o.y;
      let right = o.x + o.w;
      let bottom = o.y + o.h;

      if (drag.kind.includes('w')) left = Math.min(right - MIN_REGION_SIZE, Math.max(0, o.x + dx));
      if (drag.kind.includes('e')) right = Math.max(left + MIN_REGION_SIZE, Math.min(window.innerWidth, o.x + o.w + dx));
      if (drag.kind.includes('n')) top = Math.min(bottom - MIN_REGION_SIZE, Math.max(0, o.y + dy));
      if (drag.kind.includes('s')) bottom = Math.max(top + MIN_REGION_SIZE, Math.min(window.innerHeight, o.y + o.h + dy));

      setBox({ x: left, y: top, w: right - left, h: bottom - top });
    };

    const onUp = () => {
      setBox((prev) => (prev && prev.w >= MIN_REGION_SIZE && prev.h >= MIN_REGION_SIZE ? clampBox(prev) : prev));
      setDrag(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [drag]);

  const applyPresetRatio = (rw: number, rh: number) => {
    const cx = box ? box.x + box.w / 2 : window.innerWidth / 2;
    const cy = box ? box.y + box.h / 2 : window.innerHeight / 2;
    const maxW = Math.round(window.innerWidth * 0.72);
    const maxH = Math.round(window.innerHeight * 0.72);
    let w = maxW;
    let h = Math.round((w * rh) / rw);
    if (h > maxH) {
      h = maxH;
      w = Math.round((h * rw) / rh);
    }
    setBox(clampBox({ x: cx - w / 2, y: cy - h / 2, w, h }));
  };

  const validBox = box && box.w >= MIN_REGION_SIZE && box.h >= MIN_REGION_SIZE ? box : null;

  const hudPos = useMemo(() => {
    if (!validBox) return null;
    const hudW = 390;
    const hudH = 42;
    const left = Math.max(12, Math.min(window.innerWidth - hudW - 12, validBox.x + validBox.w - hudW));
    const below = validBox.y + validBox.h + 10;
    const top = below + hudH <= window.innerHeight - 10 ? below : Math.max(12, validBox.y - hudH - 10);
    return { left, top };
  }, [validBox]);

  const handles: Array<{ kind: DragKind; style: React.CSSProperties; cursor: string }> = [
    { kind: 'nw', style: { left: -6, top: -6 }, cursor: 'nwse-resize' },
    { kind: 'n', style: { left: '50%', top: -6, marginLeft: -5 }, cursor: 'ns-resize' },
    { kind: 'ne', style: { right: -6, top: -6 }, cursor: 'nesw-resize' },
    { kind: 'e', style: { right: -6, top: '50%', marginTop: -5 }, cursor: 'ew-resize' },
    { kind: 'se', style: { right: -6, bottom: -6 }, cursor: 'nwse-resize' },
    { kind: 's', style: { left: '50%', bottom: -6, marginLeft: -5 }, cursor: 'ns-resize' },
    { kind: 'sw', style: { left: -6, bottom: -6 }, cursor: 'nesw-resize' },
    { kind: 'w', style: { left: -6, top: '50%', marginTop: -5 }, cursor: 'ew-resize' }
  ];

  return (
    <div
      className="region-overlay-root"
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest('.region-hud, .region-box')) return;
        setDrag({
          kind: 'create',
          startX: e.clientX,
          startY: e.clientY,
          origin: { x: e.clientX, y: e.clientY, w: 0, h: 0 }
        });
      }}
    >
      {/* Dimmed Backdrop with Cutout */}
      <svg className="region-dim-svg">
        <defs>
          <mask id="region-cutout">
            <rect width="100%" height="100%" fill="white" />
            {box && box.w > 2 && box.h > 2 && (
              <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="black" />
            )}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(12, 13, 17, 0.52)" mask="url(#region-cutout)" />
      </svg>

      {/* Initial Guide Pill */}
      {!validBox && (
        <div
          className="region-hud"
          style={{ left: '50%', top: 28, transform: 'translateX(-50%)' }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <span>拖拽框选录制区域</span>
          <button type="button" className="region-preset-btn" onClick={() => applyPresetRatio(16, 9)}>
            16:9
          </button>
          <button type="button" className="region-preset-btn" onClick={() => applyPresetRatio(9, 16)}>
            9:16
          </button>
          <button type="button" className="region-preset-btn" onClick={() => applyPresetRatio(1, 1)}>
            1:1
          </button>
          <button type="button" className="region-preset-btn" onClick={cancel}>
            取消 (Esc)
          </button>
        </div>
      )}

      {/* Selection Box */}
      {box && box.w > 2 && box.h > 2 && (
        <div
          className="region-box"
          style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
          onMouseDown={(e) => {
            e.stopPropagation();
            setDrag({ kind: 'move', startX: e.clientX, startY: e.clientY, origin: { ...box } });
          }}
          onDoubleClick={() => confirm(box)}
        >
          {handles.map((h) => (
            <span
              key={h.kind}
              className="region-handle"
              style={{ ...h.style, cursor: h.cursor }}
              onMouseDown={(e) => {
                e.stopPropagation();
                setDrag({ kind: h.kind, startX: e.clientX, startY: e.clientY, origin: { ...box } });
              }}
            />
          ))}
        </div>
      )}

      {/* Selection Action HUD */}
      {validBox && hudPos && (
        <div
          className="region-hud"
          style={{ left: hudPos.left, top: hudPos.top }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <span className="tabular-nums" style={{ fontWeight: 600 }}>
            {alignEven(validBox.w, MIN_REGION_SIZE)} × {alignEven(validBox.h, MIN_REGION_SIZE)}
          </span>
          <button type="button" className="region-preset-btn" onClick={() => applyPresetRatio(16, 9)}>
            16:9
          </button>
          <button type="button" className="region-preset-btn" onClick={() => applyPresetRatio(9, 16)}>
            9:16
          </button>
          <button type="button" className="region-preset-btn" onClick={() => applyPresetRatio(1, 1)}>
            1:1
          </button>
          <button type="button" className="region-preset-btn" onClick={cancel}>
            取消
          </button>
          <button type="button" className="region-confirm-btn" onClick={() => confirm(validBox)}>
            确认选区
          </button>
        </div>
      )}
    </div>
  );
};
