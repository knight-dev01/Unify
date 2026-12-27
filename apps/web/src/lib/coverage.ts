import type { UnifyNote } from '../types/note';

// Bug handoff (26 Dec): "Compare the pasted text with the saved note ...
// Never shorten a note without telling the contributor." Every heading in the
// paste (#, ##, ###) should show up in the built note. Headings whose words
// are mostly absent are listed on the review overview.

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'what', 'when', 'which', 'their', 'your', 'about', 'between', 'versus', 'part', 'week', 'lecture', 'topic', 'section', 'introduction', 'overview', 'summary']);
// Contributor notes in the paste, not content (prompt OUTPUT (c) and (d)).
const META_SECTION = /^(diagram index|extraction notes)\b/i;
const SKIP_HEADING = /^(questions from material|course|level|week|topic|source|number of pages|diagrams required)\b/i;

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/<[^>]*>/g, ' ')
    .replace(/\\[a-z]+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w));

function noteWords(note: UnifyNote): Set<string> {
  const all = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === 'string') words(v).forEach((w) => all.add(w));
    else if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(add);
  };
  add(note.title);
  add(note.topics);
  return all;
}

/** Headings from the paste that the built note seems to have lost (at most 8). */
export function missingHeadings(raw: string, note: UnifyNote | null): string[] {
  if (!raw || !note || !note.topics.length) return [];
  const have = noteWords(note);
  const out: string[] = [];
  let inMeta = false;
  for (const line of raw.split('\n')) {
    const m = /^\s{0,3}(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const title = m[2].replace(/\*\*/g, '').trim();
    if (m[1] === '#') inMeta = META_SECTION.test(title);
    if (inMeta || SKIP_HEADING.test(title)) continue;
    const w = [...new Set(words(title))];
    if (!w.length) continue;
    const found = w.filter((x) => have.has(x)).length;
    // The note's whole text counts (titles and body), so a covered heading's
    // words are there even when the AI renamed it. Short headings need every
    // word; longer ones three in four.
    const enough = w.length <= 3 ? found === w.length : found / w.length >= 0.75;
    if (!enough) out.push(title.replace(/^[\d.]+\s*/, '').slice(0, 80));
    if (out.length >= 8) break;
  }
  return out;
}
