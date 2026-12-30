import { createPortal } from 'react-dom';
import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Blender-style flat numeric drag slider with:
 * - proportional fill bar
 * - horizontal drag scrubbing (hold Shift for fine control)
 * - click-to-type exact value
 * - optional subtle chevron step buttons
 */
export interface BlenderSliderProps {
  label?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
  className?: string;
  compact?: boolean;
  showArrows?: boolean;
  formatValue?: (v: number) => string;
}

export const BlenderSlider: React.FC<BlenderSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
  className = '',
  compact = false,
  showArrows = false,
  formatValue,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startVal: number; moved: boolean } | null>(null);

  const clampVal = (v: number) => {
    const stepped = Math.round(v / step) * step;
    const dec = step < 1 ? Math.max(1, String(step).split('.')[1]?.length || 1) : 0;
    const rounded = Number(stepped.toFixed(dec));
    return Math.max(min, Math.min(max, rounded));
  };

  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1e-6, max - min)) * 100));
  const display = formatValue ? formatValue(value) : `${value}${unit}`;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editing || e.button !== 0) return;
    e.stopPropagation();
    dragRef.current = { startX: e.clientX, startVal: value, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || !trackRef.current) return;
    e.stopPropagation();
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 2) dragRef.current.moved = true;
    if (!dragRef.current.moved) return;
    const rect = trackRef.current.getBoundingClientRect();
    const fine = e.shiftKey ? 0.15 : 1;
    const delta = (dx / Math.max(40, rect.width)) * (max - min) * fine;
    onChange(clampVal(dragRef.current.startVal + delta));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    const wasClick = !dragRef.current.moved;
    dragRef.current = null;
    if (wasClick) {
      setDraft(String(value));
      setEditing(true);
    }
  };

  const commit = () => {
    const parsed = parseFloat(draft);
    if (!Number.isNaN(parsed)) onChange(clampVal(parsed));
    setEditing(false);
  };

  return (
    <div
      className={`group relative flex items-center bg-[#1b1b1e] border border-[#333338] hover:border-[#4a4a52] rounded-[3px] overflow-hidden select-none ${
        compact ? 'h-[20px] text-[10px]' : 'h-[22px] text-[11px]'
      } ${className}`}
    >
      {showArrows && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange(clampVal(value - step));
          }}
          className="h-full px-0.5 hover:bg-[#3a3a40] text-[#71717a] hover:text-[#e4e4e7] z-10 shrink-0"
        >
          <ChevronLeft size={10} />
        </button>
      )}

      <div
        ref={trackRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        className="relative flex-1 h-full flex items-center cursor-ew-resize"
      >
        <div
          className="absolute inset-y-0 left-0 bg-[#3a3a40] group-hover:bg-[#43434b] pointer-events-none"
          style={{ width: `${pct}%` }}
        />
        {editing ? (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') setEditing(false);
            }}
            className="relative z-20 w-full h-full px-1.5 bg-[#151517] text-[#e4e4e7] font-mono text-center outline-none text-[11px]"
          />
        ) : (
          <div className="relative z-10 w-full px-1.5 flex items-center justify-between gap-2 pointer-events-none">
            {label ? (
              <>
                <span className="text-[#a1a1aa] truncate">{label}</span>
                <span className="text-[#e4e4e7] font-mono tabular-nums shrink-0">{display}</span>
              </>
            ) : (
              <span className="w-full text-center text-[#e4e4e7] font-mono tabular-nums">
                {display}
              </span>
            )}
          </div>
        )}
      </div>

      {showArrows && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange(clampVal(value + step));
          }}
          className="h-full px-0.5 hover:bg-[#3a3a40] text-[#71717a] hover:text-[#e4e4e7] z-10 shrink-0"
        >
          <ChevronRight size={10} />
        </button>
      )}
    </div>
  );
};

/** Flat desktop checkbox / toggle */
export interface ProToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: React.ReactNode;
  title?: string;
  compact?: boolean;
  className?: string;
}

export const ProToggle: React.FC<ProToggleProps> = ({
  checked,
  onChange,
  label,
  title,
  compact = false,
  className = '',
}) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    title={title}
    onClick={() => onChange(!checked)}
    className={`flex items-center gap-1.5 select-none cursor-pointer text-left group ${
      compact ? 'text-[10px]' : 'text-[11px]'
    } ${checked ? 'text-[#e4e4e7]' : 'text-[#a1a1aa] hover:text-[#d4d4d8]'} ${className}`}
  >
    <span
      className={`shrink-0 rounded-[2px] border flex items-center justify-center transition-colors ${
        compact ? 'w-[12px] h-[12px]' : 'w-[13px] h-[13px]'
      } ${
        checked
          ? 'bg-[#e4e4e7] border-[#e4e4e7] text-[#18181a]'
          : 'bg-[#1b1b1e] border-[#424249] group-hover:border-[#62626d]'
      }`}
    >
      {checked && <Check size={compact ? 9 : 10} strokeWidth={3} />}
    </span>
    {label && <span className="truncate">{label}</span>}
  </button>
);

