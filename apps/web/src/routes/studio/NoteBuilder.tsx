import { toastError } from '../../lib/toast';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, ChevronUp, ChevronDown, Check, X } from 'lucide-react';
import ConfirmModal from '../../components/ConfirmModal';
import Drop from '../../components/Drop';
import Formula from '../../components/Formula';
import { MathText } from '../../components/MathText';
import VisualEquation, { parseLatex, type MNode } from '../../components/VisualEquation';
import { uploadDiagram, uploadDiagramFromUrl, isOwnDiagram } from '../../lib/storage';
import { SketchEditor, blankSketch, sanitizeSketch } from '../../components/Sketch';
import MermaidDiagram, { MERMAID_TEMPLATES } from '../../components/MermaidDiagram';
import type {
  ContentBlock,
  EOQ,
  MiniCheckQuestion,
  Subtopic,
  Topic,
  UnifyNote,
} from '../../types/note';

// Visual note editor: builds the exact UnifyNote JSON through forms, so
// non-technical authors never touch raw JSON. Used both for manual compose
// (from scratch) and for editing converted/imported notes in review.

const input = {
  width: '100%',
  padding: 10,
  marginTop: 4,
  border: '1px solid var(--border)',
  borderRadius: 10,
  display: 'block',
  fontSize: 14,
} as const;
const area = { ...input, resize: 'vertical' } as const;
const label = { fontSize: 12, fontWeight: 700, display: 'block' } as const;
const card = {
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  borderRadius: 12,
  padding: 14,
  marginBottom: 12,
} as const;
const sectionTitle = { fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 16, margin: '0 0 8px' } as const;
const hint = { fontSize: 11, color: 'var(--u-warn-ink)', fontWeight: 700, marginTop: 6 } as const;
const iconBtn = {
  padding: 6,
  borderRadius: 8,
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  color: 'var(--text2)',
  display: 'flex',
} as const;
const dangerBtn = { ...iconBtn, color: 'var(--u-red)', border: '1px solid #fecaca' } as const;
const addBtn = {
  padding: '8px 14px',
  borderRadius: 9999,
  background: 'var(--u-good-tint)',
  border: '1px solid var(--u-good)',
  color: 'var(--u-good)',
  fontWeight: 800,
  fontSize: 12,
  display: 'inline-flex',
  gap: 4,
  alignItems: 'center',
} as const;

function move<T>(arr: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= arr.length) return arr;
  const next = [...arr];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// ---- blank factories ----
export function blankSubtopic(topicNum: number): Subtopic {
  return {
    number: `${topicNum}.1`,
    abbr: '',
    title: '',
    content: [{ type: 'paragraph', text: '' }],
    miniCheck: { questions: [{ type: 'reveal', question: '', answer: '' }] },
  };
}

export function blankTopic(n: number): Topic {
  return {
    number: n,
    lecture: 1,
    title: '',
    abbr: '',
    subtopics: [blankSubtopic(n)],
    activeRecall: [],
    pulseCheck: {
      number: n,
      questions: [
        { type: 'mcq', question: '', options: ['', ''], correctIndex: 0 },
        { type: 'mcq', question: '', options: ['', ''], correctIndex: 0 },
        { type: 'fitb', question: '', acceptedAnswers: [''] },
      ],
    },
  };
}

export function blankNote(course: string, week: number): UnifyNote {
  return {
    course,
    week,
    title: '',
    subtitle: '',
    learningOutcome: '',
    metaChips: [course, `Week ${week}`],
    tags: [],
    topics: [blankTopic(1)],
    eoq: { questions: [] },
  };
}

// Robust JSON extraction for pasted AI output. LLMs rarely return bare
// JSON: they add preamble/postamble chatter, markdown fences, trailing
// commas, and // comments. This finds the first balanced {...} block and
// sanitizes the usual sloppiness before parsing, and says exactly what
// failed when it still can't parse.
function matchBrace(src: string, start: number): number {
  let depth = 0;
  let str: string | null = null;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (str) {
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'") {
      str = c;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function loosen(s: string): string {
  // strip // and /* */ comments outside strings, then trailing commas
  let out = '';
  let str: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (str) {
      out += c;
      if (c === '\\') {
        out += s[i + 1] || '';
        i++;
      } else if (c === str) {
        str = null;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      str = c;
      out += c;
      continue;
    }
    if (c === '/' && s[i + 1] === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && s[i + 1] === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i++;
      continue;
    }
    out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

function parseErr(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.replace(/^JSON\.parse:\s*/, '').replace(/^\s*Unexpected token.*position (\d+).*/, 'near character $1');
}

export function extractJsonPayload(
  text: string
): { ok: true; value: unknown } | { ok: false; error: string } {
  const src = text.trim();
  if (!src) return { ok: false, error: 'Nothing pasted yet.' };
  const direct = (): unknown => JSON.parse(src);
  try {
    return { ok: true, value: direct() };
  } catch {
    // fall through to extraction
  }
  const start = src.indexOf('{');
  if (start === -1) {
    return { ok: false, error: 'No JSON object found — copy the {...} block from the AI.' };
  }
  const end = matchBrace(src, start);
  if (end === -1) {
    return { ok: false, error: 'The JSON block looks cut off (unbalanced braces) — copy the full {...} block.' };
  }
  const candidate = src.slice(start, end + 1);
  try {
    return { ok: true, value: JSON.parse(candidate) };
  } catch (e) {
    try {
      return { ok: true, value: JSON.parse(loosen(candidate)) };
    } catch {
      return { ok: false, error: `Invalid JSON (${parseErr(e)}). Fix that spot and re-import.` };
    }
  }
}

// Defensive normalizer for pasted external-AI JSON (and legacy weeks):
// fills every field the reader and this editor touch, drops nothing.
// Shapes and Mermaid code come in from drafts, imports and AI output:
// keep only well-formed data so a bad paste can't break the reader.
function cleanFigure(b: ContentBlock): ContentBlock {
  if (!b || typeof b !== 'object') return b;
  if (b.type === 'analogy') {
    const { sketch, ...rest } = b;
    const sk = sanitizeSketch(sketch);
    return sk && sk.shapes.length ? { ...rest, sketch: sk } : rest;
  }
  if (b.type === 'diagram') {
    const { sketch, mermaid, mode, ...rest } = b;
    const sk = sanitizeSketch(sketch);
    return {
      ...rest,
      ...(mode === 'shapes' || mode === 'code' ? { mode } : {}),
      ...(sk && sk.shapes.length ? { sketch: sk } : {}),
      ...(typeof mermaid === 'string' && mermaid.trim() ? { mermaid: mermaid.slice(0, 5000) } : {}),
    };
  }
  return b;
}

export function normalizeNote(raw: unknown): UnifyNote | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.topics) || r.topics.length === 0) return null;
  const topics: Topic[] = (r.topics as unknown[]).map((t, ti) => {
    const tt = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
    const subs = Array.isArray(tt.subtopics) && tt.subtopics.length ? tt.subtopics : [{}];
    const pulse =
      tt.pulseCheck && typeof tt.pulseCheck === 'object'
        ? (tt.pulseCheck as { number?: unknown; questions?: unknown })
        : null;
    const lec = tt.lecture === 2 || tt.lecture === 3 ? tt.lecture : 1;
    return {
      number: typeof tt.number === 'number' ? tt.number : ti + 1,
      lecture: lec,
      title: typeof tt.title === 'string' ? tt.title : '',
      abbr: typeof tt.abbr === 'string' ? tt.abbr : '',
      audioRef: typeof tt.audioRef === 'string' ? tt.audioRef : null,
      subtopics: subs.map((s, si) => {
        const ss = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
        const mc =
          ss.miniCheck && typeof ss.miniCheck === 'object'
            ? (ss.miniCheck as { questions?: unknown })
            : {};
        return {
          number: typeof ss.number === 'string' ? ss.number : `${ti + 1}.${si + 1}`,
          abbr: typeof ss.abbr === 'string' ? ss.abbr : '',
          title: typeof ss.title === 'string' ? ss.title : '',
          content: Array.isArray(ss.content) ? (ss.content as ContentBlock[]).map(cleanFigure) : [],
          miniCheck: {
            questions: Array.isArray(mc.questions) ? (mc.questions as MiniCheckQuestion[]) : [],
          },
        };
      }),
      activeRecall: Array.isArray(tt.activeRecall)
        ? (tt.activeRecall as NonNullable<Topic['activeRecall']>)
        : [],
      pulseCheck: pulse
        ? {
            number: typeof pulse.number === 'number' ? pulse.number : ti + 1,
            questions: Array.isArray(pulse.questions)
              ? (pulse.questions as MiniCheckQuestion[])
              : [],
          }
        : undefined,
    };
  });
  const eoqRaw = (r.eoq && typeof r.eoq === 'object' ? r.eoq : {}) as { questions?: unknown; timerMinutes?: unknown; passMark?: unknown };
  return {
    course: typeof r.course === 'string' ? r.course : '',
    week: typeof r.week === 'number' ? r.week : 1,
    title: typeof r.title === 'string' ? r.title : '',
    subtitle: typeof r.subtitle === 'string' ? r.subtitle : '',
    learningOutcome: typeof r.learningOutcome === 'string' ? r.learningOutcome : '',
    metaChips: Array.isArray(r.metaChips) ? (r.metaChips as string[]).filter((x) => typeof x === 'string') : [],
    tags: Array.isArray(r.tags) ? (r.tags as string[]).filter((x) => typeof x === 'string') : [],
    topics,
    eoq: {
      questions: Array.isArray(eoqRaw.questions) ? (eoqRaw.questions as EOQ['questions']) : [],
      ...(Number.isFinite(Number(eoqRaw.timerMinutes)) && Number(eoqRaw.timerMinutes) > 0 ? { timerMinutes: Math.min(180, Math.round(Number(eoqRaw.timerMinutes))) } : {}),
      ...(Number.isFinite(Number(eoqRaw.passMark)) && Number(eoqRaw.passMark) > 0 ? { passMark: Math.round(Number(eoqRaw.passMark)) } : {}),
    },
  };
}

function blankBlock(type: ContentBlock['type']): ContentBlock {
  switch (type) {
    case 'paragraph':
      return { type: 'paragraph', text: '' };
    case 'bullets':
      return { type: 'bullets', items: [] };
    case 'formula':
      return { type: 'formula', label: '', equation: '', note: '' };
    case 'symbol':
      return { type: 'symbol', symbol: '', name: '', desc: '' };
    case 'insight':
      return { type: 'insight', text: '' };
    case 'analogy':
      return { type: 'analogy', text: '' };
    case 'diagram':
      return { type: 'diagram', caption: '', description: '', imageRef: null };
    case 'workedExample':
      return { type: 'workedExample', eyebrow: 'Worked Example', title: '', given: [], steps: [], result: '' };
    case 'table':
      return { type: 'table', caption: '', headers: ['', ''], rows: [['', ''], ['', '']] };
  }
}

// Changing a block's type used to wipe what was typed. Text now carries over
// between Text, Insight, Analogy and Bullets (one bullet per line).
function switchBlock(from: ContentBlock, type: ContentBlock['type']): ContentBlock {
  if (from.type === type) return from;
  const next = blankBlock(type);
  const text =
    from.type === 'paragraph' || from.type === 'insight' || from.type === 'analogy'
      ? from.text
      : from.type === 'bullets'
        ? from.items.filter((s) => s.trim()).join('\n')
        : '';
  if (!text) return next;
  if (next.type === 'paragraph' || next.type === 'insight' || next.type === 'analogy') return { ...next, text };
  if (next.type === 'bullets') return { ...next, items: text.split('\n') };
  return next;
}

function blankQuestion(type: MiniCheckQuestion['type']): MiniCheckQuestion {
  if (type === 'mcq') return { type: 'mcq', question: '', options: ['', ''], correctIndex: 0 };
  if (type === 'fitb') return { type: 'fitb', question: '', acceptedAnswers: [''] };
  return { type: 'reveal', question: '', answer: '' };
}

// Mermaid code editor with starter templates and a live preview drawn
// exactly as students will see it.
function MermaidField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
        {MERMAID_TEMPLATES.map((t) => (
          <button key={t.label} type="button" onClick={() => onChange(t.code)} style={{ padding: '5px 10px', borderRadius: 9999, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
            {t.label}
          </button>
        ))}
      </div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, 5000))}
        rows={7}
        spellCheck={false}
        placeholder={'Pick a starter above, or write Mermaid code, e.g.\nflowchart LR\n  A[Pump] --> B[Tank]'}
        aria-label="Diagram code"
        style={{ width: '100%', padding: 10, border: `1px solid ${err ? 'var(--u-red)' : 'var(--border)'}`, borderRadius: 10, background: 'var(--surface)', color: 'var(--text)', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12 }}
      />
      {err && <div style={{ fontSize: 11, color: 'var(--u-red)', fontWeight: 700, marginTop: 4 }}>Not drawn yet: {err}</div>}
      {value.trim() && (
        <div style={{ marginTop: 8, border: '1px dashed var(--border)', borderRadius: 8, padding: 8, background: 'var(--surface)' }}>
          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)', marginBottom: 4 }}>READER PREVIEW — LIVE</div>
          <MermaidDiagram code={value} onError={setErr} />
        </div>
      )}
      <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 6 }}>Flowcharts, UML class, sequence and state diagrams, ER diagrams. Guide: mermaid.js.org</div>
    </div>
  );
}

