import { useEffect, useRef, useState } from 'react';
import { Share2 } from 'lucide-react';
import { api, type GameId } from '../lib/api';

// End of a course game: saves the run (best score kept, first finish earns
// XP) and lets the student share it (phone share sheet, or WhatsApp).
const NAME = { keywords: 'Keywords', crossword: 'Crossword', match: 'Match-up', truefalse: 'True or False', gapfill: 'Fill the gap' } as const;

export default function GameFinish({ game, course, week, score, terms, hints, seconds }: { game: GameId; course: string; week: number; score: number; terms: number; hints: number; seconds: number }) {
  const [result, setResult] = useState<{ best: number; newBest: boolean; xp: number } | null>(null);
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    api.gameScore({ game, course, week, score, terms, hints, seconds })
      .then((r) => setResult(r))
      .catch(() => setResult(null));
  }, [game, course, week, score, terms, hints, seconds]);

  const url = `${window.location.origin}/learn/${encodeURIComponent(course)}/week/${week}/${game}`;
  const text = `I scored ${score} on ${course} Week ${week} ${NAME[game]} on Unify Learn and got ${terms} key term${terms === 1 ? '' : 's'}. Can you beat me?`;
  const share = async () => {
    try {
      if (navigator.share) { await navigator.share({ title: `${NAME[game]} · ${course}`, text, url }); return; }
    } catch { return; /* closed the share sheet */ }
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, '_blank', 'noopener');
  };
  const mins = Math.floor(seconds / 60);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 18, textAlign: 'center' }}>
        <div><div style={{ fontFamily: 'var(--fd)', fontWeight: 900, fontSize: 28 }}>{score}</div><div className="t-13 muted">points</div></div>
        <div><div style={{ fontFamily: 'var(--fd)', fontWeight: 900, fontSize: 28 }}>{terms}</div><div className="t-13 muted">key terms</div></div>
        <div><div style={{ fontFamily: 'var(--fd)', fontWeight: 900, fontSize: 28 }}>{mins ? `${mins}m` : `${seconds}s`}</div><div className="t-13 muted">time</div></div>
      </div>
      {result && (
        <div className="t-13" style={{ textAlign: 'center', fontWeight: 700, color: 'var(--u-good)' }}>
          {result.xp ? `${result.xp > 0 ? '+' : ''}${result.xp} XP · ` : ''}{result.newBest ? 'Your best for this week' : `Your best is still ${result.best}`}
        </div>
      )}
      <button className="btn btn--white btn--block" onClick={() => void share()} style={{ display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center' }}>
        <Share2 size={15} /> Challenge your coursemates
      </button>
    </div>
  );
}
