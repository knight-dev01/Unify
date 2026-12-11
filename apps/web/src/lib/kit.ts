// Course kit (G1–G8): static prompts for the contributor's own AI app,
// plus lenient parsers for pasting the AI's answer back. The AI runs
// outside the app, so there is no backend AI cost here — these strings
// and regexes are the whole "integration".

export const OUTLINE_PROMPT = `Photo the course outline in these photos. List it week by week: for each week give the week number, the topic title, and a one-line summary of what it covers. Number every week like "Week 1: ...". If a week is missing or unclear, write "Week N unclear".`;

export const PAPER_PROMPT = `Copy every question exactly, with its part letters and marks. Number every question like "Q1 ... (10 marks)". Where a diagram appears, write "Diagram needed" and describe what it shows.`;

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
      if (!current.title) current.title = line.slice(0, 200);
      else if ((current.summary + ' ' + line).trim().length <= 2000) current.summary = `${current.summary} ${line}`.trim();
    }
  }
  flush();
  return [...found.values()]
    .filter((w) => w.title)
    .sort((a, b) => a.week - b.week)
    .slice(0, 30);
}

export type ParsedQuestion = { text: string; marks: number };

const QUESTION_HEAD = /^\s*(?:Q(?:uestion)?\s*(\d{1,2})\s*(?:[.:)]\s*|\s+)(.+?)\s*|(\d{1,2})\s*[.:)]\s*(.+?)\s*)$/i;
const MARKS = /\(?\s*(\d{1,3})\s*marks?\)?/i;

/** Split pasted paper text into numbered questions; picks up "(N marks)" each. */
export function parsePaperQuestions(text: string): ParsedQuestion[] {
  const out: ParsedQuestion[] = [];
  let current: string[] | null = null;
  const flush = () => {
    if (current && current.length) {
      const text = current.join('\n').trim();
      if (text) {
        const m = MARKS.exec(text);
        out.push({ text: text.slice(0, 4000), marks: m ? Math.min(200, Number(m[1])) : 0 });
      }
    }
    current = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const head = QUESTION_HEAD.exec(line.trim());
    if (head) {
      flush();
      const num = head[1] ?? head[3];
      const rest = (head[2] ?? head[4] ?? '').trim();
      current = [`Q${num}${rest ? ` ${rest}` : ''}`];
    } else if (current) {
      if (line.trim()) current.push(line.trim());
    }
  }
  flush();
  return out.slice(0, 60);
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
