import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, X, AlertTriangle, Copy, ArrowRight, ArrowLeft, RefreshCw, ChevronDown, Clock } from 'lucide-react';
import ConfirmModal from '../../components/ConfirmModal';
import Formula from '../../components/Formula';
import { MathPlain } from '../../components/MathText';
import { checkMermaid } from '../../components/MermaidDiagram';
import { getKatex, loadKatex } from '../../lib/katex';
import { isOwnDiagram } from '../../lib/storage';
import { hasFigure } from '../../lib/noteGaps';
import type { FailedPart } from '../../lib/api';
import type { ContentBlock, UnifyNote } from '../../types/note';
import { DiagramImage } from './NoteBuilder';

// Contributor Studio handoff (30 Nov), screens 4b, 4c and 8:
//  - Check what we found: the structure, equations, diagrams and questions
//    Unify Learn read from the notes, confirmed before anything else.
//  - Diagrams needed: a second prompt for an AI image tool, then each
//    diagram added in place.
//  - Ready to publish: every check, a real load test of every diagram (one
//    that fails to show fails the check), and the contributor's own
//    confirmations. Nothing publishes without them.

type DiagramBlock = Extract<ContentBlock, { type: 'diagram' }>;
export type BlockLoc = { ti: number; si: number; bi: number };
export type DiagramSlot = { loc: BlockLoc; block: DiagramBlock; where: string; n: number };
export type FailedPartState = FailedPart & { added?: number };

// ---------- shared bits ----------

const cardStyle: CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 14 };
const eyebrow: CSSProperties = { fontSize: 11, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)', textTransform: 'uppercase' };
const primaryBtn: CSSProperties = { padding: 14, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '4px solid #c69a1a', borderRadius: 16, fontWeight: 800, fontSize: 15, display: 'flex', justifyContent: 'center', gap: 8, alignItems: 'center' };
const secondaryBtn: CSSProperties = { padding: 14, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderBottom: '4px solid var(--border)', borderRadius: 16, fontWeight: 800, fontSize: 14, display: 'flex', justifyContent: 'center', gap: 8, alignItems: 'center' };
const smallBtn: CSSProperties = { padding: '7px 14px', borderRadius: 9999, background: 'var(--surface)', border: '1px solid var(--border)', fontWeight: 700, fontSize: 12, color: 'var(--u-good)', display: 'inline-flex', gap: 6, alignItems: 'center' };

function Row({ tone, children }: { tone: 'ok' | 'bad' | 'warn' | 'wait'; children: ReactNode }) {
  const color = tone === 'bad' ? 'var(--u-red)' : tone === 'warn' ? 'var(--u-warn-ink)' : 'var(--text)';
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, color, fontWeight: tone === 'ok' ? 500 : 700 }}>
      <span style={{ flexShrink: 0, marginTop: 1 }}>
        {tone === 'ok' ? <Check size={15} color="var(--u-good)" /> : tone === 'bad' ? <X size={15} /> : tone === 'wait' ? <Clock size={15} color="var(--text3)" /> : <AlertTriangle size={15} />}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>{children}</span>
    </div>
  );
}

