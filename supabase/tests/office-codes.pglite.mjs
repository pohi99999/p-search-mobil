// Office codes (round 12-09, proposal 7), checked in PGlite with the real migration file: a code links the user to the
// office and starts or extends the trial to trial_days, never restarts an ended one, never touches a paying Pro; wrong
// codes are counted and capped; the app cannot list offices or write the link itself.
//
// Run: npm run test:sql
// To see the tests fail without the migration: PGLITE_SKIP_MIGRATIONS=20261205180000 npm run test:sql
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const VERSION = '20261205180000';
const MIGRATION = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations', `${VERSION}_office_codes.sql`), 'utf8');
const SKIP = (process.env.PGLITE_SKIP_MIGRATIONS ?? '').split(',').map((s) => s.trim()).includes(VERSION);

const DAY = 24 * 3600 * 1000;
const U = Object.fromEntries(['fresh', 'running', 'ended', 'pro', 'other', 'guesser', 'reader'].map((k) => [k, randomUUID()]));

// profiles as live after the 12-03 trial migration: SELECT on the own row, UPDATE only on the columns the app edits;
// Supabase's default privileges grant everything on new public tables to the API roles, so the migration must revoke.
const FIXTURE = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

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
    trial_started_at timestamptz,
    trial_ends_at timestamptz
  );
  alter table public.profiles enable row level security;
  create policy "own profile" on public.profiles for select to authenticated using ((select auth.uid()) = id);
  create policy "own profile update" on public.profiles for update to authenticated using ((select auth.uid()) = id);
  revoke all on public.profiles from anon, authenticated;
  grant select on public.profiles to authenticated;
  grant update (full_name) on public.profiles to authenticated;
  grant all on public.profiles to service_role;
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
const redeem = async (user, code) => (await as('authenticated', user, 'select public.redeem_office_code($1) as r', [code])).rows[0].r;
const profile = async (id) =>
  (await db.query('select subscription_tier, trial_started_at, trial_ends_at, office_id, office_joined_at from public.profiles where id = $1', [id])).rows[0];
const near = (a, b, msg) => assert.ok(Math.abs(new Date(a).getTime() - b) < 60_000, `${msg}: ${a}`);
const denied = (e) => /permission denied/.test(String(e.message));
let KONYV;

before(async () => {
  db = new PGlite();
  await db.exec(FIXTURE);
  for (const id of Object.values(U)) await db.query('insert into auth.users (id) values ($1)', [id]);
  await db.query(`insert into public.profiles (id) values ($1), ($2), ($3), ($4), ($5), ($6)`, [U.fresh, U.running, U.ended, U.other, U.guesser, U.reader]);
  await db.query(`insert into public.profiles (id, subscription_tier) values ($1, 'pro')`, [U.pro]);
  // a standard 14-day trial started 3 days ago, and one that ended yesterday
  await db.query(`update public.profiles set trial_started_at = now() - interval '3 days', trial_ends_at = now() + interval '11 days' where id = $1`, [U.running]);
  await db.query(`update public.profiles set trial_started_at = now() - interval '15 days', trial_ends_at = now() - interval '1 day' where id = $1`, [U.ended]);
  if (!SKIP) {
    await db.exec(MIGRATION);
    KONYV = (await db.query(`insert into public.offices (name, code) values ('Teszt Könyvelőiroda', 'KONYV2026') returning id, trial_days`)).rows[0];
    await db.query(`insert into public.offices (name, code, trial_days) values ('Másik Iroda', 'MASIK30', 30)`);
    await db.query(`insert into public.offices (name, code, active) values ('Megszűnt Iroda', 'REGI2025', false)`);
  }
});

after(async () => {
  await db.close();
});

test('trial_days defaults to 60: the parameter Péter sets on 12-09', () => {
  assert.equal(KONYV.trial_days, 60);
});

test('a code that was never used starts the trial for trial_days and links the office; spaces, dashes, case do not matter', async () => {
  const r = await redeem(U.fresh, ' konyv-2026 ');
  assert.equal(r.status, 'ok');
  assert.equal(r.office_name, 'Teszt Könyvelőiroda');
  const p = await profile(U.fresh);
  near(p.trial_ends_at, Date.now() + 60 * DAY, 'ends in 60 days');
  near(p.trial_started_at, Date.now(), 'started now');
  near(r.trial_ends_at, Date.now() + 60 * DAY, 'answer');
  assert.equal(p.office_id, KONYV.id);
  assert.ok(p.office_joined_at);
});

