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

/** The words of every text in the note: one set per text, and all of them together. */
function noteWords(note: UnifyNote): { all: Set<string>; each: Set<string>[] } {
  const all = new Set<string>();
  const each: Set<string>[] = [];
  const add = (v: unknown) => {
    if (typeof v === 'string') {
      const w = new Set(words(v));
      each.push(w);
      w.forEach((x) => all.add(x));
    } else if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(add);
  };
  add(note.title);
  add(note.topics);
  return { all, each };
}

/** A heading line in the paste: Markdown (#, ##, ###), a bold line, or, in
 *  plain-text notes, a numbered or ALL-CAPS line such as
 *  "3. HORTON'S INFILTRATION EQUATION" (live test, 31 Dec: those were missed). */
export function headingOf(line: string): { top: boolean; title: string } | null {
  const md = /^\s{0,3}(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
  if (md) return { top: md[1] === '#', title: md[2].replace(/\*\*/g, '').trim() };
  const t = line.trim();
  const bold = /^\*\*([^*]{3,80})\*\*:?$/.exec(t);
  if (bold) return { top: false, title: bold[1].trim() };
  // A course-code line ("CVE 214 ENGINEERING HYDROLOGY ...") is the paste's title, not a section.
  if (/^[A-Z]{2,4}\s?\d{3}\b/.test(t)) return null;
  const caps = /^(?:\d+(?:\.\d+)*[.)]?\s+)?([A-Z][A-Z0-9'’&,:\-/() ]{5,79})$/.exec(t);
  if (caps && /[A-Z]{3}/.test(caps[1]) && caps[1].trim().split(/\s+/).length >= 2) return { top: true, title: caps[1].trim() };
  return null;
}

/** Headings from the paste that the built note seems to have lost (at most 8). */
export function missingHeadings(raw: string, note: UnifyNote | null): string[] {
  if (!raw || !note || !note.topics.length) return [];
  const have = noteWords(note);
  const out: string[] = [];
  let inMeta = false;
  for (const line of raw.split('\n')) {
    const h = headingOf(line);
    if (!h) continue;
    const title = h.title;
    if (h.top) inMeta = META_SECTION.test(title);
    if (inMeta || SKIP_HEADING.test(title)) continue;
    const w = [...new Set(words(title))];
    if (!w.length) continue;
    // The note's whole text counts (titles and body), so a covered heading's
    // words are there even when the AI renamed it. A short heading needs every
    // word in one text (a title or a block): its words scattered across the
    // week is how "The Hydrograph and its Components" hid that it was lost.
    // A longer heading needs three in four of its words anywhere.
    const enough = w.length <= 3
      ? have.each.some((set) => w.every((x) => set.has(x)))
      : w.filter((x) => have.all.has(x)).length / w.length >= 0.75;
    if (!enough) {
      const t = title.replace(/^[\d.]+\s*/, '').slice(0, 80);
      // "HORTON'S INFILTRATION EQUATION" reads as "Horton's infiltration equation".
      out.push(t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t);
    }
    if (out.length >= 8) break;
  }
  return out;
}
