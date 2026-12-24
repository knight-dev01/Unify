import type { ContentBlock, MiniCheckQuestion, UnifyNote } from '../../../types/note';

// Pure note-shape helpers for the block sheets (design 6.x). Everything
// returns a new note; nothing here touches drafts, toasts or the server.

export function getBlock(note: UnifyNote, ti: number, si: number, bi: number): ContentBlock | null {
  return note.topics[ti]?.subtopics[si]?.content[bi] ?? null;
}

export function setBlock(note: UnifyNote, ti: number, si: number, bi: number, block: ContentBlock): UnifyNote {
  const topics = note.topics.map((t, x) =>
    x !== ti ? t : { ...t, subtopics: t.subtopics.map((s, y) => (y !== si ? s : { ...s, content: s.content.map((b, z) => (z === bi ? block : b)) })) }
  );
  return { ...note, topics };
}

export function insertBlock(note: UnifyNote, ti: number, si: number, index: number, block: ContentBlock): UnifyNote {
  const topics = note.topics.map((t, x) =>
    x !== ti ? t : { ...t, subtopics: t.subtopics.map((s, y) => (y !== si ? s : { ...s, content: [...s.content.slice(0, index), block, ...s.content.slice(index)] })) }
  );
  return { ...note, topics };
}

export function removeBlock(note: UnifyNote, ti: number, si: number, bi: number): UnifyNote {
  const topics = note.topics.map((t, x) =>
    x !== ti ? t : { ...t, subtopics: t.subtopics.map((s, y) => (y !== si ? s : { ...s, content: s.content.filter((_, z) => z !== bi) })) }
  );
  return { ...note, topics };
}

export function moveBlock(note: UnifyNote, ti: number, si: number, bi: number, dir: -1 | 1): UnifyNote {
  const list = note.topics[ti]?.subtopics[si]?.content ?? [];
  const j = bi + dir;
  if (bi < 0 || bi >= list.length || j < 0 || j >= list.length) return note;
  const next = [...list];
  [next[bi], next[j]] = [next[j], next[bi]];
  return setBlock(note, ti, si, bi, next[bi]);
}

export function duplicateBlock(note: UnifyNote, ti: number, si: number, bi: number): UnifyNote {
  const b = getBlock(note, ti, si, bi);
  if (!b) return note;
  return insertBlock(note, ti, si, bi + 1, JSON.parse(JSON.stringify(b)) as ContentBlock);
}

/** Blank block per Add-sheet kind (handoff: eight kinds). */
export function blankBlock(
  type: 'paragraph' | 'bullets' | 'formula' | 'insight' | 'definition' | 'note' | 'diagram' | 'workedExample' | 'table'
): ContentBlock {
  switch (type) {
    case 'bullets':
      return { type: 'bullets', items: [''] };
    case 'formula':
      return { type: 'formula', label: '', equation: '', note: '' };
    case 'insight':
      return { type: 'insight', text: '' };
    case 'definition':
      return { type: 'insight', kind: 'definition', text: '' };
    case 'note':
      return { type: 'insight', kind: 'note', label: 'Take note', text: '' };
    case 'diagram':
      return { type: 'diagram', caption: '', description: '', imageRef: null };
    case 'workedExample':
      return { type: 'workedExample', eyebrow: 'Worked example', title: '', given: [], steps: [{ label: 'Step 1', title: '', body: '', math: '' }], result: '' };
    case 'table':
      return { type: 'table', caption: '', headers: ['Input', 'Output'], rows: [['', ''], ['', '']] };
    case 'paragraph':
    default:
      return { type: 'paragraph', text: '' };
  }
}

/** Plain name for a block in sheet labels: "text", "definition", "take note"… */
export function blockName(b: ContentBlock): string {
  if (b.type === 'paragraph' || b.type === 'bullets') return 'text';
  if (b.type === 'insight') return b.kind === 'definition' ? 'definition' : b.kind === 'note' ? (b.label?.trim() || 'take note').toLowerCase() : 'key insight';
  if (b.type === 'workedExample') return 'worked example';
  return BLOCK_LABEL[b.type].toLowerCase();
}

