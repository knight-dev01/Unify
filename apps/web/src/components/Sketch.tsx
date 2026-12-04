import { useId, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Trash2, Copy, Square, Circle, Diamond, Type, ArrowRight, Minus, RectangleHorizontal } from 'lucide-react';

// Shapes drawing for Diagram and Analogy blocks: contributors drag boxes,
// circles, diamonds, arrows and labels onto a canvas instead of needing an
// image editor. Stored as plain JSON in the note, drawn as SVG for students.

export type SketchKind = 'rect' | 'round' | 'circle' | 'diamond' | 'text' | 'arrow' | 'line';
export type SketchShape = {
  id: string;
  kind: SketchKind;
  x: number;
  y: number;
  /** Boxes: width/height. Arrows and lines: the end point is (x + w, y + h). */
  w: number;
  h: number;
  text?: string;
  fill?: string;
};
export type Sketch = { w: number; h: number; shapes: SketchShape[] };

// Fixed light fills with dark ink, drawn on white like an uploaded figure,
// so a sketch reads the same in light and dark mode.
export const SKETCH_FILLS = ['#ffffff', '#d3f9e1', '#50ff90', '#fef3c7', '#fbbf24', '#fee2e2', '#dbeafe', '#f1f0ec'];
const INK = '#0a0a0a';
const W = 600;
const HEIGHTS = [260, 340, 460];
const GRID = 10;
const MAX_SHAPES = 80;
const KINDS: SketchKind[] = ['rect', 'round', 'circle', 'diamond', 'text', 'arrow', 'line'];
const isLine = (k: SketchKind) => k === 'arrow' || k === 'line';
const snap = (n: number) => Math.round(n / GRID) * GRID;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function blankSketch(): Sketch {
  return { w: W, h: 340, shapes: [] };
}

/** Cleans a sketch from a note (imported JSON, AI output, old drafts). */
export function sanitizeSketch(raw: unknown): Sketch | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as { h?: unknown; shapes?: unknown };
  const h = HEIGHTS.includes(Number(r.h)) ? Number(r.h) : 340;
  const shapes: SketchShape[] = [];
  for (const s of Array.isArray(r.shapes) ? r.shapes.slice(0, MAX_SHAPES) : []) {
    if (!s || typeof s !== 'object') continue;
    const o = s as Record<string, unknown>;
    const kind = KINDS.includes(o.kind as SketchKind) ? (o.kind as SketchKind) : null;
    const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    if (!kind) continue;
    shapes.push({
      id: typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : Math.random().toString(36).slice(2, 10),
      kind,
      x: clamp(num(o.x), 0, W),
      y: clamp(num(o.y), 0, h),
      w: clamp(num(o.w), -W, W),
      h: clamp(num(o.h), -h, h),
      ...(typeof o.text === 'string' && o.text ? { text: o.text.slice(0, 200) } : {}),
      ...(SKETCH_FILLS.includes(o.fill as string) ? { fill: o.fill as string } : {}),
    });
  }
  return { w: W, h, shapes };
}

function newShape(kind: SketchKind, cx: number, cy: number): SketchShape {
  const id = Math.random().toString(36).slice(2, 10);
  if (isLine(kind)) return { id, kind, x: snap(cx - 60), y: snap(cy), w: 120, h: 0 };
  const w = kind === 'circle' ? 100 : kind === 'diamond' ? 130 : kind === 'text' ? 140 : 140;
  const h = kind === 'circle' ? 100 : kind === 'diamond' ? 90 : kind === 'text' ? 30 : 60;
  return { id, kind, x: snap(cx - w / 2), y: snap(cy - h / 2), w, h, text: kind === 'text' ? 'Label' : '', fill: kind === 'text' ? undefined : '#ffffff' };
}

function ShapeText({ s }: { s: SketchShape }) {
  if (!s.text) return null;
  const lines = s.text.split('\n').slice(0, 6);
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2 - (isLine(s.kind) ? 10 : 0);
  const lh = 17;
  return (
    <text
      x={cx}
      y={cy - ((lines.length - 1) * lh) / 2}
      textAnchor="middle"
      dominantBaseline="central"
      style={{ fontSize: 14, fontWeight: 700, fill: INK, fontFamily: 'var(--fb, Nunito), sans-serif', paintOrder: 'stroke', stroke: isLine(s.kind) ? '#fff' : 'none', strokeWidth: 4, pointerEvents: 'none' }}
    >
      {lines.map((l, i) => (
        <tspan key={i} x={cx} dy={i === 0 ? 0 : lh}>{l}</tspan>
      ))}
    </text>
  );
}

