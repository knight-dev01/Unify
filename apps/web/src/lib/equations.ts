import { getKatex, loadKatex } from './katex';
import type { UnifyNote } from '../types/note';
import { stripTex } from '../components/Formula';

// Client-side equation render gate (council verdict Q4): every formula must
// KaTeX-render. Runs locally so a cold backend can never block publishing;
// the API validateNote verdict stays advisory (logged for comparison).
export type EquationCheck = { ok: boolean; total: number; failures: { where: string; snippet: string }[]; skipped: boolean };

export async function equationsRender(note: UnifyNote): Promise<EquationCheck> {
  const failures: { where: string; snippet: string }[] = [];
  let total = 0;
  await loadKatex().catch(() => { /* offline: KaTeX stays unavailable */ });
  const katex = getKatex();
  // KaTeX itself unreachable (offline first load): inconclusive, never
  // blocking — the gate treats this as pass-with-warning, not failure.
  if (!katex) return { ok: true, total: 0, failures, skipped: true };
  note.topics.forEach((t) => {
    t.subtopics.forEach((s) => {
      s.content.forEach((b, bi) => {
        if (b.type !== 'formula' || !b.equation.trim()) return;
        total++;
        let ok = !!katex;
        if (katex) {
          try {
            // The same TeX the page renders: Formula strips \[..\], \(..\) and $$..$$ first.
            katex.renderToString(stripTex(b.equation), { throwOnError: true, displayMode: true, strict: false });
          } catch {
            ok = false;
          }
        }
        if (!ok) failures.push({ where: `Topic ${t.number} · part ${bi + 1}`, snippet: b.equation.slice(0, 80) });
      });
    });
  });
  return { ok: failures.length === 0, total, failures, skipped: false };
}
