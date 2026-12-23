import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChevronRight, MessageCircle, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { ROUTES } from '../lib/routes';
import { resolvePicture } from '../lib/picture';
import { ProgressBar } from './redesign/ui';

// Contributor Home (Figma "1 · Home (contributor) — v3 (two-column courses)"),
// on the app's own look (owner, 16 Dec 2026): courses in two columns, the
// Course kit for each course, and a short "How Studio works" guide.

export type ContribCourse = {
  course: string;
  level: string;
  semester: string;
  assigned: boolean;
  topics: number;
  versions: number;
  totalTopics: number;
  weeksLive?: number;
  weeksChecked?: number;
};

export type CourseMeta = { title: string; weeks: number; staff: { name: string; avatar: string; persona?: string }[] };

type Next = { next: number | null; material: string };
type Kit = { outlineWeeks: number | null; papers: number };

function initials(name: string): string {
  const parts = name.replace(/^(dr|prof|engr|mr|mrs|ms)\.?\s+/i, '').split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || '?';
}

const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 20 } as const;
const tagStyle = { padding: '2px 8px', borderRadius: 9999, fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap' as const, flexShrink: 0 };

/** Next week to write per course, with the lecturer's material for it when shared. */
function useNextWeeks(courses: string[]) {
  const [rows, setRows] = useState<Record<string, Next>>({});
  useEffect(() => {
    let gone = false;
    void Promise.all(
      courses.map(async (c) => {
        try {
          const [w, m] = await Promise.all([api.courseWeeks(c), api.materials(c).catch(() => ({ materials: [] as { week: number; title: string }[] }))]);
          const have = new Set(w.weeks.map((x) => x.week));
          const next = Array.from({ length: 15 }, (_, i) => i + 1).find((n) => !have.has(n)) ?? null;
          return [c, { next, material: next ? m.materials.find((x) => x.week === next)?.title || '' : '' }] as const;
        } catch {
          return [c, { next: 1, material: '' }] as const;
        }
      })
    ).then((r) => { if (!gone) setRows(Object.fromEntries(r)); });
    return () => { gone = true; };
  }, [courses.join('|')]);
  return rows;
}

function CourseTile({ c, meta, next, index }: { c: ContribCourse; meta?: CourseMeta; next?: Next; index: number }) {
  const live = c.weeksLive || 0;
  const checked = c.weeksChecked || 0;
  const waiting = Math.max(0, live - checked);
  const total = meta?.weeks || 0;
  const lead = meta?.staff?.[0];
  const pic = lead ? resolvePicture({ avatar_url: lead.avatar, box_boy_persona: lead.persona }) : null;
  const title = meta?.title || [c.level, (c.semester || '').replace(' Semester', '')].filter(Boolean).join(' · ');
  return (
    <div className="rise" style={{ ...card, animationDelay: `${Math.min(index, 6) * 40}ms`, minWidth: 0, padding: '16px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, minHeight: 24 }}>
        <Link to={`/courses/${encodeURIComponent(c.course)}?preview=1`} style={{ fontFamily: 'var(--fd)', fontWeight: 900, fontSize: 17, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text)', textDecoration: 'none' }}>
          {c.course}
        </Link>
        {c.assigned && next?.material ? (
          <span style={{ ...tagStyle, background: 'var(--u-good-tint)', color: 'var(--u-good)' }}>Materials in</span>
        ) : waiting > 0 ? (
          <span style={{ ...tagStyle, background: 'var(--u-warn-tint)', color: 'var(--u-warn-ink)' }}>{waiting} waiting</span>
        ) : null}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: '16px', height: 32, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{title}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 24, minWidth: 0 }}>
        {lead && pic && pic.kind !== 'none' ? (
          <img src={pic.src} alt="" width={24} height={24} loading="lazy" style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover', flexShrink: 0, background: 'var(--u-good-tint)' }} />
        ) : (
          <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--u-good-tint)', color: lead ? 'var(--text)' : 'var(--u-good)', fontSize: 9, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {lead ? initials(lead.name) : <BookOpen size={13} />}
          </span>
        )}
        <span style={{ fontSize: 12, fontWeight: 700, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {lead ? `${lead.name}${(meta?.staff.length || 0) > 1 ? ` +${(meta?.staff.length || 0) - 1}` : ''}` : 'Lecturer not added yet'}
        </span>
      </div>
      {total > 0 && <ProgressBar value={live / total} label={`${live} of ${total} weeks live`} />}
      <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.4 }}>
        {live === 0 ? 'No weeks live yet' : total > 0 ? `${live} of ${total} weeks live` : `${live} week${live === 1 ? '' : 's'} live`}
        {live > 0 && <> · <span style={{ color: 'var(--u-good)', fontWeight: 700 }}>{checked} checked</span></>}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text2)' }}>
        {c.totalTopics} note{c.totalTopics === 1 ? '' : 's'} live · {c.topics} by you
      </div>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 'auto' }}>
        {c.assigned && next?.next ? (
          <Link to={`/studio?course=${encodeURIComponent(c.course)}&week=${next.next}`} className="btn btn--amber btn--sm" style={{ flex: 1, minWidth: 0, padding: '0 10px', textDecoration: 'none', justifyContent: 'center', whiteSpace: 'nowrap' }}>
            Write Week {next.next}
          </Link>
        ) : c.assigned && next && !next.next ? (
          <span style={{ flex: 1, fontSize: 12, fontWeight: 800, color: 'var(--u-good)' }}>Every week written</span>
        ) : (
          <span style={{ flex: 1 }} />
        )}
        {c.assigned && (
          <Link to={`/messages/${encodeURIComponent(c.course)}`} aria-label={`Messages for ${c.course}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 36, height: 36, borderRadius: 18, background: 'var(--u-good-tint)', color: 'var(--u-good)', flexShrink: 0 }}>
            <MessageCircle size={16} />
          </Link>
        )}
      </div>
    </div>
  );
}

/** My courses, two columns. */
export function ContributorCourses({ courses, catalog, unreadMsgs, showGuideLink }: { courses: ContribCourse[]; catalog: Record<string, CourseMeta>; unreadMsgs: number; showGuideLink: boolean }) {
  const next = useNextWeeks(courses.filter((c) => c.assigned).map((c) => c.course));
  return (
    <div style={{ margin: '24px 16px 0' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
        <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 24, flex: 1, margin: 0 }}>My courses</h2>
        <Link to="/messages" style={{ fontSize: 13, fontWeight: 700, color: 'var(--u-good)', textDecoration: 'none' }}>Messages{unreadMsgs ? ` · ${unreadMsgs}` : ''}</Link>
        {showGuideLink && <Link to={ROUTES.contributorWelcome} style={{ fontSize: 13, fontWeight: 700, color: 'var(--u-good)', textDecoration: 'none' }}>How it works ›</Link>}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4, lineHeight: 1.5 }}>The courses an admin assigned you to write notes for.</div>
      {courses.length === 0 ? (
        <div style={{ marginTop: 12, padding: 20, textAlign: 'center', color: 'var(--text2)', background: 'var(--surface)', border: '1px dashed var(--border)', borderRadius: 20, fontSize: 13 }}>
          No courses assigned yet. An admin assigns your courses; they show here once they do.
        </div>
      ) : (
        <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 8 }}>
          {courses.map((c, i) => (
            <CourseTile key={c.course} c={c} meta={catalog[c.course.toUpperCase().trim()]} next={next[c.course]} index={i} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Course kit: the outline and past questions for each assigned course. */
export function CourseKitCard({ courses }: { courses: string[] }) {
  const [kits, setKits] = useState<Record<string, Kit> | null>(null);
  useEffect(() => {
    let gone = false;
    void Promise.all(
      courses.map(async (c) => {
        try {
          const s = await api.kitGet(c);
          return [c, { outlineWeeks: s.outline ? s.outline.weeks.filter((w) => !w.comingSoon).length : null, papers: s.papers.length }] as const;
        } catch {
          return [c, { outlineWeeks: null, papers: 0 }] as const;
        }
      })
    ).then((r) => { if (!gone) setKits(Object.fromEntries(r)); });
    return () => { gone = true; };
  }, [courses.join('|')]);
  if (!courses.length) return null;
  const toAdd = kits ? courses.reduce((n, c) => n + (kits[c]?.outlineWeeks == null ? 1 : 0) + (kits[c]?.papers ? 0 : 1), 0) : null;
  const row = (key: string, label: string, done: string | null, addTo: string, openTo: string) => (
    <div key={key} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--border)', fontSize: 13 }}>
      <span style={{ flex: 1, minWidth: 0, fontWeight: 700 }}>{label}</span>
      {!kits ? (
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>…</span>
      ) : done ? (
        <Link to={openTo} style={{ ...tagStyle, background: 'var(--u-good-tint)', color: 'var(--u-good)', textDecoration: 'none' }}>{done} ›</Link>
      ) : (
        <Link to={addTo} className="btn btn--amber btn--sm" style={{ textDecoration: 'none', gap: 4 }}>
          <Plus size={13} aria-hidden="true" /> Add
        </Link>
      )}
    </div>
  );
  return (
    <div style={{ ...card, margin: '16px 16px 0', padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ flex: 1, fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 17 }}>Course kit</span>
        {toAdd != null && (
          <span style={{ ...tagStyle, background: toAdd ? 'var(--u-warn-tint)' : 'var(--u-good-tint)', color: toAdd ? 'var(--u-warn-ink)' : 'var(--u-good)' }}>
            {toAdd ? `${toAdd} to add` : 'All added'}
          </span>
        )}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text2)', margin: '4px 0 8px', lineHeight: 1.5 }}>
        Add the outline and practice questions for each course. Students see them on the course page.
      </div>
      {courses.flatMap((c) => {
        const k = kits?.[c];
        return [
          row(`${c}-o`, `${c} · Course outline`, k && k.outlineWeeks != null ? `${k.outlineWeeks} week${k.outlineWeeks === 1 ? '' : 's'}` : null, ROUTES.kitOutline(c), ROUTES.kit(c)),
          row(`${c}-p`, `${c} · Practice questions`, k && k.papers ? `${k.papers} paper${k.papers === 1 ? '' : 's'}` : null, ROUTES.kitPaper(c), ROUTES.kit(c)),
        ];
      })}
    </div>
  );
}

/** Short guide to the Studio flow as it is built today. */
export function HowStudioWorks() {
  const steps = [
    'Open Studio, pick the course and week, and copy the prompt.',
    'Take the prompt, with photos of the lecturer’s notes, to your AI app.',
    'Paste what it gives you. Studio finds the headings, equations and diagrams.',
    'Check the week, add any diagrams, then publish. A lecturer checks it after.',
  ];
  return (
    <div style={{ ...card, margin: '16px 16px 0', padding: 16 }}>
      <div style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 17 }}>How Studio works</div>
      <ol style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {steps.map((s, i) => (
          <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13, lineHeight: 1.5 }}>
            <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 11, background: 'var(--u-good-tint)', color: 'var(--u-good)', fontSize: 11, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
      <Link to="/studio" style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginTop: 12, fontSize: 13, fontWeight: 800, color: 'var(--u-good)', textDecoration: 'none' }}>
        Open Studio <ChevronRight size={14} aria-hidden="true" />
      </Link>
    </div>
  );
}