function ShapeBody({ s, marker, selected }: { s: SketchShape; marker: string; selected?: boolean }) {
  const stroke = selected ? '#15803d' : INK;
  const common = { fill: s.fill || '#ffffff', stroke, strokeWidth: selected ? 2.5 : 1.8 };
  const x = Math.min(s.x, s.x + s.w);
  const y = Math.min(s.y, s.y + s.h);
  const w = Math.abs(s.w);
  const h = Math.abs(s.h);
  switch (s.kind) {
    case 'rect':
      return <rect x={x} y={y} width={w} height={h} rx={4} {...common} />;
    case 'round':
      return <rect x={x} y={y} width={w} height={h} rx={Math.min(22, h / 2)} {...common} />;
    case 'circle':
      return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...common} />;
    case 'diamond':
      return <polygon points={`${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}`} {...common} />;
    case 'text':
      return selected ? <rect x={x} y={y} width={w} height={h} fill="none" stroke={stroke} strokeDasharray="4 3" /> : null;
    case 'arrow':
    case 'line':
      return (
        <>
          {/* Wide invisible line so thin arrows are easy to grab. */}
          <line x1={s.x} y1={s.y} x2={s.x + s.w} y2={s.y + s.h} stroke="transparent" strokeWidth={16} />
          <line x1={s.x} y1={s.y} x2={s.x + s.w} y2={s.y + s.h} stroke={stroke} strokeWidth={2.2} markerEnd={s.kind === 'arrow' ? `url(#${marker})` : undefined} />
        </>
      );
  }
}

function Marker({ id }: { id: string }) {
  return (
    <defs>
      <marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
        <path d="M0,0 L10,5 L0,10 z" fill={INK} />
      </marker>
    </defs>
  );
}

/** Read-only drawing, as students see it. */
export function SketchView({ sketch, label }: { sketch: Sketch; label?: string }) {
  const marker = 'mk' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg viewBox={`0 0 ${sketch.w || W} ${sketch.h}`} role="img" aria-label={label || 'Diagram'} style={{ display: 'block', width: '100%', height: 'auto', background: '#fff', borderRadius: 8 }}>
      <Marker id={marker} />
      {sketch.shapes.map((s) => (
        <g key={s.id}>
          <ShapeBody s={s} marker={marker} />
          <ShapeText s={s} />
        </g>
      ))}
    </svg>
  );
}

const PALETTE: { kind: SketchKind; label: string; Icon: typeof Square }[] = [
  { kind: 'rect', label: 'Box', Icon: Square },
  { kind: 'round', label: 'Rounded', Icon: RectangleHorizontal },
  { kind: 'circle', label: 'Circle', Icon: Circle },
  { kind: 'diamond', label: 'Decision', Icon: Diamond },
  { kind: 'arrow', label: 'Arrow', Icon: ArrowRight },
  { kind: 'line', label: 'Line', Icon: Minus },
  { kind: 'text', label: 'Label', Icon: Type },
];

type Drag = { id: string; mode: 'move' | 'size' | 'p1' | 'p2'; px: number; py: number; orig: SketchShape };

/** Drag-and-drop shapes editor. Drag a shape from the palette onto the
 *  canvas (or tap it to drop it in the middle), then drag to move, pull the
 *  green handles to resize or bend arrows, and type its label below. */
