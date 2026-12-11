import { TopicSlice } from '../../../components/TopicSlice';
import type { UnifyNote } from '../../../types/note';

// 5.1s student view: the exact reader rendering — what students will see.
export function ReviewStudentSection({ note, ti }: { note: UnifyNote; ti: number }) {
  const topic = note.topics[ti];
  if (!topic) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="t-13" style={{ fontWeight: 800, letterSpacing: 1, color: 'var(--text2)', marginTop: 8 }}>
        STUDENT VIEW · SECTION PREVIEW
      </div>
      <TopicSlice topic={topic} />
    </div>
  );
}
