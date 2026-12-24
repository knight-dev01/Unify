import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronLeft } from 'lucide-react';
import type { KitPack } from '../../lib/api';
import '../../styles/studio-handoff.css';

// Shared pieces of the Course kit screens (handoff G1–G8b).

/** Round back button, small grey line, bold title. */
export function KitHead({ to, onBack, eyebrow, title }: { to?: string; onBack?: () => void; eyebrow: string; title: string }) {
  const icon = <ChevronLeft size={20} aria-hidden="true" />;
  return (
    <div className="kit-head">
      {onBack ? (
        <button type="button" className="kit-back" onClick={onBack} aria-label="Back">{icon}</button>
      ) : (
        <Link to={to || '/'} className="kit-back" aria-label="Back">{icon}</Link>
      )}
      <div>
        <div className="kit-eyebrow">{eyebrow}</div>
        <div className="kit-title">{title}</div>
      </div>
    </div>
  );
}

/** Three-step progress bars ("Step 2 of 3"). */
export function KitBars({ step }: { step: number }) {
  return (
    <div className="kit-bars" aria-hidden="true">
      {[1, 2, 3].map((n) => <span key={n} className={n <= step ? 'on' : ''} />)}
    </div>
  );
}

export function KitBanner({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="kit-banner">
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  );
}

/** How far one pack question's steps have got, in the handoff's words. */
export function packRowText(q: KitPack['questions'][number]): { text: string; done: boolean } {
  const steps = q.steps || [];
  const n = steps.length;
  const open = steps.filter((s) => !s.checked).length;
  const count = `${n} step${n === 1 ? '' : 's'}`;
  if (!n) return { text: `Q${q.position} · not started`, done: false };
  if (!open) return { text: `Q${q.position} · ${count} · checked`, done: true };
  return { text: `Q${q.position} · ${count} · ${open} to check`, done: false };
}

/** The first question that still needs work, or null when every started one is checked. */
export function nextPackQuestion(pack: KitPack): number | null {
  const i = pack.questions.findIndex((q) => q.state !== 'checked');
  return i >= 0 ? i : null;
}

/** G8's pack card: title, Draft/Live, one row per question. */
export function PackCard({ pack, hrefFor }: { pack: KitPack; hrefFor: (qi: number) => string }) {
  const changed = pack.questions.some((q) => q.packText);
  const n = pack.questions.length;
  return (
    <div className="kit-card">
      <div className="kit-card-head">
        <b>{pack.title || `${pack.session} ${pack.kind}`}</b>
        <span className={`kit-pill${pack.status === 'live' ? ' good' : ''}`}>{pack.status === 'live' ? 'Live' : 'Draft'}</span>
      </div>
      <p className="kit-small">
        {n} question{n === 1 ? '' : 's'}{changed ? ' · figures changed' : ''} · {pack.status === 'live' ? 'live for students' : 'steps to check'}
      </p>
      {pack.questions.map((q, i) => {
        const r = packRowText(q);
        return (
          <Link key={q.questionId} to={hrefFor(i)} className="kit-qrow">
            <span>{r.text}</span>
            {r.done ? <Check size={16} className="ok" aria-label="Checked" /> : <span aria-hidden="true">›</span>}
          </Link>
        );
      })}
    </div>
  );
}
