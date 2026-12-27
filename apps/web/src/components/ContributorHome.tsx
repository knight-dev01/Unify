import { useEffect, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { api, type Profile } from '../lib/api';
import { ROUTES } from '../lib/routes';
import { resolvePicture } from '../lib/picture';
import { BoxBoy } from './redesign/brand';
import { getCurrentWeek } from './redesign/HomeHero';
import { courseTotalWeeks } from '../lib/courseWeeks';

// Handoff screen 1 · Home (contributor), Figma 1200:3576. Layout, words and
// sizes follow the design; colours and fonts are the app's own tokens
// (owner, 24 Dec 2026).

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

type Next = { next: number | null; material: boolean };
type Kit = { outlineWeeks: number | null; papers: number };

function initials(name: string): string {
  const parts = name.replace(/^(dr|prof|engr|mr|mrs|ms)\.?\s+/i, '').split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[parts.length - 1]?.[0] || '')).toUpperCase() || '?';
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning,' : h < 17 ? 'Good afternoon,' : 'Good evening,';
}

const card: CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 20 };
const pill: CSSProperties = { display: 'inline-flex', alignItems: 'center', borderRadius: 9999, fontSize: 12, lineHeight: '16px', fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0 };

/** Next week to write per course, and whether the lecturer shared material for it. */
function useNextWeeks(courses: string[]) {
  const [rows, setRows] = useState<Record<string, Next>>({});
  useEffect(() => {
    let gone = false;
    void Promise.all(
      courses.map(async (c) => {
        try {
          const [w, m] = await Promise.all([api.courseWeeks(c), api.materials(c).catch(() => ({ materials: [] as { week: number }[] }))]);
          const have = new Set(w.weeks.map((x) => x.week));
          const next = Array.from({ length: 30 }, (_, i) => i + 1).find((n) => !have.has(n)) ?? null;
          return [c, { next, material: next != null && m.materials.some((x) => x.week === next) }] as const;
        } catch {
          return [c, { next: 1, material: false }] as const;
        }
      })
    ).then((r) => { if (!gone) setRows(Object.fromEntries(r)); });
    return () => { gone = true; };
  }, [courses.join('|')]);
  return rows;
}

function useKits(courses: string[]) {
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
  return kits;
}