/** Custom flat dark dropdown (replaces native HTML <select>) */
export interface ProSelectOption<T extends string | number> {
  value: T;
  label: string;
}

export interface ProSelectProps<T extends string | number> {
  value: T;
  options: ProSelectOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  compact?: boolean;
  placeholder?: string;
}

export function ProSelect<T extends string | number>({
  value,
  options,
  onChange,
  className = '',
  compact = false,
  placeholder = '—',
}: ProSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Le menu est posé sur la page : une barre qui défile ne peut plus le couper.
  const place = (): React.CSSProperties => {
    const r = rootRef.current!.getBoundingClientRect(), W = rootRef.current!.ownerDocument.defaultView || window;
    const need = Math.min(224, options.length * 24 + 6), below = W.innerHeight - r.bottom - 6, up = below < need && r.top > below, width = Math.max(120, r.width);
    return { position: 'fixed', left: Math.max(4, Math.min(r.left, W.innerWidth - width - 4)), width, maxHeight: Math.max(60, Math.min(224, up ? r.top - 6 : below)), ...(up ? { bottom: W.innerHeight - r.top + 2 } : { top: r.bottom + 2 }) };
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node) && !menuRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const W = rootRef.current?.ownerDocument.defaultView || window; // aussi dans une fenêtre détachée
    W.addEventListener('mousedown', onDown);
    W.addEventListener('keydown', onKey);
    const onMove = (e: Event) => { if (!menuRef.current?.contains(e.target as Node)) setOpen(false); };
    W.addEventListener('scroll', onMove, true);
    W.addEventListener('resize', onMove);
    return () => {
      W.removeEventListener('mousedown', onDown);
      W.removeEventListener('keydown', onKey);
      W.removeEventListener('scroll', onMove, true);
      W.removeEventListener('resize', onMove);
    };
  }, [open]);

  const current = options.find((o) => o.value === value);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`w-full flex items-center justify-between gap-1.5 bg-[#1b1b1e] hover:bg-[#2a2a2f] border border-[#333338] hover:border-[#4a4a52] rounded-[3px] px-2 text-[#e4e4e7] select-none ${
          compact ? 'h-[20px] text-[10px]' : 'h-[22px] text-[11px]'
        }`}
      >
        <span className="truncate">{current ? current.label : placeholder}</span>
        <ChevronDown size={11} className="text-[#71717a] shrink-0" />
      </button>

      {open && rootRef.current && createPortal(
        <div
          ref={menuRef}
          style={place()}
          className="overflow-y-auto bg-[#222225] border border-[#424249] rounded-[3px] shadow-2xl py-0.5 z-[1000]"
          onClick={(e) => e.stopPropagation()}
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-2 py-1 text-left flex items-center justify-between gap-2 ${
                  compact ? 'text-[10px]' : 'text-[11px]'
                } ${
                  selected
                    ? 'bg-[#3a3a40] text-[#ffffff]'
                    : 'text-[#d4d4d8] hover:bg-[#2e2e32]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {selected && <Check size={10} className="text-[#e4e4e7] shrink-0" />}
              </button>
            );
          })}
        </div>,
        rootRef.current.ownerDocument.body
      )}
    </div>
  );
}

/** Flat neutral desktop button */
export interface ProButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
  active?: boolean;
  compact?: boolean;
}

export const ProButton: React.FC<ProButtonProps> = ({
  variant = 'default',
  active = false,
  compact = false,
  className = '',
  children,
  ...props
}) => {
  const base =
    'inline-flex items-center justify-center gap-1.5 rounded-[3px] font-medium transition-colors select-none cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap';
  const size = compact ? 'h-[21px] px-2 text-[10px]' : 'h-[24px] px-2.5 text-[11px]';

  let style = 'bg-[#2e2e32] hover:bg-[#3a3a40] active:bg-[#46464d] border border-[#3a3a40] text-[#e4e4e7]';
  if (variant === 'primary') {
    style = 'bg-[#e4e4e7] hover:bg-[#ffffff] active:bg-[#d4d4d8] border border-[#e4e4e7] text-[#18181a] font-semibold';
  } else if (variant === 'ghost') {
    style = active
      ? 'bg-[#3a3a40] border border-[#52525b] text-[#e4e4e7]'
      : 'bg-transparent hover:bg-[#2e2e32] border border-transparent text-[#a1a1aa] hover:text-[#e4e4e7]';
  } else if (variant === 'danger') {
    style = 'bg-[#2e2e32] hover:bg-[#3f2326] border border-[#3a3a40] hover:border-[#7f1d1d] text-[#d4d4d8] hover:text-[#fca5a5]';
  } else if (active) {
    style = 'bg-[#3a3a40] border border-[#71717a] text-[#ffffff]';
  }

  return (
    <button type="button" className={`${base} ${size} ${style} ${className}`} {...props}>
      {children}
    </button>
  );
};

