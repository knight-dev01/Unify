import { TopicSlice } from '../../../components/TopicSlice';
import type { UnifyNote } from '../../../types/note';

// 5.1s student view: the exact reader rendering — what students will see.
export function ReviewStudentSection({ note, ti }: { note: UnifyNote; ti: number }) {
  const topic = note.topics[ti];
  if (!topic) return null;
  return <TopicSlice topic={topic} />;
}
