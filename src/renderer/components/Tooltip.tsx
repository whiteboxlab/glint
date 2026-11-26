import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface TooltipProps {
  label: string;
  children: React.ReactElement<React.HTMLAttributes<HTMLElement>>;
  side?: 'top' | 'bottom';
}

let lastClosedAt = 0;

/**
 * Portal-mounted custom tooltip. Replaces native HTML `title` everywhere so tooltips never
 * clip under overflow:hidden containers, flip automatically near edges, and glide seamlessly.
 */
export const Tooltip: React.FC<TooltipProps> = ({ label, children, side = 'top' }) => {
  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const triggerRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estW = Math.min(260, label.length * 10 + 24);
    const preferTop = side === 'top' ? rect.top > 40 : rect.bottom + 40 > window.innerHeight;
    const rawLeft = rect.left + rect.width / 2 - estW / 2;
    const clampedLeft = Math.max(8, Math.min(window.innerWidth - estW - 8, rawLeft));
    const top = preferTop ? Math.max(6, rect.top - 32) : Math.min(window.innerHeight - 32, rect.bottom + 8);
    setCoords({ left: Math.round(clampedLeft), top: Math.round(top) });
  };

  const show = () => {
    if (!label) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    const delay = Date.now() - lastClosedAt < 350 ? 20 : 280;
    timerRef.current = window.setTimeout(() => {
      computePosition();
      setVisible(true);
    }, delay);
  };

  const hide = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (visible) {
      lastClosedAt = Date.now();
    }
    setVisible(false);
  };

  useEffect(() => {
    if (!visible) return;
    const onGlobalHide = () => hide();
    window.addEventListener('scroll', onGlobalHide, true);
    window.addEventListener('blur', onGlobalHide);
    return () => {
      window.removeEventListener('scroll', onGlobalHide, true);
      window.removeEventListener('blur', onGlobalHide);
    };
  }, [visible]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const childProps = children.props;

  return (
    <>
      {React.cloneElement(children, {
        ref: (node: HTMLElement | null) => {
          triggerRef.current = node;
        },
        onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
          show();
          childProps.onMouseEnter?.(e);
        },
        onMouseLeave: (e: React.MouseEvent<HTMLElement>) => {
          hide();
          childProps.onMouseLeave?.(e);
        },
        onMouseDown: (e: React.MouseEvent<HTMLElement>) => {
          hide();
          childProps.onMouseDown?.(e);
        },
        onClick: (e: React.MouseEvent<HTMLElement>) => {
          hide();
          childProps.onClick?.(e);
        },
        onBlur: (e: React.FocusEvent<HTMLElement>) => {
          hide();
          childProps.onBlur?.(e);
        },
        'aria-label': childProps['aria-label'] || label
      } as React.HTMLAttributes<HTMLElement> & { ref?: React.Ref<HTMLElement> })}
      {visible &&
        createPortal(
          <div className="glint-tooltip" style={{ left: coords.left, top: coords.top }} role="tooltip">
            {label}
          </div>,
          document.body
        )}
    </>
  );
};
