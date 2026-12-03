// The 14-day Pro trial on our own server (P-Search round 12-03, route B), checked in PGlite (in-process Postgres, no
// network, no live database) with the real migration files: start_pro_trial() once per account, the client cannot
// write or extend its own trial, and every SQL Pro check (search cap, chat cap, follow limit) counts a running
// trial as Pro and an ended one as free.
//
// Run: npm run test:sql
// To see the tests fail without the migration: PGLITE_SKIP_MIGRATIONS=20261203120000 npm run test:sql
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const VERSION = '20261203120000';
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const read = (name) => readFileSync(join(dir, name), 'utf8');
const MIGRATION = read(`${VERSION}_pro_trial.sql`);
// The functions the trial migration redefines, as they are on master: so "without the migration" is the old rule.
const BEFORE = [
  '20260912150000_daily_search_cap.sql',
  '20261025130000_daily_chat_cap.sql',
  '20261125120000_followed_grants.sql',
];
const SKIP = (process.env.PGLITE_SKIP_MIGRATIONS ?? '').split(',').map((s) => s.trim()).includes(VERSION);

const FREE = randomUUID();
const PRO = randomUUID();
const TRIAL = randomUUID();
const ENDED = randomUUID();
const NO_PROFILE = randomUUID();
const GRANTS = Array.from({ length: 5 }, () => randomUUID());

// The profiles columns the real schema has for these functions, and the API grants as they are live:
// SELECT on the table + RLS on the own row, UPDATE only on the columns the app edits, no INSERT.
const FIXTURE = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  grant usage on schema public to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create table auth.users (id uuid primary key);

  create table public.profiles (
    id uuid primary key references auth.users (id) on delete cascade,
    subscription_tier text not null default 'free',
    full_name text,
    daily_search_count integer not null default 0,
    daily_search_date date
  );
  alter table public.profiles enable row level security;
  create policy "own profile" on public.profiles for select to authenticated using ((select auth.uid()) = id);
  create policy "own profile update" on public.profiles for update to authenticated using ((select auth.uid()) = id);
  grant select on public.profiles to authenticated;
  grant update (full_name) on public.profiles to authenticated;
  grant all on public.profiles to service_role;
  create table public.grants (id uuid primary key, title text not null default 'x');
`;

let db;

async function as(role, sub, sql, params = []) {
  await db.exec(`set role ${role}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [sub ?? '']);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

const startTrial = (sub) => as('authenticated', sub, 'select public.start_pro_trial() as ends');
const profile = async (id) =>
  (await db.query('select subscription_tier, trial_started_at, trial_ends_at from public.profiles where id = $1', [id])).rows[0];
const consume = async (fn, user, cap = 3) =>
  (await as('service_role', null, `select allowed, used from public.${fn}($1, $2)`, [user, cap])).rows[0];
const follow = (user, grant) =>
  as('authenticated', user, `insert into public.followed_grants (user_id, grant_id, match_snapshot) values ($1, $2, '{}')`, [user, grant]);
const p0001 = (word) => (e) => e.code === 'P0001' && new RegExp(word).test(e.message);

before(async () => {
  db = new PGlite();
  await db.exec(FIXTURE);
  for (const m of BEFORE) await db.exec(read(m));
  for (const id of [FREE, PRO, TRIAL, ENDED, NO_PROFILE]) await db.query('insert into auth.users (id) values ($1)', [id]);
  await db.query(
    `insert into public.profiles (id, subscription_tier) values ($1, 'free'), ($2, 'pro'), ($3, 'free'), ($4, 'free')`,
    [FREE, PRO, TRIAL, ENDED],
  );
  for (const g of GRANTS) await db.query('insert into public.grants (id) values ($1)', [g]);
  if (!SKIP) await db.exec(MIGRATION);
});

after(async () => {
  await db.close();
});

test('start_pro_trial: a free account starts it once, for 14 days from now', async () => {
  const { rows } = await startTrial(TRIAL);
  const ends = new Date(rows[0].ends).getTime();
  const expected = Date.now() + 14 * 24 * 3600 * 1000;
  assert.ok(Math.abs(ends - expected) < 60_000, `ends ${rows[0].ends}`);
  const p = await profile(TRIAL);
  assert.ok(p.trial_started_at);
  assert.equal(new Date(p.trial_ends_at).getTime(), ends);
  assert.equal(p.subscription_tier, 'free', 'the trial does not touch subscription_tier (the webhook owns it)');
});

