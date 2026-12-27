-- Admin growth charts counted in the database (v2.60.0).
-- Additive only: one new function, nothing existing is changed.
--
-- Why: /admin/trends read every sign-up, note and xp event of the last 14
-- days and counted them in the API, but a request returns at most 1,000
-- rows, so busy days came out too low. This returns the counts per day.
-- Days are UTC dates written YYYY-MM-DD. Only the API (service role) may call it.
CREATE OR REPLACE FUNCTION public.admin_trends(p_since TIMESTAMPTZ)
RETURNS JSON
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT json_build_object(
    'signups', COALESCE((
      SELECT json_agg(json_build_object('day', d.day, 'n', d.n))
      FROM (SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*) AS n FROM profiles WHERE created_at >= p_since GROUP BY 1) d
    ), '[]'::json),
    'notes', COALESCE((
      SELECT json_agg(json_build_object('day', d.day, 'n', d.n))
      FROM (SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*) AS n FROM topic_notes WHERE created_at >= p_since GROUP BY 1) d
    ), '[]'::json),
    'xp', COALESCE((
      SELECT json_agg(json_build_object('day', d.day, 'n', d.n))
      FROM (SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, SUM(amount) AS n FROM xp_events WHERE created_at >= p_since GROUP BY 1) d
    ), '[]'::json)
  );
$$;
REVOKE ALL ON FUNCTION public.admin_trends(TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_trends(TIMESTAMPTZ) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_trends(TIMESTAMPTZ) TO service_role;
