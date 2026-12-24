import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '../../lib/routes';
import { api, type KitPack, type KitState } from '../../lib/api';
import { KitHead, PackCard } from './kitParts';

// G1 · Course kit: the outline and past questions for one course, next to the
// notes. Reads fall back to empty when the API predates the course-kit endpoints.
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

  const outline = state?.outline || null;
  const papers = state?.papers || [];
  const outlineWeeks = outline?.weeks.filter((w) => !w.comingSoon).length || 0;

  return (
    <div className="kit">
      <KitHead to={ROUTES.home} eyebrow={course} title="Course kit" />
      <p className="kit-small">Students see the outline and past questions on the course page, next to your notes.</p>

      {!loaded && <p className="kit-small">Loading…</p>}

      {loaded && (
        <>
          <section className="kit-card">
            <div className="kit-card-head">
              <b>Course outline</b>
              <span className={`kit-pill${outline ? ' good' : ''}`}>
                {outline ? `${outlineWeeks} week${outlineWeeks === 1 ? '' : 's'}${outline.status === 'live' ? ' · live' : ''}` : 'Not added'}
              </span>
            </div>
            <p className="kit-small">Week-by-week topics from the lecturer. Your notes follow it.</p>
            <Link to={ROUTES.kitOutline(course)} className="kit-btn">{outline ? 'Review outline' : 'Add outline'}</Link>
          </section>

          <section className="kit-card">
            <div className="kit-card-head">
              <b>Past questions</b>
              <span className={`kit-pill${papers.length ? ' good' : ''}`}>{papers.length} paper{papers.length === 1 ? '' : 's'}</span>
            </div>
            <p className="kit-small">Old exam and test papers. They become practice packs.</p>
            {papers.length > 0 && (
              <div className="kit-list">
                {papers.map((p) => (
                  <div key={p.id}>
                    <span>{p.session} · {p.kind}</span>
                    <span className={p.status === 'live' ? 'ok' : 'soon'}>{p.questionCount} question{p.questionCount === 1 ? '' : 's'}{p.status === 'live' ? '' : ' · draft'}</span>
                  </div>
                ))}
              </div>
            )}
            <Link to={ROUTES.kitPaper(course)} className="kit-btn kit-btn--white">Add a paper</Link>
          </section>

          {packs.map((p) => (
            <PackCard key={p.id} pack={p} hrefFor={(qi) => ROUTES.kitPack(course, p.id, qi)} />
          ))}

          <div className="kit-tip">
            Add the outline first. Week titles from it fill in your Write screen, and past questions get tagged to the right week.
          </div>
        </>
      )}
    </div>
  );
}
