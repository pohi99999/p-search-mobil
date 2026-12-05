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
