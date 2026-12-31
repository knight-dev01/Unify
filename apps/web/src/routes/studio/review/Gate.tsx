import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { verifyDiagrams, removeBlocks, topicName, type DiagramCheck } from '../CheckSteps';
import { equationsRender } from '../../../lib/equations';
import { log } from '../../../lib/log';
import { MathPlain } from '../../../components/MathText';
import type { UnifyNote } from '../../../types/note';
import type { EquationCheck } from '../../../lib/equations';

// Design C, "Ready to publish?": Unify checked the structure, the
// contributor confirms the academics (5 boxes gate the publish). Two hard
// gates: every equation renders (KaTeX), and every diagram actually shows
// (handoff rule 10: pictures are load-tested, links to other sites, empty
// slots and diagram code with mistakes fail). The API verdict stays advisory
// so a cold backend never blocks publishing. "Publish just one topic" sits
// behind the same gates.
const CONFIRMS = [
  'I have read and understood these notes',
  'Outcomes match the lecturer’s outline',
  'Every formula matches the slides',
  'Quiz answers and solutions are right',
  'Nothing is copied from a past paper',
];

export function PublishGate({
  note,
  course,
  week,
  valid,
  publishing,
  publishingTopic,
  onBack,
  onPublish,
  onPublishTopic,
  onChange,
}: {
  note: UnifyNote;
  course: string;
  week: number;
  valid: boolean | null;
  publishing: boolean;
  /** "lecture-topic" of the topic being published on its own, or null. */
  publishingTopic: string | null;
  onBack: () => void;
  onPublish: () => void;
  onPublishTopic: (topic: number, lecture: number) => void;
  onChange: (n: UnifyNote) => void;
}) {
  const [render, setRender] = useState<EquationCheck | null>(null);
  const [confirmed, setConfirmed] = useState<boolean[]>([false, false, false, false, false]);
  const [diagramChecks, setDiagramChecks] = useState<DiagramCheck[] | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [oneTopic, setOneTopic] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDiagramChecks(null);
    verifyDiagrams(note).then((r) => {
      if (cancelled) return;
      setDiagramChecks(r);
      const bad = r.filter((c) => !c.ok);
      if (bad.length) log.warn('studio', 'publish gate diagrams failed', { failures: bad.map((c) => `${c.where}: ${c.problem}`) });
    }).catch(() => { if (!cancelled) setDiagramChecks([]); });
    return () => {
      cancelled = true;
    };
  }, [note]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await equationsRender(note);
      if (cancelled) return;
      setRender(r);
      log.info('studio', 'publish gate equations', { total: r.total, ok: r.ok, failures: r.failures.length, apiValid: valid });
      if (!r.ok) log.warn('studio', 'publish gate equations failed', { failures: r.failures.map((f) => `${f.where}: ${f.snippet}`) });
    })();
    return () => {
      cancelled = true;
    };
  }, [note, valid]);

  const diagramFails = (diagramChecks || []).filter((c) => !c.ok);
  const emptyDiagrams = diagramFails.filter((c) => c.empty);
  const qs = note.eoq.questions;
  const kinds: [string, number][] = [
    ['multiple choice', qs.filter((q) => q.type === 'mcq').length],
    ['fill in', qs.filter((q) => q.type === 'fitb').length],
    ['number', qs.filter((q) => q.type === 'number').length],
    ['maths', qs.filter((q) => q.type === 'maths').length],
    ['short answer', qs.filter((q) => q.type === 'short').length],
  ];
  const quizMix = kinds.filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ');
  const allConfirmed = confirmed.every(Boolean);
  const diagramsOk = diagramChecks !== null && diagramFails.length === 0;
  const equationsOk = render === null || render.ok || render.skipped;
  const canPublish = allConfirmed && equationsOk && diagramsOk;

  // Bug handoff (26 Dec): when the week can't publish, one line above the
  // button says why, and tapping it (or the grey button) opens the item that
  // needs fixing. The button never just does nothing.
  const diagramsRef = useRef<HTMLDivElement>(null);
  const equationsRef = useRef<HTMLDivElement>(null);
  const tickRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const show = (el: HTMLElement | null | undefined) => {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus({ preventScroll: true });
  };
  const ticksLeft = confirmed.filter((c) => !c).length;
  const eqFails = render?.failures.length ?? 0;
  const why: { text: string; go?: () => void } | null = canPublish
    ? null
    : diagramChecks === null
      ? { text: 'Checking every diagram shows…' }
      : diagramFails.length
        ? { text: `Fix the ${diagramFails.length === 1 ? 'diagram that won’t' : `${diagramFails.length} diagrams that won’t`} show to publish`, go: () => show(diagramsRef.current) }
        : !equationsOk
          ? { text: `Fix the ${eqFails === 1 ? 'equation that won’t' : `${eqFails} equations that won’t`} render to publish`, go: () => show(equationsRef.current) }
          : { text: ticksLeft === CONFIRMS.length ? 'Tick all the boxes to publish' : `Tick the ${ticksLeft === 1 ? 'last box' : `${ticksLeft} boxes left`} to publish`, go: () => show(tickRefs.current[confirmed.findIndex((c) => !c)]) };

  return (
    <div className="sh gate">
      <button type="button" className="gate-back" onClick={onBack}>
        <span aria-hidden="true">‹</span> Back to review
      </button>
      <div className="sh-eyebrow">{course} · Week {week}</div>
      <h1 className="sh-h1">Ready to publish?</h1>
      <p className="sh-lead" style={{ fontWeight: 500 }}>Unify Learn checked the structure. You confirm the academics.</p>

      <div className="gate-stats">
        {[
          [`${note.topics.length}`, note.topics.length === 1 ? 'topic' : 'topics'],
          [`${qs.length}`, qs.length === 1 ? 'question' : 'questions'],
          [`${diagramChecks?.length ?? '…'}`, diagramChecks?.length === 1 ? 'diagram' : 'diagrams'],
          [`${render?.total ?? '…'}`, render?.total === 1 ? 'equation' : 'equations'],
        ].map(([n, label]) => (
          <div key={label} className="gate-stat"><b>{n}</b><span>{label}</span></div>
        ))}
      </div>

      <div className="gate-checked">
        <div className="gate-k">Checked for you</div>
        {[
          { ok: valid !== false, text: valid === false ? 'Structure has problems. Open the full editor to see them' : 'Structure is valid' },
          { ok: diagramsOk, text: diagramChecks === null ? 'Checking every diagram shows…' : !diagramChecks.length ? 'No diagrams in this week' : diagramFails.length ? `${diagramFails.length} diagram${diagramFails.length === 1 ? '' : 's'} won’t show. Fix ${diagramFails.length === 1 ? 'it' : 'them'} below` : 'Every diagram has an image' },
          { ok: qs.length > 0, text: qs.length ? `Quiz is complete: ${quizMix}` : 'Quiz has no questions yet' },
          { ok: render === null || render.ok, text: render ? (render.ok ? (render.skipped ? 'Equations not checked (offline). Check them by eye' : !render.total ? 'No equations in this week' : `All ${render.total} equation${render.total === 1 ? '' : 's'} render`) : `${render.failures.length} equation${render.failures.length === 1 ? '' : 's'} won’t render. Fix ${render.failures.length === 1 ? 'it' : 'them'} below`) : 'Checking equations…' },
        ].map((r, i) => (
          <div key={i} className={`gate-row${r.ok ? '' : ' bad'}`}>
            <span aria-hidden="true">{r.ok ? <Check size={20} strokeWidth={2.5} /> : '!'}</span>
            {r.text}
          </div>
        ))}
      </div>

      {!!render && render.failures.length > 0 && (
        <div className="gate-warn" ref={equationsRef} tabIndex={-1}>
          <b>These equations don’t render. Fix them in the review:</b>
          <ul>
            {render.failures.map((f, i) => <li key={i}>{f.where}: <code>{f.snippet}</code></li>)}
          </ul>
        </div>
      )}

      {diagramFails.length > 0 && (
        <div className="gate-warn" ref={diagramsRef} tabIndex={-1}>
          <b>These diagrams won’t show for students:</b>
          <ul>
            {diagramFails.map((c) => <li key={`${c.loc.ti}-${c.loc.si}-${c.loc.bi}`}>Diagram {c.n} ({c.where}, {c.caption}): {c.problem}</li>)}
          </ul>
          {emptyDiagrams.length > 0 && (confirmRemove ? (
            <div style={{ marginTop: 8 }}>
              <div>Remove the {emptyDiagrams.length} empty slot{emptyDiagrams.length === 1 ? '' : 's'}? Their captions go with them. You can add a diagram again in the review.</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button type="button" className="btn btn--sm" style={{ color: 'var(--u-red)' }} onClick={() => { setConfirmRemove(false); onChange(removeBlocks(note, emptyDiagrams.map((c) => c.loc))); }}>Remove them</button>
                <button type="button" className="btn btn--sm" onClick={() => setConfirmRemove(false)}>Keep them</button>
              </div>
            </div>
          ) : (
            <button type="button" className="gate-link" onClick={() => setConfirmRemove(true)}>
              Remove the {emptyDiagrams.length} empty slot{emptyDiagrams.length === 1 ? '' : 's'}
            </button>
          ))}
        </div>
      )}

      <div className="sh-card gate-confirm">
        <div className="gate-k" style={{ color: 'var(--text3)' }}>You confirm</div>
        {CONFIRMS.map((label, i) => (
          <button
            key={label}
            ref={(el) => { tickRefs.current[i] = el; }}
            type="button"
            role="checkbox"
            aria-checked={confirmed[i]}
            className="gate-tick"
            onClick={() => setConfirmed((cur) => cur.map((c, k) => (k === i ? !c : c)))}
          >
            <span className={`gate-box${confirmed[i] ? ' on' : ''}`} aria-hidden="true">{confirmed[i] && <Check size={16} strokeWidth={3} />}</span>
            {label}
          </button>
        ))}
      </div>

      {why && (why.go ? (
        <button type="button" className="gate-why gate-why--go" onClick={why.go}>{why.text} <span aria-hidden="true">›</span></button>
      ) : (
        <p className="gate-why" role="status">{why.text}</p>
      ))}
      <button
        type="button"
        className={`sh-btn sh-btn--yellow${canPublish ? '' : ' is-muted'}`}
        style={{ minHeight: 56, borderRadius: 20 }}
        onClick={canPublish ? onPublish : why?.go}
        disabled={publishing || (!canPublish && !why?.go)}
        aria-disabled={!canPublish || undefined}
      >
        {publishing ? 'Publishing…' : 'Publish to students'}
      </button>
      <button type="button" className="sh-btn sh-btn--white sh-btn--shadow" onClick={onBack}>Back to edit</button>

      {note.topics.length > 1 && (
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, padding: 14, marginTop: 12 }}>
          <button type="button" onClick={() => setOneTopic((v) => !v)} aria-expanded={oneTopic} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', padding: 0, color: 'var(--text)', textAlign: 'left' }}>
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block', fontWeight: 800, fontSize: 14 }}>Publish just one topic</span>
              <span className="t-12 muted" style={{ display: 'block' }}>Saves it as a new version without touching the rest of the week. Needs the same checks and boxes.</span>
            </span>
            <span aria-hidden="true">{oneTopic ? '▴' : '▾'}</span>
          </button>
          {oneTopic && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
              {note.topics.map((t, ti) => {
                const id = `${t.lecture || 1}-${t.number}`;
                return (
                  <button
                    key={ti}
                    type="button"
                    onClick={() => onPublishTopic(t.number, t.lecture || 1)}
                    disabled={!canPublish || publishingTopic !== null || publishing}
                    style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 12px', borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface2)', fontSize: 13, fontWeight: 700, color: 'var(--u-good)', opacity: canPublish ? 1 : 0.55, textAlign: 'left' }}
                  >
                    <span style={{ color: 'var(--text)' }}>{topicName(note, ti)} · <MathPlain text={t.title || '(no title)'} inline /></span>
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
