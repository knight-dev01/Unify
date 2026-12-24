-- Studio handoff G7/G8b: practice packs whose steps students pick from, and
-- past-paper questions that carry their own picture. Additive only: new
-- columns with defaults, so existing rows and older API builds keep working.

-- A pack step: a short name ("Put in the values") and the wrong choices
-- students see next to the right one, each with the mistake it tests:
-- [{"text": "...", "mistake": "..."}]. `text` stays the right answer.
ALTER TABLE practice_pack_steps ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';
ALTER TABLE practice_pack_steps ADD COLUMN IF NOT EXISTS choices JSONB NOT NULL DEFAULT '[]'::jsonb;

-- The pack's version of a question, with the figures changed (blank = the
-- paper's own wording), and the question's diagram picture (blank = none yet).
ALTER TABLE past_paper_questions ADD COLUMN IF NOT EXISTS pack_text TEXT NOT NULL DEFAULT '';
ALTER TABLE past_paper_questions ADD COLUMN IF NOT EXISTS diagram_url TEXT NOT NULL DEFAULT '';
