// What changed about a grant (migrations 20261210170000 and 170100) on a real Postgres engine (PGlite), after the real
// ingest migration: the moved deadline, the submission windows, the last successful load, who may read and write them (two users),
// and the rollback the migration's header describes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const sql = (name) => readFileSync(join(MIGRATIONS_DIR, name), 'utf8');
const INGEST = '20261113120000_grant_ingest_daily.sql';
const CHANGES = '20261210170000_grant_changes.sql';
const WINDOWS = '20261210170100_grant_windows_rows.sql';
const TWO_MORE = '20270101130000_grant_windows_two_calls.sql';

// The grants table, its updated_at trigger and its read policy as 20260618102838 made them (that file also needs
// pgvector); the API roles may only read it (20261104120000).
const FIXTURE = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  create table public.grants (
    id uuid primary key default gen_random_uuid(),
    title text not null, provider text, grant_type text,
    amount_min bigint default 0, amount_max bigint, deadline timestamptz,
    eligibility_criteria text, description text, source_url text,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now()
  );
  alter table public.grants enable row level security;
  create policy grants_read on public.grants for select to authenticated using (true);
  grant select on public.grants to authenticated;
  grant select, insert, update, delete on public.grants to service_role;
  insert into public.grants (title, source_url, deadline) values ('Régi sor', 'https://x/OLD', '2026-12-01T23:00:00Z');
`;

let db;
let first15;
const windows = async () => (await db.query('select * from public.grant_windows order by call_code, label')).rows;
const url = (code) => `https://x/${code}`;
const apply = async (insert, update = []) =>
  (await db.query(`select public.ingest_grants_apply($1::jsonb, $2::jsonb, '{}'::text[], now()) as r`, [JSON.stringify(insert), JSON.stringify(update)])).rows[0].r;
const row = async (code) => {
  const r = (await db.query('select deadline, previous_deadline, deadline_changed_at from public.grants where source_url = $1', [url(code)])).rows[0];
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === null ? null : new Date(v).toISOString()]));
};
const as = async (role, user, statement) => {
  await db.exec(`begin; set local role ${role}; select set_config('request.jwt.claims', '{"sub":"${user}"}', true);`);
  try { return (await db.query(statement)).rows; } finally { await db.exec('rollback'); }
};

before(async () => {
  db = new PGlite();
  await db.exec(FIXTURE);
  await db.exec(sql('20260912140000_grants_source_url_unique.sql'));
  await db.exec(sql('20261025141000_grants_source_closed_at.sql'));
  await db.exec(sql(INGEST));
  await db.exec(sql(CHANGES));
  await db.exec(sql(WINDOWS));
  await db.exec(sql(CHANGES)); // a replay changes nothing and does not fail
  await db.exec(sql(WINDOWS));
  first15 = await windows();
  await db.exec(sql(TWO_MORE));
  await db.exec(sql(TWO_MORE));
});
after(async () => { await db?.close(); });

test('the migration fills nothing in backwards', async () => {
  assert.deepEqual(await row('OLD'), { deadline: '2026-12-01T23:00:00.000Z', previous_deadline: null, deadline_changed_at: null });
});

test('a moved deadline keeps the one before it; the next move keeps the latest one', async () => {
  await apply([{ title: 'A', source_url: url('A'), deadline: '2026-12-01T23:00:00Z' }]);
  assert.equal((await row('A')).previous_deadline, null);
  assert.deepEqual(await apply([], [{ source_url: url('A'), deadline: '2027-03-09T23:00:00Z' }]), { inserted: 0, updated: 1, closed: 0 });
  const first = await row('A');
  assert.equal(first.deadline, '2027-03-09T23:00:00.000Z');
  assert.equal(first.previous_deadline, '2026-12-01T23:00:00.000Z');
  assert.ok(Math.abs(Date.parse(first.deadline_changed_at) - Date.now()) < 60_000);
  await apply([], [{ source_url: url('A'), deadline: '2027-04-30T22:00:00Z' }]);
  assert.equal((await row('A')).previous_deadline, '2027-03-09T23:00:00.000Z');
});