function Hero({ profile, firstName, courses, weeksLive }: { profile: Profile; firstName: string; courses: number; weeksLive: number }) {
  const total = profile.semester_weeks || 12;
  const week = getCurrentWeek(profile.semester_start, total);
  const level = (profile.level || '').trim().replace(/^(\d{3})\s*L(evel)?$/i, '$1 Level');
  const where = [level, profile.department].filter(Boolean).join(' · ');
  const chip: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 9999, background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.14)', fontSize: 12, lineHeight: '16px', whiteSpace: 'nowrap', flexShrink: 0 };
  return (
    <div className="african-dark" style={{ position: 'relative', overflow: 'hidden', background: 'var(--u-black)', border: '1px solid var(--border)', borderRadius: 24, padding: 20, display: 'flex', flexDirection: 'column', gap: 16, minHeight: 234 }}>
      {/* Box Boy in his ring, anchored bottom right (design: ring 152, figure 104x144). */}
      <div aria-hidden="true" style={{ position: 'absolute', right: -8, bottom: 0, width: 152, height: 144, pointerEvents: 'none' }}>
        <span style={{ position: 'absolute', left: 0, top: 16, width: 152, height: 152, borderRadius: '50%', border: '2px solid var(--u-green)', opacity: 0.25 }} />
        <span style={{ position: 'absolute', left: 20, top: 36, width: 8, height: 8, borderRadius: '50%', background: 'var(--u-green)' }} />
        <span style={{ position: 'absolute', right: 20, top: 36, width: 8, height: 8, borderRadius: '50%', background: 'var(--u-green)' }} />
        <BoxBoy pose="armsCrossed" width={104} calm style={{ position: 'absolute', left: 24, bottom: 0 }} />
      </div>
      {week > 0 && (
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8 }} aria-label={`Week ${week} of ${total}`}>
          <span style={{ fontSize: 12, lineHeight: '16px', fontWeight: 800, color: 'var(--u-on-dark)' }}>Week {week} of {total}</span>
          <span style={{ display: 'flex', gap: 4 }} aria-hidden="true">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} style={{ width: 8, height: 12, borderRadius: 4, background: i < week ? 'var(--u-green)' : 'var(--u-on-dark)', opacity: i < week ? 1 : 0.92 }} />
            ))}
          </span>
        </div>
      )}
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 236 }}>
        <div style={{ fontSize: 16, lineHeight: '24px', fontWeight: 600, color: 'var(--u-on-dark-2)' }}>{greeting()}</div>
        <div style={{ fontFamily: 'var(--fd)', fontSize: 32, lineHeight: '40px', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--u-on-dark)', overflowWrap: 'anywhere' }}>{firstName}</div>
        <div style={{ fontSize: 12, lineHeight: '16px', color: 'var(--u-on-dark-2)' }}>Course contributor</div>
      </div>
      {/* Bug handoff (26 Dec): level and department on one line, the two
          chips side by side 8 px apart (they may pass under the ring). */}
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 'calc(100% - 56px)' }}>
        {where && <div style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, color: 'var(--u-on-dark)', opacity: 0.85, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{where}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'nowrap' }}>
          <span style={{ ...chip, color: 'var(--u-on-dark)', fontWeight: 700 }}>
            <span aria-hidden="true" style={{ color: 'var(--u-amber)', fontWeight: 800 }}>▤</span> {courses} course{courses === 1 ? '' : 's'}
          </span>
          <span style={{ ...chip, color: 'var(--u-green)', fontWeight: 800 }}>
            <span aria-hidden="true">●</span> {weeksLive} week{weeksLive === 1 ? '' : 's'} live
          </span>
        </div>
      </div>
    </div>
  );
}

