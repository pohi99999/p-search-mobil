// Reports on AI-written content (Marveen 13740), checked in PGlite (in-process Postgres, no network, no live database)
// with the real migration file: a user adds a report about themselves and nothing else, the closed lists and lengths,
// the 6-month retention, and the cascade on account deletion.
//
// Run: npm run test:sql
// To see the tests fail without the migration: PGLITE_SKIP_MIGRATIONS=20261224120000 npm run test:sql
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const VERSION = '20261224120000';
const MIGRATION = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations', `${VERSION}_ai_reports.sql`),
  'utf8',
);
const SKIP = (process.env.PGLITE_SKIP_MIGRATIONS ?? '').split(',').map((s) => s.trim()).includes(VERSION);

// Ids are generated per run.
const USER = randomUUID();
const OTHER = randomUUID();
const PLAN = randomUUID();

const ROLES = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  -- as on Supabase: whatever a migration creates is open to these roles until the migration takes it back
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create table auth.users (id uuid primary key);
`;
// Only what the migration calls of pg_cron: the job list, schedule by name and unschedule by name.
const CRON = `
  create schema cron;
  create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$
    insert into cron.job (jobname, schedule, command) values (n, s, c) returning jobid
  $$;
  create function cron.unschedule(n text) returns boolean language sql as $$
    delete from cron.job where jobname = n returning true
  $$;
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

/** Adds a report the way the app does: only the columns it was given. */
function report(row, { role = 'authenticated', sub = USER } = {}) {
  const full = { user_id: USER, surface: 'copilot', reason: 'wrong', reported_text: 'A határidő tegnap volt.', ...row };
  const keys = Object.keys(full).filter((k) => full[k] !== undefined);
  return as(role, sub, `insert into public.ai_reports (${keys.join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')})`, keys.map((k) => full[k]));
}
const rows = async () => (await db.query('select * from public.ai_reports order by id')).rows;
const refused = (code) => (e) => e.code === code;
const DENIED = '42501';
const CHECK = '23514';

before(async () => {
  db = new PGlite();
  await db.exec(ROLES + CRON);
  for (const id of [USER, OTHER]) await db.query('insert into auth.users (id) values ($1)', [id]);
  if (!SKIP) await db.exec(MIGRATION);
});
beforeEach(async () => { await db.exec('delete from public.ai_reports'); });
after(async () => { await db.close(); });

test('a user reports a chat answer, with the answer and a note', async () => {
  await report({ note: 'Rossz dátumot írt.', app_version: '1.0.0 (27)', platform: 'android' });
  const [r] = await rows();
  assert.equal(r.user_id, USER);
  assert.equal(r.reported_text, 'A határidő tegnap volt.');
  assert.equal(r.note, 'Rossz dátumot írt.');
  assert.ok(Math.abs(Date.now() - r.created_at.getTime()) < 60_000);
});

test('a plan, a document and a recommendation are reported by id, without their text', async () => {
  for (const surface of ['action_plan', 'document', 'recommendation']) {
    await report({ surface, reported_text: undefined, plan_id: PLAN });
    await assert.rejects(report({ surface, plan_id: PLAN }), refused(CHECK), `${surface} with a text`);
  }
  assert.equal((await rows()).length, 3);
});

test('a chat report without the answer is refused: there would be nothing to look at', async () => {
  await assert.rejects(report({ reported_text: undefined }), refused(CHECK));
});

test('nobody reports in the name of somebody else, and anon not at all', async () => {
  await assert.rejects(report({ user_id: OTHER }), refused(DENIED));
  await assert.rejects(report({}, { role: 'anon', sub: null }), refused(DENIED));
  assert.equal((await rows()).length, 0);
});

test('reports cannot be read, changed or deleted through the app, not even one\'s own', async () => {
  await report({});
  for (const role of ['authenticated', 'anon']) {
    await assert.rejects(as(role, USER, 'select * from public.ai_reports'), refused(DENIED), `${role} select`);
    await assert.rejects(as(role, USER, `update public.ai_reports set note = 'x'`), refused(DENIED), `${role} update`);
    await assert.rejects(as(role, USER, 'delete from public.ai_reports'), refused(DENIED), `${role} delete`);
  }
  assert.equal((await as('service_role', null, 'select * from public.ai_reports')).rows.length, 1);
});

test('the sender cannot date a report', async () => {
  await assert.rejects(report({ created_at: '2099-01-01' }), refused(DENIED));
});

test('closed lists and lengths', async () => {
  await assert.rejects(report({ surface: 'profile' }), refused(CHECK));
  await assert.rejects(report({ reason: 'x' }), refused(CHECK));
  await assert.rejects(report({ note: '' }), refused(CHECK));
  await assert.rejects(report({ note: 'a'.repeat(501) }), refused(CHECK));
  await assert.rejects(report({ reported_text: 'a'.repeat(4001) }), refused(CHECK));
  await report({ note: 'a'.repeat(500), reported_text: 'a'.repeat(4000) });
});

test('the daily job removes what is older than 6 months, and only that; the app cannot run it', async () => {
  await db.query(
    `insert into public.ai_reports (user_id, surface, reason, created_at) values
       ($1, 'document', 'other', now() - interval '6 months 1 day'), ($1, 'document', 'wrong', now() - interval '6 months' + interval '1 day')`,
    [USER],
  );
  await assert.rejects(as('authenticated', USER, 'select public.purge_old_ai_reports()'), refused(DENIED));
  const { rows: jobs } = await db.query(`select command from cron.job where jobname = 'p-search-purge-old-ai-reports'`);
  assert.equal(jobs.length, 1);
  await db.exec(jobs[0].command);
  assert.deepEqual((await rows()).map((r) => r.reason), ['wrong']);
});

test('deleting the account deletes its reports, not the others\'', async () => {
  const gone = randomUUID();
  await db.query('insert into auth.users (id) values ($1)', [gone]);
  await report({ user_id: gone }, { sub: gone });
  await report({});
  await db.query('delete from auth.users where id = $1', [gone]);
  assert.deepEqual((await rows()).map((r) => r.user_id), [USER]);
});

test('running the migration again leaves one job and keeps the reports', async () => {
  await report({});
  await db.exec(MIGRATION);
  const { rows: jobs } = await db.query(`select 1 from cron.job where jobname = 'p-search-purge-old-ai-reports'`);
  assert.equal(jobs.length, 1);
  assert.equal((await rows()).length, 1);
});

test('without pg_cron the migration fails: the promised retention would not exist', async () => {
  const bare = new PGlite();
  await bare.exec(ROLES);
  await assert.rejects(bare.exec(MIGRATION), /pg_cron is not available/);
  await bare.close();
});