test('start_pro_trial: a second start is refused (trial_used) and does not move the end', async () => {
  const before = (await profile(TRIAL)).trial_ends_at;
  await assert.rejects(startTrial(TRIAL), p0001('trial_used'));
  assert.equal((await profile(TRIAL)).trial_ends_at.getTime(), before.getTime());
});

test('start_pro_trial: also refused after the trial has ended (once per account)', async () => {
  await startTrial(ENDED);
  await db.query(`update public.profiles set trial_ends_at = now() - interval '1 minute' where id = $1`, [ENDED]);
  await assert.rejects(startTrial(ENDED), p0001('trial_used'));
});

test('start_pro_trial: a Pro account is refused (already_pro) and gets no trial', async () => {
  await assert.rejects(startTrial(PRO), p0001('already_pro'));
  assert.equal((await profile(PRO)).trial_started_at, null);
});

test('start_pro_trial: no JWT (not_signed_in), no profile row (no_profile), and anon may not call it', async () => {
  await assert.rejects(startTrial(null), p0001('not_signed_in'));
  await assert.rejects(startTrial(NO_PROFILE), p0001('no_profile'));
  await assert.rejects(as('anon', null, 'select public.start_pro_trial()'), (e) => /permission denied/.test(e.message));
});

test('the app cannot write its own trial: no UPDATE of trial_started_at / trial_ends_at, no INSERT', async () => {
  await assert.rejects(
    as('authenticated', FREE, `update public.profiles set trial_ends_at = now() + interval '1 year' where id = $1`, [FREE]),
    (e) => /permission denied/.test(e.message),
  );
  await assert.rejects(
    as('authenticated', ENDED, `update public.profiles set trial_started_at = null where id = $1`, [ENDED]),
    (e) => /permission denied/.test(e.message),
  );
  assert.equal((await profile(FREE)).trial_ends_at, null);
  await assert.rejects(
    as('authenticated', NO_PROFILE, `insert into public.profiles (id, trial_ends_at) values ($1, now() + interval '1 year')`, [NO_PROFILE]),
    (e) => /permission denied/.test(e.message),
  );
  // The app's own column is still editable (the grant is unchanged).
  await as('authenticated', FREE, `update public.profiles set full_name = 'x' where id = $1`, [FREE]);
});

test('the app reads its own trial end (SELECT on the own row), not someone else\'s', async () => {
  const own = await as('authenticated', TRIAL, 'select id, trial_ends_at from public.profiles');
  assert.deepEqual(own.rows.map((r) => r.id), [TRIAL]);
  assert.ok(own.rows[0].trial_ends_at);
});

for (const fn of ['consume_daily_search', 'consume_daily_chat']) {
  test(`${fn}: a running trial is Pro (always allowed, not counted); free and an ended trial stop at the cap`, async () => {
    for (let i = 0; i < 5; i++) assert.equal((await consume(fn, TRIAL)).allowed, true);
    assert.equal((await consume(fn, TRIAL)).used, 0);
    for (const user of [FREE, ENDED]) {
      for (let i = 0; i < 3; i++) assert.equal((await consume(fn, user)).allowed, true);
      assert.deepEqual(await consume(fn, user), { allowed: false, used: 3 });
    }
    assert.equal((await consume(fn, PRO)).allowed, true);
  });
}

test('the follow limit: a running trial follows more than 3, an ended trial stops at 3', async () => {
  for (const g of GRANTS) await follow(TRIAL, g);
  for (const g of GRANTS.slice(0, 3)) await follow(ENDED, g);
  await assert.rejects(follow(ENDED, GRANTS[3]), p0001('follow_limit'));
});

test('has_pro: pro, or a trial end in the future; null and past ends are free', async () => {
  const q = async (tier, ends) => (await db.query('select public.has_pro($1, $2) as v', [tier, ends])).rows[0].v;
  assert.equal(await q('pro', null), true);
  assert.equal(await q('free', new Date(Date.now() + 3600_000)), true);
  assert.equal(await q('free', new Date(Date.now() - 1000)), false);
  assert.equal(await q('free', null), false);
  assert.equal(await q(null, null), false);
  assert.equal(await q('PRO', null), false);
});

test('the migration can be replayed (and the running trial survives it)', async () => {
  const before = (await profile(TRIAL)).trial_ends_at;
  await db.exec(MIGRATION);
  assert.equal((await profile(TRIAL)).trial_ends_at.getTime(), before.getTime());
  assert.equal((await consume('consume_daily_search', TRIAL)).allowed, true);
});
