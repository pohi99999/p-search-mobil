// Who can read a stored action plan (P1, 12-29), checked in PGlite (in-process Postgres, no network, no live database)
// with the two real migration files: the owner reads the plan and its steps whatever the subscription tier is (so a plan
// made during the trial stays readable after it), and nobody else's account reads or changes them.
//
// Run: npm run test:sql
// To see the tests fail without the rules: PGLITE_SKIP_MIGRATIONS=20260813120000,20260618102839 npm run test:sql
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS = [
  ['20260618102839', 'action_tasks_rls'],
  ['20260813120000', 'action_plans_rls'],
];
const SKIPPED = (process.env.PGLITE_SKIP_MIGRATIONS ?? '').split(',').map((s) => s.trim());
const read = ([version, name]) =>
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations', `${version}_${name}.sql`), 'utf8');

// Ids are generated per run.
const OWNER = randomUUID(); // the trial is over: a free account that has a plan
const OTHER_FREE = randomUUID();
const OTHER_PRO = randomUUID();
const [OWNER_BP, FREE_BP, PRO_BP] = [randomUUID(), randomUUID(), randomUUID()];
const [OWNER_PLAN, PRO_PLAN] = [randomUUID(), randomUUID()];
const [OWNER_TASK, PRO_TASK] = [randomUUID(), randomUUID()];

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

  create table public.profiles (id uuid primary key references auth.users (id) on delete cascade, subscription_tier text not null default 'free');
  create table public.business_profiles (id uuid primary key, user_id uuid not null references auth.users (id) on delete cascade);
  create table public.action_plans (id uuid primary key, business_profile_id uuid not null references public.business_profiles (id) on delete cascade, match_id uuid, title text not null default 'x');
  create table public.action_tasks (id uuid primary key, plan_id uuid not null references public.action_plans (id) on delete cascade, title text not null default 'x', status text not null default 'todo');
  alter table public.business_profiles enable row level security;
  create policy "own company" on public.business_profiles for select using (user_id = (select auth.uid()));
  grant select, insert, update, delete on public.profiles, public.business_profiles, public.action_plans, public.action_tasks to anon, authenticated, service_role;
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

const plansOf = async (sub, role = 'authenticated') => (await as(role, sub, 'select id from public.action_plans order by id')).rows.map((r) => r.id);
const tasksOf = async (sub, role = 'authenticated') => (await as(role, sub, 'select id from public.action_tasks order by id')).rows.map((r) => r.id);
const statusOf = async (task) => (await db.query('select status from public.action_tasks where id = $1', [task])).rows[0].status;

before(async () => {
  db = new PGlite();
  await db.exec(FIXTURE);
  for (const id of [OWNER, OTHER_FREE, OTHER_PRO]) await db.query('insert into auth.users (id) values ($1)', [id]);
  await db.query(`insert into public.profiles (id, subscription_tier) values ($1, 'free'), ($2, 'free'), ($3, 'pro')`, [OWNER, OTHER_FREE, OTHER_PRO]);
  await db.query('insert into public.business_profiles (id, user_id) values ($1, $2), ($3, $4), ($5, $6)', [OWNER_BP, OWNER, FREE_BP, OTHER_FREE, PRO_BP, OTHER_PRO]);
  await db.query('insert into public.action_plans (id, business_profile_id) values ($1, $2), ($3, $4)', [OWNER_PLAN, OWNER_BP, PRO_PLAN, PRO_BP]);
  await db.query('insert into public.action_tasks (id, plan_id) values ($1, $2), ($3, $4)', [OWNER_TASK, OWNER_PLAN, PRO_TASK, PRO_PLAN]);
  for (const m of MIGRATIONS) if (!SKIPPED.includes(m[0])) await db.exec(read(m));
});

after(async () => {
  await db.close();
});

test('a free account reads the plan it made earlier, and its steps: the tier is not asked', async () => {
  assert.deepEqual(await plansOf(OWNER), [OWNER_PLAN]);
  assert.deepEqual(await tasksOf(OWNER), [OWNER_TASK]);
});

test('another account reads no plan and no step of it, free or Pro, by id either', async () => {
  for (const other of [OTHER_FREE, OTHER_PRO]) {
    assert.ok(!(await plansOf(other)).includes(OWNER_PLAN));
    assert.ok(!(await tasksOf(other)).includes(OWNER_TASK));
    assert.equal((await as('authenticated', other, 'select id from public.action_plans where id = $1', [OWNER_PLAN])).rows.length, 0);
    assert.equal((await as('authenticated', other, 'select id from public.action_tasks where plan_id = $1', [OWNER_PLAN])).rows.length, 0);
  }
  assert.deepEqual(await plansOf(OTHER_FREE), []);
  assert.deepEqual(await plansOf(OTHER_PRO), [PRO_PLAN]);
});

test('a visitor who is not signed in reads nothing', async () => {
  assert.deepEqual(await plansOf(null, 'anon'), []);
  assert.deepEqual(await tasksOf(null, 'anon'), []);
});

test('another account cannot tick a step of the plan, the owner can', async () => {
  const foreign = await as('authenticated', OTHER_PRO, `update public.action_tasks set status = 'done' where id = $1`, [OWNER_TASK]);
  assert.equal(foreign.affectedRows, 0);
  assert.equal(await statusOf(OWNER_TASK), 'todo');
  const own = await as('authenticated', OWNER, `update public.action_tasks set status = 'done' where id = $1`, [OWNER_TASK]);
  assert.equal(own.affectedRows, 1);
  assert.equal(await statusOf(OWNER_TASK), 'done');
});
