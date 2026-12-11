import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { deriveDiagrams } from '../minimal';
import { equationsRender } from '../../../lib/equations';
import { log } from '../../../lib/log';
import type { UnifyNote } from '../../../types/note';
import type { EquationCheck } from '../../../lib/equations';

// Design C, "Ready to publish?": Unify checked the structure (machine
// checks, informational) — the contributor confirms the academics (5 boxes
// gate the publish). KaTeX render is the one hard gate: a cold backend must
// never block publishing, so the API verdict stays advisory and logged.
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
  onBack,
  onPublish,
}: {
  note: UnifyNote;
  course: string;
  week: number;
  valid: boolean | null;
  publishing: boolean;
  onBack: () => void;
  onPublish: () => void;
}) {
  const [render, setRender] = useState<EquationCheck | null>(null);
  const [confirmed, setConfirmed] = useState<boolean[]>([false, false, false, false, false]);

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

  const diagrams = deriveDiagrams(note);
  const diagramsBare = diagrams.filter((f) => !f.hasFigure).length;
  const mcq = note.eoq.questions.filter((q) => q.type === 'mcq').length;
  const theory = note.eoq.questions.length - mcq;
  const allConfirmed = confirmed.every(Boolean);
  const canPublish = allConfirmed && (render === null || render.ok || render.skipped);

  return (
    <div>
      <button type="button" onClick={onBack} style={{ display: 'flex', gap: 6, alignItems: 'center', background: 'none', border: 'none', color: 'var(--text2)', fontSize: 14, padding: 0 }}>
        ‹ Back to review
      </button>
      <div className="t-13" style={{ fontWeight: 800, letterSpacing: 1, color: 'var(--u-good)', marginTop: 12 }}>
        {course} · WEEK {week}
      </div>
      <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 28, margin: '4px 0 0' }}>Ready to publish?</h1>
      <p style={{ fontSize: 14, color: 'var(--text2)', margin: '6px 0 0' }}>Unify checked the structure. You confirm the academics.</p>

      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        {[
          [`${note.topics.length}`, 'topics'],
          [`${note.eoq.questions.length}`, 'questions'],
          [`${diagrams.length}`, 'diagrams'],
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
            { ok: diagramsBare === 0, text: diagrams.length ? (diagramsBare ? `${diagramsBare} diagram${diagramsBare === 1 ? '' : 's'} still need${diagramsBare === 1 ? 's' : ''} an image` : 'Every diagram has an image') : 'No diagrams called for' },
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
    </div>
  );
}
