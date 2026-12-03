-- 14-day Pro trial on our own server (P-Search round 12-03, route B: Péter 19601 "14 napos próba: rendben", via
-- Marveen 10172). No card, no Play offer, no automatic payment afterwards; works on the web too. Every account can
-- start it once; when it ends the account is free again, and Pro on Android is bought on Play as before.
--
-- - profiles.trial_started_at / trial_ends_at: written only by start_pro_trial() (SECURITY DEFINER). The API roles
--   have no table-level UPDATE or INSERT on profiles (20260926150000, 20261016100000), and these columns are not in
--   any column grant, so the app cannot set or extend its own trial. SELECT on the own row is the existing grant + RLS.
-- - public.has_pro(tier, trial_ends_at): the one rule, "subscription_tier = 'pro' OR the trial has not ended". Every
--   server-side Pro check in SQL uses it: the daily search cap, the daily Copilot cap and the follow limit (redefined
--   below, otherwise unchanged). The edge functions use the same rule in _shared/entitlement.ts (effectiveTier).
-- - subscription_tier is NOT changed by the trial: the RevenueCat webhook still owns it, and an EXPIRATION cannot
--   cut a running trial short, nor can the end of a trial cancel a purchase.
--
-- Idempotent (if not exists / or replace).

alter table public.profiles add column if not exists trial_started_at timestamptz;
alter table public.profiles add column if not exists trial_ends_at timestamptz;

create or replace function public.has_pro(p_tier text, p_trial_ends_at timestamptz)
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(p_tier, 'free') = 'pro' or coalesce(p_trial_ends_at > now(), false)
$$;

-- Start the caller's trial. Returns the end. Refuses (P0001) when not signed in, without a profile, when the trial
-- was already used (also after it ended), or when the account is Pro already.
create or replace function public.start_pro_trial()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  tier text;
  started timestamptz;
  ends timestamptz;
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  select subscription_tier, trial_started_at into tier, started from public.profiles where id = uid for update;
  if not found then
    raise exception 'no_profile' using errcode = 'P0001';
  end if;
  if started is not null then
    raise exception 'trial_used' using errcode = 'P0001';
  end if;
  if coalesce(tier, 'free') = 'pro' then
    raise exception 'already_pro' using errcode = 'P0001';
  end if;
  update public.profiles
    set trial_started_at = now(), trial_ends_at = now() + interval '14 days'
    where id = uid
    returning trial_ends_at into ends;
  return ends;
end
$$;

revoke all on function public.start_pro_trial() from public, anon;
grant execute on function public.start_pro_trial() to authenticated;

-- The daily search cap (20260912150000), with has_pro() instead of tier = 'pro'. Nothing else changed.
CREATE OR REPLACE FUNCTION public.consume_daily_search(p_user uuid, p_cap integer)
RETURNS TABLE(allowed boolean, used integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cur integer;
  d date;
  tier text;
  trial_end timestamptz;
BEGIN
  SELECT daily_search_count, daily_search_date, subscription_tier, trial_ends_at
    INTO cur, d, tier, trial_end
    FROM public.profiles
    WHERE id = p_user
    FOR UPDATE;

  IF NOT FOUND THEN
    -- No profile row: treat as free, first search of the day.
    RETURN QUERY SELECT true, 1;
    RETURN;
  END IF;

  IF public.has_pro(tier, trial_end) THEN
    RETURN QUERY SELECT true, COALESCE(cur, 0);
    RETURN;
  END IF;

  IF d IS DISTINCT FROM CURRENT_DATE THEN
    cur := 0;
  END IF;

  IF COALESCE(cur, 0) >= p_cap THEN
    RETURN QUERY SELECT false, COALESCE(cur, 0);
    RETURN;
  END IF;

  UPDATE public.profiles
    SET daily_search_count = COALESCE(cur, 0) + 1,
        daily_search_date = CURRENT_DATE
    WHERE id = p_user;

  RETURN QUERY SELECT true, COALESCE(cur, 0) + 1;
END;
$$;

-- The daily Copilot cap (20261025130000), with has_pro(). Nothing else changed.
CREATE OR REPLACE FUNCTION public.consume_daily_chat(p_user uuid, p_cap integer)
RETURNS TABLE(allowed boolean, used integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cur integer;
  d date;
  tier text;
  trial_end timestamptz;
BEGIN
  SELECT daily_chat_count, daily_chat_date, subscription_tier, trial_ends_at
    INTO cur, d, tier, trial_end
    FROM public.profiles
    WHERE id = p_user
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT true, 1;
    RETURN;
  END IF;
  IF public.has_pro(tier, trial_end) THEN
    RETURN QUERY SELECT true, COALESCE(cur, 0);
    RETURN;
  END IF;
  IF d IS DISTINCT FROM CURRENT_DATE THEN
    cur := 0;
  END IF;
  IF COALESCE(cur, 0) >= p_cap THEN
    RETURN QUERY SELECT false, COALESCE(cur, 0);
    RETURN;
  END IF;
  UPDATE public.profiles
    SET daily_chat_count = COALESCE(cur, 0) + 1,
        daily_chat_date = CURRENT_DATE
    WHERE id = p_user;
  RETURN QUERY SELECT true, COALESCE(cur, 0) + 1;
END;
$$;

-- CREATE OR REPLACE keeps the existing EXECUTE grants; restated so a replay on a fresh database ends the same way.
REVOKE EXECUTE ON FUNCTION public.consume_daily_search(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_daily_search(uuid, integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.consume_daily_chat(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_daily_chat(uuid, integer) TO service_role;

-- The follow limit (20261125120000), with has_pro(). Nothing else changed; the trigger keeps pointing at it.
create or replace function public.enforce_follow_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  tier text;
  trial_end timestamptz;
  already integer;
begin
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('followed_grants:' || new.user_id::text, 0));
  select subscription_tier, trial_ends_at into tier, trial_end from public.profiles where id = new.user_id;
  if public.has_pro(tier, trial_end) then
    return new;
  end if;
  if exists (select 1 from public.followed_grants where user_id = new.user_id and grant_id = new.grant_id) then
    return new;
  end if;
  select count(*) into already from public.followed_grants where user_id = new.user_id;
  if already >= 3 then
    raise exception 'follow_limit' using errcode = 'P0001', hint = 'free accounts follow at most 3 grants';
  end if;
  return new;
end
$$;

revoke all on function public.enforce_follow_limit() from public, anon, authenticated;
