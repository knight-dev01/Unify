import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '../../lib/routes';
import { api, type KitPack, type KitState } from '../../lib/api';
import BackButton from '../../components/BackButton';

// Course kit (G2): outline + past papers for one course, next to the notes.
// Reads degrade to empty when the API predates the course-kit endpoints.
export default function KitRoute() {
  const { courseCode } = useParams();
  // React Router already URL-decodes params — never decode again here
  // (a stray % once crashed a course screen).
  const course = (courseCode || '').trim();
  const [state, setState] = useState<KitState | null>(null);
  const [packs, setPacks] = useState<KitPack[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await api.kitGet(course);
        if (!cancelled) setState(s);
      } catch {
        if (!cancelled) setState({ outline: null, papers: [] });
      } finally {
        if (!cancelled) setLoaded(true);
      }
      try {
        const r = await api.kitPacks(course);
        if (!cancelled) setPacks(r.packs || []);
      } catch {
        // Packs list is a nicety; the paper flow works without it.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [course]);

  const shell = { maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '20px 16px 96px' } as const;
  const outline = state?.outline || null;
  const papers = state?.papers || [];
  const outlineWeeks = outline?.weeks.filter((w) => !w.comingSoon).length || 0;

  return (
    <div style={shell}>
      <BackButton to={ROUTES.home} />
      <div className="t-13 muted" style={{ marginTop: 12 }}>{course}</div>
      <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 24, margin: '2px 0 0' }}>Course kit</h1>
      <p style={{ fontSize: 13, color: 'var(--text2)', margin: '8px 0 0', lineHeight: 1.5 }}>
        Students use the outline and past questions on the course page, next to your notes.
      </p>

      {!loaded && <p className="t-13 muted" style={{ marginTop: 16 }}>Loading…</p>}

      {loaded && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 16 }}>
          <section style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 16 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <b style={{ flex: 1, fontSize: 15 }}>Course outline</b>
              <span style={{ fontSize: 11, fontWeight: 800, padding: '4px 10px', borderRadius: 9999, background: outline ? 'var(--u-green)' : 'var(--surface2)', color: outline ? '#0a0a0a' : 'var(--text2)' }}>
                {outline ? `${outlineWeeks} weeks` : 'Not added'}
              </span>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text2)', margin: '8px 0 12px', lineHeight: 1.5 }}>
              Week-by-week topics from the lecturer. Your notes follow it.
            </p>
            <Link to={ROUTES.kitOutline(course)} className="btn btn--amber btn--block" style={{ textDecoration: 'none', textAlign: 'center' }}>
              {outline ? 'Review outline' : 'Add outline'}
            </Link>
          </section>

          <section style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 16 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <b style={{ flex: 1, fontSize: 15 }}>Past questions</b>
              <span style={{ fontSize: 11, fontWeight: 800, padding: '4px 10px', borderRadius: 9999, background: papers.length ? 'var(--u-green)' : 'var(--surface2)', color: papers.length ? '#0a0a0a' : 'var(--text2)' }}>
                {papers.length ? `${papers.length} paper${papers.length === 1 ? '' : 's'}` : '0 papers'}
              </span>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text2)', margin: '8px 0 12px', lineHeight: 1.5 }}>
              Old exam and test papers. They become practice packs.
            </p>
            {papers.map((p) => (
              <div key={p.id} style={{ fontSize: 13, padding: '8px 0', borderTop: '1px solid var(--border)', display: 'flex', gap: 8 }}>
                <span style={{ flex: 1, fontWeight: 700 }}>{p.session} · {p.kind}</span>
                <span style={{ color: 'var(--text2)' }}>{p.questionCount} questions</span>
              </div>
            ))}
            <Link to={ROUTES.kitPaper(course)} className="btn btn--amber btn--block" style={{ textDecoration: 'none', textAlign: 'center', marginTop: papers.length ? 12 : 0 }}>
              Add a paper
            </Link>
          </section>

          {packs.length > 0 && (
            <section style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 16 }}>
              <b style={{ fontSize: 15 }}>Practice packs</b>
              <p style={{ fontSize: 13, color: 'var(--text2)', margin: '8px 0 0', lineHeight: 1.5 }}>
                Check every step before a pack goes live.
              </p>
              {packs.map((p) => {
                const done = p.questions.filter((q) => q.state === 'checked').length;
                return (
                  <Link key={p.id} to={ROUTES.kitPack(course, p.id)} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--border)', textDecoration: 'none', color: 'var(--text)', fontSize: 13 }}>
                    <span style={{ flex: 1, fontWeight: 700 }}>{p.title || `${p.session} ${p.kind}`}</span>
                    <span style={{ fontSize: 11, fontWeight: 800, padding: '4px 10px', borderRadius: 9999, background: p.status === 'live' ? 'var(--u-green)' : 'var(--surface2)', color: p.status === 'live' ? '#0a0a0a' : 'var(--text2)' }}>
                      {p.status === 'live' ? 'Live' : `${done}/${p.questions.length} checked`}
                    </span>
                  </Link>
                );
              })}
            </section>
          )}

          <p style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.6, margin: 0 }}>
            Add the outline first. Week titles from it fill in your Write screen, and past questions get tagged to the right week.
          </p>
        </div>
      )}
    </div>
  );
}
