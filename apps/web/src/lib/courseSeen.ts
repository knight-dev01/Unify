// When this student last opened each course on this device, so Home can tag a
// course "New notes" only for notes published since then (Figma S14).
const KEY = 'unify:course-seen';

function read(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, string>; } catch { return {}; }
}

const norm = (code: string) => code.toUpperCase().replace(/\s+/g, ' ').trim();

export function markCourseSeen(code: string) {
  if (!code) return;
  try {
    const all = read();
    all[norm(code)] = new Date().toISOString();
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch { /* private mode: the tag just shows a little longer */ }
}

export function courseSeenAt(code: string): string {
  return read()[norm(code)] || '';
}

// New notes: published in the past week (the API sends only those) and after
// the student last opened the course here.
export function hasNewNotes(code: string, newAt?: string | null): boolean {
  if (!newAt) return false;
  const seen = courseSeenAt(code);
  return !seen || newAt > seen;
}
