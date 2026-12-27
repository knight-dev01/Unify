/** Weeks in a course: the semester's length (default 12), never fewer than the weeks already written or picked. */
export function courseTotalWeeks(semesterWeeks: number | null | undefined, ...seen: (number | null | undefined)[]): number {
  return Math.max(semesterWeeks && semesterWeeks > 0 ? semesterWeeks : 12, ...seen.map((n) => n || 0));
}

const UNI_SHORT: Record<string, string> = { 'lagos state university': 'LASU' };

/** "Lagos State University" + "Faculty of Engineering" → "LASU Engineering". */
export function schoolLineOf(university?: string | null, faculty?: string | null): string {
  const u = (university || '').trim();
  const short = UNI_SHORT[u.toLowerCase()] || (u.length <= 10 ? u : u.split(/\s+/).filter((w) => !/^(of|the|and|for)$/i.test(w)).map((w) => w[0]).join('').toUpperCase());
  const f = (faculty || '').trim().replace(/^faculty of\s+/i, '');
  return [short, f].filter(Boolean).join(' ');
}