test('a running standard trial is extended to trial_started_at + trial_days, not restarted', async () => {
  const before = await profile(U.running);
  assert.equal((await redeem(U.running, 'KONYV2026')).status, 'ok');
  const p = await profile(U.running);
  assert.equal(p.trial_started_at.getTime(), before.trial_started_at.getTime());
  near(p.trial_ends_at, before.trial_started_at.getTime() + 60 * DAY, 'started + 60');
});

test('an ended trial is not restarted, a paying Pro is not touched; both are still linked', async () => {
  const endedBefore = await profile(U.ended);
  assert.equal((await redeem(U.ended, 'KONYV2026')).status, 'ok');
  const ended = await profile(U.ended);
  assert.equal(ended.trial_ends_at.getTime(), endedBefore.trial_ends_at.getTime());
  assert.equal(ended.office_id, KONYV.id);

  assert.equal((await redeem(U.pro, 'KONYV2026')).status, 'ok');
  const pro = await profile(U.pro);
  assert.equal(pro.trial_started_at, null);
  assert.equal(pro.trial_ends_at, null);
  assert.equal(pro.office_id, KONYV.id);
});

test('the same office again changes nothing; another office is refused', async () => {
  const before = await profile(U.fresh);
  assert.equal((await redeem(U.fresh, 'KONYV2026')).status, 'ok');
  assert.deepEqual(await profile(U.fresh), before);
  assert.equal((await redeem(U.fresh, 'MASIK30')).status, 'office_already_set');
  assert.equal((await profile(U.fresh)).office_id, KONYV.id);
});

test('a wrong or inactive code links nothing and starts nothing', async () => {
  for (const code of ['NINCSILYEN', 'REGI2025', '', null]) {
    assert.equal((await redeem(U.other, code)).status, 'invalid_code', String(code));
  }
  const p = await profile(U.other);
  assert.equal(p.office_id, null);
  assert.equal(p.trial_started_at, null);
});

test('10 wrong codes a day, then even the right one is refused for the day', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await redeem(U.guesser, `ROSSZ${i}AA`)).status, 'invalid_code');
  assert.equal((await redeem(U.guesser, 'KONYV2026')).status, 'too_many_attempts');
  assert.equal((await profile(U.guesser)).office_id, null);
  await db.query(`update public.office_code_attempts set day = day - 1 where user_id = $1`, [U.guesser]);
  assert.equal((await redeem(U.guesser, 'KONYV2026')).status, 'ok', 'next day');
});

test('signed out: refused', async () => {
  await assert.rejects(as('authenticated', null, `select public.redeem_office_code('KONYV2026')`), /not_signed_in/);
  await assert.rejects(as('anon', null, `select public.redeem_office_code('KONYV2026')`), denied);
});

test('get_my_office: the own office name, nothing for an unlinked user', async () => {
  const mine = await as('authenticated', U.fresh, 'select * from public.get_my_office()');
  assert.equal(mine.rows[0].name, 'Teszt Könyvelőiroda');
  assert.equal((await as('authenticated', U.reader, 'select * from public.get_my_office()')).rows.length, 0);
});

test('the app cannot list offices or attempts, nor set its own office or trial', async () => {
  for (const role of ['anon', 'authenticated']) {
    await assert.rejects(as(role, U.reader, 'select code from public.offices'), denied, `${role} offices`);
    await assert.rejects(as(role, U.reader, 'select * from public.office_code_attempts'), denied, `${role} attempts`);
  }
  await assert.rejects(as('authenticated', U.reader, 'update public.profiles set office_id = $1 where id = $2', [KONYV.id, U.reader]), denied);
  await assert.rejects(as('authenticated', U.reader, `update public.profiles set trial_ends_at = now() + interval '1 year' where id = $1`, [U.reader]), denied);
  // its own row (with the office link) is readable
  assert.equal((await as('authenticated', U.fresh, 'select office_id from public.profiles where id = $1', [U.fresh])).rows[0].office_id, KONYV.id);
});

test('the migration replays', async () => {
  await db.exec(MIGRATION);
  assert.equal((await profile(U.fresh)).office_id, KONYV.id);
});