/** Move a block to the end of another section's last part (6.5). */
export function moveBlockToSection(note: UnifyNote, ti: number, si: number, bi: number, toTi: number): UnifyNote {
  const b = getBlock(note, ti, si, bi);
  const dest = note.topics[toTi];
  if (!b || !dest || toTi === ti || !dest.subtopics.length) return note;
  const without = removeBlock(note, ti, si, bi);
  const lastSi = dest.subtopics.length - 1;
  return insertBlock(without, toTi, lastSi, without.topics[toTi].subtopics[lastSi].content.length, b);
}

export function renameTopic(note: UnifyNote, ti: number, title: string): UnifyNote {
  return { ...note, topics: note.topics.map((t, x) => (x === ti ? { ...t, title } : t)) };
}/** Move a subtopic across sections (topics); numbers are re-derived. */
export function moveSubtopic(note: UnifyNote, fromTi: number, si: number, toTi: number): UnifyNote {
  if (fromTi === toTi) return note;
  const moving = note.topics[fromTi]?.subtopics[si];
  if (!moving) return note;
  const topics = note.topics.map((t, x) => {
    if (x === fromTi) return { ...t, subtopics: t.subtopics.filter((_, y) => y !== si) };
    if (x === toTi) return { ...t, subtopics: [...t.subtopics, moving] };
    return t;
  });
  return renumberSubtopics({ ...note, topics });
}

export function addTopic(note: UnifyNote, title: string): UnifyNote {
  const n = note.topics.length + 1;
  return {
    ...note,
    topics: [...note.topics, { number: n, title, abbr: '', subtopics: [{ number: `${n}.1`, abbr: '', title: '', content: [], miniCheck: { questions: [] } }] }],
  };
}

export function renumberSubtopics(note: UnifyNote): UnifyNote {
  return {
    ...note,
    topics: note.topics.map((t) => ({
      ...t,
      subtopics: t.subtopics.map((s, si) => ({ ...s, number: `${t.number}.${si + 1}` })),
    })),
  };
}

export const BLOCK_LABEL: Record<ContentBlock['type'], string> = {
  paragraph: 'Paragraph',
  bullets: 'List',
  formula: 'Formula',
  symbol: 'Symbol',
  insight: 'Take note',
  table: 'Table',
  analogy: 'Analogy',
  diagram: 'Diagram',
  workedExample: 'Worked example',
};

/** Question CRUD: si >= 0 is a part's Pulse check, si = -1 the Section check. */
export function getCheckQuestion(note: UnifyNote, ti: number, si: number, qi: number): MiniCheckQuestion | undefined {
  const t = note.topics[ti];
  return si < 0 ? t?.pulseCheck?.questions[qi] : t?.subtopics[si]?.miniCheck.questions[qi];
}
export function addCheckQuestion(note: UnifyNote, ti: number, si: number, q: MiniCheckQuestion): UnifyNote {
  if (si < 0) {
    return { ...note, topics: note.topics.map((t, x) => (x !== ti ? t : { ...t, pulseCheck: { number: t.pulseCheck?.number ?? t.number, questions: [...(t.pulseCheck?.questions || []), q] } })) };
  }
  return { ...note, topics: note.topics.map((t, x) => (x !== ti ? t : { ...t, subtopics: t.subtopics.map((s, y) => (y !== si ? s : { ...s, miniCheck: { questions: [...s.miniCheck.questions, q] } })) })) };
}

/** MiniCheck question CRUD (section checks). */
export function setCheckQuestion(note: UnifyNote, ti: number, si: number, qi: number, q: MiniCheckQuestion): UnifyNote {
  if (si < 0) {
    return { ...note, topics: note.topics.map((t, x) => (x !== ti ? t : { ...t, pulseCheck: { number: t.pulseCheck?.number ?? t.number, questions: (t.pulseCheck?.questions || []).map((c, z) => (z === qi ? q : c)) } })) };
  }
  const topics = note.topics.map((t, x) =>
    x !== ti ? t : { ...t, subtopics: t.subtopics.map((s, y) => (y !== si ? s : { ...s, miniCheck: { questions: s.miniCheck.questions.map((c, z) => (z === qi ? q : c)) } })) }
  );
  return { ...note, topics };
}

