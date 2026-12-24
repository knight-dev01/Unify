import type { CSSProperties } from 'react'
import Typewriter from '../Typewriter'
import { useSchool } from '../../lib/school'
import { Link } from 'react-router-dom'
import { Flame, Star } from 'lucide-react'
import { SemesterWeek, BoxBoy } from './brand'
import type { Profile } from '../../lib/api'
import { localGreeting, dailyProverb } from '../../lib/naija'

interface HomeHeroProps {
  profile: Profile
  firstName: string
  /** CGPA target + planner link: students only. */
  showCgpa?: boolean
  /** Review 4: XP and streak ride in the header instead of their own card. */
  stats?: { xp: number; streak: number }
}

/**
 * S14: Home hero with semester week tracker + CGPA target
 * Replaces generic greeting card
 */
export function HomeHero({ profile, firstName, showCgpa = false, stats }: HomeHeroProps) {
  // Calculate current week (1-12)
  const currentWeek = getCurrentWeek(profile.semester_start, profile.semester_weeks || 12)
  
  // Today's greeting in a rotating Nigerian language, English alongside.
  const greet = localGreeting()

  // Department code for the level line (falls back to the full name).
  const { departments } = useSchool()
  const deptCode = departments.find((d) => d.name === profile.department)?.code || ''

  // CGPA target set?
  const hasTarget = showCgpa && profile.cgpa_target != null
  
  // Figma S14 layout in the app's own look: week tracker, the greeting as a
  // quiet line over the name, the daily line, level · department · faculty,
  // streak and XP chips, and Box Boy in a ring at the bottom right.
  const where = whereLine(profile, currentWeek, deptCode)
  const chip: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 32, padding: '0 12px', borderRadius: 9999, background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.14)', color: 'var(--u-on-dark)', fontSize: 12, fontWeight: 800, textDecoration: 'none' }
  return (
    <div
      className="card card--dark african-dark soft-in"
      style={{
        margin: '8px 16px 0',
        padding: 20,
        borderRadius: 24,
        position: 'relative',
        overflow: 'hidden'
      }}
    >
      <div className="kente-edge" aria-hidden="true" />
      {/* Semester week tracker */}
      {profile.semester_start && currentWeek > 0 && (
        <div style={{ marginBottom: 16 }}>
          <SemesterWeek week={currentWeek} total={profile.semester_weeks || 12} />
        </div>
      )}

      {/* Box Boy in his ring, anchored bottom right (behind the text column). */}
      <div aria-hidden="true" style={{ position: 'absolute', right: 8, bottom: 0, width: 140, height: 150, pointerEvents: 'none' }}>
        <span style={{ position: 'absolute', left: 0, top: 24, width: 140, height: 140, borderRadius: '50%', border: '1.5px solid var(--u-green)', opacity: 0.4 }} />
        <span style={{ position: 'absolute', left: 14, top: 44, width: 8, height: 8, borderRadius: '50%', background: 'var(--u-green)' }} />
        <span style={{ position: 'absolute', right: 14, top: 44, width: 8, height: 8, borderRadius: '50%', background: 'var(--u-green)' }} />
        <BoxBoy pose={hasTarget ? "targetSign" : "readingStanding"} width={100} calm style={{ position: 'absolute', left: 20, bottom: 0 }} />
      </div>

      <div style={{ position: 'relative', maxWidth: 'calc(100% - 120px)' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--u-on-dark-2)', lineHeight: 1.5 }}>
          <Typewriter text={`${greet.text} · ${greet.english},`} speed={32} />
        </div>
        <h1 className="display" style={{ fontSize: 32, lineHeight: 1.2, color: 'var(--u-on-dark)', marginTop: 2, overflowWrap: 'anywhere' }}>
          {firstName || 'Welcome'}
        </h1>
        <div className="t-12" style={{ marginTop: 4, color: 'var(--u-on-dark-2)', lineHeight: 1.4 }}>{dailyProverb()}</div>
      </div>
      <div style={{ position: 'relative', marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 'calc(100% - 120px)' }}>
        {/* Who and where they are: 400 Level · ECE · Engineering (the week is on the tracker) */}
        {where && (
          <div className="t-12 w-6" style={{ color: 'var(--u-on-dark)', opacity: 0.85, lineHeight: 1.4 }}>{where}</div>
        )}
        {stats && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link to="/streak" aria-label={`Streak: ${stats.streak} days. Open your streak`} style={chip}>
              <Flame size={15} color="var(--u-amber)" fill="var(--u-amber)" /> {stats.streak} {stats.streak === 1 ? 'day' : 'days'}
            </Link>
            <span style={{ ...chip, color: 'var(--u-green)' }}>
              <Star size={15} color="var(--u-green)" fill="var(--u-green)" /> {stats.xp.toLocaleString()} XP
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

// Under the greeting: just level, department and faculty
// ("400 Level · Electrical & Computer Engineering · Faculty of Engineering").
// The week lives once, on the semester tracker above.
function whereLine(profile: Profile, _week: number, deptCode: string): string {
  const level = (profile.level || '').trim().replace(/^(\d{3})\s*L(evel)?$/i, '$1 Level');
  // Figma S14: "400 Level · ECE · Engineering" (department code, faculty without "Faculty of").
  const faculty = (profile.faculty || '').replace(/^Faculty of\s+/i, '');
  return [level, deptCode || profile.department, faculty].filter(Boolean).join(' · ');
}

/**
 * Calculate current week in semester
 * Returns 0 if semester hasn't started or is over
 */
export function getCurrentWeek(semesterStart: string | null | undefined, totalWeeks: number): number {
  if (!semesterStart) return 0
  
  const start = new Date(semesterStart)
  const now = new Date()
  const diffMs = now.getTime() - start.getTime()
  const diffWeeks = Math.floor(diffMs / (7 * 24 * 60 * 60 * 1000))
  
  // Week 1-based (not 0-based)
  const week = diffWeeks + 1
  
  if (week < 1) return 0 // Hasn't started
  if (week > totalWeeks) return 0 // Semester over
  
  return week
}

/**
 * Time-based greeting
 */

