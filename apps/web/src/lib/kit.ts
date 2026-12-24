// Course kit (G1–G8): static prompts for the contributor's own AI app,
// plus lenient parsers for pasting the AI's answer back. The AI runs
// outside the app, so there is no backend AI cost here — these strings
// and regexes are the whole "integration".

export const OUTLINE_PROMPT = `Read the course outline in these photos. List it week by week as:
Week N: title
- subtopic, subtopic, subtopic
Keep the lecturer’s words. If a week is missing or unclear, write “Week N: unclear”.`;

export const PAPER_PROMPT = `Copy every question exactly, with its part letters and marks. Mark where a diagram appears as [DIAGRAM: what it shows].`;

/** A pasted question that marks a diagram: the paper prompt's [DIAGRAM: …] tag, or older wording. */
export const DIAGRAM_MARK = /\[\s*diagram\b[^\]]*\]|diagram needed/i;

export type ParsedWeek = { week: number; title: string; summary: string };

const OUTLINE_HEAD = /^\s*week\s*(\d{1,2})\s*[:.\-–—]\s*(.+?)\s*$/i;
const OUTLINE_HEAD_BARE = /^\s*week\s*(\d{1,2})\s*$/i;

/** Pull "Week N: title" rows out of pasted AI output. Following lines become the summary. */
export function parseOutlineWeeks(text: string): ParsedWeek[] {
  const found = new Map<number, ParsedWeek>();
  let current: ParsedWeek | null = null;
  const flush = () => {
    if (current && !found.has(current.week)) found.set(current.week, current);
    current = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const head = OUTLINE_HEAD.exec(line);
    if (head) {
      flush();
      const week = Number(head[1]);
      if (week >= 1 && week <= 30) current = { week, title: head[2].slice(0, 200), summary: '' };
      continue;
    }
    const bare = OUTLINE_HEAD_BARE.exec(line);
    if (bare) {
      flush();
      const week = Number(bare[1]);
      if (week >= 1 && week <= 30) current = { week, title: '', summary: '' };
      continue;
    }
    if (current) {
      // "- subtopic, subtopic" lines (the outline prompt's shape) join into one summary.
      const text = line.replace(/^[-–—•*]\s*/, '').trim();
      if (!text) continue;
      if (!current.title) current.title = text.slice(0, 200);
      else if ((current.summary + ', ' + text).length <= 2000) current.summary = current.summary ? `${current.summary}, ${text}` : text;
    }
  }
  flush();
  return [...found.values()]
    // "Week N: unclear" means the AI could not read it: that week counts as missing.
    .filter((w) => w.title && !/^unclear\.?$/i.test(w.title.trim()))
    .sort((a, b) => a.week - b.week)
    .slice(0, 30);
}

export type ParsedQuestion = {
  text: string;
  marks: number;
  /** How the paper wrote the marks ("6 + 4 marks"); blank when it gave none. */
  marksLabel: string;
  diagramNeeded: boolean;
};

// "Question 1 (6 + 4 marks)", "Q2 …", "3. …", "4) …".
const QUESTION_HEAD = /^\s*(?:Q(?:uestion)?\.?\s*(\d{1,2})\b\s*[.:)\-–]?|(\d{1,2})\s*[.:)])\s*(.*)$/i;
const MARKS = /\(?\s*((?:\d{1,3}\s*\+\s*)*\d{1,3})\s*marks?\s*\)?/i;
const DIAGRAM_TAG = /\[\s*diagram\s*:?\s*([^\]]*)\]/gi;

/** Split pasted paper text into numbered questions, with their marks and diagram tags. */
export function parsePaperQuestions(text: string): ParsedQuestion[] {
  const out: ParsedQuestion[] = [];
  let current: string[] | null = null;
  const flush = () => {
    if (!current) return;
    let body = current.join('\n').trim();
    current = null;
    if (!body) return;
    const m = MARKS.exec(body);
    let marks = 0;
    let marksLabel = '';
    if (m) {
      const parts = m[1].split('+').map((x) => Number(x.trim())).filter((n) => Number.isFinite(n));
      marks = Math.min(200, parts.reduce((a, b) => a + b, 0));
      marksLabel = `${parts.join(' + ')} mark${marks === 1 ? '' : 's'}`;
      // The marks show on the card, not inside the question.
      body = body.replace(m[0], '').replace(/^[\s.:–-]+/, '').trim();
    }
    const diagramNeeded = DIAGRAM_MARK.test(body);
    body = body.replace(DIAGRAM_TAG, (_, what: string) => (what.trim() ? `Diagram: ${what.trim()}` : 'Diagram')).trim();
    if (body) out.push({ text: body.slice(0, 4000), marks, marksLabel, diagramNeeded });
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const head = QUESTION_HEAD.exec(line);
    if (head) {
      flush();
      current = head[3]?.trim() ? [head[3].trim()] : [];
    } else if (current && line) {
      current.push(line);
    }
  }
  flush();
  return out.slice(0, 60);
}

const STOP = new Set('the and for with from that this into their then than what which when where while each give show find explain state define describe using used between about your have will must should could would also only both such these those there here them they its are was were been being does upon over under after before marks mark question answer system systems'.split(' '));
const words = (t: string) => new Set((t.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, '')));

/** The outline week a question most likely belongs to (shared topic words), or null. */
export function guessWeek(text: string, outline: { week: number; title: string; summary: string }[]): number | null {
  const q = words(text);
  let best: { week: number; score: number } | null = null;
  for (const w of outline) {
    const title = words(w.title);
    const topics = words(w.summary);
    let score = 0;
    for (const x of q) score += title.has(x) ? 2 : topics.has(x) ? 1 : 0;
    if (score >= 2 && (!best || score > best.score)) best = { week: w.week, score };
  }
  return best ? best.week : null;
}

/** "8–12", or "3, 5 and 9": how a list of week numbers reads in a sentence. */
export function weekRange(weeks: number[]): string {
  const w = [...weeks].sort((a, b) => a - b);
  if (!w.length) return '';
  const runs: string[] = [];
  let start = w[0];
  let prev = w[0];
  for (const n of [...w.slice(1), NaN]) {
    if (n === prev + 1) { prev = n; continue; }
    runs.push(start === prev ? `${start}` : prev === start + 1 ? `${start}, ${prev}` : `${start}–${prev}`);
    start = n;
    prev = n;
  }
  return runs.length === 1 ? runs[0] : `${runs.slice(0, -1).join(', ')} and ${runs[runs.length - 1]}`;
}

/** Weeks 1..total missing from the parsed set (design assumes a 12-week course). */
export function missingWeeks(found: number[], total = 12): number[] {
  const have = new Set(found);
  const span = Math.max(total, ...found, 0);
  const out: number[] = [];
  for (let w = 1; w <= span; w++) if (!have.has(w)) out.push(w);
  return out;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