function StepHead({ kicker, title, sub }: { kicker: string; title: string; sub: string }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 10, letterSpacing: 2, color: 'var(--u-good)', fontWeight: 700, textTransform: 'uppercase' }}>{kicker}</div>
      <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 22, margin: '6px 0 4px' }}>{title}</h2>
      <p style={{ fontSize: 13, color: 'var(--text2)', margin: 0 }}>{sub}</p>
    </div>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const stripTags = (s: string) => (s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

function multiPart(note: UnifyNote) {
  return new Set(note.topics.map((t) => t.lecture || 1)).size > 1;
}

export function topicName(note: UnifyNote, ti: number): string {
  const t = note.topics[ti];
  if (!t) return '';
  return `${multiPart(note) ? `Part ${t.lecture || 1} · ` : ''}Topic ${t.number}`;
}

/** Every diagram block in reading order, with where it sits. */
export function diagramSlots(note: UnifyNote): DiagramSlot[] {
  const out: DiagramSlot[] = [];
  note.topics.forEach((t, ti) =>
    t.subtopics.forEach((s, si) =>
      s.content.forEach((b, bi) => {
        if (b.type !== 'diagram') return;
        out.push({ loc: { ti, si, bi }, block: b, where: `${topicName(note, ti)} · ${s.number}${s.title ? ` ${stripTags(s.title)}` : ''}`, n: out.length + 1 });
      })
    )
  );
  return out;
}

export function blockAt(note: UnifyNote, loc: BlockLoc): ContentBlock | undefined {
  return note.topics[loc.ti]?.subtopics[loc.si]?.content[loc.bi];
}

export function setBlockAt(note: UnifyNote, loc: BlockLoc, block: ContentBlock): UnifyNote {
  return {
    ...note,
    topics: note.topics.map((t, ti) =>
      ti !== loc.ti ? t : { ...t, subtopics: t.subtopics.map((s, si) => (si !== loc.si ? s : { ...s, content: s.content.map((b, bi) => (bi === loc.bi ? block : b)) })) }
    ),
  };
}

export function removeBlocks(note: UnifyNote, locs: BlockLoc[]): UnifyNote {
  const gone = new Set(locs.map((l) => `${l.ti}/${l.si}/${l.bi}`));
  return {
    ...note,
    topics: note.topics.map((t, ti) => ({
      ...t,
      subtopics: t.subtopics.map((s, si) => ({ ...s, content: s.content.filter((_, bi) => !gone.has(`${ti}/${si}/${bi}`)) })),
    })),
  };
}

/** A diagram is ready when it has something to show and, if it's a picture, the picture is our own copy. */
export function slotReady(b: DiagramBlock): boolean {
  if (!hasFigure(b)) return false;
  return (b.mode || 'image') !== 'image' || isOwnDiagram(b.imageRef);
}

// ---------- the second prompt (diagrams) ----------

const STYLE_RULES = [
  'Style for every picture:',
  '- A clean, flat technical diagram for a university engineering student. No 3D, no shadows, no photo look.',
  '- Off-white background (#f5f4f0). Lines and text in near-black (#0a0a0a).',
  '- Only two highlight colours: green (#4ade80) and amber (#fbbf24).',
  '- Typed labels in a plain sans-serif font, big enough to read on a phone. No handwriting, no cursive.',
  '- Landscape 16:9 (1280 x 720). Keep everything away from the edges: the picture is cropped to 16:9 from the centre.',
  '- Label only what the description mentions. Do not invent numbers, units or parts.',
  '- No title banner, no watermark, no logo.',
];

function slotText(s: DiagramSlot, total: number): string {
  const lines = [`Diagram ${s.n} of ${total}: ${stripTags(s.block.caption) || 'Untitled diagram'}`, `Where it goes: ${s.where}`];
  const d = stripTags(s.block.description);
  if (d) lines.push(`What it shows: ${d}`);
  return lines.join('\n');
}

export function diagramPrompt(note: UnifyNote, slots: DiagramSlot[], only?: DiagramSlot): string {
  const pick = only ? [only] : slots;
  const head = `I'm making study notes for ${note.course} Week ${note.week}${note.title ? `: ${stripTags(note.title)}` : ''}.`;
  const ask = only
    ? 'Make this one diagram as a single picture.'
    : `Make these ${plural(pick.length, 'diagram')}, one picture each, in the order below. Make one, then wait for me to say "next" before the following one.`;
  return [head, ask, '', ...STYLE_RULES, '', ...pick.map((s) => slotText(s, slots.length)).join('\n\n').split('\n')].join('\n');
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// ---------- 4b. Check what we found ----------

type Found = {
  sections: number;
  formulas: { where: string; label: string; equation: string }[];
  diagrams: DiagramSlot[];
  examples: number;
  checks: number;
  recall: number;
  pulse: number;
  quiz: number;
  quizMcq: number;
};

function look(note: UnifyNote): Found {
  const f: Found = { sections: 0, formulas: [], diagrams: diagramSlots(note), examples: 0, checks: 0, recall: 0, pulse: 0, quiz: note.eoq.questions.length, quizMcq: note.eoq.questions.filter((q) => q.type === 'mcq').length };
  note.topics.forEach((t, ti) => {
    f.recall += t.activeRecall?.length || 0;
    f.pulse += t.pulseCheck?.questions?.length || 0;
    t.subtopics.forEach((s) => {
      f.sections += 1;
      f.checks += s.miniCheck.questions.length;
      s.content.forEach((b) => {
        if (b.type === 'formula' && b.equation.trim()) f.formulas.push({ where: `${topicName(note, ti)} · ${s.number}`, label: b.label, equation: b.equation });
        if (b.type === 'workedExample') f.examples += 1;
      });
    });
  });
  return f;
}

export function FoundCheck({
  note,
  warnings,
  failedParts,
  retrying,
  onRetryPart,
  onFix,
  onNext,
}: {
  note: UnifyNote;
  warnings: string[];
  failedParts: FailedPartState[];
  retrying: number | null;
  onRetryPart: (p: FailedPartState) => void;
  onFix: () => void;
  onNext: () => void;
}) {
  const f = useMemo(() => look(note), [note]);
  const [allEq, setAllEq] = useState(false);
  const pending = failedParts.filter((p) => p.added === undefined);
  const tiles: [string, number][] = [
    ['Topics', note.topics.length],
    ['Sections', f.sections],
    ['Equations', f.formulas.length],
    ['Diagrams', f.diagrams.length],
    ['Questions', f.checks + f.recall + f.pulse + f.quiz],
  ];
  const shownEq = allEq ? f.formulas : f.formulas.slice(0, 6);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <StepHead kicker={`Check · ${note.course} · Week ${note.week}`} title="Check what we found" sub="This is how Unify Learn read the notes. Make sure it matches the lecturer's notes before you go on." />

      {pending.length > 0 && (
        <div role="alert" style={{ ...cardStyle, background: 'var(--u-warn-tint)', borderColor: '#fde68a', color: 'var(--u-warn-ink)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontWeight: 800, fontSize: 14, display: 'flex', gap: 6, alignItems: 'center' }}>
            <AlertTriangle size={16} /> {pending.length === 1 ? `Part ${pending[0].index} of ${pending[0].total} didn't convert` : `${pending.length} parts didn't convert`}
          </div>
          <div style={{ fontSize: 13 }}>Everything else is kept. Retry just the missing part; it goes back in its place.{pending.some((p) => p.quiz) ? ' The week quiz is written with the last part, so it comes back with it.' : ''}</div>
          {pending.map((p) => (
            <div key={p.index} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ flex: 1, minWidth: 160, fontSize: 12 }}>
                <b>Part {p.index}</b>: {p.reason} ({p.text.length.toLocaleString()} characters, starting “{stripTags(p.text).slice(0, 48)}…”)
              </span>
              <button type="button" onClick={() => onRetryPart(p)} disabled={retrying !== null} style={{ ...smallBtn, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', fontWeight: 800, opacity: retrying !== null && retrying !== p.index ? 0.5 : 1 }}>
                <RefreshCw size={13} className={retrying === p.index ? 'spin' : undefined} /> {retrying === p.index ? 'Converting…' : `Retry part ${p.index}`}
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
        {tiles.map(([k, v]) => (
          <div key={k} style={{ ...cardStyle, padding: '10px 4px', textAlign: 'center' }}>
            <div style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 20 }}>{v}</div>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text2)' }}>{k}</div>
          </div>
        ))}
      </div>

      <div style={cardStyle}>
        <div style={eyebrow}>The structure</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
          {note.topics.map((t, ti) => (
            <div key={ti}>
              <div style={{ fontWeight: 800, fontSize: 14 }}>
                {topicName(note, ti)} · <MathPlain text={t.title || '(no title)'} inline />
              </div>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 13, color: 'var(--text2)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                {t.subtopics.map((s, si) => {
                  const eq = s.content.filter((b) => b.type === 'formula').length;
                  const dg = s.content.filter((b) => b.type === 'diagram').length;
                  const extra = [eq && plural(eq, 'equation'), dg && plural(dg, 'diagram'), s.miniCheck.questions.length && plural(s.miniCheck.questions.length, 'check')].filter(Boolean).join(' · ');
                  return (
                    <li key={si}>
                      <b style={{ color: 'var(--text)' }}>{s.number}</b> <MathPlain text={s.title || '(no title)'} inline />
                      {extra ? <span style={{ color: 'var(--text3)' }}> · {extra}</span> : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>

      <div style={cardStyle}>
        <div style={eyebrow}>Equations ({f.formulas.length})</div>
        {f.formulas.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 6 }}>No equations found. If the notes have some, press “Fix something” and add them as Formula blocks.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
            {shownEq.map((e, i) => (
              <div key={i} style={{ borderTop: i ? '1px dashed var(--border)' : 'none', paddingTop: i ? 8 : 0 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text3)' }}>{e.where}{e.label ? ` · ${stripTags(e.label)}` : ''}</div>
                <div style={{ overflowX: 'auto' }}><Formula latex={e.equation} display /></div>
              </div>
            ))}
            {f.formulas.length > 6 && (
              <button type="button" onClick={() => setAllEq((v) => !v)} style={{ ...smallBtn, alignSelf: 'flex-start' }}>
                {allEq ? 'Show fewer' : `Show all ${f.formulas.length}`} <ChevronDown size={12} style={{ transform: allEq ? 'rotate(180deg)' : 'none' }} />
              </button>
            )}
          </div>
        )}
      </div>

      <div style={cardStyle}>
        <div style={eyebrow}>Diagrams ({f.diagrams.length})</div>
        {f.diagrams.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 6 }}>No diagrams called for. If the lecturer's notes have figures, press “Fix something” and add a Diagram block where each one goes.</div>
        ) : (
          <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {f.diagrams.map((d) => (
              <li key={d.n}>
                <b><MathPlain text={d.block.caption || 'Untitled diagram'} inline /></b>
                <span style={{ color: 'var(--text3)' }}> · {d.where}</span>
                <span style={{ color: slotReady(d.block) ? 'var(--u-good)' : 'var(--u-warn-ink)', fontWeight: 700 }}> · {slotReady(d.block) ? 'added' : 'needs a picture'}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div style={cardStyle}>
        <div style={eyebrow}>Questions</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 8 }}>
          <Row tone={f.checks ? 'ok' : 'warn'}>{plural(f.checks, 'quick check')} across {plural(f.sections, 'section')}</Row>
          <Row tone={f.recall ? 'ok' : 'warn'}>{plural(f.recall, 'recall card')}</Row>
          <Row tone={f.pulse ? 'ok' : 'warn'}>{plural(f.pulse, 'pulse check question')}</Row>
          <Row tone={f.quiz === 10 && f.quizMcq >= 6 ? 'ok' : 'warn'}>
            End-of-week quiz: {f.quiz}/10 ({f.quizMcq} multiple choice){f.quiz === 10 && f.quizMcq >= 6 ? '' : '. It needs 10, at least 6 multiple choice'}
          </Row>
          {f.examples > 0 && <Row tone="ok">{plural(f.examples, 'worked example')}</Row>}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 8 }}>The AI wrote these questions. You can change or replace any of them in Review.</div>
      </div>

      {warnings.length > 0 && (
        <div style={{ ...cardStyle, background: 'var(--u-warn-tint)', borderColor: '#fde68a', color: 'var(--u-warn-ink)' }}>
          <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 4 }}>Notes from the conversion</div>
          <ul style={{ paddingLeft: 18, margin: 0, fontSize: 13 }}>
            {warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={onFix} style={{ ...secondaryBtn, flex: 1 }}>Fix something</button>
        <button type="button" onClick={onNext} style={{ ...primaryBtn, flex: 2 }}>
          {f.diagrams.length ? 'Looks right: add diagrams' : 'Looks right: review'} <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
}

// ---------- 4c. Diagrams needed ----------

export function DiagramsNeeded({ note, onChange, onBack, onNext }: { note: UnifyNote; onChange: (n: UnifyNote) => void; onBack: () => void; onNext: () => void }) {
  const slots = diagramSlots(note);
  const ready = slots.filter((s) => slotReady(s.block)).length;
  const [copied, setCopied] = useState<string | null>(null);
  const [showText, setShowText] = useState(false);
  const copy = async (text: string, key: string) => {
    if (await copyText(text)) {
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 2500);
    } else {
      setShowText(true);
    }
  };
  const all = diagramPrompt(note, slots);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <StepHead kicker={`Check · ${note.course} · Week ${note.week}`} title="Diagrams needed" sub={`${ready} of ${slots.length} added. Make each one in an AI image tool, then add it below.`} />

      <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={eyebrow}>Step 1 · Copy the diagram prompt</div>
        <div style={{ fontSize: 13, color: 'var(--text2)' }}>
          It lists every diagram this week needs, in Unify Learn colours. Paste it into ChatGPT, Gemini or Grok and save each picture it makes.
        </div>
        <button type="button" onClick={() => void copy(all, 'all')} style={{ ...secondaryBtn, color: 'var(--u-good)', padding: 12 }}>
          <Copy size={16} /> {copied === 'all' ? 'Copied: paste it into your AI image tool' : `Copy the prompt for all ${slots.length}`}
        </button>
        <details open={showText} onToggle={(e) => setShowText((e.target as HTMLDetailsElement).open)}>
          <summary style={{ fontSize: 12, fontWeight: 700, cursor: 'pointer', color: 'var(--text2)' }}>See the prompt (to copy by hand)</summary>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 11, background: 'var(--surface2)', padding: 10, borderRadius: 8, marginTop: 8, maxHeight: 240, overflow: 'auto' }}>{all}</pre>
        </details>
      </div>

      <div style={eyebrow}>Step 2 · Add each diagram</div>
      {slots.map((s) => {
        const b = s.block;
        const mode = b.mode || 'image';
        const ok = slotReady(b);
        const key = `${s.loc.ti}/${s.loc.si}/${s.loc.bi}`;
        return (
          <div key={key} style={{ ...cardStyle, borderLeft: `3px solid ${ok ? 'var(--u-good)' : 'var(--u-amber)'}` }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--text3)' }}>DIAGRAM {s.n}</span>
              <span style={{ flex: 1, minWidth: 0, fontSize: 11, color: 'var(--text3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.where}</span>
              <span style={{ fontSize: 11, fontWeight: 800, color: ok ? 'var(--u-good)' : 'var(--u-warn-ink)' }}>{ok ? 'Added' : 'Needed'}</span>
            </div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginTop: 6 }}>
              Caption
              <input
                value={b.caption}
                onChange={(e) => onChange(setBlockAt(note, s.loc, { ...b, caption: e.target.value }))}
                placeholder="Fig 1.1: …"
                style={{ width: '100%', padding: 10, marginTop: 4, border: '1px solid var(--border)', borderRadius: 10, fontSize: 14, display: 'block' }}
              />
            </label>
            {stripTags(b.description) && <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 6 }}>{stripTags(b.description)}</div>}
            <button type="button" onClick={() => void copy(diagramPrompt(note, slots, s), key)} style={{ ...smallBtn, marginTop: 8 }}>
              <Copy size={12} /> {copied === key ? 'Copied' : 'Copy the prompt for this one'}
            </button>
            {mode !== 'image' && hasFigure(b) ? (
              <div style={{ fontSize: 12, marginTop: 8, color: 'var(--text2)' }}>
                Drawn with {mode === 'shapes' ? 'shapes' : 'diagram code'} in the editor.{' '}
                <button type="button" onClick={() => onChange(setBlockAt(note, s.loc, { ...b, mode: 'image' }))} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text)', fontWeight: 800, textDecoration: 'underline', fontSize: 12 }}>
                  Use a picture instead
                </button>
              </div>
            ) : (
              <DiagramImage
                imageRef={b.imageRef}
                course={note.course}
                week={note.week}
                onChange={(imageRef) => {
                  const cur = blockAt(note, s.loc);
                  if (cur?.type === 'diagram') onChange(setBlockAt(note, s.loc, { ...cur, mode: 'image', imageRef }));
                }}
              />
            )}
          </div>
        );
      })}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={onBack} style={{ ...secondaryBtn, flex: 1 }}><ArrowLeft size={16} /> Back</button>
        <button type="button" onClick={onNext} style={{ ...primaryBtn, flex: 2 }}>
          {ready === slots.length ? 'Continue to review' : 'Review now, add the rest later'} <ArrowRight size={18} />
        </button>
      </div>
      {ready < slots.length && <div style={{ fontSize: 12, color: 'var(--text3)', textAlign: 'center' }}>Publishing needs every diagram to show, so the rest must be in before then.</div>}
    </div>
  );
}

// ---------- 8. Ready to publish ----------

export type DiagramCheck = { loc: BlockLoc; n: number; where: string; caption: string; ok: boolean; problem?: string; empty?: boolean };

// Successful loads are remembered for the session, so re-checking after an
// unrelated edit doesn't download every picture again.
const loadedOk = new Set<string>();
function imageLoads(url: string, ms = 15000): Promise<boolean> {
  if (loadedOk.has(url)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const img = new Image();
    const t = window.setTimeout(() => done(false), ms);
    function done(ok: boolean) {
      window.clearTimeout(t);
      img.onload = img.onerror = null;
      if (ok) loadedOk.add(url);
      resolve(ok);
    }
    img.onload = () => done(img.naturalWidth > 0);
    img.onerror = () => done(false);
    img.src = url;
  });
}