const BLOCK_TYPES: { id: ContentBlock['type']; label: string }[] = [
  { id: 'paragraph', label: 'Text' },
  { id: 'bullets', label: 'Bullets' },
  { id: 'formula', label: 'Formula' },
  { id: 'insight', label: 'Insight' },
  { id: 'analogy', label: 'Analogy' },
  { id: 'symbol', label: 'Symbol' },
  { id: 'diagram', label: 'Diagram' },
  { id: 'workedExample', label: 'Worked example' },
  { id: 'table', label: 'Table' },
];

// Topics number from 1 WITHIN each Part (lecture), never globally (BUG-009).
export function renumberTopics(topics: Topic[]): Topic[] {
  const counters: Record<number, number> = {};
  return topics.map((t) => {
    const lec = t.lecture || 1;
    counters[lec] = (counters[lec] || 0) + 1;
    const n = counters[lec];
    return {
      ...t,
      lecture: lec,
      number: n,
      pulseCheck: t.pulseCheck ? { ...t.pulseCheck, number: n } : t.pulseCheck,
      subtopics: t.subtopics.map((s, si) => ({ ...s, number: `${n}.${si + 1}` })),
    };
  });
}

const CHECK_TYPES: { id: MiniCheckQuestion['type']; label: string }[] = [
  { id: 'mcq', label: 'MCQ' },
  { id: 'fitb', label: 'Fill-in' },
  { id: 'reveal', label: 'Reveal' },
];

// ---- diagram image attach (BUG-003): upload to Supabase Storage or paste
// a URL. Stored as the block's imageRef; readers render it in the figure.
export function DiagramImage({
  imageRef,
  course,
  week,
  onChange,
}: {
  imageRef: string | null;
  course: string;
  week: number;
  onChange: (url: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setErrorState] = useState('');
  // Toast mirror: every failure surfaces globally AND stays readable inline.
  const setError = (m: string) => { setErrorState(m); if (m) toastError(m); };
  const [urlInput, setUrlInput] = useState('');
  // The prepared picture, shown while it uploads.
  const [preview, setPreview] = useState<string | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  // The upload takes a few seconds. Calling the onChange from when it started
  // would write back the note as it was then, wiping a caption typed meanwhile.
  const latestOnChange = useRef(onChange);
  latestOnChange.current = onChange;

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const res = await uploadDiagram(file, course, week, setPreview);
      if (res.url) {
        latestOnChange.current(res.url);
        setUrlInput('');
      } else {
        setError(res.error || 'Upload failed.');
      }
    } catch {
      setError('Upload failed. Check your connection and try again.');
    } finally {
      setBusy(false);
      setPreview(null);
    }
  };

  // A pasted link is saved as our own copy (links from AI image tools expire
  // and then show as a broken picture to students).
  const useLink = async () => {
    const u = urlInput.trim();
    if (!u) return;
    setBusy(true);
    setError('');
    try {
      const res = await uploadDiagramFromUrl(u, course, week, setPreview);
      if (res.url) {
        latestOnChange.current(res.url);
        setUrlInput('');
      } else {
        setError(res.error || "That picture couldn't be saved. Save it and upload it instead.");
      }
    } finally {
      setBusy(false);
      setPreview(null);
    }
  };
  const external = !!imageRef && !isOwnDiagram(imageRef);

  return (
    <div style={{ marginTop: 8 }}>
      {imageRef ? (
        <div>
          {broken === imageRef ? (
            <div role="alert" style={{ display: 'grid', placeItems: 'center', width: '100%', aspectRatio: '16 / 9', background: 'var(--surface)', borderRadius: 8, border: '1px dashed var(--u-red)', color: 'var(--u-red)', fontSize: 13, fontWeight: 700, textAlign: 'center', padding: 12 }}>
              This picture doesn't load. Remove it and upload it again.
            </div>
          ) : (
            <img src={imageRef} alt="Diagram preview" onError={() => setBroken(imageRef)} style={{ display: 'block', width: '100%', aspectRatio: '16 / 9', objectFit: 'contain', background: '#fff', borderRadius: 8, border: '1px solid var(--border)' }} />
          )}
          <button
            onClick={() => onChange(null)}
            style={{ marginTop: 6, background: 'none', border: 'none', color: 'var(--u-red)', fontSize: 12, fontWeight: 700, textDecoration: 'underline' }}
          >
            Remove image
          </button>
          {external && (
            <div style={{ marginTop: 6, padding: 8, borderRadius: 8, border: '1px solid var(--u-amber, #fbbf24)', fontSize: 12, color: 'var(--text2)' }}>
              This picture is a link to another site, which can stop working after you publish.{' '}
              <button
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setError('');
                  void uploadDiagramFromUrl(imageRef, course, week)
                    .then((res) => (res.url ? latestOnChange.current(res.url) : setError(res.error || "Couldn't save a copy. Save the picture and upload it.")))
                    .finally(() => setBusy(false));
                }}
                style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text)', fontWeight: 800, textDecoration: 'underline', fontSize: 12 }}
              >
                {busy ? 'Saving…' : 'Save a copy in Unify Learn'}
              </button>
            </div>
          )}
          {error && <div style={{ fontSize: 12, color: 'var(--u-red)', marginTop: 6 }}>{error}</div>}
        </div>
      ) : (
        <>
          {busy && preview && <img src={preview} alt="Uploading this picture" style={{ display: 'block', width: '100%', aspectRatio: '16 / 9', objectFit: 'contain', background: '#fff', borderRadius: 8, border: '1px solid var(--border)', opacity: 0.6, marginBottom: 6 }} />}
          <label
            style={{ display: 'block', padding: 12, border: '1px dashed var(--border)', borderRadius: 10, textAlign: 'center', fontSize: 13, fontWeight: 700, color: 'var(--text2)', cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.6 : 1 }}
          >
            {busy ? 'Uploading…' : 'Upload diagram image (cropped to 16:9 from the centre)'}
            <input
              type="file"
              accept="image/*"
              disabled={busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void upload(f); }}
              style={{ display: 'none' }}
            />
          </label>
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            <input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="…or paste an image URL"
              style={{ ...input, marginTop: 0, flex: 1, minWidth: 0 }}
            />
            <button
              disabled={busy}
              onClick={() => void useLink()}
              style={{ ...addBtn }}
            >
              {busy ? 'Saving…' : 'Use'}
            </button>
          </div>
          {error && <div style={{ fontSize: 12, color: 'var(--u-red)', marginTop: 6 }}>{error}</div>}
        </>
      )}
    </div>
  );
}

