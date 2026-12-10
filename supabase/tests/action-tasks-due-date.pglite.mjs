// action_tasks.due_date (P-Search round 12-09, proposal 3), checked in PGlite (in-process Postgres, no network, no
// live database) with the real migration file: the column takes a calendar day or null, rejects a non-date, existing
// rows keep null, and the migration can be replayed.
//
// Run: npm run test:sql
// To see the tests fail without the migration: PGLITE_SKIP_MIGRATIONS=20261205160000 npm run test:sql
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const VERSION = '20261205160000';
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const MIGRATION = readFileSync(join(dir, `${VERSION}_action_tasks_due_date.sql`), 'utf8');
const SKIP = (process.env.PGLITE_SKIP_MIGRATIONS ?? '').split(',').map((s) => s.trim()).includes(VERSION);

// action_tasks as it is live (read from the PostgREST OpenAPI on 2026-12-05; the table predates the migrations).
const FIXTURE = `
  create table public.action_tasks (
    id uuid primary key default gen_random_uuid(),
    plan_id uuid,
    title text not null,
    description text,
    status text not null default 'todo',
    order_index integer not null default 0,
    created_at timestamptz not null default timezone('utc', now()),
    updated_at timestamptz not null default timezone('utc', now())
  );
`;

const PLAN = randomUUID();
let db;

before(async () => {
  db = new PGlite();
  await db.exec(FIXTURE);
  // a task from before the migration
  await db.query(`insert into public.action_tasks (plan_id, title, order_index) values ($1, 'régi lépés', 1)`, [PLAN]);
  if (!SKIP) await db.exec(MIGRATION);
});

after(async () => {
  await db?.close();
});

test('a task takes a due day, and null', async () => {
  await db.query(
    `insert into public.action_tasks (plan_id, title, order_index, due_date) values ($1, 'datumos', 2, '2026-12-20'), ($1, 'datum nelkul', 3, null)`,
    [PLAN],
  );
  const { rows } = await db.query(`select title, due_date::text as due from public.action_tasks where plan_id = $1 order by order_index`, [PLAN]);
  assert.deepEqual(rows.map((r) => [r.title, r.due]), [['régi lépés', null], ['datumos', '2026-12-20'], ['datum nelkul', null]]);
});

test('a non-date or an impossible date is rejected', async () => {
  await assert.rejects(db.query(`insert into public.action_tasks (title, due_date) values ('x', 'jövő héten')`), /invalid input syntax for type date/);
  await assert.rejects(db.query(`insert into public.action_tasks (title, due_date) values ('x', '2026-02-30')`), /out of range/);
});

test('the migration can be replayed', async () => {
  await db.exec(MIGRATION);
  const { rows } = await db.query(
    `select data_type from information_schema.columns where table_schema = 'public' and table_name = 'action_tasks' and column_name = 'due_date'`,
  );
  assert.deepEqual(rows, [{ data_type: 'date' }]);
});

// --- two users, with the real policies (2026-12-10): the new column opens nothing to anybody else ---------------

const policyFile = (name) => readFileSync(join(dir, name), 'utf8');
const ROLLBACK = /^--\s+(alter table public\.action_tasks drop column if exists due_date;)$/m.exec(MIGRATION)?.[1];

async function twoUsers() {
  const pg = new PGlite();
  await pg.exec(`
    create role anon nologin noinherit;
    create role authenticated nologin noinherit;
    grant usage on schema public to anon, authenticated;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table public.business_profiles (id uuid primary key default gen_random_uuid(), user_id uuid not null);
    alter table public.business_profiles enable row level security;
    create policy own on public.business_profiles using (user_id = (select auth.uid()));
    create table public.action_plans (id uuid primary key default gen_random_uuid(), business_profile_id uuid references public.business_profiles (id));
  `);
  await pg.exec(FIXTURE);
  await pg.exec(policyFile('20260618102839_action_tasks_rls.sql'));
  await pg.exec(policyFile('20260813120000_action_plans_rls.sql'));
  await pg.exec('grant select, insert, update, delete on all tables in schema public to anon, authenticated;');
  if (!SKIP) await pg.exec(MIGRATION);
  const user = async () => {
    const id = randomUUID();
    const biz = (await pg.query('insert into public.business_profiles (user_id) values ($1) returning id', [id])).rows[0].id;
    const plan = (await pg.query('insert into public.action_plans (business_profile_id) values ($1) returning id', [biz])).rows[0].id;
    await pg.query(`insert into public.action_tasks (plan_id, title, due_date) values ($1, 'lépés', '2026-12-20')`, [plan]);
    return { id, plan };
  };
  const as = async (role, sub, sql, params = []) => {
    await pg.exec(`set role ${role}`);
    await pg.query(`select set_config('request.jwt.claim.sub', $1, false)`, [sub ?? '']);
    try {
      return await pg.query(sql, params);
    } finally {
      await pg.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
    }
  };
  return { pg, as, a: await user(), b: await user() };
}

test('each user reads and changes the due dates of their own steps only', async () => {
  const { pg, as, a, b } = await twoUsers();
  try {
    const read = async (role, sub) => (await as(role, sub, 'select plan_id, due_date::text as due from public.action_tasks')).rows;
    assert.deepEqual(await read('authenticated', a.id), [{ plan_id: a.plan, due: '2026-12-20' }]);
    assert.deepEqual(await read('authenticated', b.id), [{ plan_id: b.plan, due: '2026-12-20' }]);
    assert.deepEqual(await read('anon', null), []);

    const move = (sub, plan) => as('authenticated', sub, `update public.action_tasks set due_date = '2027-01-10' where plan_id = $1`, [plan]);
    assert.equal((await move(a.id, b.plan)).affectedRows, 0);
    assert.equal((await move(a.id, a.plan)).affectedRows, 1);
    await assert.rejects(
      as('authenticated', a.id, `insert into public.action_tasks (plan_id, title, due_date) values ($1, 'idegen', '2026-12-21')`, [b.plan]),
      /row-level security/,
    );
    const { rows } = await pg.query('select plan_id, due_date::text as due from public.action_tasks');
    assert.deepEqual(Object.fromEntries(rows.map((r) => [r.plan_id, r.due])), { [a.plan]: '2027-01-10', [b.plan]: '2026-12-20' });
  } finally {
    await pg.close();
  }
});

test('the rollback in the header removes the column and keeps the steps; the migration can come back after it', async () => {
  const { pg } = await twoUsers();
  try {
    assert.ok(ROLLBACK, 'the header names the rollback');
    await pg.exec(ROLLBACK);
    const cols = async () => (await pg.query(`select 1 from information_schema.columns where table_name = 'action_tasks' and column_name = 'due_date'`)).rows.length;
    assert.equal(await cols(), 0);
    assert.equal((await pg.query('select title from public.action_tasks')).rows.length, 2);
    await pg.exec(MIGRATION);
    assert.equal(await cols(), 1);
  } finally {
    await pg.close();
  }
});
