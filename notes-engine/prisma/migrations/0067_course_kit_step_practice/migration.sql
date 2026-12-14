-- Course kit (Studio G1–G8) and step practice (design D).
-- All reads and writes go through the API (service role); RLS is on with no
-- policies, so the browser cannot touch these tables directly.

-- 1. Course outline a contributor builds from the lecturer's outline photos.
CREATE TABLE IF NOT EXISTS course_outlines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'live')),
  weeks JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{ week, title, summary, comingSoon }]
  author_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE course_outlines ENABLE ROW LEVEL SECURITY;

-- 2. Past papers: one row per session + kind, questions in their own table.
CREATE TABLE IF NOT EXISTS past_papers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course TEXT NOT NULL,
  session TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('exam', 'mid-semester', 'quiz')),
  instructions TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'live')),
  author_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS past_papers_course_idx ON past_papers (course, status);
ALTER TABLE past_papers ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS past_paper_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  paper_id UUID NOT NULL REFERENCES past_papers(id) ON DELETE CASCADE,
  position INT NOT NULL,
  text TEXT NOT NULL,
  marks INT NOT NULL DEFAULT 0,
  week INT,
  diagram_needed BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS past_paper_questions_paper_idx ON past_paper_questions (paper_id, position);
ALTER TABLE past_paper_questions ENABLE ROW LEVEL SECURITY;

-- 3. Practice packs: a worked-solution pack per paper, steps per question.
CREATE TABLE IF NOT EXISTS practice_packs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  paper_id UUID NOT NULL UNIQUE REFERENCES past_papers(id) ON DELETE CASCADE,
  course TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'live')),
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS practice_packs_course_idx ON practice_packs (course, status);
ALTER TABLE practice_packs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS practice_pack_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id UUID NOT NULL REFERENCES practice_packs(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES past_paper_questions(id) ON DELETE CASCADE,
  position INT NOT NULL,
  text TEXT NOT NULL,
  checked BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS practice_pack_steps_q_idx ON practice_pack_steps (pack_id, question_id, position);
ALTER TABLE practice_pack_steps ENABLE ROW LEVEL SECURITY;

-- 4. Step practice: lecturer-made levels over the practice question pool,
--    and each student's per-step results.
CREATE TABLE IF NOT EXISTS practice_levels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  position INT NOT NULL DEFAULT 0,
  author_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS practice_levels_course_idx ON practice_levels (course, position);
ALTER TABLE practice_levels ENABLE ROW LEVEL SECURITY;

ALTER TABLE practice_questions ADD COLUMN IF NOT EXISTS level_id UUID REFERENCES practice_levels(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS practice_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  course TEXT NOT NULL,
  level_key TEXT NOT NULL,
  step INT NOT NULL,
  question_id UUID,
  correct BOOLEAN NOT NULL,
  ms INT,
  week INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS practice_attempts_user_idx ON practice_attempts (user_id, course, level_key);
CREATE INDEX IF NOT EXISTS practice_attempts_course_idx ON practice_attempts (course, level_key);
ALTER TABLE practice_attempts ENABLE ROW LEVEL SECURITY;
