import { askText } from './dialog';

// Contributors write at most 2 courses. An admin can assign more, but the
// server refuses with code "over_cap" until a reason is given. This runs the
// call, and on that refusal shows a caution dialog asking why the person is
// qualified, then runs it again with the reason. Returns null when the admin
// cancels. Any other error is thrown as usual.
export async function withOverCapReason<T>(run: (overCapReason?: string) => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (e) {
    if ((e as { code?: string })?.code !== 'over_cap') throw e;
    const why = ((e as Error).message || '').replace(/^API \d+:\s*/, '');
    for (;;) {
      const reason = await askText({
        title: 'Over the 2-course limit',
        body: `${why}\n\nOnly go past the limit when they're clearly qualified, for example they topped the course or already tutor it. Your reason is saved with the assignment.`,
        placeholder: 'Why are they qualified for another course?',
        confirmLabel: 'Assign anyway',
      });
      if (reason === null) return null;
      if (reason.trim().length >= 10) return run(reason.trim());
      // Too short to mean anything: ask again rather than send it.
    }
  }
}
