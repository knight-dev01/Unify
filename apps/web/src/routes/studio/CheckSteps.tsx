import { checkMermaid } from '../../components/MermaidDiagram';
import { isOwnDiagram } from '../../lib/storage';
import type { FailedPart } from '../../lib/api';
import type { ContentBlock, UnifyNote } from '../../types/note';

// Shared Studio helpers: where each diagram sits in a note, and the publish
// check that every diagram really shows (used by the review gate). The old
// 4b/4c/8 check screens were replaced by the review flow in v2.58.0.

type DiagramBlock = Extract<ContentBlock, { type: 'diagram' }>;
export type BlockLoc = { ti: number; si: number; bi: number };
export type DiagramSlot = { loc: BlockLoc; block: DiagramBlock; where: string; n: number };
export type FailedPartState = FailedPart & { added?: number };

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
