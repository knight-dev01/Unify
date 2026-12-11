import type { ContentBlock, MiniCheckQuestion, UnifyNote } from '../types/note';

// Deterministic [BRACKET] markers (design rule 6): contributors mark raw
// notes with [DIAGRAM: ...], [EQUATION: ...] and [QUESTION: ...] lines.
// After a note is built (AI JSON import or convert result), this pass turns
// marker lines inside paragraph/bullet text into real blocks and questions —
// no prompt changes, no model judgment, fully testable.

const MARKER = /^\s*\[(DIAGRAM|EQUATION|QUESTION)\s*:\s*(.*?)\s*\]\s*$/i;

export type PlacedCounts = { diagrams: number; equations: number; questions: number };

function splitLines(text: string): { text: string[]; markers: { kind: string; body: string }[] } {
  const textOut: string[] = [];
  const markers: { kind: string; body: string }[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) {
      textOut.push(buf.join('\n'));
      buf = [];
    }
  };
  for (const line of text.split('\n')) {
    const m = MARKER.exec(line);
    if (m) {
      flush();
      markers.push({ kind: m[1].toUpperCase(), body: (m[2] || '').trim() });
    } else {
      buf.push(line);
    }
  }
  flush();
  return { text: textOut, markers };
}

/**
 * Walk every paragraph/bullets block; marker-only lines become real blocks
 * inserted in place, and [QUESTION:] lines become reveal checks on the
 * enclosing subtopic. Returns the new note plus placement counts.
 */
export function placeMarkers(note: UnifyNote): { note: UnifyNote; placed: PlacedCounts } {
  const placed: PlacedCounts = { diagrams: 0, equations: 0, questions: 0 };
  const topics = note.topics.map((t) => ({
    ...t,
    subtopics: t.subtopics.map((s) => {
      const content: ContentBlock[] = [];
      const checks: MiniCheckQuestion[] = [...(s.miniCheck?.questions || [])];
      for (const b of s.content) {
        if (b.type !== 'paragraph' && b.type !== 'bullets') {
          content.push(b);
          continue;
        }
        const raw = b.type === 'paragraph' ? b.text : b.items.join('\n');
        const { text, markers } = splitLines(raw);
        const kept = text.filter((t) => t.trim());
        if (b.type === 'paragraph') {
          content.push({ ...b, text: kept.join('\n\n') });
        } else {
          content.push({ ...b, items: kept.length ? kept.flatMap((t) => t.split('\n')) : [] });
        }
        for (const mk of markers) {
          if (mk.kind === 'DIAGRAM') {
            content.push({ type: 'diagram', caption: mk.body.slice(0, 200) || 'Figure', description: '', imageRef: null } as ContentBlock);
            placed.diagrams++;
          } else if (mk.kind === 'EQUATION') {
            content.push({ type: 'formula', label: '', equation: mk.body.slice(0, 2000), note: '' } as ContentBlock);
            placed.equations++;
          } else {
            if (mk.body) {
              checks.push({ type: 'reveal', question: mk.body.slice(0, 2000), answer: '' });
              placed.questions++;
            }
          }
        }
      }
      return { ...s, content, miniCheck: { questions: checks } };
    }),
  }));
  return { note: { ...note, topics }, placed };
}
