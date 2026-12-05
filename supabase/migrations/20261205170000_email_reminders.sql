-- Reminder e-mails (P-Search round 12-09, proposal 2: Péter 20014 via Marveen 10522): a followed grant's deadline
-- 14 and 3 days before, a running Pro trial's end 2 days before. The deadline-reminders Edge Function sends them,
-- on the weekly digest's rails: the same opt-in (profiles.weekly_digest), allowlist (DIGEST_ALLOWLIST) and one-click
-- unsubscribe, plus its own switch REMINDERS_ENABLED. Until the owner turns that on, nobody gets anything.
--
-- - public.email_reminders_sent: one row per reminder sent (user, kind, ref), so each goes once. Written and read
--   only by the Edge Function (service role). RLS on, no policy, and no API-role grant: the app never sees it.
--   ref = "<grant id>:<deadline day>" (a moved deadline is a new reminder) or "<trial end day>".
-- - Daily 07:00 Europe/Budapest: pg_cron runs in UTC, so 05:00 (summer) and 06:00 (winter) both call; the function
--   sends only in the 07:xx local run, as the digest does.
--
-- Idempotent (if not exists / drop … if exists). Rollback: unschedule the two jobs, drop the table.

create table if not exists public.email_reminders_sent (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('deadline_14', 'deadline_3', 'trial_end')),
  ref text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, ref)
);

alter table public.email_reminders_sent enable row level security;
revoke all on public.email_reminders_sent from public, anon, authenticated;
grant select, insert, update, delete on public.email_reminders_sent to service_role;

do $$
declare
  fn_url text := 'https://icextvgecinmhrhjtfcm.supabase.co/functions/v1/deadline-reminders';
  slot text;
begin
  if not exists (select 1 from pg_namespace where nspname = 'cron') then
    raise notice 'pg_cron nem érhető el, az emlékeztetők ütemezése kimarad.';
    return;
  end if;
  foreach slot in array array['05', '06'] loop
    perform cron.unschedule('p-search-reminders-' || slot)
     where exists (select 1 from cron.job where jobname = 'p-search-reminders-' || slot);
    perform cron.schedule(
      'p-search-reminders-' || slot,
      format('0 %s * * *', slot::int),
      format($job$
        select net.http_post(
          url     := %L,
          headers := jsonb_build_object(
                       'Content-Type', 'application/json',
                       'Authorization', 'Bearer ' || public.get_scheduler_secret()
                     ),
          body    := '{}'::jsonb,
          timeout_milliseconds := 120000
        );
      $job$, fn_url)
    );
  end loop;
end $$;
