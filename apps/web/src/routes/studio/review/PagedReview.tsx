import { ReviewShell } from './ReviewShell';
import { ReviewOverview } from './Overview';
import { ReviewSection } from './SectionPage';
import { ReviewStudentSection } from './StudentSection';
import { ReviewAssessment } from './Assessment';
import { deriveReviewSections, isAssessmentReady, isSectionReady } from './model';
import type { UnifyNote } from '../../../types/note';

export type ReviewPage = 'overview' | number | 'assessment';

// The paged review (design 5): overview → per-section pages (edit or
// student view) → week assessment. Edit jumps leave for the full editor
// (design 6) and return here.
export function PagedReview({
  note,
  course,
  week,
  page,
  onPage,
  studentView,
  onStudentView,
  kept,
  onKeep,
  reviewedTopics,
  onMarkReviewed,
  onEditTopic,
  onOpenCheck,
  onEditEoq,
  onTapBlock,
  onAddBlock,
  onPublish,
  publishing,
}: {
  note: UnifyNote;
  course: string;
  week: number;
  page: ReviewPage;
  onPage: (p: ReviewPage) => void;
  studentView: boolean;
  onStudentView: (v: boolean) => void;
  kept: Record<string, boolean>;
  onKeep: (key: string) => void;
  reviewedTopics: number[];
  onMarkReviewed: (ti: number) => void;
  onEditTopic: () => void;
  onOpenCheck: (ti: number, si: number, qi: number) => void;
  onEditEoq: (qi: number) => void;
  onTapBlock: (ti: number, si: number, bi: number) => void;
  onAddBlock: (ti: number, si: number, index: number) => void;
  onPublish: () => void;
  publishing: boolean;
}) {
  const sections = deriveReviewSections(note);
  const ready = sections.map((s) => isSectionReady(s, kept, reviewedTopics));
  const assessmentReady = isAssessmentReady(note, kept);
  const allReady = ready.every(Boolean) && assessmentReady;
  const lastIdx = sections.length - 1;

  const shellSections = sections.map((s) => ({ ti: s.ti, title: s.title }));
  const jump = (p: ReviewPage) => {
    onStudentView(false);
    onPage(p);
  };

  // A stored page can outlive the topics (sections deleted in the editor):
  // clamp into range, or fall back to the overview when none remain.
  const pg: ReviewPage =
    typeof page !== 'number' ? page : sections.length ? Math.max(0, Math.min(page, sections.length - 1)) : 'overview';
  if (pg === 'overview') {
    return (
      <ReviewShell
        course={course} week={week} stepLabel="Review notes"
        studentView={false} onStudentView={() => {}} showViewToggle={false}
        sections={shellSections} pageIndex={-1} onJump={jump} footer={null}
      >
        <ReviewOverview
          note={note} sections={sections} ready={ready} assessmentReady={assessmentReady}
          onStart={() => onPage(sections.length ? 0 : 'assessment')}
          onOpenSection={(i) => onPage(i)}
          onOpenAssessment={() => onPage('assessment')}
          onPublish={() => { if (allReady) onPublish(); }}
          publishing={publishing}
        />
      </ReviewShell>
    );
  }

  if (pg === 'assessment') {
    return (
      <ReviewShell
        course={course} week={week} stepLabel="Week assessment"
        studentView={false} onStudentView={() => {}} showViewToggle={false}
        sections={shellSections} pageIndex={-2} onJump={jump}
        footer={{
          back: sections.length ? `Section ${sections.length}` : 'Overview',
          next: 'Publish week',
          onBack: () => onPage(sections.length ? lastIdx : 'overview'),
          onNext: () => { if (allReady) onPublish(); },
        }}
      >
        <ReviewAssessment
          note={note} kept={kept} onKeep={onKeep} onEditEoq={onEditEoq}
          onPublish={() => { if (allReady) onPublish(); }}
          publishing={publishing} allReady={allReady}
        />
      </ReviewShell>
    );
  }

  const s = typeof pg === 'number' ? sections[pg] : undefined;
  if (!s) return null; // Unreachable: empty sections fall back to overview above.
  const backLabel = pg === 0 ? 'Overview' : `Section ${pg}`;
  const nextLabel = pg === lastIdx ? 'Week assessment' : `Section ${pg + 2}`;
  return (
    <ReviewShell
      course={course} week={week} stepLabel={`Section ${pg + 1} of ${sections.length}`}
      studentView={studentView} onStudentView={onStudentView}
      sections={shellSections} pageIndex={pg} onJump={jump}
      footer={{
        back: backLabel,
        next: nextLabel,
        onBack: () => jump(pg === 0 ? 'overview' : pg - 1),
        onNext: () => jump(pg === lastIdx ? 'assessment' : pg + 1),
      }}
    >
      {studentView ? (
        <ReviewStudentSection note={note} ti={s.ti} />
      ) : (
        <ReviewSection
          note={note} section={s} index={pg} total={sections.length}
          kept={kept} ready={ready[pg]}
          onKeep={onKeep}
          onEditTopic={onEditTopic}
          onOpenCheck={(ti, si, qi) => onOpenCheck(ti, si, qi)}
          onTapBlock={onTapBlock}
          onAddBlock={onAddBlock}
          onMarkReviewed={() => onMarkReviewed(s.number)}
        />
      )}
    </ReviewShell>
  );
}