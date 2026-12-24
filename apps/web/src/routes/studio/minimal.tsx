import { ChevronLeft } from 'lucide-react';
import type { ContentBlock, UnifyNote } from '../../types/note';
import { hasFigure } from '../../lib/noteGaps';

// Derived views over a built note for the minimal found/diagrams screens.
export type SectionItem = { key: string; num: string; title: string };
export type EquationItem = { key: string; label: string; equation: string };
export type FigItem = {
  key: string;
  n: number;
  topicLabel: string;
  caption: string;
  desc: string;
  hasFigure: boolean;
  imageUrl: string | null;
  ti: number;
  si: number;
  bi: number;
};

export function deriveSections(note: UnifyNote): SectionItem[] {
  const out: SectionItem[] = [];
  note.topics.forEach((t, ti) => {
    t.subtopics.forEach((s, si) => {
      out.push({ key: `${ti}:${si}`, num: s.number || `${ti + 1}.${si + 1}`, title: s.title || `Part ${s.number}` });
    });
  });
  return out;
}

export function deriveEquations(note: UnifyNote): EquationItem[] {
  const out: EquationItem[] = [];
  note.topics.forEach((t, ti) => {
    t.subtopics.forEach((s, si) => {
      s.content.forEach((b, bi) => {
        if (b.type === 'formula' && b.equation.trim()) {
          out.push({ key: `${ti}:${si}:${bi}`, label: b.label || `Equation ${out.length + 1}`, equation: b.equation });
        }
      });
    });
  });
  return out;
}

function diagramImage(b: Extract<ContentBlock, { type: 'diagram' }>): string | null {
  if (b.mode === 'shapes') return null; // drawn shapes render in-reader; nothing to upload
  if (b.mode === 'code') return null;
  return b.imageRef || null;
}

export function deriveDiagrams(note: UnifyNote): FigItem[] {
  const out: FigItem[] = [];
  note.topics.forEach((t, ti) => {
    t.subtopics.forEach((s, si) => {
      s.content.forEach((b, bi) => {
        if (b.type !== 'diagram') return;
        out.push({
          key: `${ti}:${si}:${bi}`,
          n: out.length + 1,
          topicLabel: `Topic ${t.number}`,
          caption: b.caption || `Figure ${out.length + 1}`,
          desc: b.description || '',
          hasFigure: hasFigure(b),
          imageUrl: diagramImage(b),
          ti: ti,
          si: si,
          bi: bi,
        });
      });
    });
  });
  return out;
}

export function buildDiagramPrompt(note: UnifyNote): string {
  const figs = deriveDiagrams(note).filter((f) => !f.hasFigure);
  const lines = figs.map((f) => `Fig ${f.n} - ${f.caption}: ${f.desc}`.trim());
  return (
    `Draw ${figs.length || 'each'} diagram(s) for a study note, one per figure, in a plain minimal style (thin dark lines on white, Unify Learn colours). ` +
    `Keep every label readable.\n` +
    (lines.length ? lines.join('\n') : 'No diagrams missing.') +
    `\nSave each drawing as an image, then add them back here one by one.`
  );
}

// ---------- pieces ----------

export function MinBack({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="stmin-back" aria-label={label}>
      <ChevronLeft size={16} /> {label}
    </button>
  );
}

