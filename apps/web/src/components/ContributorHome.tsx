import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Plus } from 'lucide-react';
import { api, type Material, type Profile } from '../lib/api';
import { ROUTES } from '../lib/routes';
import { localGreeting } from '../lib/naija';

type Contrib = { course: string; assigned: boolean };
type CourseMeta = { title: string; staff: { name: string; avatar: string }[] };

type Info = {
  course: string;
  liveWeeks: number[];
  total: number;
  next: number;
  matsIn: boolean;
  kitAdded: Set<string>;
};

const KIT: { label: string; type: Material['type'] }[] = [
  { label: 'Course outline', type: 'notes' },
  { label: 'Practice questions', type: 'past-paper' },
];

function weekDots(current: number, total = 12) {
  return (
    <span style={{ display: 'flex', gap: 4 }} aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          style={{
            width: 10,
            height: 6,
            borderRadius: 9999,
            background: i < current ? '#1c1913' : '#e4dcc3',
          }}
        />
      ))}
    </span>
  );
}

export default function ContributorHome({
  profile,
  contribs,
  catalog,
  avatarUrl,
}: {
  profile: Profile;
  contribs: Contrib[];
  catalog: Record<string, CourseMeta>;
  avatarUrl: string;
}) {
  const [infos, setInfos] = useState<Info[] | null>(null);
  const navigate = useNavigate();
  const first = (profile.first_name || '').trim() || 'there';
  const courses = contribs.map((c) => c.course);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const rows: Info[] = await Promise.all(
        courses.map(async (course) => {
          const [w, m] = await Promise.allSettled([api.courseWeeks(course), api.materials(course)]);
          const liveWeeks = w.status === 'fulfilled' ? w.value.weeks.map((x) => x.week).sort((a, b) => a - b) : [];
          const mats: Material[] = m.status === 'fulfilled' ? m.value.materials || [] : [];
          const matWeeks = new Set(mats.map((x) => x.week));
          const total = Math.max(liveWeeks.length + [...matWeeks].filter((x) => !liveWeeks.includes(x)).length, liveWeeks.length, 1);
          const maxKnown = Math.max(0, ...liveWeeks, ...[...matWeeks]);
          return {
            course,
            liveWeeks,
            total,
            next: maxKnown + 1,
            matsIn: mats.length > 0,
            kitAdded: new Set(mats.map((x) => `${x.title}`.toLowerCase())),
          };
        })
      );
      if (!cancelled) setInfos(rows);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const weeksLive = (infos || []).reduce((n, r) => n + r.liveWeeks.length, 0);
  const currentWeek = Math.min(12, Math.max(1, ...[0, ...((infos || []).flatMap((r) => r.liveWeeks))]));

  const addKit = async (course: string, label: string) => {
    // Course kit now runs through the wizard (outline / past papers),
    // not the old add-a-link dialog.
    navigate(label === 'Course outline' ? ROUTES.kitOutline(course) : ROUTES.kitPaper(course));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, margin: '16px 16px 0' }}>
      {/* greeting card */}
      <div className="stmin-card" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="stmin-muted">Week {currentWeek} of 12 {weekDots(currentWeek)}</div>
          <div className="stmin-muted" style={{ marginTop: 6 }}>{localGreeting().text},</div>
          <div style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 24 }}>{first}</div>
          <div className="stmin-muted" style={{ marginTop: 4 }}>
            {[profile.level, profile.department].filter(Boolean).join(' · ') || 'Contributor'}
          </div>
          <div style={{ fontSize: 12, fontWeight: 700, marginTop: 6 }}>
            {courses.length} course{courses.length === 1 ? '' : 's'} · {weeksLive} week{weeksLive === 1 ? '' : 's'} live
          </div>
        </div>
        <span className="stmin-av" style={{ width: 64, height: 64, fontSize: 22 }} aria-hidden="true">
          {avatarUrl ? <img src={avatarUrl} alt="" /> : first.slice(0, 1).toUpperCase()}
        </span>
      </div>

      {/* My courses */}
      <div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800, flex: 1, fontSize: 17 }}>My courses</h2>
          <span className="stmin-muted">How it works ›</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
          {(infos || courses.map((course) => ({ course, liveWeeks: [], total: 1, next: 1, matsIn: false, kitAdded: new Set<string>() }))).map((r) => {
            const meta = catalog[r.course];
            const staff = meta?.staff?.[0];
            return (
              <div key={r.course} className="stmin-card">
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <span className="stmin-av" aria-hidden="true">{r.course.slice(0, 1)}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Link to={`/courses/${encodeURIComponent(r.course)}?preview=1`} style={{ fontWeight: 800, fontSize: 14, color: 'var(--text)', textDecoration: 'none' }}>
                      {r.course}
                    </Link>
                    <div className="stmin-muted">{meta?.title || 'Course'} · {r.liveWeeks.length}/{r.total} live</div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>
                      <span className="stmin-av" style={{ width: 20, height: 20, fontSize: 10 }} aria-hidden="true">
                        {staff?.avatar ? <img src={staff.avatar} alt="" /> : (staff?.name || '?').slice(0, 1)}
                      </span>
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{staff?.name || 'Lecturer'}</span>
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <Link
                    to={`/studio?course=${encodeURIComponent(r.course)}&week=${r.next}`}
                    style={{ flex: 1, textAlign: 'center', padding: 10, background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, fontWeight: 800, fontSize: 12, color: 'var(--text)', textDecoration: 'none' }}
                  >
                    Write Week {r.next}
                  </Link>
                  <span style={{ flex: 1, textAlign: 'center', padding: 10, background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, fontWeight: 700, fontSize: 12, color: 'var(--text2)' }}>
                    {r.matsIn ? 'Materials in' : 'Waiting For'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Course kit */}
      <div className="stmin-card">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span className="stmin-rowtitle" style={{ flex: 1 }}>Course kit</span>
          <span className="stmin-countpill">{courses.length * KIT.length} to add</span>
        </div>
        <div className="stmin-muted" style={{ marginTop: 2 }}>Add the outline and practice questions for each course.</div>
        <div style={{ marginTop: 8 }}>
          {(infos || courses.map((course) => ({ course, liveWeeks: [], total: 1, next: 1, matsIn: false, kitAdded: new Set<string>() }))).flatMap((r) =>
            KIT.map((k) => {
              const label = `${r.course} - ${k.label}`;
              const done = r.kitAdded.has(label.toLowerCase()) || r.kitAdded.has(k.label.toLowerCase());
              const key = `${r.course}::${k.label}`;
              return (
                <div key={key} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '9px 0', borderTop: '1px solid #f0e8d2', fontSize: 13 }}>
                  <span style={{ flex: 1, fontWeight: 600 }}>{label}</span>
                  {done ? (
                    <span className="stmin-added">Added</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void addKit(r.course, k.label)}
                      style={{ display: 'inline-flex', gap: 4, alignItems: 'center', minHeight: 44, padding: '6px 14px', borderRadius: 10, background: '#f5b301', border: 'none', fontWeight: 800, fontSize: 12, color: '#1c1913' }}
                    >
                      <Plus size={13} /> Add
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* How Studio works */}
      <div className="stmin-card">
        <div className="stmin-rowtitle">How Studio works</div>
        <ol style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: 13, lineHeight: 1.9 }}>
          <li>Copy the prompt in Studio.</li>
          <li>Take it, with photos of the notes, to your AI app.</li>
          <li>Paste what you get.</li>
          <li>Check the notes, equations and diagrams, then publish. <ChevronRight size={12} style={{ verticalAlign: -1 }} aria-hidden="true" /></li>
        </ol>
      </div>
    </div>
  );
}