export function deleteCheckQuestion(note: UnifyNote, ti: number, si: number, qi: number): UnifyNote {
  if (si < 0) {
    return { ...note, topics: note.topics.map((t, x) => (x !== ti ? t : { ...t, pulseCheck: { number: t.pulseCheck?.number ?? t.number, questions: (t.pulseCheck?.questions || []).filter((_, z) => z !== qi) } })) };
  }
  const topics = note.topics.map((t, x) =>
    x !== ti ? t : { ...t, subtopics: t.subtopics.map((s, y) => (y !== si ? s : { ...s, miniCheck: { questions: s.miniCheck.questions.filter((_, z) => z !== qi) } })) }
  );
  return { ...note, topics };
}

/**
 * Save a formula plus its WHERE & SYMBOLS rows. Symbols live as the run of
 * sibling symbol blocks right after the formula: replaced wholesale.
 */
export function setFormulaWithSymbols(
  note: UnifyNote, ti: number, si: number, bi: number, block: ContentBlock, symbols: { name: string; desc: string }[]
): UnifyNote {
  const list = note.topics[ti]?.subtopics[si]?.content ?? [];
  let end = bi + 1;
  while (end < list.length && list[end].type === 'symbol') end++;
  const symbolBlocks: ContentBlock[] = symbols
    .filter((s) => s.name.trim() || s.desc.trim())
    .map((s) => ({ type: 'symbol', symbol: s.name.trim(), name: s.name.trim(), desc: s.desc.trim() }) as ContentBlock);
  const next = [...list.slice(0, bi), block, ...symbolBlocks, ...list.slice(end)];
  const topics = note.topics.map((t, x) =>
    x !== ti ? t : { ...t, subtopics: t.subtopics.map((s, y) => (y !== si ? s : { ...s, content: next })) }
  );
  return { ...note, topics };
}

/** Sibling symbol rows following a formula (the WHERE & SYMBOLS list). */
export function symbolsAfter(note: UnifyNote, ti: number, si: number, bi: number): { name: string; desc: string }[] {
  const list = note.topics[ti]?.subtopics[si]?.content ?? [];
  const out: { name: string; desc: string }[] = [];
  for (let i = bi + 1; i < list.length; i++) {
    const b = list[i];
    if (b.type !== 'symbol') break;
    out.push({ name: b.name || '', desc: b.desc || '' });
  }
  return out;
}

/** Banner + preview strip for the "Block being edited" sheet header. */
export function blockPosition(note: UnifyNote, ti: number, si: number, bi: number): { banner: string; preview: string; type: ContentBlock['type'] | 'check' | null } {
  const topic = note.topics[ti];
  const sub = topic?.subtopics[si];
  const block = sub?.content[bi];
  if (!topic || !sub || !block) return { banner: '', preview: '', type: null };
  let diagrams = 0;
  let equations = 0;
  note.topics.forEach((t) => t.subtopics.forEach((s) => s.content.forEach((b) => {
    if (b.type === 'diagram') diagrams++;
    if (b.type === 'formula') equations++;
  })));
  const figIndex = (() => {
    let k = 0;
    for (const t of note.topics) for (const s of t.subtopics) for (const b of s.content) {
      if (b.type !== 'diagram') continue;
      k++;
      if (b === block) return k;
    }
    return 0;
  })();
  const total = sub.content.length;
  const banner = `Block ${bi + 1} of ${total} · Section ${ti + 1}${sub.number ? ` · ${sub.number}` : ''}`;
  const preview = block.type === 'diagram'
    ? `Preview: this is how students will see it. ${figIndex} of ${diagrams} diagrams in.`
    : `Preview: this is how students will see it. ${equations} equation${equations === 1 ? '' : 's'} confirmed.`;
  return { banner, preview, type: block.type };
}
