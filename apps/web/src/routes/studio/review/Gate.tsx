import { useEffect, useState } from 'react';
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
  "Outcomes match the lecturer's outline",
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
  const mcq = note.eoq.questions.filter((q) => q.type === 'mcq').length;
  const theory = note.eoq.questions.length - mcq;
  const allConfirmed = confirmed.every(Boolean);
  const diagramsOk = diagramChecks !== null && diagramFails.length === 0;
  const equationsOk = render === null || render.ok || render.skipped;
  const canPublish = allConfirmed && equationsOk && diagramsOk;

  return (
    <div>
      <button type="button" onClick={onBack} style={{ display: 'flex', gap: 6, alignItems: 'center', background: 'none', border: 'none', color: 'var(--text2)', fontSize: 14, padding: 0 }}>
        ‹ Back to review
      </button>
      <div className="t-13" style={{ fontWeight: 800, letterSpacing: 1, color: 'var(--u-good)', marginTop: 12 }}>
        {course} · WEEK {week}
      </div>
      <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 28, margin: '4px 0 0' }}>Ready to publish?</h1>
      <p style={{ fontSize: 14, color: 'var(--text2)', margin: '6px 0 0' }}>Unify Learn checked the structure. You confirm the academics.</p>

      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        {[
          [`${note.topics.length}`, 'topics'],
          [`${note.eoq.questions.length}`, 'questions'],
          [`${diagramChecks?.length ?? '…'}`, 'diagrams'],
          [`${render?.total ?? '…'}`, 'equations'],
        ].map(([n, label]) => (
          <div key={label} style={{ flex: 1, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '10px 4px', textAlign: 'center' }}>
            <div style={{ fontWeight: 800, fontSize: 18 }}>{n}</div>
            <div className="t-12 muted">{label}</div>
          </div>
        ))}
      </div>

      <div style={{ background: 'var(--u-green-tint, #eef7ee)', borderRadius: 14, padding: 14, marginTop: 12 }}>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: 'var(--text2)' }}>CHECKED FOR YOU</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
          {[
            { ok: valid !== false, text: 'Structure is valid' },
            { ok: diagramsOk, text: diagramChecks === null ? 'Checking every diagram shows…' : !diagramChecks.length ? 'No diagrams in this week' : diagramFails.length ? `${diagramFails.length} diagram${diagramFails.length === 1 ? '' : 's'} won't show — fix ${diagramFails.length === 1 ? 'it' : 'them'} below` : `All ${diagramChecks.length} diagrams load` },
            { ok: note.eoq.questions.length > 0, text: note.eoq.questions.length ? `Quiz is complete: ${mcq} multiple choice, ${theory} theory` : 'Quiz has no questions yet' },
            { ok: render === null || render.ok, text: render ? (render.ok ? (render.skipped ? 'Equations not checked (offline) — review them by eye' : `All ${render.total} equations render`) : `${render.failures.length} equation${render.failures.length === 1 ? '' : 's'} won't render — fix ${render.failures.length === 1 ? 'it' : 'them'} below`) : 'Checking equations…' },
          ].map((r, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, fontWeight: 600 }}>
              <span style={{ width: 20, height: 20, borderRadius: 9999, background: r.ok ? 'var(--u-good)' : 'var(--surface2)', color: r.ok ? '#0a0a0a' : 'var(--text2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                {r.ok ? <Check size={13} /> : '!'}
              </span>
              {r.text}
            </div>
          ))}
        </div>
      </div>

      {!!render && render.failures.length > 0 && (
        <div style={{ marginTop: 10, padding: 12, borderRadius: 12, background: 'var(--u-warn-tint)', fontSize: 13 }}>
          <b>These equations don't render — tap to fix in the editor:</b>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {render.failures.map((f, i) => <li key={i}>{f.where}: <code>{f.snippet}</code></li>)}
          </ul>
        </div>
      )}

      {diagramFails.length > 0 && (
        <div style={{ marginTop: 10, padding: 12, borderRadius: 12, background: 'var(--u-warn-tint)', fontSize: 13 }}>
          <b>These diagrams won't show for students:</b>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {diagramFails.map((c) => <li key={`${c.loc.ti}-${c.loc.si}-${c.loc.bi}`}>Diagram {c.n} ({c.where}, {c.caption}): {c.problem}</li>)}
          </ul>
          {emptyDiagrams.length > 0 && (confirmRemove ? (
            <div style={{ marginTop: 8 }}>
              <div>Remove the {emptyDiagrams.length} empty slot{emptyDiagrams.length === 1 ? '' : 's'}? Their captions go with them. You can add a diagram again in the editor.</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button type="button" className="btn btn--sm" style={{ color: 'var(--u-red)' }} onClick={() => { setConfirmRemove(false); onChange(removeBlocks(note, emptyDiagrams.map((c) => c.loc))); }}>Remove them</button>
                <button type="button" className="btn btn--sm" onClick={() => setConfirmRemove(false)}>Keep them</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmRemove(true)} style={{ marginTop: 8, background: 'none', border: 'none', padding: 0, color: 'var(--u-red)', fontWeight: 700, fontSize: 13, textDecoration: 'underline' }}>
              Remove the {emptyDiagrams.length} empty slot{emptyDiagrams.length === 1 ? '' : 's'}
            </button>
          ))}
        </div>
      )}

      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, padding: 14, marginTop: 12 }}>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: 'var(--text2)' }}>YOU CONFIRM</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
          {CONFIRMS.map((label, i) => (
            <button
              key={label}
              type="button"
              role="checkbox"
              aria-checked={confirmed[i]}
              onClick={() => setConfirmed(confirmed.map((c, k) => (k === i ? !c : c)))}
              style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 2px', background: 'none', border: 'none', textAlign: 'left', fontSize: 14, fontWeight: 600, color: 'var(--text)' }}
            >
              <span style={{ width: 22, height: 22, borderRadius: 7, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: `2px solid ${confirmed[i] ? 'var(--u-good)' : 'var(--border)'}`, background: confirmed[i] ? 'var(--u-good)' : 'transparent', color: '#0a0a0a' }}>
                {confirmed[i] && <Check size={14} />}
              </span>
              {label}
            </button>
          ))}
        </div>
      </div>

      {!allConfirmed && <p className="t-13 muted" style={{ textAlign: 'center', margin: '10px 0 0' }}>Tick all boxes to publish.</p>}
      {diagramFails.length > 0 && <p className="t-13" style={{ textAlign: 'center', color: 'var(--u-warn-ink)', margin: '10px 0 0' }}>Fix the diagrams above — they block publishing.</p>}
      {!(render === null || render.ok) && <p className="t-13" style={{ textAlign: 'center', color: 'var(--u-warn-ink)', margin: '10px 0 0' }}>Fix the flagged equations above — they block publishing.</p>}
      <button
        type="button"
        onClick={onPublish}
        disabled={publishing || !canPublish}
        className="btn btn--amber btn--block"
        style={{ marginTop: 10, opacity: !canPublish ? 0.55 : 1 }}
      >
        {publishing ? 'Publishing…' : 'Publish to students'}
      </button>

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
