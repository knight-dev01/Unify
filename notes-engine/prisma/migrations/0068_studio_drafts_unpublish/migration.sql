-- Studio handoff (24 Dec 2026), screens S-R, S-L and S-L2.
-- Additive only: two new tables, nothing existing is changed.
-- All reads and writes go through the API (service role); RLS is on with no
-- policies, so the browser cannot touch these tables directly.

-- 1. Drafts saved on the server, one per contributor, course and week, so
--    unfinished work shows in Studio > Review on any device. A build that
--    finishes after the contributor left is written here by the API.
CREATE TABLE IF NOT EXISTS studio_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  course TEXT NOT NULL,
  week INT NOT NULL CHECK (week BETWEEN 1 AND 30),
  title TEXT NOT NULL DEFAULT '',
  -- building | needs_diagrams | reviewing | ready | failed
  status TEXT NOT NULL DEFAULT 'building' CHECK (status IN ('building', 'needs_diagrams', 'reviewing', 'ready', 'failed')),
  -- true when the draft is a copy of a live week (S-L2 "Edit this week").
  edit_of_live BOOLEAN NOT NULL DEFAULT FALSE,
  sections INT NOT NULL DEFAULT 0,
  diagrams_total INT NOT NULL DEFAULT 0,
  diagrams_missing INT NOT NULL DEFAULT 0,
  -- The Studio's own draft (note, review progress, pasted text).
  state JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- The build job behind a "Building" draft and, once it ends, its result.
  job_id TEXT,
  build JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (author_id, course, week)
);
CREATE INDEX IF NOT EXISTS studio_drafts_author_idx ON studio_drafts (author_id, updated_at DESC);
ALTER TABLE studio_drafts ENABLE ROW LEVEL SECURITY;

-- 2. Weeks a contributor unpublished (S-L2 "Unpublish"). The notes, versions
--    and every student's progress stay; the week is hidden from students
--    until it is published again (which deletes the row).
CREATE TABLE IF NOT EXISTS unpublished_weeks (
  course TEXT NOT NULL,
  week INT NOT NULL,
  by_user UUID REFERENCES profiles(id) ON DELETE SET NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (course, week)
);
ALTER TABLE unpublished_weeks ENABLE ROW LEVEL SECURITY;

-- 3. Readers per week for Studio > Live ("214 students reading"): distinct
--    students with progress or a saved reading position in the week. Counted
--    in the database so a large course is one round trip, not thousands of
--    rows. Only the API (service role) may call it.
CREATE OR REPLACE FUNCTION public.studio_week_readers(p_courses TEXT[])
RETURNS TABLE (week INT, readers BIGINT)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT r.week, COUNT(DISTINCT r.user_id)::BIGINT AS readers
  FROM (
    SELECT user_id, week FROM topic_progress WHERE course = ANY (p_courses)
    UNION
    SELECT user_id, week FROM resume_state WHERE course = ANY (p_courses)
  ) r
  GROUP BY r.week;
$$;
REVOKE ALL ON FUNCTION public.studio_week_readers(TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.studio_week_readers(TEXT[]) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.studio_week_readers(TEXT[]) TO service_role;
