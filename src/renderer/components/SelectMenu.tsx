import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconCheck, IconChevronDown } from './Icons';

export interface SelectMenuOption {
  value: string;
  label: string;
}

interface SelectMenuProps {
  value: string;
  options: SelectMenuOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

/**
 * Custom accessible dropdown menu (replaces native <select>).
 * Uses pure opacity + translateY entrance (no scale() to avoid CJK subpixel jitter).
 */
export const SelectMenu: React.FC<SelectMenuProps> = ({
  value,
  options,
  onChange,
  disabled,
  ariaLabel
}) => {
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [rect, setRect] = useState<{ left: number; top: number; width: number }>({
    left: 0,
    top: 0,
    width: 220
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((o) => o.value === value) || options[0];

  const openMenu = () => {
    if (disabled || !triggerRef.current) return;
    const box = triggerRef.current.getBoundingClientRect();
    const estHeight = Math.min(240, options.length * 34 + 12);
    const fitsBelow = box.bottom + estHeight + 8 <= window.innerHeight;
    setRect({
      left: Math.max(8, Math.min(window.innerWidth - box.width - 8, box.left)),
      top: fitsBelow ? box.bottom + 5 : Math.max(8, box.top - estHeight - 5),
      width: box.width
    });
    const idx = Math.max(
      0,
      options.findIndex((o) => o.value === value)
    );
    setHighlightIndex(idx);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIndex((i) => (i + 1) % options.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIndex((i) => (i - 1 + options.length) % options.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = options[highlightIndex];
        if (chosen) onChange(chosen.value);
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, options, highlightIndex, onChange]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="select-trigger"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openMenu())}
      >
        <span className="select-trigger-text">{selected?.label || '选择设备'}</span>
        <IconChevronDown size={14} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="select-menu-portal"
            style={{ left: rect.left, top: rect.top, width: rect.width }}
            role="listbox"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`select-option${isSelected ? ' selected' : ''}${
                    idx === highlightIndex ? ' highlighted' : ''
                  }`}
                  onMouseEnter={() => setHighlightIndex(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                >
                  <span>{opt.label}</span>
                  {isSelected && <IconCheck size={14} />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
};