/** Compact square icon button */
export const ProIconButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; size?: 'sm' | 'md' }
> = ({ active = false, size = 'md', className = '', children, ...props }) => (
  <button
    type="button"
    className={`inline-flex items-center justify-center rounded-[3px] border transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
      size === 'sm' ? 'w-[20px] h-[20px]' : 'w-[24px] h-[24px]'
    } ${
      active
        ? 'bg-[#3a3a40] border-[#71717a] text-[#ffffff]'
        : 'bg-transparent border-transparent hover:bg-[#2e2e32] text-[#a1a1aa] hover:text-[#e4e4e7]'
    } ${className}`}
    {...props}
  >
    {children}
  </button>
);

/** Segmented flat control strip */
export function ProSegmented<T extends string>({
  value,
  options,
  onChange,
  compact = false,
  className = '',
}: {
  value: T;
  options: { value: T; label: React.ReactNode; title?: string }[];
  onChange: (value: T) => void;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`inline-flex bg-[#1b1b1e] border border-[#333338] rounded-[3px] p-[1px] ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={`flex-1 inline-flex items-center justify-center gap-1 rounded-[2px] whitespace-nowrap cursor-pointer transition-colors ${
              compact ? 'px-1.5 h-[18px] text-[10px]' : 'px-2 h-[20px] text-[11px]'
            } ${
              active
                ? 'bg-[#3a3a40] text-[#ffffff] font-medium'
                : 'text-[#a1a1aa] hover:text-[#e4e4e7]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/** Blender-style collapsible panel section */
export const ProSection: React.FC<{
  title: string;
  defaultOpen?: boolean;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, defaultOpen = true, rightSlot, children, className = '' }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`border-b border-[#333338] ${className}`}>
      <div
        onClick={() => setOpen((v) => !v)}
        className="h-[24px] px-2 bg-[#222225] hover:bg-[#2a2a2e] flex items-center justify-between cursor-pointer select-none"
      >
        <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa]">
          <ChevronDown
            size={11}
            className={`transition-transform ${open ? '' : '-rotate-90'}`}
          />
          {title}
        </span>
        {rightSlot && <div onClick={(e) => e.stopPropagation()}>{rightSlot}</div>}
      </div>
      {open && <div className="p-2 bg-[#1e1e21] space-y-1.5">{children}</div>}
    </div>
  );
};

/** Clean flat color swatch button wrapping an invisible OS color picker */
export const ProColorButton: React.FC<{
  value: string;
  onChange: (hex: string) => void;
  title?: string;
  size?: number;
  className?: string;
}> = ({ value, onChange, title, size = 20, className = '' }) => (
  <label
    title={title || value}
    className={`relative inline-block rounded-[2px] border border-[#4a4a52] hover:border-[#a1a1aa] cursor-pointer overflow-hidden shrink-0 ${className}`}
    style={{ width: size, height: size, backgroundColor: value }}
  >
    <input
      type="color"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
    />
  </label>
);

/** Draggable dock/timeline split resize handle */
export const SplitHandle: React.FC<{
  orientation: 'vertical' | 'horizontal';
  onDelta: (delta: number) => void;
  className?: string;
}> = ({ orientation, onDelta, className = '' }) => {
  const draggingRef = useRef<{ last: number } | null>(null);

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    draggingRef.current = { last: orientation === 'vertical' ? e.clientX : e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const curr = orientation === 'vertical' ? e.clientX : e.clientY;
    const delta = curr - draggingRef.current.last;
    draggingRef.current.last = curr;
    onDelta(delta);
  };

  const onUp = () => {
    draggingRef.current = null;
  };

  return (
    <div
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      className={`${
        orientation === 'vertical'
          ? 'w-[4px] h-full cursor-col-resize hover:bg-[#52525b]'
          : 'h-[4px] w-full cursor-row-resize hover:bg-[#52525b]'
      } bg-[#18181a] border-[#333338] transition-colors shrink-0 ${
        orientation === 'vertical' ? 'border-x' : 'border-y'
      } ${className}`}
    />
  );
};
