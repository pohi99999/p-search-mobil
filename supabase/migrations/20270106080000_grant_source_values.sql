-- What the source changed about a call we already have (card addebf0b, Marveen 15667).
--
-- Until now the daily load only moved the deadline of a loaded row, so a call the source renamed, or whose type or
-- amounts it changed, kept the old values for good (measured 2027-01-01 against the list of 2026-12-31: three titles,
-- two maximum amounts). This adds:
--   1. public.grant_source_values: what the source said about each loaded row the last time we looked. The row in
--      grants is only changed where it still says what the source said before; a value corrected by hand differs from
--      that, so it stays, whatever the source does later;
--   2. public.ingest_grants_refresh(): the whole refresh of one run in one transaction. The first time it sees a row it
--      only takes the source's values down, because it cannot tell an old value from a hand-corrected one. A value the
--      source leaves empty never blanks one we have. What a change overwrote is kept beside it (previous_values);
--   3. grant_ingest_runs.refreshed: how many rows a run changed this way.
-- Nothing in grants is touched by the migration itself, and nothing is deleted.
--
-- Deploy order: this migration, then the ingest-grants-daily Edge Function. The old function keeps working after it.
-- Tests: supabase/tests/grant-source-values.pglite.mjs (npm run test:sql), which also runs the rollback below.
--
-- ROLLBACK (first put back the previous ingest-grants-daily):
--   DROP FUNCTION IF EXISTS public.ingest_grants_refresh(jsonb);
--   DROP TABLE IF EXISTS public.grant_source_values;
--   ALTER TABLE public.grant_ingest_runs DROP COLUMN IF EXISTS refreshed;

CREATE TABLE IF NOT EXISTS public.grant_source_values (
  grant_id uuid PRIMARY KEY REFERENCES public.grants(id) ON DELETE CASCADE,
  title text NOT NULL,
  grant_type text,
  amount_min bigint,
  amount_max bigint,
  previous_values jsonb,
  changed_at timestamptz
);
COMMENT ON TABLE public.grant_source_values IS 'What the source said about a loaded grant at the last load. A grants value that differs from it was corrected by hand.';
COMMENT ON COLUMN public.grant_source_values.previous_values IS 'The grants values the last refresh overwrote; NULL = it has changed nothing on this row.';

-- Operations data, not for the app: RLS on with no policy, and no client privilege at all.
ALTER TABLE public.grant_source_values ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.grant_source_values FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.grant_source_values TO service_role;

ALTER TABLE public.grant_ingest_runs ADD COLUMN IF NOT EXISTS refreshed integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.ingest_grants_refresh(p_source jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  r record;
  n record;
  v_changed uuid[] := ARRAY[]::uuid[];
BEGIN
  FOR r IN
    SELECT DISTINCT ON (g.id)
           g.id, g.title, g.grant_type, g.amount_min, g.amount_max,
           v.grant_id IS NOT NULL AS seen,
           v.title AS v_title, v.grant_type AS v_type, v.amount_min AS v_min, v.amount_max AS v_max,
           s.title AS s_title, nullif(btrim(s.grant_type), '') AS s_type, s.amount_min AS s_min, s.amount_max AS s_max
      FROM jsonb_to_recordset(coalesce(p_source, '[]'::jsonb)) AS s(
             source_url text, title text, grant_type text, amount_min bigint, amount_max bigint)
      JOIN public.grants g ON g.source_url = s.source_url
      LEFT JOIN public.grant_source_values v ON v.grant_id = g.id
     WHERE btrim(s.title) <> ''
     ORDER BY g.id
  LOOP
    -- Each value on its own: the source's new one where ours is still the source's old one, otherwise ours.
    SELECT CASE WHEN r.seen AND r.title = r.v_title THEN r.s_title ELSE r.title END AS title,
           CASE WHEN r.seen AND r.grant_type IS NOT DISTINCT FROM r.v_type THEN coalesce(r.s_type, r.grant_type) ELSE r.grant_type END AS grant_type,
           CASE WHEN r.seen AND r.amount_min IS NOT DISTINCT FROM r.v_min THEN coalesce(r.s_min, r.amount_min) ELSE r.amount_min END AS amount_min,
           CASE WHEN r.seen AND r.amount_max IS NOT DISTINCT FROM r.v_max THEN coalesce(r.s_max, r.amount_max) ELSE r.amount_max END AS amount_max
      INTO n;

    IF (n.title, n.grant_type, n.amount_min, n.amount_max) IS DISTINCT FROM (r.title, r.grant_type, r.amount_min, r.amount_max) THEN
      UPDATE public.grants
         SET title = n.title, grant_type = n.grant_type, amount_min = n.amount_min, amount_max = n.amount_max, updated_at = now()
       WHERE id = r.id;
      UPDATE public.grant_source_values
         SET previous_values = jsonb_build_object('title', r.title, 'grant_type', r.grant_type, 'amount_min', r.amount_min, 'amount_max', r.amount_max),
             changed_at = now()
       WHERE grant_id = r.id;
      v_changed := v_changed || r.id;
    END IF;

    -- A value the source left empty keeps the last one it gave, so that value is still recognised as the source's.
    INSERT INTO public.grant_source_values AS v (grant_id, title, grant_type, amount_min, amount_max)
    VALUES (r.id, r.s_title, r.s_type, r.s_min, r.s_max)
    ON CONFLICT (grant_id) DO UPDATE
       SET title = excluded.title,
           grant_type = coalesce(excluded.grant_type, v.grant_type),
           amount_min = coalesce(excluded.amount_min, v.amount_min),
           amount_max = coalesce(excluded.amount_max, v.amount_max);
  END LOOP;

  RETURN jsonb_build_object('changed', to_jsonb(v_changed));
END;
$$;
-- Only the server side (the Edge Function and the manual script, both with the service key) may call it.
REVOKE ALL ON FUNCTION public.ingest_grants_refresh(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_grants_refresh(jsonb) TO service_role;
