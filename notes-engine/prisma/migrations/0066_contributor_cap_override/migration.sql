-- Contributor course limit (Contributor Studio handoff): at most 2 courses per
-- contributor in total (was 2 per level). An admin may assign more, but only
-- with a written reason (why this person is qualified). The reason, who gave
-- it and when sit on that teaching enrollment. Courses with a reason are not
-- counted as cap violations.
ALTER TABLE enrollments ADD COLUMN IF NOT EXISTS over_cap_reason TEXT;
ALTER TABLE enrollments ADD COLUMN IF NOT EXISTS over_cap_by UUID;
ALTER TABLE enrollments ADD COLUMN IF NOT EXISTS over_cap_at TIMESTAMPTZ;
