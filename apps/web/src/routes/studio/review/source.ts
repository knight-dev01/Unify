// "Compare with source" (handoff 6.1–6.3): find where a block's words sit in
// what the contributor gave us (pasted notes, or the text read from each
// photo page), and say whether the block still matches it.

export type SourcePage = { n: number; of: number; text: string; url?: string };
export type SourceDoc = { pasted: string; pages: SourcePage[] };
export type SourceMatch = {
  /** "Lecturer’s notes · photo 1 of 12" or "Your pasted notes" */
  label: string;
  /** About 240 characters of the source around the best match. */
  excerpt: string;
  url?: string;
  /** Share of the block's words found in that part of the source, 0–1. */
  score: number;
  matches: boolean;
};

const words = (s: string): string[] =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/\\[()[\]]/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 2);

function bestWindow(block: string[], src: string): { score: number; at: number } {
  if (!block.length || !src.trim()) return { score: 0, at: 0 };
  const want = new Set(block);
  const srcWords = words(src);
  if (!srcWords.length) return { score: 0, at: 0 };
  // Slide a window the size of the block (plus slack) over the source.
  const size = Math.max(8, Math.round(block.length * 1.5));
  let best = 0;
  let bestAt = 0;
  for (let i = 0; i < srcWords.length; i += Math.max(1, Math.floor(size / 4))) {
    const seen = new Set(srcWords.slice(i, i + size));
    let hit = 0;
    want.forEach((w) => { if (seen.has(w)) hit++; });
    const sc = hit / want.size;
    if (sc > best) { best = sc; bestAt = i; }
  }
  return { score: best, at: bestAt };
}

function excerptAt(src: string, wordIndex: number): string {
  // Map the word index back to a character position (approximate).
  const parts = src.split(/(\s+)/);
  let count = 0;
  let pos = 0;
  for (const p of parts) {
    if (p.trim() && words(p).length) {
      if (count >= wordIndex) break;
      count += words(p).length;
    }
    pos += p.length;
  }
  const start = Math.max(0, pos - 40);
  const out = src.slice(start, start + 260).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${out}${start + 260 < src.length ? '…' : ''}`;
}

export function compareWithSource(blockText: string, doc: SourceDoc | null): SourceMatch | null {
  if (!doc) return null;
  const bw = words(blockText);
  if (!bw.length) return null;
  const candidates: { label: string; text: string; url?: string }[] = doc.pages.length
    ? doc.pages.map((p) => ({ label: `Lecturer’s notes · photo ${p.n} of ${p.of}`, text: p.text, url: p.url }))
    : doc.pasted.trim()
      ? [{ label: 'Your pasted notes', text: doc.pasted }]
      : [];
  let best: SourceMatch | null = null;
  for (const c of candidates) {
    const { score, at } = bestWindow(bw, c.text);
    if (!best || score > best.score) {
      best = { label: c.label, excerpt: excerptAt(c.text, at), url: c.url, score, matches: score >= 0.6 };
    }
  }
  return best;
}
