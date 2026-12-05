-- Office codes for the accountant channel (P-Search round 12-09, proposal 7: Péter 20014 via Marveen 10522; Stratéga
-- 12-05 item 2). An accounting office gets a code; a user who enters it is linked to the office (so registrations and
-- purchases can be counted per office) and gets a longer Pro trial.
--
-- - public.offices: one row per office. trial_days is the PARAMETER for the trial length with a code: the default
--   is 60 (the Stratéga's suggestion), the final number is Péter's call on 12-09 (alter the default, or update a row).
--   No API grant: the app cannot list the offices or their codes. Rows are added by the owner (SQL editor).
-- - profiles.office_id / office_joined_at: which office the user came through. The app may read them (table SELECT
--   is granted on the own row), not write them (UPDATE is granted per column, and these are not among them).
-- - redeem_office_code(p_code): the only way in. Answers a status instead of raising, so a wrong code is counted:
--     ok                  linked; the trial is started (not used yet) or extended (running) to
--                         trial_started_at + trial_days; an ended trial is NOT restarted, a paying Pro is not touched
--     invalid_code        no active office with this code
--     office_already_set  the user is linked to another office (the same office again answers ok, changing nothing)
--     too_many_attempts   10 wrong codes today (Budapest day): codes cannot be guessed by trying
-- - get_my_office(): the linked office's name for the Settings card.
--
-- Idempotent (if not exists / create or replace). Rollback: drop the two functions, the two profiles columns, the
-- attempts table and the offices table (in this order).

create table if not exists public.offices (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  -- stored normalised (what redeem_office_code compares): A-Z and 0-9 only, upper case
  code text not null unique check (code ~ '^[A-Z0-9]{4,32}$'),
  trial_days integer not null default 60 check (trial_days between 1 and 365),
  active boolean not null default true,
  note text,
  created_at timestamptz not null default now()
);
alter table public.offices enable row level security;
revoke all on public.offices from public, anon, authenticated;
grant all on public.offices to service_role;

create table if not exists public.office_code_attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  wrong integer not null default 0,
  primary key (user_id, day)
);
alter table public.office_code_attempts enable row level security;
revoke all on public.office_code_attempts from public, anon, authenticated;
grant all on public.office_code_attempts to service_role;

alter table public.profiles add column if not exists office_id uuid references public.offices (id) on delete set null;
alter table public.profiles add column if not exists office_joined_at timestamptz;
create index if not exists profiles_office_id_idx on public.profiles (office_id) where office_id is not null;

create or replace function public.redeem_office_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'Europe/Budapest')::date;
  max_wrong constant integer := 10;
  normalised text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  wrong_today integer;
  office public.offices%rowtype;
  p record;
  new_end timestamptz;
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  select subscription_tier, office_id, trial_started_at, trial_ends_at into p
    from public.profiles where id = uid for update;
  if not found then
    raise exception 'no_profile' using errcode = 'P0001';
  end if;

  select wrong into wrong_today from public.office_code_attempts where user_id = uid and day = today;
  if coalesce(wrong_today, 0) >= max_wrong then
    return jsonb_build_object('status', 'too_many_attempts');
  end if;

  select * into office from public.offices where code = normalised and active;
  if not found then
    insert into public.office_code_attempts (user_id, day, wrong) values (uid, today, 1)
      on conflict (user_id, day) do update set wrong = public.office_code_attempts.wrong + 1;
    return jsonb_build_object('status', 'invalid_code');
  end if;

  if p.office_id is not null and p.office_id <> office.id then
    return jsonb_build_object('status', 'office_already_set');
  end if;
  if p.office_id = office.id then
    return jsonb_build_object('status', 'ok', 'office_name', office.name, 'trial_ends_at', p.trial_ends_at);
  end if;

  new_end := p.trial_ends_at;
  if coalesce(p.subscription_tier, 'free') <> 'pro' then
    if p.trial_started_at is null then
      new_end := now() + make_interval(days => office.trial_days);
      update public.profiles set trial_started_at = now(), trial_ends_at = new_end where id = uid;
    elsif p.trial_ends_at > now() and p.trial_started_at + make_interval(days => office.trial_days) > p.trial_ends_at then
      new_end := p.trial_started_at + make_interval(days => office.trial_days);
      update public.profiles set trial_ends_at = new_end where id = uid;
    end if;
  end if;
  update public.profiles set office_id = office.id, office_joined_at = now() where id = uid;
  return jsonb_build_object('status', 'ok', 'office_name', office.name, 'trial_ends_at', new_end);
end
$$;

revoke all on function public.redeem_office_code(text) from public, anon;
grant execute on function public.redeem_office_code(text) to authenticated;

create or replace function public.get_my_office()
returns table (name text, joined_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select o.name, p.office_joined_at
    from public.profiles p join public.offices o on o.id = p.office_id
   where p.id = auth.uid()
$$;

revoke all on function public.get_my_office() from public, anon;
grant execute on function public.get_my_office() to authenticated;
