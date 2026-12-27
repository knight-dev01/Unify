import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { uiScale } from '../lib/uiScale';

// Brand dropdown that opens as a FLOATING OVERLAY above the page —
// the panel never pushes content around or expands the frame it lives in.
//
// Every instance shares the same visible metrics (height, padding, radius,
// type size, item spacing). Call sites may only influence LAYOUT (width,
// flex, margins) — passing a form-field style here will never make one
// dropdown taller or chunkier than another. Long labels extend the panel
// (up to a viewport-safe cap) and truncate cleanly with a title tooltip.
const LAYOUT_KEYS = new Set([
  'width',
  'minWidth',
  'maxWidth',
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'alignSelf',
  'order',
  'margin',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
]);

const TRIGGER_HEIGHT = 44;

export default function Drop({
  value,
  options,
  onChange,
  label,
  style,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  label: string;
  style?: React.CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [listMax, setListMax] = useState(240);
  const [maxW, setMaxW] = useState(380);
  const wrapRef = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);

  const wrapStyle: React.CSSProperties = {};
  for (const [k, v] of Object.entries(style ?? {})) {
    if (LAYOUT_KEYS.has(k)) (wrapStyle as Record<string, unknown>)[k] = v;
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const toggle = () => {
    if (!open && wrapRef.current) {
      const r = wrapRef.current.getBoundingClientRect();
      // The bottom nav covers ~88px; open the way with more room and cap the list to it.
      const below = window.innerHeight - r.bottom - 88 - 16;
      const above = r.top - 16;
      const openUp = below < 262 && above > below;
      setUp(openUp);
      // Screen px → the page's own px (the page may be zoomed: lib/uiScale.ts).
      const z = uiScale();
      setListMax(Math.max(120, Math.min(240, ((openUp ? above : below) - 12) / z)));
      // Never let a wide/long label push the panel past the viewport edge.
      setMaxW(Math.max(180, Math.min(380, (window.innerWidth - r.left - 12) / z)));
    }
    setOpen((v) => !v);
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', minWidth: 0, ...wrapStyle }}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={label}
        style={{
          width: '100%',
          height: TRIGGER_HEIGHT,
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          padding: '0 14px',
          borderRadius: 10,
          border: '1px solid var(--border)',
          background: 'var(--surface)',
          color: 'var(--text)',
          fontSize: 13,
          lineHeight: 1.3,
          boxSizing: 'border-box',
          fontWeight: 700,
          cursor: 'pointer',
        }}
      >
        <span style={{ flex: 1, textAlign: 'left', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {current ? current.label : label}
        </span>
        <ChevronDown size={14} color="var(--u-good)" style={{ transform: open ? 'rotate(180deg)' : 'none', flexShrink: 0 }} />
      </button>
      {open && (
        <div
          className="drop-panel"
          style={{
            position: 'absolute',
            left: 0,
            [up ? 'bottom' : 'top']: 'calc(100% + 8px)',
            zIndex: 130,
            minWidth: '100%',
            width: 'max-content',
            maxWidth: maxW,
            border: '1px solid var(--border)',
            borderRadius: 10,
            overflow: 'hidden',
            background: 'var(--surface)',
            boxShadow: '0 12px 32px rgba(0,0,0,0.16)',
          } as React.CSSProperties}
        >
          <div style={{ maxHeight: listMax, overflowY: 'auto', overscrollBehavior: 'contain', display: 'flex', flexDirection: 'column', gap: 2, padding: 4 }}>
            {options.map((o) => {
              const active = o.value === value;
              return (
                <button
                  key={o.value}
                  type="button"
                  title={o.label}
                  onClick={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                  style={{
                    // Fixed 44px rows: identical height and spacing for every
                    // item, and a proper touch target on phones.
                    display: 'flex',
                    alignItems: 'center',
                    flexShrink: 0,
                    width: '100%',
                    height: 44,
                    textAlign: 'left',
                    padding: '0 12px',
                    lineHeight: '20px',
                    borderRadius: 7,
                    border: 'none',
                    background: active ? 'var(--u-good-tint)' : 'transparent',
                    color: active ? 'var(--u-good)' : 'var(--text)',
                    fontSize: 13,
                    fontWeight: active ? 800 : 600,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {o.label}
                </button>
              );
            })}
            {options.length === 0 && (
              <div style={{ height: 44, display: 'flex', alignItems: 'center', padding: '0 12px', fontSize: 12, color: 'var(--text3)' }}>No options.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