test('not a move: the same day an hour off, a reopened call, a first known deadline', async () => {
  await apply([
    { title: 'B', source_url: url('B'), deadline: '2026-12-30T23:00:00Z' },
    { title: 'N', source_url: url('N'), deadline: null },
  ]);
  await apply([], [{ source_url: url('B'), deadline: '2026-12-31T17:00:00Z' }]);
  await apply([], [{ source_url: url('B'), deadline: '2026-12-31T17:00:00Z' }]);
  await apply([], [{ source_url: url('N'), deadline: '2027-01-31T23:00:00Z' }]);
  const b = await row('B');
  assert.deepEqual([b.deadline, b.previous_deadline, b.deadline_changed_at], ['2026-12-31T17:00:00.000Z', null, null]);
  assert.deepEqual([(await row('N')).previous_deadline, (await row('N')).deadline_changed_at], [null, null]);
});

test('a call closed at the source is open again when the load updates it, and only that one', async () => {
  await apply([{ title: 'RE', source_url: url('RE'), deadline: '2027-01-31T23:00:00Z' }, { title: 'SH', source_url: url('SH'), deadline: '2027-01-31T23:00:00Z' }]);
  await db.query(`select public.ingest_grants_apply('[]'::jsonb, '[]'::jsonb, $1::text[], now())`, [[url('RE'), url('SH')]]);
  const closed = async () => (await db.query(`select title from public.grants where title in ('RE', 'SH') and source_closed_at is not null order by 1`, [])).rows.map((r) => r.title);
  assert.deepEqual(await closed(), ['RE', 'SH']);
  await apply([], [{ source_url: url('RE'), deadline: '2027-01-31T23:00:00Z' }]);
  assert.deepEqual(await closed(), ['SH']);
});

test('a deadline taken away at the source is a move too, and a later update keeps the record', async () => {
  await apply([{ title: 'C', source_url: url('C'), deadline: '2026-12-01T23:00:00Z' }]);
  await apply([], [{ source_url: url('C'), deadline: null }]);
  const moved = await row('C');
  assert.deepEqual([moved.deadline, moved.previous_deadline], [null, '2026-12-01T23:00:00.000Z']);
  await apply([], [{ source_url: url('C'), deadline: null }]);
  const later = await row('C');
  assert.deepEqual([later.previous_deadline, later.deadline_changed_at], [moved.previous_deadline, moved.deadline_changed_at]);
});

test('the windows: the two calls that were shown wrong, in Budapest time, each with its source', async () => {
  const of = async (code) => (await db.query(
    `select label, to_char(opens_at at time zone 'Europe/Budapest', 'YYYY-MM-DD HH24:MI') as o, to_char(closes_at at time zone 'Europe/Budapest', 'YYYY-MM-DD HH24:MI') as c, amount_min::int as m
       from public.grant_windows where call_code = $1 order by closes_at`, [code])).rows.map((r) => [r.label, r.o, r.c, r.m]);
  assert.deepEqual((await of('GINOP_PLUSZ-2.1.3-24')).slice(-2), [
    ['4. szakasz', '2026-12-01 09:00', '2027-02-02 12:00', 30000000],
    ['5. szakasz', '2027-04-02 09:00', '2027-05-04 12:00', 30000000],
  ]);
  assert.deepEqual(await of('KEHOP_PLUSZ-5.1.0-26'), [['folyamatos', '2027-02-01 00:00', '2027-10-31 23:59', 5000000]]);
  assert.deepEqual((await of('2025-1.1.1-BAY_VOUCHER')).map((r) => r[1]), [null, null]);
  const all = (await db.query(`select count(*)::int as n, count(distinct call_code)::int as calls, bool_and(quote <> '' and quote_page > 0 and document_url like 'https://www.palyazat.gov.hu/%') as sourced from public.grant_windows`)).rows[0];
  assert.deepEqual(all, { n: 17, calls: 11, sourced: true });
});

