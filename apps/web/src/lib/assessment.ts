// Week assessment (handoff S28–S32): one timer for the whole assessment.
// A week whose contributor set no time gets this many minutes.
export const DEFAULT_ASSESSMENT_MINUTES = 15;
export const ASSESSMENT_MINUTE_CHOICES = [5, 10, 15, 20, 30, 45, 60] as const;

export function assessmentMinutes(eoq: { timerMinutes?: number } | undefined): number {
  const m = Number(eoq?.timerMinutes);
  return Number.isFinite(m) && m > 0 ? Math.min(180, Math.round(m)) : DEFAULT_ASSESSMENT_MINUTES;
}
