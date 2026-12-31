import { useEffect } from 'react';
import { ReviewShell } from './ReviewShell';
import { ReviewOverview } from './Overview';
import { ReviewSection } from './SectionPage';
import { ReviewStudentSection } from './StudentSection';
import { ReviewAssessment, unkeptEoq } from './Assessment';
import { deriveReviewSections, eoqKey, firstPublishBlocker, isAssessmentReady, isSectionReady, type AnswerDoubt } from './model';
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
  weekOf,
  school,
  missingParts,
  answerDoubts,
}: {
  /** Headings from the paste that aren't in the note (lib/coverage.ts). */
  missingParts?: string[];
  /** Answers the AI double-check flagged after the build (owner decision, 31 Dec). */
  answerDoubts?: AnswerDoubt[];
  /** Weeks in the semester and the school line, for the week header. */
  weekOf?: number;
  school?: string;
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
  // Bug handoff (26 Dec): when the week can't publish, one line above the
  // button says why, and tapping it (or the grey button) opens that item.
  // The button never just does nothing.
  const blocker = firstPublishBlocker(note, sections, kept, reviewedTopics);
  const openBlocker = () => {
    if (!blocker) return;
    onStudentView(false);
    onPage(blocker.page);
    if (blocker.diagram) onTapBlock(blocker.diagram.ti, blocker.diagram.si, blocker.diagram.bi);
  };
  const publish = () => {
    if (publishing) return;
    if (allReady) onPublish();
    else openBlocker();
  };
  const publishLabel = publishing ? 'Publishing…' : 'Publish week';
  const blockNote = blocker ? blocker.text : sections.length ? 'Everything is ready to publish' : 'Add a section to publish';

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
    note, sections: shellSections, ready, assessmentReady, onJump: jump, weekOf, school,
  };

  if (pg === 'overview') {
    return (
      <ReviewShell
        {...shell} mode="overview" pageIndex={-1}
        studentView={false} onStudentView={toStudent}
        onExit={onExit}
        footer={{
          note: blockNote,
          onNote: blocker ? openBlocker : undefined,
          even: true,
          back: firstLeft !== null && firstLeft !== 0
            ? { label: typeof firstLeft === 'number' ? `Go to Section ${firstLeft + 1}` : 'Go to assessment', chevron: false, onClick: () => onPage(firstLeft) }
            : { label: sections.length ? 'Start Section 1' : 'Open assessment', chevron: false, onClick: () => onPage(sections.length ? 0 : 'assessment') },
          next: { label: publishLabel, onClick: publish, disabled: publishing, muted: !allReady },
        }}
      >
        <ReviewOverview
          note={note} sections={sections} ready={ready} assessmentReady={assessmentReady}
          onOpenSection={(i) => onPage(i)}
          onOpenAssessment={() => onPage('assessment')}
          onClassic={onClassic}
          onOpenSections={onOpenSections}
          missingParts={missingParts}
        />
      </ReviewShell>
    );
  }

  if (pg === 'assessment') {
    // On this page the assessment's own questions come first; otherwise the
    // first thing left anywhere in the week.
    const unkept = unkeptEoq(note, kept);
    const here = !note.eoq.questions.length || unkept.length ? firstPublishBlocker({ ...note, topics: [] }, [], kept, []) : null;
    const b = here || blocker;
    return (
      <ReviewShell
        {...shell} mode="assessment" pageIndex={-2}
        studentView={false} onStudentView={toStudent}
        footer={{
          note: b ? b.text : blockNote,
          onNote: b && b !== here ? openBlocker : undefined,
          back: { label: sections.length ? `Section ${sections.length}` : 'Overview', onClick: () => onPage(sections.length ? lastIdx : 'overview') },
          next: { label: publishLabel, onClick: here ? () => window.scrollTo({ top: 0, behavior: 'smooth' }) : publish, disabled: publishing, muted: !allReady },
        }}
      >
        <ReviewAssessment
          note={note} kept={kept} sectionCount={sections.length} onKeep={onKeep} onEditEoq={onEditEoq} onRegenEoq={onRegenEoq} regenKey={regenKey}
          onAddEoq={onAddEoq} addingEoq={addingKey === 'e'}
          onKeepAll={onKeepMany ? () => onKeepMany(note.eoq.questions.map((q) => eoqKey(q.number, q.question))) : undefined}
          onTimer={onTimer}
          doubts={answerDoubts}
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
          doubts={answerDoubts}
        />
      )}
    </ReviewShell>
  );
}