export function SketchEditor({ value, onChange }: { value: Sketch; onChange: (s: Sketch) => void }) {
  const marker = 'mk' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [sel, setSel] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const shapes = value.shapes;
  const selected = shapes.find((s) => s.id === sel) || null;

  const toSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  const setShapes = (next: SketchShape[]) => onChange({ ...value, shapes: next });
  const update = (id: string, patch: Partial<SketchShape>) => setShapes(shapes.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const add = (kind: SketchKind, cx = W / 2, cy = value.h / 2) => {
    if (shapes.length >= MAX_SHAPES) return;
    const s = newShape(kind, clamp(cx, 70, W - 70), clamp(cy, 30, value.h - 30));
    setShapes([...shapes, s]);
    setSel(s.id);
  };
  const remove = (id: string) => {
    setShapes(shapes.filter((s) => s.id !== id));
    setSel(null);
  };
  const duplicate = (s: SketchShape) => {
    if (shapes.length >= MAX_SHAPES) return;
    const c = { ...s, id: Math.random().toString(36).slice(2, 10), x: s.x + 20, y: s.y + 20 };
    setShapes([...shapes, c]);
    setSel(c.id);
  };

  const start = (e: RPointerEvent, id: string, mode: Drag['mode']) => {
    e.stopPropagation();
    const s = shapes.find((x) => x.id === id);
    if (!s) return;
    const p = toSvg(e.clientX, e.clientY);
    drag.current = { id, mode, px: p.x, py: p.y, orig: s };
    setSel(id);
    svgRef.current?.setPointerCapture(e.pointerId);
  };
  const move = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toSvg(e.clientX, e.clientY);
    const dx = p.x - d.px;
    const dy = p.y - d.py;
    const o = d.orig;
    if (d.mode === 'move') update(d.id, { x: clamp(snap(o.x + dx), -Math.min(0, o.w), W - Math.max(0, o.w)), y: clamp(snap(o.y + dy), -Math.min(0, o.h), value.h - Math.max(0, o.h)) });
    else if (d.mode === 'size') update(d.id, { w: Math.max(30, snap(o.w + dx)), h: Math.max(20, snap(o.h + dy)) });
    else if (d.mode === 'p1') {
      const nx = clamp(snap(o.x + dx), 0, W);
      const ny = clamp(snap(o.y + dy), 0, value.h);
      update(d.id, { x: nx, y: ny, w: o.x + o.w - nx, h: o.y + o.h - ny });
    } else update(d.id, { w: clamp(snap(o.x + o.w + dx), 0, W) - o.x, h: clamp(snap(o.y + o.h + dy), 0, value.h) - o.y });
  };
  const end = () => {
    drag.current = null;
  };

  const tool = { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 10px', borderRadius: 9999, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 12, fontWeight: 700, cursor: 'grab', touchAction: 'none' } as const;

  return (
    <div>
      <div role="toolbar" aria-label="Shapes" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
        {PALETTE.map(({ kind, label, Icon }) => (
          <button
            key={kind}
            type="button"
            draggable
            onDragStart={(e) => { e.dataTransfer.setData('application/x-unify-shape', kind); e.dataTransfer.effectAllowed = 'copy'; }}
            onClick={() => add(kind)}
            title={`Drag onto the canvas, or tap to add a ${label.toLowerCase()}`}
            style={tool}
          >
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>
      <div
        onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-unify-shape')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
        onDrop={(e) => {
          const kind = e.dataTransfer.getData('application/x-unify-shape') as SketchKind;
          if (!KINDS.includes(kind)) return;
          e.preventDefault();
          const p = toSvg(e.clientX, e.clientY);
          add(kind, p.x, p.y);
        }}
        style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', background: '#fff' }}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${value.h}`}
          tabIndex={0}
          aria-label="Drawing canvas. Select a shape, then press Delete to remove it."
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onPointerDown={() => setSel(null)}
          onKeyDown={(e) => { if (selected && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); remove(selected.id); } }}
          style={{ display: 'block', width: '100%', height: 'auto', touchAction: 'none', outline: 'none', backgroundImage: 'radial-gradient(#d9d6cf 1px, transparent 1px)', backgroundSize: `${(100 * GRID * 2) / W}% ${(100 * GRID * 2) / value.h}%` }}
        >
          <Marker id={marker} />
          {shapes.map((s) => (
            <g
              key={s.id}
              onPointerDown={(e) => start(e, s.id, 'move')}
              onDoubleClick={() => textRef.current?.focus()}
              style={{ cursor: 'move' }}
            >
              <ShapeBody s={s} marker={marker} selected={s.id === sel} />
              <ShapeText s={s} />
            </g>
          ))}
          {selected && (isLine(selected.kind) ? (
            <>
              <circle cx={selected.x} cy={selected.y} r={7} fill="#15803d" stroke="#fff" strokeWidth={2} style={{ cursor: 'crosshair' }} onPointerDown={(e) => start(e, selected.id, 'p1')} />
              <circle cx={selected.x + selected.w} cy={selected.y + selected.h} r={7} fill="#15803d" stroke="#fff" strokeWidth={2} style={{ cursor: 'crosshair' }} onPointerDown={(e) => start(e, selected.id, 'p2')} />
            </>
          ) : (
            <rect x={selected.x + selected.w - 6} y={selected.y + selected.h - 6} width={12} height={12} rx={3} fill="#15803d" stroke="#fff" strokeWidth={2} style={{ cursor: 'nwse-resize' }} onPointerDown={(e) => start(e, selected.id, 'size')} />
          ))}
        </svg>
      </div>
      {shapes.length === 0 && (
        <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 6 }}>Drag a shape onto the canvas (or tap it). Drag shapes to move them; pull the green handle to resize or point an arrow.</div>
      )}
      {selected ? (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <textarea
            ref={textRef}
            value={selected.text || ''}
            onChange={(e) => update(selected.id, { text: e.target.value.slice(0, 200) })}
            rows={2}
            placeholder={isLine(selected.kind) ? 'Label on the arrow (optional)' : 'Text inside the shape'}
            aria-label="Shape text"
            style={{ width: '100%', padding: 8, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface)', color: 'var(--text)', font: 'inherit', fontSize: 13 }}
          />
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            {!isLine(selected.kind) && selected.kind !== 'text' && SKETCH_FILLS.map((f) => (
              <button
                key={f}
                type="button"
                aria-label={`Fill ${f}`}
                onClick={() => update(selected.id, { fill: f })}
                style={{ width: 22, height: 22, borderRadius: 11, background: f, border: `2px solid ${selected.fill === f ? '#15803d' : '#ccc'}`, cursor: 'pointer' }}
              />
            ))}
            <span style={{ flex: 1 }} />
            <button type="button" onClick={() => duplicate(selected)} style={{ ...tool, cursor: 'pointer' }}><Copy size={12} /> Duplicate</button>
            <button type="button" onClick={() => remove(selected.id)} style={{ ...tool, cursor: 'pointer', color: 'var(--u-red)' }}><Trash2 size={12} /> Delete</button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8, fontSize: 12, color: 'var(--text2)' }}>
          Canvas height
          {HEIGHTS.map((h) => (
            <button key={h} type="button" onClick={() => onChange({ ...value, h })} style={{ ...tool, cursor: 'pointer', background: value.h === h ? 'var(--u-good-tint)' : 'var(--surface)' }}>
              {h === 260 ? 'Short' : h === 340 ? 'Medium' : 'Tall'}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