// Bug handoff (26 Dec): the whole card is one button into Studio, on this
// course and its next unwritten week. The full course code always shows (the
// badge gives way), "x/12 live" counts against the semester's weeks, and the
// rows line up across the two cards in a row (subgrid on the cards' grid).
function CourseCard({ c, meta, next, semesterWeeks }: { c: ContribCourse; meta?: CourseMeta; next?: Next; semesterWeeks: number }) {
  const live = c.weeksLive || 0;
  const total = courseTotalWeeks(semesterWeeks, live);
  // Past the last week (every week written) there is nothing to write: no "Write Week 13".
  const nextWeek = next?.next && next.next <= total ? next.next : 0;
  const lead = meta?.staff?.[0];
  const pic = lead ? resolvePicture({ avatar_url: lead.avatar, box_boy_persona: lead.persona }) : null;
  const to = c.assigned
    ? `/studio?course=${encodeURIComponent(c.course)}${nextWeek ? `&week=${nextWeek}` : ''}`
    : `/courses/${encodeURIComponent(c.course)}?preview=1`;
  return (
    <Link
      to={to}
      aria-label={c.assigned && nextWeek ? `${c.course}: write week ${nextWeek} in Studio` : c.assigned ? `${c.course}: open in Studio` : c.course}
      style={{ ...card, minWidth: 0, padding: 12, display: 'grid', gridRow: 'span 5', gridTemplateRows: 'subgrid', rowGap: 12, alignContent: 'start', textDecoration: 'none', color: 'var(--text)' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0 }}>
        <span style={{ fontSize: 16, lineHeight: '24px', fontWeight: 800, color: 'var(--text)', whiteSpace: 'nowrap', flexShrink: 0 }}>
          {c.course}
        </span>
        <span style={{ ...pill, flexShrink: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', padding: '4px 8px', background: 'var(--u-good-tint)', color: 'var(--u-good-2)' }}>{live}/{total} live</span>
      </div>
      <div style={{ fontSize: 12, lineHeight: '16px', color: 'var(--text2)' }}>{meta?.title || [c.level, (c.semester || '').replace(' Semester', '')].filter(Boolean).join(' · ')}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        {lead && pic && pic.kind !== 'none' ? (
          <img src={pic.src} alt="" width={24} height={24} loading="lazy" style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
        ) : (
          <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--u-blue-tint)', color: 'var(--u-black)', fontSize: 10, lineHeight: '12px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {lead ? initials(lead.name) : '?'}
          </span>
        )}
        <span style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {lead ? lead.name : 'No lecturer yet'}
        </span>
      </div>
      <div role="progressbar" aria-label={`${live} of ${total} weeks live`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={live} style={{ alignSelf: 'center', height: 8, borderRadius: 4, background: 'var(--u-chip)', overflow: 'hidden' }}>
        <div style={{ height: 8, width: `${Math.max(live > 0 ? 9 : 0, Math.min(100, (live / total) * 100))}%`, borderRadius: 4, background: 'var(--u-green)' }} />
      </div>
      <div style={{ alignSelf: 'end', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 12, lineHeight: '16px' }}>
        {c.assigned && nextWeek ? (
          <span style={{ fontWeight: 800, color: 'var(--u-gold)' }}>
            Write Week {nextWeek}
          </span>
        ) : (
          <span style={{ fontWeight: 800, color: 'var(--u-good)' }}>{next && !nextWeek ? 'All weeks written' : ''}</span>
        )}
        {c.assigned && nextWeek > 0 && (
          <span style={{ fontWeight: 600, color: 'var(--text2)' }}>{next?.material ? 'Materials in' : 'Waiting'}</span>
        )}
      </div>
    </Link>
  );
}

export default function ContributorHome({
  profile,
  firstName,
  courses,
  catalog,
  unreadMsgs,
  openReports,
}: {
  profile: Profile;
  firstName: string;
  courses: ContribCourse[];
  catalog: Record<string, CourseMeta>;
  unreadMsgs: number;
  openReports: number;
}) {
  const navigate = useNavigate();
  const assigned = courses.filter((c) => c.assigned).map((c) => c.course);
  const next = useNextWeeks(assigned);
  const kits = useKits(assigned);
  const weeksLive = courses.reduce((n, c) => n + (c.weeksLive || 0), 0);
  const toAdd = kits ? assigned.reduce((n, c) => n + (kits[c]?.outlineWeeks == null ? 1 : 0) + (kits[c]?.papers ? 0 : 1), 0) : null;
  // Add goes through the Course kit (G1) so Back from G2/G6 lands there.
  const openKit = (c: string, to: string) => { navigate(ROUTES.kit(c)); navigate(to); };
  const steps = [
    'Copy the prompt in Studio.',
    'Take it, with photos of the notes, to your AI app.',
    'Paste what it gives you.',
    'Check the notes, equations and diagrams, then publish.',
  ];
  const kitRow = (key: string, label: string, done: string | null, onAdd: () => void, openTo: string) => (
    <div key={key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 12, borderRadius: 12, background: 'var(--u-card-2)' }}>
      <span style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, minWidth: 0 }}>{label}</span>
      {!kits ? (
        <span style={{ ...pill, padding: '4px 12px', color: 'var(--text2)' }}>…</span>
      ) : done ? (
        <Link to={openTo} style={{ ...pill, padding: '4px 12px', background: 'var(--u-good-tint)', color: 'var(--u-good)', textDecoration: 'none' }}>{done}</Link>
      ) : (
        <button type="button" className="hit44" onClick={onAdd} style={{ ...pill, padding: '4px 12px', border: 'none', background: 'var(--u-amber)', color: 'var(--u-black)', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Add</button>
      )}
    </div>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '8px 16px 24px' }}>
      <Hero profile={profile} firstName={firstName} courses={assigned.length} weeksLive={weeksLive} />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 8 }}>
        <h2 style={{ fontFamily: 'var(--fd)', fontSize: 24, lineHeight: '32px', fontWeight: 800, letterSpacing: '-0.01em', margin: 0 }}>My courses</h2>
        <a
          className="hit44"
          href="#how-studio-works"
          onClick={(e) => { e.preventDefault(); document.getElementById('how-studio-works')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
          style={{ fontSize: 12, lineHeight: '16px', fontWeight: 700, color: 'var(--u-good-2)', textDecoration: 'none' }}
        >
          How it works ›
        </a>
      </div>
      {courses.length === 0 ? (
        <div style={{ ...card, borderStyle: 'dashed', padding: 20, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>
          No courses assigned yet. An admin assigns your courses; they show here once they do.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, alignItems: 'stretch' }}>
          {courses.map((c) => (
            <CourseCard key={c.course} c={c} meta={catalog[c.course.toUpperCase().trim()]} next={next[c.course]} semesterWeeks={profile.semester_weeks || 12} />
          ))}
        </div>
      )}

      {assigned.length > 0 && (
        <div style={{ ...card, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 16, lineHeight: '24px', fontWeight: 800 }}>Course kit</span>
            {toAdd != null && (
              <span style={{ ...pill, padding: '4px 12px', background: toAdd ? 'var(--u-warn-tint)' : 'var(--u-good-tint)', color: toAdd ? 'var(--u-warn-ink)' : 'var(--u-good)' }}>
                {toAdd ? `${toAdd} to add` : 'All added'}
              </span>
            )}
          </div>
          <div style={{ fontSize: 12, lineHeight: '16px', color: 'var(--text2)' }}>Add the outline and past questions for each course.</div>
          {assigned.flatMap((c) => {
            const k = kits?.[c];
            return [
              kitRow(`${c}-o`, `${c} · Course outline`, k && k.outlineWeeks != null ? `${k.outlineWeeks} week${k.outlineWeeks === 1 ? '' : 's'}` : null, () => openKit(c, ROUTES.kitOutline(c)), ROUTES.kit(c)),
              kitRow(`${c}-p`, `${c} · Past questions`, k && k.papers ? `${k.papers} paper${k.papers === 1 ? '' : 's'}` : null, () => openKit(c, ROUTES.kitPaper(c)), ROUTES.kit(c)),
            ];
          })}
        </div>
      )}

      <div id="how-studio-works" style={{ ...card, padding: 16, display: 'flex', flexDirection: 'column', gap: 12, scrollMarginTop: 72 }}>
        <div style={{ fontSize: 16, lineHeight: '24px', fontWeight: 800 }}>How Studio works</div>
        {steps.map((s, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--u-black)', color: 'var(--u-on-dark)', fontSize: 12, lineHeight: '16px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
            <span style={{ fontSize: 12, lineHeight: '16px' }}>{s}</span>
          </div>
        ))}
      </div>

      {/* Not in the design, kept so nothing a contributor relied on disappears:
          shown only when there is something waiting. */}
      {(openReports > 0 || unreadMsgs > 0) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {openReports > 0 && (
            <Link to="/content-reports" style={{ ...card, padding: 12, display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none', color: 'var(--text)', fontSize: 13, fontWeight: 700 }}>
              <span style={{ flex: 1 }}>Student reports · {openReports} to look at</span><ChevronRight size={16} color="var(--u-good)" />
            </Link>
          )}
          {unreadMsgs > 0 && (
            <Link to="/messages" style={{ ...card, padding: 12, display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none', color: 'var(--text)', fontSize: 13, fontWeight: 700 }}>
              <span style={{ flex: 1 }}>Messages · {unreadMsgs} unread</span><ChevronRight size={16} color="var(--u-good)" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
