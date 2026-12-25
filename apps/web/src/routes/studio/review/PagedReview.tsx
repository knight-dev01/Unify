import { useEffect } from 'react';
import { ReviewShell } from './ReviewShell';
import { ReviewOverview } from './Overview';
import { ReviewSection } from './SectionPage';
import { ReviewStudentSection } from './StudentSection';
import { ReviewAssessment, unkeptEoq } from './Assessment';
import { deriveReviewSections, eoqKey, isAssessmentReady, isSectionReady } from './model';
import type { UnifyNote } from '../../../types/note';

export type ReviewPage = 'overview' | number | 'assessment';

// The paged review (design 5): overview → per-section pages (edit or
// student view) → week assessment. Edit jumps leave for the full editor
// (design 6) and return here.
export function PagedReview({
  note,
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
  onHoldBlock,
  onOpenSections,
  onAddBlock,
  onPublish,
  publishing,
  onClassic,
  onExit,
  onRegenCheck,
  onRegenEoq,
  regenKey,
  onAddCheck,
  onAddEoq,
  addingKey,
  onKeepMany,
  onTimer,
}: {
  note: UnifyNote;
  /** S28: set the assessment's timer (minutes). */
  onTimer?: (minutes: number) => void;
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
  onHoldBlock?: (ti: number, si: number, bi: number) => void;
  onOpenSections?: () => void;
  onAddBlock: (ti: number, si: number, index: number) => void;
  onPublish: () => void;
  publishing: boolean;
  onClassic?: () => void;
  /** 5.0 "‹": save the draft and go to Studio > Review (S-R). */
  onExit?: () => void;
  onRegenCheck?: (ti: number, si: number, qi: number) => void;
  onRegenEoq?: (qi: number) => void;
  regenKey?: string | null;
  onAddCheck?: (ti: number, ai: boolean) => void;
  onAddEoq?: (ai: boolean) => void;
  /** 'c:<ti>' or 'e' while the AI writes a new question. */
  addingKey?: string | null;
  onKeepMany?: (keys: string[]) => void;
}) {
  // Each page opens at its top, like turning to a new page.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [page, studentView]);
  const sections = deriveReviewSections(note);
  const ready = sections.map((s) => isSectionReady(s, kept, reviewedTopics));
  const assessmentReady = isAssessmentReady(note, kept);
  const lastIdx = sections.length - 1;
  const sectionsLeft = ready.filter((r) => !r).length;
  // First page with something left to do, for "Go to what's left".
  const firstLeft: ReviewPage | null = ready.indexOf(false) >= 0 ? ready.indexOf(false) : !assessmentReady ? 'assessment' : null;

  const shellSections = sections.map((s) => ({ ti: s.ti, title: s.title }));
  const jump = (p: ReviewPage) => {
    onStudentView(false);
    onPage(p);
  };
  // Owner decision 3 (24 Dec): Publish week stays grey until every row is
  // Ready. Never stuck: every row has Keep all / Mark reviewed, and a
  // diagram can be added or its block deleted (hold it → Delete block).
  const allReady = sections.length > 0 && ready.every(Boolean) && assessmentReady;
  const publish = () => { if (!publishing && allReady) onPublish(); };
  const publishLabel = publishing ? 'Publishing…' : 'Publish week';

  // A stored page can outlive the topics (sections deleted in the editor):
  // clamp into range, or fall back to the overview when none remain.
  const pg: ReviewPage =
    typeof page !== 'number' ? page : sections.length ? Math.max(0, Math.min(page, sections.length - 1)) : 'overview';

  // Student view from the overview or assessment opens Section 1 as students see it.
  const toStudent = (v: boolean) => {
    if (!v || !sections.length) return;
    onPage(0);
    onStudentView(true);
  };
  const shell = {
    note, sections: shellSections, ready, assessmentReady, onJump: jump,
  };

  if (pg === 'overview') {
    const leftNote =
      sectionsLeft && !assessmentReady
        ? `${sectionsLeft} section${sectionsLeft === 1 ? '' : 's'} and the assessment still have items to finish`
        : sectionsLeft
          ? `${sectionsLeft} section${sectionsLeft === 1 ? '' : 's'} still ${sectionsLeft === 1 ? 'has' : 'have'} items to finish`
          : !assessmentReady
            ? 'The assessment still has items to finish'
            : 'Everything is ready to publish';
    return (
      <ReviewShell
        {...shell} mode="overview" pageIndex={-1}
        studentView={false} onStudentView={toStudent}
        onExit={onExit}
        footer={{
          note: leftNote,
          even: true,
          back: firstLeft !== null && firstLeft !== 0
            ? { label: typeof firstLeft === 'number' ? `Go to Section ${firstLeft + 1}` : 'Go to assessment', chevron: false, onClick: () => onPage(firstLeft) }
            : { label: sections.length ? 'Start Section 1' : 'Open assessment', chevron: false, onClick: () => onPage(sections.length ? 0 : 'assessment') },
          next: { label: publishLabel, onClick: publish, disabled: publishing || !allReady },
        }}
      >
        <ReviewOverview
          note={note} sections={sections} ready={ready} assessmentReady={assessmentReady}
          onOpenSection={(i) => onPage(i)}
          onOpenAssessment={() => onPage('assessment')}
          onClassic={onClassic}
          onOpenSections={onOpenSections}
        />
      </ReviewShell>
    );
  }

  if (pg === 'assessment') {
    const unkept = unkeptEoq(note, kept);
    const list = unkept.length > 1 ? `${unkept.slice(0, -1).join(', ')} and ${unkept[unkept.length - 1]}` : String(unkept[0] ?? '');
    const footNote = !note.eoq.questions.length
      ? 'Add assessment questions to publish'
      : unkept.length
        ? `Keep or edit question${unkept.length === 1 ? '' : 's'} ${list} to publish`
        : sectionsLeft
          ? `Finish ${sectionsLeft} section${sectionsLeft === 1 ? '' : 's'} to publish`
          : 'Everything is ready to publish';
    return (
      <ReviewShell
        {...shell} mode="assessment" pageIndex={-2}
        studentView={false} onStudentView={toStudent}
        footer={{
          note: footNote,
          back: { label: sections.length ? `Section ${sections.length}` : 'Overview', onClick: () => onPage(sections.length ? lastIdx : 'overview') },
          next: { label: publishLabel, onClick: publish, disabled: publishing || !allReady },
        }}
      >
        <ReviewAssessment
          note={note} kept={kept} sectionCount={sections.length} onKeep={onKeep} onEditEoq={onEditEoq} onRegenEoq={onRegenEoq} regenKey={regenKey}
          onAddEoq={onAddEoq} addingEoq={addingKey === 'e'}
          onKeepAll={onKeepMany ? () => onKeepMany(note.eoq.questions.map((q) => eoqKey(q.number, q.question))) : undefined}
          onTimer={onTimer}
        />
      </ReviewShell>
    );
  }

  const s = typeof pg === 'number' ? sections[pg] : undefined;
  if (!s) return null; // Unreachable: empty sections fall back to overview above.
  return (
    <ReviewShell
      {...shell} mode="section" pageIndex={pg}
      studentView={studentView} onStudentView={onStudentView}
      footer={{
        back: { label: pg === 0 ? 'Overview' : `Section ${pg}`, onClick: () => onPage(pg === 0 ? 'overview' : pg - 1) },
        next: { label: pg === lastIdx ? 'Week assessment' : `Next: Section ${pg + 2}`, chevron: true, onClick: () => onPage(pg === lastIdx ? 'assessment' : pg + 1) },
      }}
    >
      {studentView ? (
        <ReviewStudentSection note={note} ti={s.ti} />
      ) : (
        <ReviewSection
          note={note} section={s}
          kept={kept} ready={ready[pg]}
          onKeep={onKeep}
          onEditTopic={onEditTopic}
          onOpenCheck={onOpenCheck}
          onRegenCheck={onRegenCheck}
          regenKey={regenKey}
          onTapBlock={onTapBlock}
          onHoldBlock={onHoldBlock}
          onAddBlock={onAddBlock}
          onMarkReviewed={() => onMarkReviewed(s.number)}
          onAddCheck={onAddCheck ? (ai) => onAddCheck(s.ti, ai) : undefined}
          addingCheck={addingKey === `c:${s.ti}`}
          onKeepAll={onKeepMany ? () => onKeepMany(s.checks.map((c) => c.key)) : undefined}
        />
      )}
    </ReviewShell>
  );
}