/** Handoff rule 10: a diagram that fails to show must fail the check. */
export async function verifyDiagrams(note: UnifyNote): Promise<DiagramCheck[]> {
  const slots = diagramSlots(note);
  return Promise.all(
    slots.map(async (s): Promise<DiagramCheck> => {
      const b = s.block;
      const base = { loc: s.loc, n: s.n, where: s.where, caption: stripTags(b.caption) || 'Untitled diagram' };
      const mode = b.mode || 'image';
      if (mode === 'shapes') return (b.sketch?.shapes.length || 0) > 0 ? { ...base, ok: true } : { ...base, ok: false, empty: true, problem: 'No shapes drawn yet' };
      if (mode === 'code') {
        if (!b.mermaid?.trim()) return { ...base, ok: false, empty: true, problem: 'No diagram code yet' };
        const err = await checkMermaid(b.mermaid);
        return err ? { ...base, ok: false, problem: `The diagram code has a mistake: ${err}` } : { ...base, ok: true };
      }
      if (!b.imageRef) return { ...base, ok: false, empty: true, problem: 'No picture yet' };
      if (!isOwnDiagram(b.imageRef)) return { ...base, ok: false, problem: 'The picture is a link to another site and can stop showing. Save a copy in Unify Learn' };
      return (await imageLoads(b.imageRef)) ? { ...base, ok: true } : { ...base, ok: false, problem: "The picture doesn't load. Upload it again" };
    })
  );
}