// A number box that lets you type "-", "0." or "1e-3" on the way to a number.
// The plain number input snapped every half-typed value to 0, so negative
// answers could not be typed at all.
function NumberField({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(() => (Number.isFinite(value) ? String(value) : ''));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (Number(text) !== value) setText(Number.isFinite(value) ? String(value) : '');
  }
  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(',', '.');
        setText(t);
        const n = Number(t);
        if (t.trim() !== '' && Number.isFinite(n)) onChange(n);
      }}
      placeholder="e.g. 12.5"
      style={input}
    />
  );
}

// ---- block editor ----
function EquationInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [tree, setTree] = useState<MNode[] | null>(() => null);
  const [tooHard, setTooHard] = useState(false);
  const [built, setBuilt] = useState('');
  const [before, setBefore] = useState('');
  const openVisual = (initial: MNode[]) => {
    setBefore(value);
    setTree(initial);
    setTooHard(false);
    setBuilt('');
  };
  return (
    <div>
      {tree === null && !tooHard && (
        <>
          {value.trim() ? (
            <div style={{ background: 'var(--surface)', border: '1px dashed var(--border)', borderRadius: 8, padding: '10px 12px', marginBottom: 8 }}>
              <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)', marginBottom: 4 }}>RENDERED</div>
              <Formula latex={value} display />
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <button
              type="button"
              onClick={() => {
                if (!value.trim()) {
                  openVisual([]);
                  return;
                }
                const parsed = parseLatex(value);
                if (parsed) openVisual(parsed);
                else setTooHard(true);
              }}
              style={{ flex: 1, padding: 10, borderRadius: 12, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '3px solid #c69a1a', fontWeight: 800, fontSize: 13 }}
            >
              {value.trim() ? 'Open visual builder' : 'Build equation visually'}
            </button>
          </div>
        </>
      )}
      {tooHard && (
        <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: 12, marginBottom: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 700 }}>This equation is too advanced to rebuild visually — kept exactly as published:</div>
          <div style={{ marginTop: 8, background: 'var(--surface)', border: '1px dashed var(--border)', borderRadius: 8, padding: '10px 12px' }}>
            <Formula latex={value} display />
          </div>
          <button type="button" onClick={() => openVisual([])} style={{ marginTop: 8, padding: '8px 14px', borderRadius: 9999, background: 'var(--surface)', border: '1px solid var(--border)', fontWeight: 700, fontSize: 12, color: 'var(--u-good)' }}>
            Start over visually (replaces it)
          </button>
        </div>
      )}
      {tree !== null &&
        createPortal(
          <div role="dialog" aria-modal="true" aria-label="Equation builder" className="eq-overlay">
            <div className="eq-bar">
              <button type="button" className="eq-x" onClick={() => { onChange(before); setTree(null); }}>Cancel</button>
              <div style={{ flex: 1, textAlign: 'center', fontWeight: 800 }}>Equation builder</div>
              <button type="button" className="eq-done" onClick={() => setTree(null)}>Done</button>
            </div>
            <div className="eq-body">
              <div className="eq-preview">
                <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)', marginBottom: 4 }}>HOW STUDENTS WILL SEE IT</div>
                {(built || value).trim() ? <Formula latex={built || value} display /> : <span style={{ color: 'var(--text3)', fontSize: 12 }}>Your equation appears here as you build it.</span>}
              </div>
              <VisualEquation
                initial={tree}
                onBuild={(latex) => {
                  setBuilt(latex);
                  onChange(latex);
                }}
              />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
// Marker shortcuts (WhatsApp-style, zero code): *bold*, _italic_,
// ~strike~ compile to <strong>/<em>/<s> behind the scenes — the stored
// note and the reader only ever see real tags. HTML regions and \(...\) /
// \[...\] math are never touched; a backslash escapes (\* stays literal).
export function convertMarkers(src: string): string {
  if (!src || !/[*_~]/.test(src)) return src;
  const parts: string[] = [];
  const re = /(<[^>]*>|\\\([^]*?\\\)|\\\[[\s\S]*?\\\])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const pushText = (t: string) => {
    if (t) parts.push(convertMarkerText(t));
  };
  while ((m = re.exec(src))) {
    pushText(src.slice(last, m.index));
    parts.push(m[0]);
    last = m.index + m[0].length;
  }
  pushText(src.slice(last));
  return parts.join('');
}

function convertMarkerText(t: string): string {
  // Word-ish boundaries: snake_case and a*b stay literal, spaced markers compile.
  return t
    .replace(/(?<![\w\\])\*([^*\n]+?)\*(?![\w*])/g, '<strong>$1</strong>')
    .replace(/(?<![\w\\])_([^_\n]+?)_(?![\w_])/g, '<em>$1</em>')
    .replace(/(?<![\w\\])~([^~\n]+?)~(?![\w~])/g, '<s>$1</s>')
    .replace(/\\([*_~])/g, '$1');
}
function RichArea({ value, onChange, rows, placeholder, ariaLabel }: { value: string; onChange: (v: string) => void; rows: number; placeholder?: string; ariaLabel?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const wrap = (open: string, close: string) => {
    const el = ref.current;
    if (!el) {
      onChange(convertMarkers(`${value}${open}${close}`));
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const sel = value.slice(start, end) || 'text';
    const next = value.slice(0, start) + open + sel + close + value.slice(end);
    onChange(convertMarkers(next));
    requestAnimationFrame(() => {
      try {
        el.focus();
        const pos = start + open.length + sel.length + close.length;
        el.setSelectionRange(pos, pos);
      } catch {
        // focus restore is cosmetic
      }
    });
  };
  const btn = {
    padding: '4px 12px',
    borderRadius: 8,
    border: '1px solid var(--border)',
    background: 'var(--surface)',
    fontWeight: 800,
    fontSize: 12,
    cursor: 'pointer',
  } as const;
  return (
    <div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 6 }} role="toolbar" aria-label="Text formatting">
        <button type="button" onClick={() => wrap('*', '*')} style={{ ...btn, fontWeight: 900 }} aria-label="Bold (*text*)" title="Bold — or type *text*">B</button>
        <button type="button" onClick={() => wrap('_', '_')} style={{ ...btn, fontStyle: 'italic' }} aria-label="Italic (_text_)" title="Italic — or type _text_">I</button>
        <button type="button" onClick={() => wrap('~', '~')} style={{ ...btn, textDecoration: 'line-through' }} aria-label="Strikethrough (~text~)" title="Strikethrough — or type ~text~">S</button>
      </div>
      <textarea ref={ref} value={value} onChange={(e) => onChange(convertMarkers(e.target.value))} rows={rows} placeholder={placeholder} aria-label={ariaLabel} style={area} />
    </div>
  );
}
export function BlockEditor({
  block,
  course,
  week,
  onChange,
  onDelete,
  onUp,
  onDown,
}: {
  block: ContentBlock;
  course: string;
  week: number;
  onChange: (b: ContentBlock) => void;
  onDelete: () => void;
  onUp: () => void;
  onDown: () => void;
}) {
  const head = (title: string) => (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
      <Drop
        value={block.type}
        options={BLOCK_TYPES.map((t) => ({ value: t.id, label: t.label }))}
        onChange={(v) => onChange(switchBlock(block, v as ContentBlock['type']))}
        label="Block type"
        style={{ width: 'auto', maxWidth: 180, flexShrink: 0 }}
      />
      <span style={{ flex: 1 }} />
      <button onClick={onUp} style={iconBtn} aria-label="Move up"><ChevronUp size={14} /></button>
      <button onClick={onDown} style={iconBtn} aria-label="Move down"><ChevronDown size={14} /></button>
      <button onClick={onDelete} style={dangerBtn} aria-label="Delete block"><Trash2 size={14} /></button>
    </div>
  );
  if (block.type === 'paragraph') {
    return (
      <div style={{ ...card, background: 'var(--surface2)', borderLeft: '3px solid var(--u-green)' }}>
        {head('Text')}
        <RichArea value={block.text} onChange={(v) => onChange({ ...block, text: v })} rows={3} placeholder="Paragraph text — select words and hit B / I…" ariaLabel="Paragraph text" />
        {block.text.trim() && (
          <div style={{ marginTop: 8, background: 'var(--surface)', border: '1px dashed var(--border)', borderRadius: 8, padding: '10px 12px' }}>
            <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)', marginBottom: 4 }}>READER PREVIEW</div>
            <MathText html={block.text} />
          </div>
        )}
      </div>
    );
  }
  if (block.type === 'bullets') {
    return (
      <div style={{ ...card, background: 'var(--surface2)', borderLeft: '3px solid var(--u-green)' }}>
        {head('Bullets')}
        <RichArea
          value={block.items.join('\n')}
          onChange={(v) => onChange({ ...block, items: v.split('\n') })}
          rows={4}
          placeholder={'One bullet per line…'}
          ariaLabel="Bullets, one per line"
        />
      </div>
    );
  }
  if (block.type === 'formula') {
    return (
      <div style={{ ...card, background: 'var(--surface2)', borderLeft: '3px solid var(--u-green)' }}>
        {head('Formula')}
        <label style={label}>Label<input value={block.label} onChange={(e) => onChange({ ...block, label: e.target.value })} placeholder="e.g. Arithmetic mean" style={input} /></label>
        {/* NOT a <label>: a tap on a non-interactive box inside a <label>
        gets forwarded to the label's first button — which is the a/b key,
        so every box tap inserted a fraction. Caption stays, semantics don't. */}
        <div style={{ ...label, marginTop: 8 }}>Equation (LaTeX)
          <span style={{ display: 'block', marginTop: 6 }}>
            <EquationInput value={block.equation} onChange={(v) => onChange({ ...block, equation: v })} />
          </span>
        </div>
        {!block.equation.trim() && (
          <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 6 }}>Build it visually above — it renders inside the editor exactly as students see it.</div>
        )}
        <label style={{ ...label, marginTop: 8 }}>Note (optional)<input value={block.note || ''} onChange={(e) => onChange({ ...block, note: e.target.value })} placeholder="What the symbols mean…" style={input} /></label>
      </div>
    );
  }
  if (block.type === 'symbol') {
    const glyphs = ['α', 'β', 'γ', 'δ', 'ε', 'θ', 'λ', 'μ', 'ρ', 'σ', 'φ', 'ω', 'Ω', 'π', 'Δ'];
    return (
      <div style={{ ...card, background: 'var(--surface2)', borderLeft: '3px solid var(--u-green)' }}>
        {head('Symbol')}
        <label style={label}>Symbol<input value={block.symbol} onChange={(e) => onChange({ ...block, symbol: e.target.value })} placeholder="e.g. Ns — or tap a Greek letter below" style={input} /></label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }} role="toolbar" aria-label="Greek letters">
          {glyphs.map((g) => (
            <button key={g} type="button" onClick={() => onChange({ ...block, symbol: `${block.symbol}${g}` })} style={{ minWidth: 32, padding: '5px 4px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--u-good)', fontSize: 14, fontWeight: 700, cursor: 'pointer', textAlign: 'center' }}>
              {g}
            </button>
          ))}
        </div>
        {block.symbol.trim() && (
          <div style={{ marginTop: 8, background: 'var(--surface)', border: '1px dashed var(--border)', borderRadius: 8, padding: '10px 12px' }}>
            <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)', marginBottom: 4 }}>READER PREVIEW — LIVE</div>
            <MathText html={/^\\/.test(block.symbol.trim()) ? `\\(${block.symbol.trim()}\\)` : block.symbol} />
          </div>
        )}
        <label style={{ ...label, marginTop: 8 }}>Name<input value={block.name} onChange={(e) => onChange({ ...block, name: e.target.value })} placeholder="e.g. Synchronous speed" style={input} /></label>
        <label style={{ ...label, marginTop: 8 }}>Description<textarea value={block.desc} onChange={(e) => onChange({ ...block, desc: e.target.value })} rows={2} style={area} /></label>
      </div>
    );
  }
  if (block.type === 'insight') {
    return (
      <div style={{ ...card, background: 'var(--surface2)', borderLeft: '3px solid var(--u-green)' }}>
        {head(block.kind === 'definition' ? 'Definition' : block.kind === 'note' ? 'Take note' : 'Insight')}
        <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
          {([[undefined, 'Key insight'], ['definition', 'Definition'], ['note', 'Take note']] as const).map(([k, l]) => (
            <button key={l} type="button" onClick={() => onChange({ ...block, kind: k })} style={{ padding: '6px 10px', borderRadius: 9999, fontSize: 12, fontWeight: 800, border: block.kind === k ? 'none' : '1px solid var(--border)', background: block.kind === k ? 'var(--u-black)' : 'var(--surface)', color: block.kind === k ? '#fff' : 'var(--text2)', cursor: 'pointer' }}>{l}</button>
          ))}
        </div>
        {block.kind === 'note' && (
          <label style={label}>Label<input value={block.label || ''} onChange={(e) => onChange({ ...block, label: e.target.value.slice(0, 60) })} placeholder="e.g. Where a system ends" style={input} /></label>
        )}
        <RichArea value={block.text} onChange={(v) => onChange({ ...block, text: v })} rows={2} placeholder="Key insight, common mistake…" ariaLabel="Insight text" />
      </div>
    );
  }
  if (block.type === 'analogy') {
    return (
      <div style={{ ...card, background: 'var(--surface2)', borderLeft: '3px solid var(--u-green)' }}>
        {head('Analogy')}
        <RichArea value={block.text} onChange={(v) => onChange({ ...block, text: v })} rows={2} placeholder="Real-world analogy…" ariaLabel="Analogy text" />
        {block.sketch ? (
          <div style={{ marginTop: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)' }}>PICTURE (SHAPES)</span>
              <span style={{ flex: 1 }} />
              <button type="button" onClick={() => { const { sketch: _drop, ...rest } = block; void _drop; onChange(rest); }} style={{ ...dangerBtn, fontSize: 11, fontWeight: 700 }}>Remove picture</button>
            </div>
            <SketchEditor value={block.sketch} onChange={(sk) => onChange({ ...block, sketch: sk })} />
          </div>
        ) : (
          <button type="button" onClick={() => onChange({ ...block, sketch: blankSketch() })} style={{ ...addBtn, marginTop: 8 }}>
            <Plus size={12} /> Add a picture with shapes
          </button>
        )}
      </div>
    );
  }
  if (block.type === 'diagram') {
    return (
      <div style={{ ...card, background: 'var(--surface2)', borderLeft: '3px solid var(--u-green)' }}>
        {head('Diagram')}
        <label style={label}>Caption<input value={block.caption} onChange={(e) => onChange({ ...block, caption: e.target.value })} placeholder="Fig 2.1 — …" style={input} /></label>
        <label style={{ ...label, marginTop: 8 }}>Description<textarea value={block.description} onChange={(e) => onChange({ ...block, description: e.target.value })} rows={2} placeholder="What the figure shows…" style={area} /></label>
        <div role="tablist" aria-label="How to make the diagram" style={{ display: 'flex', gap: 6, marginTop: 10, marginBottom: 8 }}>
          {([['image', 'Upload image'], ['shapes', 'Draw with shapes'], ['code', 'Diagram code (UML)']] as const).map(([m, l]) => {
            const on = (block.mode || 'image') === m;
            return (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => onChange({ ...block, mode: m, ...(m === 'shapes' && !block.sketch ? { sketch: blankSketch() } : {}) })}
                style={{ flex: 1, padding: '8px 6px', borderRadius: 10, fontSize: 12, fontWeight: 800, border: on ? 'none' : '1px solid var(--border)', background: on ? 'var(--u-black)' : 'var(--surface)', color: on ? '#fff' : 'var(--text2)', cursor: 'pointer' }}
              >
                {l}
              </button>
            );
          })}
        </div>
        {(block.mode || 'image') === 'image' && (
          <DiagramImage
            imageRef={block.imageRef}
            course={course}
            week={week}
            onChange={(imageRef) => onChange({ ...block, imageRef })}
          />
        )}
        {block.mode === 'shapes' && (
          <SketchEditor value={block.sketch || blankSketch()} onChange={(sk) => onChange({ ...block, sketch: sk })} />
        )}
        {block.mode === 'code' && <MermaidField value={block.mermaid || ''} onChange={(v) => onChange({ ...block, mermaid: v })} />}
      </div>
    );
  }
  if (block.type === 'table') {
    const cols = Math.max(1, block.headers.length);
    const setCell = (ri: number, ci: number, v: string) => onChange({ ...block, rows: block.rows.map((r, i) => (i === ri ? r.map((c, j) => (j === ci ? v : c)) : r)) });
    return (
      <div style={{ ...card, background: 'var(--surface2)', borderLeft: '3px solid var(--u-green)' }}>
        {head('Table')}
        <label style={label}>Caption<input value={block.caption} onChange={(e) => onChange({ ...block, caption: e.target.value })} placeholder="Table 1.1 — …" style={input} /></label>
        <div style={{ overflowX: 'auto', marginTop: 8 }}>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr>
                {block.headers.map((h, ci) => (
                  <th key={ci} style={{ padding: 2 }}>
                    <input aria-label={`Column ${ci + 1} heading`} value={h} onChange={(e) => onChange({ ...block, headers: block.headers.map((x, j) => (j === ci ? e.target.value : x)) })} placeholder={`Heading ${ci + 1}`} style={{ ...input, marginTop: 0, fontWeight: 800, minWidth: 90 }} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((r, ri) => (
                <tr key={ri}>
                  {r.map((c, ci) => (
                    <td key={ci} style={{ padding: 2 }}>
                      <input aria-label={`Row ${ri + 1}, column ${ci + 1}`} value={c} onChange={(e) => setCell(ri, ci, e.target.value)} style={{ ...input, marginTop: 0, minWidth: 90 }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <button type="button" style={addBtn} onClick={() => onChange({ ...block, rows: [...block.rows, Array(cols).fill('')] })}><Plus size={12} /> Row</button>
          <button type="button" style={addBtn} disabled={cols >= 6} onClick={() => onChange({ ...block, headers: [...block.headers, ''], rows: block.rows.map((r) => [...r, '']) })}><Plus size={12} /> Column</button>
          {block.rows.length > 1 && <button type="button" style={dangerBtn} onClick={() => onChange({ ...block, rows: block.rows.slice(0, -1) })}>Remove last row</button>}
          {cols > 1 && <button type="button" style={dangerBtn} onClick={() => onChange({ ...block, headers: block.headers.slice(0, -1), rows: block.rows.map((r) => r.slice(0, -1)) })}>Remove last column</button>}
        </div>
      </div>
    );
  }
  // Worked example: every field editable (it used to be read-only).
  const steps = block.steps || [];
  // Auto labels ("Step 2") follow the order; a custom label is kept.
  const relabel = (arr: typeof steps) => arr.map((s, k) => (!s.label || /^Step \d+$/.test(s.label) ? { ...s, label: `Step ${k + 1}` } : s));
  const setStep = (i: number, patch: Partial<(typeof steps)[number]>) =>
    onChange({ ...block, steps: steps.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  return (
    <div style={{ ...card, background: 'var(--surface2)', borderLeft: '3px solid var(--u-green)' }}>
      {head('Worked example')}
      <label style={label}>Small heading<input value={block.eyebrow} onChange={(e) => onChange({ ...block, eyebrow: e.target.value })} placeholder="Worked Example" style={input} /></label>
      <label style={{ ...label, marginTop: 8 }}>Problem<textarea value={block.title} onChange={(e) => onChange({ ...block, title: e.target.value })} rows={2} placeholder="e.g. Find the pressure 5 m below the surface of water" style={area} /></label>
      <label style={{ ...label, marginTop: 8 }}>Given (one per line)<textarea value={(block.given || []).join('\n')} onChange={(e) => onChange({ ...block, given: e.target.value.split('\n') })} rows={2} placeholder={'h = 5 m\nρ = 1000 kg/m³'} style={area} /></label>
      <div style={{ fontSize: 12, fontWeight: 800, marginTop: 10 }}>Steps ({steps.length})</div>
      {steps.map((st, i) => (
        <div key={i} style={{ ...card, background: 'var(--surface)', marginTop: 6, marginBottom: 0, padding: 10 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--u-good)' }}>STEP {i + 1}</span>
            <span style={{ flex: 1 }} />
            <button type="button" onClick={() => onChange({ ...block, steps: relabel(move(steps, i, -1)) })} style={iconBtn} aria-label={`Move step ${i + 1} up`}><ChevronUp size={14} /></button>
            <button type="button" onClick={() => onChange({ ...block, steps: relabel(move(steps, i, 1)) })} style={iconBtn} aria-label={`Move step ${i + 1} down`}><ChevronDown size={14} /></button>
            <button type="button" onClick={() => onChange({ ...block, steps: relabel(steps.filter((_, k) => k !== i)) })} style={dangerBtn} aria-label={`Delete step ${i + 1}`}><Trash2 size={14} /></button>
          </div>
          <label style={label}>What this step does<input value={st.title} onChange={(e) => setStep(i, { title: e.target.value })} placeholder="e.g. Apply P = ρgh" style={input} /></label>
          <label style={{ ...label, marginTop: 8 }}>Explanation (optional)<textarea value={st.body} onChange={(e) => setStep(i, { body: e.target.value })} rows={2} style={area} /></label>
          <div style={{ ...label, marginTop: 8 }}>Working (optional)
            <span style={{ display: 'block', marginTop: 6 }}>
              <EquationInput value={st.math} onChange={(v) => setStep(i, { math: v })} />
            </span>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => onChange({ ...block, steps: relabel([...steps, { label: '', title: '', body: '', math: '' }]) })} style={{ ...addBtn, marginTop: 8 }}>
        <Plus size={12} /> Step
      </button>
      <label style={{ ...label, marginTop: 10 }}>Answer<input value={block.result} onChange={(e) => onChange({ ...block, result: e.target.value })} placeholder="e.g. P = 49.05 kPa" style={input} /></label>
    </div>
  );
}

// ---- check question editor ----
function QuestionEditor({
  q,
  lockType,
  onChange,
  onDelete,
}: {
  q: MiniCheckQuestion;
  lockType?: MiniCheckQuestion['type'];
  onChange: (q: MiniCheckQuestion) => void;
  onDelete: () => void;
}) {
  return (
    <div style={{ ...card, background: 'var(--surface2)' }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
        {lockType ? (
          <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--u-good)' }}>{lockType.toUpperCase()} (fixed)</span>
        ) : (
          <Drop
            value={q.type}
            options={CHECK_TYPES.map((t) => ({ value: t.id, label: t.label }))}
            onChange={(v) => onChange({ ...blankQuestion(v as MiniCheckQuestion['type']), question: q.question })}
            label="Question type"
            style={{ width: 'auto', maxWidth: 180, flexShrink: 0 }}
          />
        )}
        <span style={{ flex: 1 }} />
        <button onClick={onDelete} style={dangerBtn} aria-label="Delete question"><Trash2 size={14} /></button>
      </div>
      <label style={label}>Question<textarea value={q.question} onChange={(e) => onChange({ ...q, question: e.target.value })} rows={2} placeholder={q.type === 'fitb' ? 'Use ________ for the blank…' : 'Question text…'} style={area} /></label>
      {q.type === 'mcq' && (
        <>
          <label style={{ ...label, marginTop: 8 }}>Options (one per line)<textarea value={q.options.join('\n')} onChange={(e) => { const options = e.target.value.split('\n'); onChange({ ...q, options, correctIndex: Math.min(q.correctIndex, Math.max(options.length - 1, 0)) }); }} rows={Math.max(q.options.length + 1, 2)} style={area} /></label>
          <label style={{ ...label, marginTop: 8 }}>Correct answer
            <Drop
              value={String(q.correctIndex)}
              options={q.options.map((o, i) => ({ value: String(i), label: `${String.fromCharCode(65 + i)} — ${(o || '').slice(0, 40) || `(option ${i + 1})`}` }))}
              onChange={(v) => onChange({ ...q, correctIndex: Number(v) })}
              label="Correct answer"
              style={{ width: '100%', marginTop: 4 }}
            />
          </label>
        </>
      )}
      {q.type === 'fitb' && (
        <label style={{ ...label, marginTop: 8 }}>Accepted answers (one per line)<textarea value={q.acceptedAnswers.join('\n')} onChange={(e) => onChange({ ...q, acceptedAnswers: e.target.value.split('\n') })} rows={2} style={area} /></label>
      )}
      {q.type === 'reveal' && (
        <label style={{ ...label, marginTop: 8 }}>Answer<textarea value={q.answer} onChange={(e) => onChange({ ...q, answer: e.target.value })} rows={2} style={area} /></label>
      )}
    </div>
  );
}

// ---- main builder ----
export type BuilderFocus = { view: 'topics' | 'quiz'; ti?: number; sec?: string };

export function NoteBuilder({ note, onChange, initialStep }: { note: UnifyNote; onChange: (n: UnifyNote) => void; initialStep?: BuilderFocus | null }) {  const set = (patch: Partial<UnifyNote>) => onChange({ ...note, ...patch });
  const setTopics = (topics: Topic[]) => set({ topics });

  const renumber = renumberTopics;

  // Deleting is one tap, so it can be undone: the bar offers Undo until the
  // next edit (it only shows while the note is still the one the delete made).
  const [undo, setUndo] = useState<{ prev: UnifyNote; after: UnifyNote; label: string } | null>(null);
  const delNote = (next: UnifyNote, what: string) => {
    setUndo({ prev: note, after: next, label: what });
    onChange(next);
  };
  const delTopics = (topics: Topic[], what: string) => delNote({ ...note, topics }, what);

  const mcqCount = note.eoq.questions.filter((q) => q.type === 'mcq').length;
  const [confirmTopic, setConfirmTopic] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const at = Math.max(0, Math.min(active, note.topics.length - 1));
  const multiLecture = new Set(note.topics.map((t) => t.lecture || 1)).size > 1;

  // Manual mode edits one part at a time: Week, then each topic's details,
  // parts, recall cards and pulse check, then the quiz. Back/Next walk the
  // same order, so nothing is skipped and nothing is crowded onto one screen.
  const stepsRef = useRef<HTMLDivElement>(null);
  type View = 'week' | 'topics' | 'quiz';
  const [view, setView] = useState<View>(initialStep?.view || 'week');
  const [secRaw, setSec] = useState(initialStep?.sec || 'details');
  // Deep link from review (per-question Edit): land on the right step and
  // scroll it into view on mount.
  const focusedOnce = useRef(false);
  useEffect(() => {
    if (!initialStep || focusedOnce.current) return;
    focusedOnce.current = true;
    if (typeof initialStep.ti === 'number') setActive(Math.max(0, initialStep.ti));
    window.requestAnimationFrame(() => {
      const bar = stepsRef.current;
      if (!bar) return;
      try { bar.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { /* ignore */ }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const curTopic = note.topics[at];
  const sec = secRaw.startsWith('part') && Number(secRaw.slice(4)) >= (curTopic?.subtopics.length ?? 0) ? 'details' : secRaw;
  type Step = { view: View; ti: number; sec: string; label: string };
  const steps: Step[] = [{ view: 'week', ti: 0, sec: 'details', label: 'Week details' }];
  note.topics.forEach((t, ti) => {
    steps.push({ view: 'topics', ti, sec: 'details', label: `Topic ${t.number} · Details` });
    t.subtopics.forEach((s, si) => steps.push({ view: 'topics', ti, sec: 'part' + si, label: `Topic ${t.number} · Part ${s.number}` }));
    steps.push({ view: 'topics', ti, sec: 'recall', label: `Topic ${t.number} · Recall cards` });
    steps.push({ view: 'topics', ti, sec: 'pulse', label: `Topic ${t.number} · Pulse check` });
  });
  steps.push({ view: 'quiz', ti: 0, sec: 'details', label: 'End-of-week quiz' });
  const curIdx = Math.max(0, steps.findIndex((st) => st.view === view && (view !== 'topics' || (st.ti === at && st.sec === sec))));
  const goStep = (st: Step) => {
    setView(st.view);
    if (st.view === 'topics') {
      setActive(st.ti);
      setSec(st.sec);
    }
    // Land back on the Week / Topics / Quiz header (not the top of the whole page), and move
    // keyboard and screen-reader focus there too, so the new section starts in view.
    window.requestAnimationFrame(() => {
      const bar = stepsRef.current;
      if (!bar) return;
      try { bar.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { /* ignore */ }
      try { bar.focus({ preventScroll: true }); } catch { /* ignore */ }
    });
  };

  return (
    <div>
      {confirmTopic !== null && (
        <ConfirmModal
          title={`Delete Part ${note.topics[confirmTopic]?.lecture || 1} Topic ${note.topics[confirmTopic]?.number ?? confirmTopic + 1}?`}
          body="Its parts, checks and recalls go with it. This cannot be undone."
          confirmLabel="Delete topic"
          onConfirm={() => {
            const ti = confirmTopic;
            setConfirmTopic(null);
            setTopics(renumber(note.topics.filter((_, xi) => xi !== ti)));
            setActive(Math.max(0, Math.min(at, note.topics.length - 2)));
          }}
          onCancel={() => setConfirmTopic(null)}
        />
      )}
      <div className="nb-steps" ref={stepsRef} tabIndex={-1} role="tablist" aria-label="Note sections">
        {([['week', 'Week'], ['topics', 'Topics'], ['quiz', 'Quiz']] as const).map(([id, name]) => (
          <button key={id} role="tab" aria-selected={view === id} className={`chip chip--sm${view === id ? ' chip--on' : ''}`} onClick={() => goStep(steps.find((s) => s.view === id) as Step)}>{name}</button>
        ))}
        <span className="nb-count">Step {curIdx + 1} of {steps.length}</span>
      </div>

      {view === 'week' && (
      <div className="nb-pane" style={card}>
        <h3 style={sectionTitle}>Week details</h3>
        <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 8 }}>{note.course} · Week {note.week}</div>
        <label style={label}>Week title<input value={note.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Energy Sources" style={input} /></label>
        <label style={{ ...label, marginTop: 8 }}>Subtitle<input value={note.subtitle} onChange={(e) => set({ subtitle: e.target.value })} placeholder="One-line summary" style={input} /></label>
        <label style={{ ...label, marginTop: 8 }}>Learning outcome<textarea value={note.learningOutcome} onChange={(e) => set({ learningOutcome: e.target.value })} rows={2} placeholder="By the end of this week…" style={area} /></label>
        <label style={{ ...label, marginTop: 8 }}>Tags (comma-separated)<input value={note.tags.join(', ')} onChange={(e) => set({ tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} placeholder="Turbine, Density" style={input} /></label>
      </div>
      )}

      {view === 'topics' && (
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '4px 0 12px' }} role="tablist" aria-label="Topics">
        {note.topics.map((t, ti) => (
          <button
            key={ti}
            role="tab"
            aria-selected={ti === at}
            className={`chip chip--sm${ti === at ? ' chip--on' : ''}`}
            onClick={() => { setActive(ti); setSec('details'); }}
          >
            {multiLecture ? `L${t.lecture || 1} · ` : ''}Topic {t.number}
          </button>
        ))}
        <button
          className="chip chip--sm"
          onClick={() => { setTopics(renumber([...note.topics, blankTopic(note.topics.length + 1)])); setActive(note.topics.length); setSec('details'); }}
        >
          + Topic
        </button>
      </div>
      )}

      {note.topics.map((t, ti) => ti !== at || view !== 'topics' ? null : (
        <div key={ti} className="nb-pane" style={card}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
            <h3 style={{ ...sectionTitle, margin: 0, flex: 1 }}>Part {t.lecture || 1} · Topic {t.number}</h3>
            <Drop
              label="Part (of this week)"
              value={String(t.lecture || 1)}
              options={[1, 2, 3].map((l) => ({ value: String(l), label: `Part ${l}` }))}
              onChange={(v) => {
                const topics = [...note.topics];
                topics[ti] = { ...t, lecture: Number(v) || 1 };
                setTopics(renumber(topics));
              }}
              style={{ width: 'auto', flexShrink: 0 }}
            />
            <button onClick={() => setTopics(renumber(move(note.topics, ti, -1)))} style={iconBtn} aria-label="Move topic up"><ChevronUp size={14} /></button>
            <button onClick={() => setTopics(renumber(move(note.topics, ti, 1)))} style={iconBtn} aria-label="Move topic down"><ChevronDown size={14} /></button>
            <button onClick={() => { if (note.topics.length > 1) setConfirmTopic(ti); }} disabled={note.topics.length <= 1} style={{ ...dangerBtn, opacity: note.topics.length <= 1 ? 0.4 : 1 }} aria-label="Delete topic"><Trash2 size={14} /></button>
          </div>
          <div className="nb-secs" role="tablist" aria-label="Parts of this topic">
            <button role="tab" aria-selected={sec === 'details'} className={`chip chip--sm${sec === 'details' ? ' chip--on' : ''}`} onClick={() => setSec('details')}>Details</button>
            {t.subtopics.map((s, si) => (
              <button key={si} role="tab" aria-selected={sec === 'part' + si} className={`chip chip--sm${sec === 'part' + si ? ' chip--on' : ''}`} onClick={() => setSec('part' + si)}>Part {s.number}</button>
            ))}
            <button className="chip chip--sm" onClick={() => { const topics = [...note.topics]; topics[ti] = { ...t, subtopics: [...t.subtopics, blankSubtopic(t.number)] }; setTopics(renumber(topics)); setSec('part' + t.subtopics.length); }}>+ Part</button>
            <button role="tab" aria-selected={sec === 'recall'} className={`chip chip--sm${sec === 'recall' ? ' chip--on' : ''}`} onClick={() => setSec('recall')}>Recall ({(t.activeRecall || []).length})</button>
            <button role="tab" aria-selected={sec === 'pulse'} className={`chip chip--sm${sec === 'pulse' ? ' chip--on' : ''}`} onClick={() => setSec('pulse')}>Pulse check</button>
          </div>
          {sec === 'details' && (
          <>
          <label style={label}>Title<input value={t.title} onChange={(e) => { const topics = [...note.topics]; topics[ti] = { ...t, title: e.target.value }; setTopics(topics); }} placeholder="Topic title" style={input} /></label>
          <label style={{ ...label, marginTop: 8 }}>Short tag<input value={t.abbr} onChange={(e) => { const topics = [...note.topics]; topics[ti] = { ...t, abbr: e.target.value }; setTopics(topics); }} placeholder="e.g. HYDRO" style={input} /></label>
          </>
          )}

          {t.subtopics.map((s, si) => sec !== 'part' + si ? null : (
            <div key={si} style={{ marginTop: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--u-good)', marginBottom: 8 }}>Part {s.number} · {s.title || '(untitled)'}</div>
              <label style={label}>Part title<input value={s.title} onChange={(e) => { const topics = [...note.topics]; const subs = [...topics[ti].subtopics]; subs[si] = { ...s, title: e.target.value }; topics[ti] = { ...t, subtopics: subs }; setTopics(topics); }} placeholder="Section title" style={input} /></label>
              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {s.content.map((b, bi) => (
                  <BlockEditor
                    key={bi}
                    block={b}
                    course={note.course}
                    week={note.week}
                    onChange={(nb) => { const topics = [...note.topics]; const subs = [...topics[ti].subtopics]; const blocks = [...subs[si].content]; blocks[bi] = nb; subs[si] = { ...s, content: blocks }; topics[ti] = { ...t, subtopics: subs }; setTopics(topics); }}
                    onDelete={() => { const topics = [...note.topics]; const subs = [...topics[ti].subtopics]; subs[si] = { ...s, content: subs[si].content.filter((_, xi) => xi !== bi) }; topics[ti] = { ...t, subtopics: subs }; delTopics(topics, 'Block deleted'); }}
                    onUp={() => { const topics = [...note.topics]; const subs = [...topics[ti].subtopics]; subs[si] = { ...s, content: move(subs[si].content, bi, -1) }; topics[ti] = { ...t, subtopics: subs }; setTopics(topics); }}
                    onDown={() => { const topics = [...note.topics]; const subs = [...topics[ti].subtopics]; subs[si] = { ...s, content: move(subs[si].content, bi, 1) }; topics[ti] = { ...t, subtopics: subs }; setTopics(topics); }}
                  />
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                {BLOCK_TYPES.map((bt) => (
                  <button key={bt.id} onClick={() => { const topics = [...note.topics]; const subs = [...topics[ti].subtopics]; subs[si] = { ...s, content: [...subs[si].content, blankBlock(bt.id)] }; topics[ti] = { ...t, subtopics: subs }; setTopics(topics); }} style={addBtn}>
                    <Plus size={12} /> {bt.label}
                  </button>
                ))}
              </div>
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 6 }}>Quick checks ({s.miniCheck.questions.length})</div>
                {s.miniCheck.questions.length === 0 && <div style={hint}>Add at least 1 check question.</div>}
                {s.miniCheck.questions.map((q, qi) => (
                  <QuestionEditor
                    key={qi}
                    q={q}
                    onChange={(nq) => { const topics = [...note.topics]; const subs = [...topics[ti].subtopics]; const qs = [...subs[si].miniCheck.questions]; qs[qi] = nq; subs[si] = { ...s, miniCheck: { questions: qs } }; topics[ti] = { ...t, subtopics: subs }; setTopics(topics); }}
                    onDelete={() => { const topics = [...note.topics]; const subs = [...topics[ti].subtopics]; subs[si] = { ...s, miniCheck: { questions: subs[si].miniCheck.questions.filter((_, xi) => xi !== qi) } }; topics[ti] = { ...t, subtopics: subs }; delTopics(topics, 'Quick check deleted'); }}
                  />
                ))}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                  {CHECK_TYPES.map((ct) => (
                    <button key={ct.id} onClick={() => { const topics = [...note.topics]; const subs = [...topics[ti].subtopics]; subs[si] = { ...s, miniCheck: { questions: [...subs[si].miniCheck.questions, blankQuestion(ct.id)] } }; topics[ti] = { ...t, subtopics: subs }; setTopics(topics); }} style={addBtn}>
                      <Plus size={12} /> {ct.label}
                    </button>
                  ))}
                </div>
              </div>
              {t.subtopics.length > 1 && (
                <button onClick={() => { const topics = [...note.topics]; topics[ti] = { ...t, subtopics: t.subtopics.filter((_, xi) => xi !== si) }; delTopics(renumber(topics), `Part ${s.number} removed`); setSec('details'); }} style={{ ...dangerBtn, marginTop: 8, fontSize: 12, fontWeight: 700, padding: '6px 12px' }}>
                  Remove this part
                </button>
              )}
            </div>
          ))}

          {sec === 'recall' && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 6 }}>Recall cards ({(t.activeRecall || []).length})</div>
            {(t.activeRecall || []).length === 0 && <div style={hint}>Add at least 1 recall card.</div>}
            {(t.activeRecall || []).map((c, ci) => (
              <div key={ci} style={{ ...card, background: 'var(--surface2)' }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--u-good)' }}>CARD {ci + 1}</span>
                  <span style={{ flex: 1 }} />
                  <button onClick={() => { const topics = [...note.topics]; topics[ti] = { ...t, activeRecall: (topics[ti].activeRecall || []).filter((_, xi) => xi !== ci) }; delTopics(topics, 'Recall card deleted'); }} style={dangerBtn} aria-label="Delete recall card"><Trash2 size={14} /></button>
                </div>
                <label style={label}>Badge (Definition / Mechanism / Comparison / Application)<input value={c.badge} onChange={(e) => { const topics = [...note.topics]; const cards = [...(topics[ti].activeRecall || [])]; cards[ci] = { ...c, badge: e.target.value }; topics[ti] = { ...t, activeRecall: cards }; setTopics(topics); }} placeholder="Definition" style={input} /></label>
                <label style={{ ...label, marginTop: 8 }}>Question<textarea value={c.question} onChange={(e) => { const topics = [...note.topics]; const cards = [...(topics[ti].activeRecall || [])]; cards[ci] = { ...c, question: e.target.value }; topics[ti] = { ...t, activeRecall: cards }; setTopics(topics); }} rows={2} style={area} /></label>
                <label style={{ ...label, marginTop: 8 }}>Answer<textarea value={c.answer} onChange={(e) => { const topics = [...note.topics]; const cards = [...(topics[ti].activeRecall || [])]; cards[ci] = { ...c, answer: e.target.value }; topics[ti] = { ...t, activeRecall: cards }; setTopics(topics); }} rows={2} style={area} /></label>
              </div>
            ))}
            <button onClick={() => { const topics = [...note.topics]; topics[ti] = { ...t, activeRecall: [...(topics[ti].activeRecall || []), { badge: 'Definition', question: '', answer: '' }] }; setTopics(topics); }} style={addBtn}>
              <Plus size={12} /> Recall card
            </button>
          </div>
          )}

          {sec === 'pulse' && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 6 }}>Pulse check (fixed: MCQ, MCQ, Fill-in)</div>
            {(t.pulseCheck?.questions || []).map((q, qi) => (
              <QuestionEditor
                key={qi}
                q={q}
                lockType={qi < 2 ? 'mcq' : 'fitb'}
                onChange={(nq) => {
                  // type locked by position; only fields change
                  const fixed = qi < 2 ? { ...nq, type: 'mcq' as const } : { ...nq, type: 'fitb' as const };
                  const topics = [...note.topics];
                  const qs = [...(topics[ti].pulseCheck?.questions || [])];
                  qs[qi] = fixed as MiniCheckQuestion;
                  topics[ti] = { ...t, pulseCheck: { number: t.number, questions: qs } };
                  setTopics(topics);
                }}
                onDelete={() => {
                  // reset slot instead of removing (shape must stay 3)
                  const topics = [...note.topics];
                  const qs = [...(topics[ti].pulseCheck?.questions || [])];
                  qs[qi] = qi < 2
                    ? { type: 'mcq', question: '', options: ['', ''], correctIndex: 0 }
                    : { type: 'fitb', question: '', acceptedAnswers: [''] };
                  topics[ti] = { ...t, pulseCheck: { number: t.number, questions: qs } };
                  setTopics(topics);
                }}
              />
            ))}
            {!t.pulseCheck && (
              <button onClick={() => { const topics = [...note.topics]; topics[ti] = { ...t, pulseCheck: blankTopic(t.number).pulseCheck }; setTopics(topics); }} style={addBtn}>
                <Plus size={12} /> Add pulse check
              </button>
            )}
          </div>
          )}
        </div>
      ))}


      {view === 'quiz' && (
      <div className="nb-pane" style={{ ...card, marginTop: 12 }}>
        <h3 style={sectionTitle}>End-of-week quiz</h3>
        <div style={{ fontSize: 12, fontWeight: 700, color: note.eoq.questions.length === 10 && mcqCount >= 6 ? 'var(--u-good)' : 'var(--u-warn-ink)', marginBottom: 8 }}>
          {note.eoq.questions.length}/10 questions · {mcqCount} multiple choice (at least 6) · {note.eoq.questions.length - mcqCount} written (fill-in, number or maths)
        </div>
        <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
          <label style={{ ...card, background: 'var(--surface2)', flex: 1, margin: 0, padding: 12 }}>
            <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)' }}>TIMER (MINUTES)</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={180}
              value={note.eoq.timerMinutes ?? ''}
              placeholder="None"
              aria-label="Quiz timer in minutes"
              onChange={(e) => {
                const v = Math.max(0, Math.min(180, Math.round(Number(e.target.value) || 0)));
                const { timerMinutes: _drop, ...rest } = note.eoq;
                set({ eoq: v > 0 ? { ...rest, timerMinutes: v } : rest });
              }}
              style={{ ...input, marginTop: 6, fontSize: 18, fontWeight: 800 }}
            />
            <span style={{ fontSize: 11, color: 'var(--text2)' }}>Starts at the first answer. Blank = untimed.</span>
          </label>
          <label style={{ ...card, background: 'var(--surface2)', flex: 1, margin: 0, padding: 12 }}>
            <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)' }}>PASS MARK (OF {note.eoq.questions.length || 10})</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={Math.max(1, note.eoq.questions.length)}
              value={note.eoq.passMark ?? ''}
              placeholder={String(Math.ceil((note.eoq.questions.length || 10) * 0.6))}
              aria-label="Quiz pass mark"
              onChange={(e) => {
                const v = Math.max(0, Math.min(Math.max(1, note.eoq.questions.length), Math.round(Number(e.target.value) || 0)));
                const { passMark: _drop, ...rest } = note.eoq;
                set({ eoq: v > 0 ? { ...rest, passMark: v } : rest });
              }}
              style={{ ...input, marginTop: 6, fontSize: 18, fontWeight: 800 }}
            />
            <span style={{ fontSize: 11, color: 'var(--text2)' }}>Correct answers needed. Blank = 60%.</span>
          </label>
        </div>
        {note.eoq.questions.map((q, qi) => (
          <div key={qi} style={{ ...card, background: 'var(--surface2)' }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--u-good)' }}>Q{qi + 1}</span>
              <Drop
                value={q.type}
                options={[{ value: 'mcq', label: 'MCQ' }, { value: 'fitb', label: 'Fill-in' }, { value: 'number', label: 'Number' }, { value: 'maths', label: 'Maths' }, { value: 'short', label: 'Short answer' }]}
                onChange={(v) => {
                  const qs = [...note.eoq.questions];
                  const base = { number: qi + 1, question: q.question, feedback: q.feedback || { correct: '', wrong: '' }, topicRef: q.topicRef || '1' };
                  qs[qi] = v === 'mcq'
                    ? { ...base, type: 'mcq', options: ['', ''], correct: 'A' }
                    : v === 'number'
                      ? { ...base, type: 'number', answer: 0 }
                      : v === 'short'
                        ? { ...base, type: 'short', modelAnswer: '' }
                        : { ...base, type: v as 'fitb' | 'maths', acceptedAnswers: [''] };
                  set({ eoq: { ...note.eoq, questions: qs } });
                }}
                label="EOQ type"
                style={{ width: 'auto', maxWidth: 140, flexShrink: 0 }}
              />
              <span style={{ flex: 1 }} />
              {/* Renumber after a delete: the quiz keys questions by number, so a gap
              followed by "+ MCQ" gave two questions the same number. */}
              <button onClick={() => delNote({ ...note, eoq: { ...note.eoq, questions: note.eoq.questions.filter((_, xi) => xi !== qi).map((x, i) => ({ ...x, number: i + 1 })) } }, `Quiz question ${qi + 1} deleted`)} style={dangerBtn} aria-label="Delete EOQ question"><Trash2 size={14} /></button>
            </div>
            <label style={label}>Question<textarea value={q.question} onChange={(e) => { const qs = [...note.eoq.questions]; qs[qi] = { ...q, question: e.target.value }; set({ eoq: { ...note.eoq, questions: qs } }); }} rows={2} placeholder={q.type === 'fitb' ? 'Use ________ for the blank…' : 'Question text…'} style={area} /></label>
            {q.type === 'mcq' && q.options && (
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)' }}>OPTIONS · TAP A LETTER TO MARK THE RIGHT ANSWER</div>
                {q.options.map((opt, oi) => {
                  const letter = String.fromCharCode(65 + oi);
                  const right = (q.correct || 'A') === letter;
                  const apply = (options: string[], correct: string) => {
                    const qs = [...note.eoq.questions];
                    qs[qi] = { ...q, options, correct };
                    set({ eoq: { ...note.eoq, questions: qs } });
                  };
                  return (
                    <div key={oi} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 6, borderRadius: 12, background: right ? 'var(--u-good-tint)' : 'var(--surface)', border: `1px solid ${right ? 'var(--u-good)' : 'var(--border)'}` }}>
                      <button
                        type="button"
                        aria-label={`Mark ${letter} as the correct answer`}
                        aria-pressed={right}
                        onClick={() => apply(q.options as string[], letter)}
                        style={{ width: 36, height: 36, borderRadius: 18, border: 'none', flexShrink: 0, fontWeight: 800, fontSize: 13, background: right ? 'var(--u-good)' : 'var(--surface2)', color: right ? 'var(--u-on-good)' : 'var(--text2)' }}
                      >
                        {right ? <Check size={16} /> : letter}
                      </button>
                      <input
                        value={opt}
                        onChange={(e) => { const options = [...(q.options as string[])]; options[oi] = e.target.value; apply(options, q.correct || 'A'); }}
                        placeholder={`Option ${letter}`}
                        aria-label={`Option ${letter}`}
                        style={{ ...input, margin: 0, flex: 1, minWidth: 0 }}
                      />
                      {q.options!.length > 2 && (
                        <button
                          type="button"
                          aria-label={`Remove option ${letter}`}
                          onClick={() => {
                            const options = (q.options as string[]).filter((_, xi) => xi !== oi);
                            const ci = (q.correct || 'A').charCodeAt(0) - 65;
                            const next = ci === oi ? 0 : ci > oi ? ci - 1 : ci;
                            apply(options, String.fromCharCode(65 + next));
                          }}
                          style={iconBtn}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}
                {q.options.length < 6 && (
                  <button type="button" className="chip chip--sm" style={{ alignSelf: 'flex-start' }} onClick={() => { const qs = [...note.eoq.questions]; qs[qi] = { ...q, options: [...(q.options as string[]), ''] }; set({ eoq: { ...note.eoq, questions: qs } }); }}>
                    + Option
                  </button>
                )}
              </div>
            )}
            {(q.type === 'fitb' || q.type === 'maths') && (
              <label style={{ ...label, marginTop: 8 }}>
                {q.type === 'maths' ? 'Accepted expressions (one per line; any equivalent form the student types counts, e.g. 8ρV^3/27)' : 'Accepted answers (one per line)'}
                <textarea value={(q.acceptedAnswers || []).join('\n')} onChange={(e) => { const qs = [...note.eoq.questions]; qs[qi] = { ...q, acceptedAnswers: e.target.value.split('\n') }; set({ eoq: { ...note.eoq, questions: qs } }); }} rows={2} style={area} />
              </label>
            )}
            {q.type === 'short' && (
              <label style={{ ...label, marginTop: 8 }}>
                Model answer (students mark themselves against it)
                <textarea rows={4} value={q.modelAnswer || ''} onChange={(e) => { const qs = [...note.eoq.questions]; qs[qi] = { ...q, modelAnswer: e.target.value }; set({ eoq: { ...note.eoq, questions: qs } }); }} style={{ width: '100%', display: 'block' }} />
              </label>
            )}
            {q.type === 'number' && (
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <label style={{ ...label, flex: '1 1 110px' }}>Answer<NumberField value={q.answer as number} onChange={(n) => { const qs = [...note.eoq.questions]; qs[qi] = { ...q, answer: n }; set({ eoq: { ...note.eoq, questions: qs } }); }} /></label>
                <label style={{ ...label, flex: '1 1 110px' }}>Allow ± (blank = 1%)<input type="number" step="any" min={0} value={q.tolerance ?? ''} onChange={(e) => { const qs = [...note.eoq.questions]; const v = e.target.value; qs[qi] = { ...q, tolerance: v === '' ? undefined : Math.max(0, Number(v)) }; set({ eoq: { ...note.eoq, questions: qs } }); }} style={input} /></label>
                <label style={{ ...label, flex: '1 1 90px' }}>Unit<input value={q.unit || ''} onChange={(e) => { const qs = [...note.eoq.questions]; qs[qi] = { ...q, unit: e.target.value || undefined }; set({ eoq: { ...note.eoq, questions: qs } }); }} placeholder="kW" style={input} /></label>
              </div>
            )}
            <label style={{ ...label, marginTop: 8 }}>Feedback when correct<input value={q.feedback?.correct || ''} onChange={(e) => { const qs = [...note.eoq.questions]; qs[qi] = { ...q, feedback: { correct: e.target.value, wrong: q.feedback?.wrong || '' } }; set({ eoq: { ...note.eoq, questions: qs } }); }} style={input} /></label>
            <label style={{ ...label, marginTop: 8 }}>Feedback when wrong<input value={q.feedback?.wrong || ''} onChange={(e) => { const qs = [...note.eoq.questions]; qs[qi] = { ...q, feedback: { correct: q.feedback?.correct || '', wrong: e.target.value } }; set({ eoq: { ...note.eoq, questions: qs } }); }} style={input} /></label>
            {/* A picker, not free text: a typo here pointed the student's "Review: Topic N" at nothing. */}
            <label style={{ ...label, marginTop: 8 }}>Tests which topic
              <Drop
                value={q.topicRef || '1'}
                options={[
                  ...(q.topicRef && !note.topics.some((t) => String(t.number) === q.topicRef) ? [{ value: q.topicRef, label: `Topic ${q.topicRef} (not in this week)` }] : []),
                  ...note.topics
                    .filter((t, i, all) => all.findIndex((x) => x.number === t.number) === i)
                    .map((t) => ({ value: String(t.number), label: `Topic ${t.number}${t.title ? ` · ${t.title.slice(0, 40)}` : ''}` })),
                ]}
                onChange={(v) => { const qs = [...note.eoq.questions]; qs[qi] = { ...q, topicRef: v }; set({ eoq: { ...note.eoq, questions: qs } }); }}
                label="Tests which topic"
                style={{ width: '100%', marginTop: 4 }}
              />
            </label>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
          <button onClick={() => { const n = note.eoq.questions.length + 1; set({ eoq: { ...note.eoq, questions: [...note.eoq.questions, { number: n, type: 'mcq', question: '', options: ['', ''], correct: 'A', feedback: { correct: '', wrong: '' }, topicRef: '1' }] } }); }} style={addBtn}>
            <Plus size={12} /> MCQ
          </button>
          <button onClick={() => { const n = note.eoq.questions.length + 1; set({ eoq: { ...note.eoq, questions: [...note.eoq.questions, { number: n, type: 'fitb', question: '', acceptedAnswers: [''], feedback: { correct: '', wrong: '' }, topicRef: '1' }] } }); }} style={addBtn}>
            <Plus size={12} /> Fill-in
          </button>
          <button onClick={() => { const n = note.eoq.questions.length + 1; set({ eoq: { ...note.eoq, questions: [...note.eoq.questions, { number: n, type: 'number', question: '', answer: 0, feedback: { correct: '', wrong: '' }, topicRef: '1' }] } }); }} style={addBtn}>
            <Plus size={12} /> Number
          </button>
          <button onClick={() => { const n = note.eoq.questions.length + 1; set({ eoq: { ...note.eoq, questions: [...note.eoq.questions, { number: n, type: 'maths', question: '', acceptedAnswers: [''], feedback: { correct: '', wrong: '' }, topicRef: '1' }] } }); }} style={addBtn}>
            <Plus size={12} /> Maths
          </button>
        </div>
      </div>
      )}

      {undo && undo.after === note && (
        <div role="status" aria-live="polite" className="nb-undo" style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 10px 10px 16px', borderRadius: 14, background: 'var(--u-black)', color: '#fff', fontSize: 13, fontWeight: 700, boxShadow: '0 6px 24px rgba(0,0,0,.25)', maxWidth: 'calc(calc(100vw / var(--ui-scale, 1)) - 32px)' }}>
          <span>{undo.label}</span>
          <button type="button" onClick={() => { const u = undo; setUndo(null); onChange(u.prev); }} style={{ padding: '6px 14px', borderRadius: 9999, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', fontWeight: 800, fontSize: 12 }}>
            Undo
          </button>
          <button type="button" aria-label="Close" onClick={() => setUndo(null)} style={{ background: 'none', border: 'none', color: '#fff', display: 'flex', padding: 4 }}><X size={14} /></button>
        </div>
      )}
      <div className="nb-nav">
        <button className="chip" disabled={curIdx === 0} onClick={() => goStep(steps[curIdx - 1])}>← Back</button>
        <span className="nb-where">{steps[curIdx]?.label}</span>
        <button className="chip chip--on" disabled={curIdx === steps.length - 1} onClick={() => goStep(steps[curIdx + 1])}>Next →</button>
      </div>
    </div>
  );
}

