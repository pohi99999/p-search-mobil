// Reminder e-mails' send log (round 12-09, proposal 2), checked in PGlite with the real migration file: the API
// roles cannot touch it (even with Supabase's default "grant all on new tables"), each reminder can be recorded once,
// only the known kinds, a deleted user's rows go with them, and the migration replays without pg_cron.
//
// Run: npm run test:sql
// To see the tests fail without the migration: PGLITE_SKIP_MIGRATIONS=20261205170000 npm run test:sql
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const VERSION = '20261205170000';
const MIGRATION = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations', `${VERSION}_email_reminders.sql`), 'utf8');
const SKIP = (process.env.PGLITE_SKIP_MIGRATIONS ?? '').split(',').map((s) => s.trim()).includes(VERSION);

const ME = randomUUID();
const GONE = randomUUID();

// The roles, and Supabase's default privileges on new public tables (all to the API roles): the migration must revoke.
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
const denied = (e) => /permission denied/.test(String(e.message));

before(async () => {
  db = new PGlite();
  await db.exec(FIXTURE);
  await db.query('insert into auth.users (id) values ($1), ($2)', [ME, GONE]);
  if (!SKIP) await db.exec(MIGRATION);
});

after(async () => {
  await db.close();
});

test('the service role records a reminder; the same reminder twice is rejected', async () => {
  await as('service_role', null, `insert into public.email_reminders_sent (user_id, kind, ref) values ($1, 'deadline_14', 'g1:2026-12-19')`, [ME]);
  await assert.rejects(
    as('service_role', null, `insert into public.email_reminders_sent (user_id, kind, ref) values ($1, 'deadline_14', 'g1:2026-12-19')`, [ME]),
    /duplicate key/,
  );
  // the same grant's 3-day reminder is another row
  await as('service_role', null, `insert into public.email_reminders_sent (user_id, kind, ref) values ($1, 'deadline_3', 'g1:2026-12-19')`, [ME]);
});

// Ellenőr 10566: a key on (user_id, kind) alone would pass the test above, and then a second followed grant, or a moved
// deadline, could never be recorded. The rows here are the same kind with different refs.
test('two grants, or a moved deadline, are separate rows of the same kind; RLS stays on behind the revoke', async () => {
  for (const ref of ['g2:2026-12-19', 'g3:2026-12-19', 'g2:2026-12-20']) {
    await as('service_role', null, `insert into public.email_reminders_sent (user_id, kind, ref) values ($1, 'deadline_14', $2)`, [ME, ref]);
  }
  const { rows } = await db.query(`select relrowsecurity from pg_class where oid = 'public.email_reminders_sent'::regclass`);
  assert.equal(rows[0].relrowsecurity, true);
});

test('only the known kinds', async () => {
  await assert.rejects(
    as('service_role', null, `insert into public.email_reminders_sent (user_id, kind, ref) values ($1, 'marketing', 'x')`, [ME]),
    /check constraint/,
  );
});

test('the app cannot read or write it, not even its own rows', async () => {
  for (const role of ['anon', 'authenticated']) {
    await assert.rejects(as(role, ME, 'select * from public.email_reminders_sent'), denied, `${role} select`);
    await assert.rejects(
      as(role, ME, `insert into public.email_reminders_sent (user_id, kind, ref) values ($1, 'trial_end', '2026-12-07')`, [ME]),
      denied,
      `${role} insert`,
    );
    await assert.rejects(as(role, ME, 'delete from public.email_reminders_sent'), denied, `${role} delete`);
  }
});

test('a deleted user takes their rows', async () => {
  await as('service_role', null, `insert into public.email_reminders_sent (user_id, kind, ref) values ($1, 'trial_end', '2026-12-07')`, [GONE]);
  await db.query('delete from auth.users where id = $1', [GONE]);
  const { rows } = await db.query('select count(*)::int as n from public.email_reminders_sent where user_id = $1', [GONE]);
  assert.equal(rows[0].n, 0);
});

test('without pg_cron the migration skips the schedule and still applies; it can be replayed', async () => {
  await db.exec(MIGRATION);
  const { rows } = await db.query(`select count(*)::int as n from public.email_reminders_sent where user_id = $1`, [ME]);
  assert.equal(rows[0].n, 5, 'replay keeps the rows');
});