function stripTex(raw: string): string {
  return (raw || '').trim().replace(/^\\\(([\s\S]*)\\\)$/, '$1').replace(/^\\\[([\s\S]*)\\\]$/, '$1').replace(/^\$\$([\s\S]*)\$\$$/, '$1').trim();
}

/** Formulas the fast renderer can't read. The reader falls back to MathJax, so these are a look-again, not a stop. */
async function formulaDoubts(note: UnifyNote): Promise<string[]> {
  await loadKatex();
  const k = getKatex();
  if (!k) return [];
  const out: string[] = [];
  note.topics.forEach((t, ti) =>
    t.subtopics.forEach((s) =>
      s.content.forEach((b) => {
        if (b.type !== 'formula' || !b.equation.trim()) return;
        try {
          k.renderToString(stripTex(b.equation), { throwOnError: true, strict: 'ignore' });
        } catch {
          out.push(`${topicName(note, ti)} · ${s.number}${b.label ? ` (${stripTags(b.label)})` : ''}`);
        }
      })
    )
  );
  return out;
}

export const CONFIRMATIONS = ["Outcomes match the lecturer's outline", 'Every formula checked against the slides', 'Quiz answers and model solutions are right', 'Nothing copied from a past paper'];

export function ReadyToPublish({
  note,
  validation,
  warnings,
  ticks,
  onTick,
  publishing,
  publishingTopic,
  onPublish,
  onPublishTopic,
  onGoDiagrams,
  onChange,
  onEdit,
}: {
  note: UnifyNote;
  validation: { valid: boolean; errors?: unknown } | null;
  warnings: string[];
  ticks: boolean[];
  onTick: (i: number) => void;
  publishing: boolean;
  publishingTopic: string | null;
  onPublish: () => void;
  onPublishTopic: (topic: number, lecture: number) => void;
  onGoDiagrams: () => void;
  onChange: (n: UnifyNote) => void;
  onEdit: () => void;
}) {
  const [checks, setChecks] = useState<DiagramCheck[] | null>(null);
  const [doubts, setDoubts] = useState<string[]>([]);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [oneTopic, setOneTopic] = useState(false);
  useEffect(() => {
    let alive = true;
    setChecks(null);
    const t = window.setTimeout(() => {
      void verifyDiagrams(note).then((r) => alive && setChecks(r));
      void formulaDoubts(note).then((r) => alive && setDoubts(r)).catch(() => undefined);
    }, 300);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [note]);

  const mcq = note.eoq.questions.filter((q) => q.type === 'mcq').length;
  const quizOk = note.eoq.questions.length === 10 && mcq >= 6;
  const failing = (checks || []).filter((c) => !c.ok);
  const empty = failing.filter((c) => c.empty);
  const errs = validation && !validation.valid && Array.isArray(validation.errors) ? (validation.errors as unknown[]).map(String) : [];
  const allTicked = ticks.every(Boolean);
  const blocked = !note.topics.length ? 'Add at least one topic first' : checks === null ? 'Checking every diagram…' : failing.length ? 'Fix the diagrams first' : !allTicked ? 'Tick every confirmation first' : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {confirmRemove && (
        <ConfirmModal
          title={`Remove ${plural(empty.length, 'empty diagram')}?`}
          body="These diagram slots have nothing to show, so students would see an empty box. Their captions go with them. You can add a diagram again in the editor."
          confirmLabel="Remove them"
          onConfirm={() => {
            setConfirmRemove(false);
            onChange(removeBlocks(note, empty.map((c) => c.loc)));
          }}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
      <StepHead kicker={`Publish · ${note.course} · Week ${note.week}`} title="Ready to publish" sub="Every check, then your own confirmation. Nothing goes to students until you press Publish." />

      <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={eyebrow}>Checks</div>
        <Row tone={note.topics.length ? 'ok' : 'bad'}>{plural(note.topics.length, 'topic')}{multiPart(note) ? ` in Parts ${[...new Set(note.topics.map((t) => t.lecture || 1))].sort().join(', ')}` : ''}</Row>
        <Row tone={quizOk ? 'ok' : 'warn'}>
          {quizOk ? `Quiz complete: 10 questions (${mcq} multiple choice)` : `Quiz has ${note.eoq.questions.length}/10 (${mcq} multiple choice). Students get a full quiz when it has 10, at least 6 multiple choice.`}
        </Row>
        {checks === null ? (
          <Row tone="wait">Checking that every diagram shows…</Row>
        ) : checks.length === 0 ? (
          <Row tone="ok">No diagrams in this week</Row>
        ) : failing.length === 0 ? (
          <Row tone="ok">All {plural(checks.length, 'diagram')} show</Row>
        ) : (
          <Row tone="bad">
            {failing.length} of {plural(checks.length, 'diagram')} won't show:
            <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontWeight: 500 }}>
              {failing.map((c) => (
                <li key={c.n}>
                  <b>{c.caption}</b> ({c.where}): {c.problem}
                </li>
              ))}
            </ul>
            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              <button type="button" onClick={onGoDiagrams} style={smallBtn}>Open Diagrams needed</button>
              {empty.length > 0 && (
                <button type="button" onClick={() => setConfirmRemove(true)} style={{ ...smallBtn, color: 'var(--u-red)' }}>
                  Remove the {plural(empty.length, 'empty one')}
                </button>
              )}
            </span>
          </Row>
        )}
        {doubts.length > 0 && (
          <Row tone="warn">
            {plural(doubts.length, 'formula')} may not show as written ({doubts.slice(0, 3).join('; ')}{doubts.length > 3 ? '…' : ''}). Open {doubts.length === 1 ? 'it' : 'them'} in Review and check.
          </Row>
        )}
        {validation && (
          <Row tone={validation.valid ? 'ok' : 'warn'}>
            {validation.valid ? 'Format check passed' : `The format checker found ${plural(errs.length || 1, 'problem')}`}
            {errs.length > 0 && (
              <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontWeight: 500 }}>
                {errs.slice(0, 5).map((e, i) => <li key={i}>{e}</li>)}
                {errs.length > 5 && <li>…and {errs.length - 5} more</li>}
              </ul>
            )}
          </Row>
        )}
        {warnings.map((w, i) => <Row key={i} tone="warn">{w}</Row>)}
      </div>

      <div className="card" style={{ padding: 6, display: 'flex', flexDirection: 'column' }}>
        <div className="eyebrow" style={{ padding: '10px 10px 4px' }}>You confirm</div>
        {CONFIRMATIONS.map((label, i) => (
          <button
            key={label}
            type="button"
            role="checkbox"
            aria-checked={ticks[i]}
            onClick={() => onTick(i)}
            style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 48, padding: '8px 10px', background: 'none', border: 'none', textAlign: 'left', color: 'var(--text)', fontSize: 14, fontWeight: 600 }}
          >
            <span style={{ width: 24, height: 24, borderRadius: 8, flexShrink: 0, display: 'grid', placeItems: 'center', border: `2px solid ${ticks[i] ? 'var(--u-good)' : 'var(--border)'}`, background: ticks[i] ? 'var(--u-good)' : 'transparent', color: 'var(--u-on-good)' }}>
              {ticks[i] && <Check size={14} />}
            </span>
            {label}
          </button>
        ))}
      </div>

      <div className="studio-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={onEdit} style={{ ...secondaryBtn, flex: 1, minWidth: 120 }}>Edit content</button>
        <button type="button" onClick={onPublish} disabled={publishing || !!blocked} aria-disabled={publishing || !!blocked} style={{ ...primaryBtn, flex: 2, minWidth: 160, opacity: blocked ? 0.55 : 1, cursor: blocked ? 'not-allowed' : 'pointer' }}>
          {publishing ? 'Publishing…' : 'Publish to students'} <ArrowRight size={18} />
        </button>
      </div>
      {blocked && <div style={{ fontSize: 12, color: 'var(--text2)', textAlign: 'center', fontWeight: 700 }}>{blocked}.</div>}
      <div style={{ fontSize: 12, color: 'var(--text3)', textAlign: 'center' }}>Students see a yellow clock on the week until a lecturer checks it.</div>

      {note.topics.length > 1 && (
        <div style={cardStyle}>
          <button type="button" onClick={() => setOneTopic((v) => !v)} aria-expanded={oneTopic} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', padding: 0, color: 'var(--text)', textAlign: 'left' }}>
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block', fontWeight: 800, fontSize: 14 }}>Publish just one topic</span>
              <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)' }}>Saves it as a new version without touching the rest of the week</span>
            </span>
            <ChevronDown size={14} style={{ transform: oneTopic ? 'rotate(180deg)' : 'none' }} />
          </button>
          {oneTopic && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
              {note.topics.map((t, ti) => {
                const id = `${t.lecture || 1}-${t.number}`;
                return (
                  <button key={ti} type="button" onClick={() => onPublishTopic(t.number, t.lecture || 1)} disabled={!!blocked || publishingTopic !== null} style={{ ...smallBtn, justifyContent: 'space-between', opacity: blocked ? 0.55 : 1, borderRadius: 12, padding: '10px 12px' }}>
                    <span style={{ color: 'var(--text)', textAlign: 'left' }}>{topicName(note, ti)} · <MathPlain text={t.title || '(no title)'} inline /></span>
                    <span>{publishingTopic === id ? 'Publishing…' : 'Publish'}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