// Checked one by one against the calls' text (Ellenőr, 2026-12-10). A corrected row is corrected here too.
test('every window as it was checked', async () => {
  const day = (c) => `to_char(${c} at time zone 'Europe/Budapest', 'YYYY-MM-DD HH24:MI')`;
  const all = (await db.query(`select concat_ws(' | ', call_code, label, coalesce(${day('opens_at')}, '?'), ${day('closes_at')}, amount_min / 1000000, amount_max / 1000000) as w
    from public.grant_windows order by call_code collate "C", closes_at, label`)).rows.map((r) => r.w);
  assert.deepEqual(all, [
    '2025-1.1.1-BAY_VOUCHER | 1. értékelési határnap | ? | 2026-12-02 23:59 | 50 | 100',
    '2025-1.1.1-BAY_VOUCHER | 2. értékelési határnap | ? | 2027-03-11 16:00 | 50 | 100',
    'DIMOP_PLUSZ-1.2.3/A-24 | folyamatos | 2024-12-05 00:00 | 2027-06-30 23:59 | 3 | 20',
    'DIMOP_PLUSZ-1.2.3/B-24 | folyamatos | 2024-12-05 00:00 | 2027-06-30 23:59 | 20 | 200',
    'GINOP_PLUSZ-1.1.5-24 | 7. szakasz | 2027-01-12 09:00 | 2027-01-26 15:00',
    'GINOP_PLUSZ-1.4.3-24 | "B" forgóeszköz hitelcél | 2025-07-15 00:00 | 2026-03-31 23:59 | 1 | 50',
    'GINOP_PLUSZ-1.4.3-24 | "A" beruházási hitelcél | 2024-04-30 00:00 | 2027-06-30 23:59 | 5 | 250',
    'GINOP_PLUSZ-1.4.4-24 | folyamatos | ? | 2027-06-30 23:59 | 5 | 250',
    'GINOP_PLUSZ-1.4.5-25 | folyamatos | 2025-06-23 00:00 | 2027-06-30 23:59 | 150 | 1000',
    'GINOP_PLUSZ-2.1.3-24 | 1. szakasz | 2024-11-04 17:00 | 2024-11-12 12:00 | 20 | 50',
    'GINOP_PLUSZ-2.1.3-24 | 2. szakasz | 2025-03-25 09:00 | 2025-05-08 12:00 | 20 | 50',
    'GINOP_PLUSZ-2.1.3-24 | 3. szakasz | 2025-09-09 09:00 | 2025-09-23 12:00 | 20 | 50',
    'GINOP_PLUSZ-2.1.3-24 | 4. szakasz | 2026-12-01 09:00 | 2027-02-02 12:00 | 30 | 100',
    'GINOP_PLUSZ-2.1.3-24 | 5. szakasz | 2027-04-02 09:00 | 2027-05-04 12:00 | 30 | 100',
    'KEHOP_PLUSZ-4.1.6-25 | folyamatos | 2026-02-02 00:00 | 2027-05-31 23:59 | 10 | 500',
    'KEHOP_PLUSZ-5.1.0-26 | folyamatos | 2027-02-01 00:00 | 2027-10-31 23:59 | 5 | 500',
    'MAHOP_PLUSZ-2.4.1-26 | folyamatos | 2026-12-01 09:00 | 2027-10-31 17:59 | 7 | 94',
  ]);
});

test('the two rows of 2027-01-01 change no other window, and their rollback takes back just them', async () => {
  const two = ['GINOP_PLUSZ-1.1.5-24', 'MAHOP_PLUSZ-2.4.1-26'];
  const all = await windows();
  assert.deepEqual(all.filter((w) => !two.includes(w.call_code)), first15);
  const rollback = sql(TWO_MORE).match(/Rollback: (DELETE[^;]+;)/)[1].replace(/\n-- */g, ' ');
  await db.exec('begin');
  await db.exec(rollback);
  assert.deepEqual(await windows(), first15);
  await db.exec('rollback');
  assert.deepEqual(await windows(), all);
});

test('the daily load does not touch a window, whatever day the source gives', async () => {
  const all = await windows();
  const mahop = url('MAHOP_PLUSZ-2.4.1-26');
  await apply([{ title: 'M', source_url: mahop, deadline: '2029-10-30T23:00:00Z' }]);
  await apply([], [{ source_url: mahop, deadline: '2029-10-30T23:00:00Z' }]);
  assert.deepEqual(await row('MAHOP_PLUSZ-2.4.1-26'), { deadline: '2029-10-30T23:00:00.000Z', previous_deadline: null, deadline_changed_at: null });
  assert.deepEqual(await windows(), all);
});

