-- The grant search by words (decision of 2026-12-11, card 63a125ae): the Hungarian dictionary of Postgres over the
-- grants table itself, so finding the calls for a company needs no embedding and no outside service. The functions use
-- it only when their GRANT_SEARCH secret says "words" (supabase/functions/_shared/grant-search.ts).
--
-- Additive: one new function. No table, row or stored embedding is touched, match_grant_chunks stays.
-- No index: the live table has 70 rows (2026-12-11), and a search that reads them all takes about 10 ms (measured in
-- PGlite; 0.4 s with 3500 rows). With thousands of rows the same tsvector can be stored in a generated column with a GIN index.
--
-- Test: supabase/tests/search-grants.pglite.mjs (npm run test:sql), which also runs the rollback below.
--
-- ROLLBACK (first set GRANT_SEARCH back, or delete it):
--   DROP FUNCTION IF EXISTS public.search_grants(text[], timestamptz, integer);

-- The open calls that hold any of the words, the best first. A word in the title weighs the most, then the type, then
-- the text; a long text does not win by its length (the 1 in ts_rank). The words go through plainto_tsquery, so nothing
-- in them is read as an operator.
CREATE OR REPLACE FUNCTION public.search_grants(search_words text[], open_from timestamptz, match_count integer)
RETURNS TABLE (grant_id uuid, rank real)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH asked AS (
    SELECT string_agg(w.q::text, ' | ')::tsquery AS q
    FROM (SELECT plainto_tsquery('pg_catalog.hungarian', x) AS q FROM unnest(search_words) AS x) AS w
    WHERE numnode(w.q) > 0
  ), calls AS (
    SELECT g.id,
      setweight(to_tsvector('pg_catalog.hungarian', coalesce(g.title, '')), 'A')
      || setweight(to_tsvector('pg_catalog.hungarian', coalesce(g.grant_type, '')), 'B')
      || setweight(to_tsvector('pg_catalog.hungarian', coalesce(g.description, '') || ' ' || coalesce(g.eligibility_criteria, '')), 'C') AS words
    FROM public.grants AS g
    WHERE g.source_closed_at IS NULL AND (g.deadline IS NULL OR g.deadline >= open_from)
  )
  SELECT calls.id, ts_rank(calls.words, asked.q, 1)
  FROM calls, asked
  WHERE calls.words @@ asked.q
  ORDER BY 2 DESC, calls.id
  LIMIT match_count
$$;

-- Only the Edge Functions call it, as match_grant_chunks (20260926150000).
REVOKE EXECUTE ON FUNCTION public.search_grants(text[], timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_grants(text[], timestamptz, integer) TO service_role;
