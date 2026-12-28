-- Reports on AI-written content ("Hibás vagy kifogásolható válasz"), Marveen 13740. Google Play asks an app that
-- generates content with AI for a way to report it without leaving the app
-- (support.google.com/googleplay/android-developer/answer/13985936).
--
-- Why a table of its own: app_events takes no free text on purpose (closed event list, strings of 40 characters at
-- most), and grant_matches.feedback is one of two values on a match.
--
-- - What is kept: who reported, on which kind of content, the reason, an optional note, and for a chat answer that one
--   answer, because chats are not stored on the server. A plan, a document and a recommendation are already here, so
--   for them only the id is kept.
-- - Who sees it: nobody through the app. A signed-in user may add a report about themselves, and that is all: no
--   select, update or delete, so there is no policy for them either. Reading is for the service role.
-- - How long: 6 months, or until the account is deleted if that comes first (the cascade on auth.users). Like the
--   app_events retention (20261025121000), this FAILS when pg_cron is missing instead of skipping with a notice.

CREATE TABLE IF NOT EXISTS public.ai_reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  surface text NOT NULL CHECK (surface IN ('copilot', 'action_plan', 'document', 'recommendation')),
  reason text NOT NULL CHECK (reason IN ('wrong', 'harmful', 'off_topic', 'other')),
  note text CHECK (length(note) BETWEEN 1 AND 500),
  -- Only a chat answer travels with its report.
  reported_text text CHECK (length(reported_text) BETWEEN 1 AND 4000),
  -- Pointers for the reader, not foreign keys: a report outlives a plan that was made again, and a refused key would
  -- tell the sender whether somebody else's id exists.
  match_id uuid,
  plan_id uuid,
  app_version text CHECK (length(app_version) <= 32),
  platform text CHECK (platform IN ('android', 'ios', 'web')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_reports_text_only_from_chat CHECK ((surface = 'copilot') = (reported_text IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS ai_reports_created_at_idx ON public.ai_reports (created_at);
CREATE INDEX IF NOT EXISTS ai_reports_user_id_idx ON public.ai_reports (user_id);

ALTER TABLE public.ai_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_reports_insert_own ON public.ai_reports;
CREATE POLICY ai_reports_insert_own ON public.ai_reports
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

-- created_at is not among the columns: the sender cannot date a report, so the retention cannot be dodged.
REVOKE ALL ON public.ai_reports FROM PUBLIC, anon, authenticated;
GRANT INSERT (user_id, surface, reason, note, reported_text, match_id, plan_id, app_version, platform)
  ON public.ai_reports TO authenticated;
GRANT ALL ON public.ai_reports TO service_role;

CREATE OR REPLACE FUNCTION public.purge_old_ai_reports()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  removed integer;
BEGIN
  DELETE FROM public.ai_reports WHERE created_at < now() - interval '6 months';
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.purge_old_ai_reports() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_old_ai_reports() TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    RAISE EXCEPTION 'pg_cron is not available: the 6-month ai_reports retention cannot be scheduled';
  END IF;

  -- Replace any previous definition so re-running the migration is safe.
  PERFORM cron.unschedule('p-search-purge-old-ai-reports')
   WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'p-search-purge-old-ai-reports');

  PERFORM cron.schedule(
    'p-search-purge-old-ai-reports',
    '33 3 * * *',           -- daily at 03:33 UTC, ten minutes after the app_events purge
    'SELECT public.purge_old_ai_reports();'
  );
END $$;
