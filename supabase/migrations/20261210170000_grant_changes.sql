-- What changed about a grant, and its submission windows (round 12-10, C1; Péter GO 2026-12-10 14:52).
--
-- A moved deadline was overwritten without a trace; a call with several submission windows showed only the last day of
-- the last one (GINOP Plusz 2.1.3: "145 nap", while the open window closes on 2027-02-02); a call that opens later
-- looked open; and nothing told the user when the list was last compared with the source. This adds, without touching
-- any existing value:
--   1. grants.previous_deadline + deadline_changed_at: the deadline before its last change AT THE SOURCE. Only the
--      loader's write fills them (not a trigger), so a correction made by hand is not shown as a moved deadline. An
--      hour's shift inside the same Budapest day is not a change either. Nothing is filled in backwards;
--   2. public.grant_windows: a small table kept by hand, from the calls' own text with the sentence, the page and the
--      link (Marveen 11327). A call without a row keeps its one deadline. The rows come in 20261210170100;
--   3. public.grants_checked_at(): the end of the last successful load, one value for the whole list. A per-row stamp
--      would rewrite every row every day and break updated_at, which the freshness line reads.
--
-- Deploy order: this migration and the rows, then the app that reads them. No Edge Function changes: the loader calls
-- ingest_grants_apply with the same arguments. Tests: supabase/tests/grant-changes.pglite.mjs (npm run test:sql),
-- which also runs the rollback below.
--
-- ROLLBACK (first put back the app that does not read them):
--   DROP FUNCTION IF EXISTS public.grants_checked_at();
--   DROP TABLE IF EXISTS public.grant_windows;
--   re-run section 2 of 20261113120000_grant_ingest_daily.sql (the previous ingest_grants_apply);
--   ALTER TABLE public.grants DROP COLUMN IF EXISTS previous_deadline, DROP COLUMN IF EXISTS deadline_changed_at;

ALTER TABLE public.grants
  ADD COLUMN IF NOT EXISTS previous_deadline timestamptz,
  ADD COLUMN IF NOT EXISTS deadline_changed_at timestamptz;

COMMENT ON COLUMN public.grants.previous_deadline IS 'The deadline before its last change at the source; NULL = the loader has seen no change.';
COMMENT ON COLUMN public.grants.deadline_changed_at IS 'When the loader saw that change.';

CREATE OR REPLACE FUNCTION public.ingest_grants_apply(p_insert jsonb, p_update jsonb, p_close text[], p_closed_at timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_inserted integer := 0;
  v_updated integer := 0;
  v_closed integer := 0;
BEGIN
  INSERT INTO public.grants (title, description, provider, grant_type, amount_min, amount_max, deadline, eligibility_criteria, source_url)
  SELECT x.title, x.description, x.provider, x.grant_type, x.amount_min, x.amount_max, x.deadline, x.eligibility_criteria, x.source_url
    FROM jsonb_to_recordset(coalesce(p_insert, '[]'::jsonb)) AS x(
      title text, description text, provider text, grant_type text, amount_min bigint, amount_max bigint,
      deadline timestamptz, eligibility_criteria text, source_url text)
   WHERE x.source_url IS NOT NULL AND x.title IS NOT NULL
  ON CONFLICT (source_url) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  -- On the right-hand side g.* is the row as it was: the old deadline moves to previous_deadline in the same write.
  UPDATE public.grants g
     SET deadline = u.deadline,
         source_closed_at = NULL,
         updated_at = now(),
         previous_deadline = CASE WHEN c.moved THEN g.deadline ELSE g.previous_deadline END,
         deadline_changed_at = CASE WHEN c.moved THEN now() ELSE g.deadline_changed_at END
    FROM jsonb_to_recordset(coalesce(p_update, '[]'::jsonb)) AS u(source_url text, deadline timestamptz)
    JOIN public.grants o ON o.source_url = u.source_url
   CROSS JOIN LATERAL (
     SELECT o.deadline IS NOT NULL
        AND (o.deadline AT TIME ZONE 'Europe/Budapest')::date IS DISTINCT FROM (u.deadline AT TIME ZONE 'Europe/Budapest')::date AS moved
   ) c
   WHERE g.id = o.id;
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  UPDATE public.grants
     SET source_closed_at = p_closed_at, updated_at = now()
   WHERE source_url = ANY (coalesce(p_close, ARRAY[]::text[])) AND source_closed_at IS NULL;
  GET DIAGNOSTICS v_closed = ROW_COUNT;

  RETURN jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'closed', v_closed);
END;
$$;
REVOKE ALL ON FUNCTION public.ingest_grants_apply(jsonb, jsonb, text[], timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_grants_apply(jsonb, jsonb, text[], timestamptz) TO service_role;

CREATE TABLE IF NOT EXISTS public.grant_windows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_code text NOT NULL,
  label text NOT NULL,
  opens_at timestamptz,
  closes_at timestamptz NOT NULL,
  amount_min bigint,
  amount_max bigint,
  quote text NOT NULL,
  quote_page integer NOT NULL,
  document_url text NOT NULL,
  checked_on date NOT NULL,
  UNIQUE (call_code, label),
  CHECK (opens_at IS NULL OR opens_at < closes_at),
  CHECK (amount_min IS NULL OR amount_max IS NULL OR amount_min <= amount_max)
);
COMMENT ON TABLE public.grant_windows IS 'Submission windows of a call, kept by hand from the call text. No row = the call has the one deadline in grants.';
COMMENT ON COLUMN public.grant_windows.call_code IS 'The code in grants.source_url (…&code=), decoded.';
COMMENT ON COLUMN public.grant_windows.opens_at IS 'NULL = the call text does not name the day.';
COMMENT ON COLUMN public.grant_windows.closes_at IS 'The last moment to submit; when the text names only a day, the end of that day in Budapest.';
COMMENT ON COLUMN public.grant_windows.checked_on IS 'When the text was read. A deadline the source moved after this day makes the row out of date.';

-- Everybody signed in reads the same rows, as with grants; nobody writes them through the API.
ALTER TABLE public.grant_windows ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS grant_windows_read ON public.grant_windows;
CREATE POLICY grant_windows_read ON public.grant_windows FOR SELECT TO authenticated USING (true);
REVOKE ALL ON public.grant_windows FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.grant_windows TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.grant_windows TO service_role;

-- The run log itself stays closed to the app; signed-in users get this one time from it and nothing else.
CREATE OR REPLACE FUNCTION public.grants_checked_at()
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT max(finished_at) FROM public.grant_ingest_runs WHERE status = 'ok';
$$;
REVOKE ALL ON FUNCTION public.grants_checked_at() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grants_checked_at() TO authenticated, service_role;
