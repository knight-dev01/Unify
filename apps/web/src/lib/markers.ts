import type { ContentBlock, MiniCheckQuestion, UnifyNote } from '../types/note';
import { isOwnDiagram } from './storage';

// Deterministic [BRACKET] markers (design rule 6): contributors mark raw
// notes with [DIAGRAM: ...], [EQUATION: ...] and [QUESTION: ...] lines.
// After a note is built (AI JSON import or convert result), this pass turns
// marker lines inside paragraph/bullet text into real blocks and questions —
// no prompt changes, no model judgment, fully testable.

// Short marks: [DIAGRAM: …], [DIAGRAM 1: …], [EQUATION: …], [QUESTION: …].
const MARKER = /^\s*\[(DIAGRAM|EQUATION|QUESTION)(?:\s+\d+)?\s*:\s*(.*?)\s*\]\s*$/i;
// Long blocks from the full contributor prompt (handoff Part 7):
// [DIAGRAM] / id: D1 / title: … / find_it: … / shows: … / source: … / [/DIAGRAM]
// (bug handoff, 26 Dec). Blocks from the older prompt (description, labels)
// keep only their title: how to draw it never reaches the page.
const BLOCK_OPEN = /^\s*\[DIAGRAM\]\s*$/i;
const BLOCK_CLOSE = /^\s*\[\/DIAGRAM\]\s*$/i;

export type PlacedCounts = { diagrams: number; equations: number; questions: number };

type Part = { kind: 'TEXT'; text: string } | { kind: 'DIAGRAM' | 'EQUATION' | 'QUESTION'; body: string; desc?: string };

function diagramFromBlock(lines: string[]): Part {
  const field: Record<string, string> = {};
  let last = '';
  for (const l of lines) {
    const m = /^\s*([a-z_]+)\s*:\s*(.*)$/i.exec(l);
    if (m) {
      last = m[1].toLowerCase();
      field[last] = m[2].trim();
    } else if (last && l.trim()) {
      field[last] = `${field[last]} ${l.trim()}`.trim();
    }
  }
  const title = field.title || field.id || 'Figure';
  return { kind: 'DIAGRAM', body: title, desc: diagramWhere(field.find_it, field.shows || field.purpose, field.source) };
}

/** What the contributor sees on "Diagrams you need": where to find it and what it shows. */
export function diagramWhere(findIt?: string, shows?: string, source?: string): string {
  const notInNotes = /not\s+in\s+notes|needed/i.test(source || '');
  return [
    findIt?.trim() ? `Find it: ${findIt.trim()}` : '',
    shows?.trim() ? `Shows: ${shows.trim()}` : '',
    notInNotes ? 'Not in the notes: there is nothing to screenshot, so your AI draws it from the title and what it shows.' : '',
  ].filter(Boolean).join('\n');
}

/** Only the new short lines are shown; an old prompt's long drawing notes stay hidden. */
export function contributorDiagramNote(description: string | undefined): string {
  const d = (description || '').trim();
  return /^(find it|shows|not in the notes):/i.test(d) ? d : '';
}

/** Text and marks in their original order (a mark keeps its exact place). */
function splitParts(text: string): Part[] {
  const out: Part[] = [];
  let buf: string[] = [];
  let block: string[] | null = null;
  const flush = () => {
    if (buf.length) {
      out.push({ kind: 'TEXT', text: buf.join('\n') });
      buf = [];
    }
  };
  for (const line of text.split('\n')) {
    if (block) {
      if (BLOCK_CLOSE.test(line)) {
        out.push(diagramFromBlock(block));
        block = null;
      } else block.push(line);
      continue;
    }
    if (BLOCK_OPEN.test(line)) {
      flush();
      block = [];
      continue;
    }
    const m = MARKER.exec(line);
    if (m) {
      flush();
      out.push({ kind: m[1].toUpperCase() as 'DIAGRAM' | 'EQUATION' | 'QUESTION', body: (m[2] || '').trim() });
    } else {
      buf.push(line);
    }
  }
  // An unclosed block keeps its text rather than losing it.
  if (block) buf.push('[DIAGRAM]', ...block);
  flush();
  return out;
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
        if (b.type === 'diagram') {
          // Bug handoff (26 Dec): image links and diagram code inside pasted
          // AI text never count as a picture. Leave them out, so the diagram
          // stays on "Needs image" until the contributor uploads one.
          const own = isOwnDiagram(b.imageRef);
          if (!own || b.mode === 'code' || b.mermaid) {
            content.push({ ...b, imageRef: own ? b.imageRef : null, mermaid: undefined, mode: b.mode === 'shapes' ? 'shapes' : 'image' } as ContentBlock);
            continue;
          }
        }
        if (b.type !== 'paragraph' && b.type !== 'bullets') {
          content.push(b);
          continue;
        }
        const raw = b.type === 'paragraph' ? b.text : b.items.join('\n');
        const parts = splitParts(raw);
        if (!parts.some((p) => p.kind !== 'TEXT')) {
          content.push(b);
          continue;
        }
        for (const p of parts) {
          if (p.kind === 'TEXT') {
            const kept = p.text.split(/\n{2,}/).map((t) => t.trim()).filter(Boolean);
            if (!kept.length) continue;
            if (b.type === 'paragraph') content.push({ ...b, text: kept.join('\n\n') });
            else content.push({ ...b, items: kept.flatMap((t) => t.split('\n')).filter((t) => t.trim()) });
          } else if (p.kind === 'DIAGRAM') {
            content.push({ type: 'diagram', caption: p.body.slice(0, 200) || 'Figure', description: (p.desc || '').slice(0, 4000), imageRef: null } as ContentBlock);
            placed.diagrams++;
          } else if (p.kind === 'EQUATION') {
            content.push({ type: 'formula', label: '', equation: p.body.slice(0, 2000), note: '' } as ContentBlock);
            placed.equations++;
          } else if (p.body) {
            checks.push({ type: 'reveal', question: p.body.slice(0, 2000), answer: '' });
            placed.questions++;
          }
        }
      }
      return { ...s, content, miniCheck: { questions: checks } };
    }),
  }));
  return { note: { ...note, topics }, placed };
}
