-- XP totals and days studied, counted in the database (v2.59.0).
-- Additive only: one new function, nothing existing is changed.
--
-- Why: the API read a student's xp_events rows and added them up, but a
-- request returns at most 1,000 rows (Home read only the newest 200), so an
-- active student's XP, badges and streak came out too low. One call now
-- returns the all-time total and the XP per day since p_since.
--
-- p_user NULL: the total across everyone (admin overview); days is empty.
-- Days are UTC dates written YYYY-MM-DD, the same days the streak uses.
-- Only the API (service role) may call it.
CREATE OR REPLACE FUNCTION public.xp_summary(p_user UUID, p_since TIMESTAMPTZ)
RETURNS JSON
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT json_build_object(
    'total', COALESCE((SELECT SUM(amount) FROM xp_events WHERE p_user IS NULL OR user_id = p_user), 0),
    'days', COALESCE((
      SELECT json_agg(json_build_object('day', d.day, 'xp', d.xp) ORDER BY d.day)
      FROM (
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, SUM(amount) AS xp
        FROM xp_events
        WHERE p_user IS NOT NULL AND user_id = p_user AND created_at > p_since
        GROUP BY 1
      ) d
    ), '[]'::json)
  );
$$;
REVOKE ALL ON FUNCTION public.xp_summary(UUID, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.xp_summary(UUID, TIMESTAMPTZ) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xp_summary(UUID, TIMESTAMPTZ) TO service_role;