test('a window that closes before it opens, or a minimum above its maximum, is refused', async () => {
  const add = (o, c, lo, hi) => db.query(`insert into public.grant_windows (call_code, label, opens_at, closes_at, amount_min, amount_max, quote, quote_page, document_url, checked_on)
    values ('X', 'x', $1, $2, $3, $4, 'q', 1, 'u', '2026-12-10')`, [o, c, lo, hi]);
  await assert.rejects(add('2027-02-02', '2027-02-01', 1, 2), /check constraint/);
  await assert.rejects(add('2027-02-01', '2027-02-02', 3, 2), /check constraint/);
});

test('the last check is the last SUCCESSFUL run: not a failed one, not a dry run; none at all is null', async () => {
  const at = async () => (await db.query('select public.grants_checked_at() as t')).rows[0].t;
  assert.equal(await at(), null);
  await db.exec(`insert into public.grant_ingest_runs (started_at, finished_at, status) values
    ('2026-12-08T04:23:00Z', '2026-12-08T04:24:00Z', 'ok'), ('2026-12-09T04:23:00Z', '2026-12-09T04:24:00Z', 'ok'),
    ('2026-12-10T04:23:00Z', '2026-12-10T04:24:00Z', 'error'), ('2026-12-10T05:23:00Z', '2026-12-10T05:24:00Z', 'dry_run')`);
  assert.equal(new Date(await at()).toISOString(), '2026-12-09T04:24:00.000Z');
});

test('two users read the same; neither can write a grant, run the load, or read the run log; a visitor gets nothing', async () => {
  const users = ['11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222'];
  const seen = [];
  for (const u of users) {
    seen.push(await as('authenticated', u, 'select source_url, previous_deadline, deadline_changed_at from public.grants order by source_url'));
    assert.equal((await as('authenticated', u, 'select public.grants_checked_at() as t')).length, 1);
    assert.equal((await as('authenticated', u, 'select * from public.grant_windows')).length, 17);
    for (const denied of [
      `update public.grant_windows set closes_at = now()`,
      `insert into public.grant_windows (call_code) values ('x')`,
      `delete from public.grant_windows`,
      `update public.grants set previous_deadline = now(), deadline_changed_at = now()`,
      `insert into public.grants (title) values ('x')`,
      `select public.ingest_grants_apply('[]'::jsonb, '[]'::jsonb, '{}'::text[], now())`,
      `select * from public.grant_ingest_runs`,
    ]) await assert.rejects(as('authenticated', u, denied), /permission denied/, denied);
  }
  assert.ok(seen[0].length >= 5);
  assert.deepEqual(seen[0], seen[1]);
  await assert.rejects(as('anon', users[0], 'select public.grants_checked_at()'), /permission denied/);
  await assert.rejects(as('anon', users[0], 'select * from public.grant_windows'), /permission denied/);
  assert.equal((await as('service_role', users[0], `select public.ingest_grants_apply('[]'::jsonb, '[]'::jsonb, '{}'::text[], now()) as r`)).length, 1);
});

test('the rollback from the header: the columns go, every other value stays, and the previous load works again', async () => {
  const before = (await db.query('select source_url, title, deadline, source_closed_at from public.grants order by source_url')).rows;
  const ingest = sql(INGEST);
  const section2 = ingest.slice(ingest.indexOf('-- 2. The write of one run'), ingest.indexOf('-- 3. Daily schedule'));
  await db.exec('drop function if exists public.grants_checked_at(); drop table if exists public.grant_windows;');
  await db.exec(section2);
  await db.exec('alter table public.grants drop column if exists previous_deadline, drop column if exists deadline_changed_at;');
  assert.deepEqual((await db.query('select source_url, title, deadline, source_closed_at from public.grants order by source_url')).rows, before);
  assert.deepEqual(await apply([{ title: 'R', source_url: url('R'), deadline: null }], [{ source_url: url('A'), deadline: '2027-05-31T22:00:00Z' }]), { inserted: 1, updated: 1, closed: 0 });
});
