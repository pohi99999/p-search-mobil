// The quick check's migrations (20261210180000, and the five sentences of 20261210190000) on a real Postgres engine (PGlite): the new answers on the profile, the
// rules read from the calls, who may read and write them (two users, a visitor), the switch of the two conditions that
// wait for their verification, and the rollback the migration's header describes.
//
// The rows are compared with src/lib/__tests__/fixtures/callTexts.json, which the evaluator's test (eligibility.test.ts)
// runs the checked cases on: so those cases hold for what the migration puts in. After a change of rows:
//   WRITE_FIXTURE=1 node --test supabase/tests/eligibility.pglite.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIGRATION = readFileSync(join(ROOT, 'supabase', 'migrations', '20261210180000_eligibility.sql'), 'utf8');
const SENTENCES = readFileSync(join(ROOT, 'supabase', 'migrations', '20261210190000_eligibility_sentences.sql'), 'utf8');
const FIXTURE_FILE = join(ROOT, 'src', 'lib', '__tests__', 'fixtures', 'callTexts.json');

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';

// business_profiles with the columns, policies and grants it has today (20260630120000, 20261021120000).
const FIXTURE = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $$ select (current_setting('request.jwt.claims', true)::jsonb ->> 'sub')::uuid $$;
  create table public.business_profiles (
    id uuid primary key default gen_random_uuid(), user_id uuid not null unique, company_name text,
    employee_count integer, yearly_revenue bigint, net_revenue numeric, ebitda numeric, equity numeric
  );
  alter table public.business_profiles enable row level security;
  create policy "Users can view own business profile" on public.business_profiles for select using (user_id = (select auth.uid()));
  create policy "Users can insert own business profile" on public.business_profiles for insert with check (user_id = (select auth.uid()));
  create policy "Users can update own business profile" on public.business_profiles for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  grant select, insert, update, delete on public.business_profiles to anon, authenticated, service_role;
  insert into public.business_profiles (user_id, company_name, employee_count, yearly_revenue, ebitda) values ('${A}', 'A Kft.', 3, 5000000, 900000), ('${B}', 'B Kft.', 0, null, null);
`;

let db;
let original;
let firstChecks;
const rows = async (q, p) => (await db.query(q, p)).rows;
const one = async (q, p) => (await rows(q, p))[0];
/** Runs as an API role; the changes are kept only with `keep`. */
const as = async (role, user, statement, keep = false) => {
  await db.exec(`begin; set local role ${role}; select set_config('request.jwt.claims', '{"sub":"${user}"}', true);`);
  let ok = false;
  try {
    const r = (await db.query(statement)).rows;
    ok = true;
    return r;
  } finally {
    await db.exec(ok && keep ? 'commit' : 'rollback');
  }
};
const OLD_COLUMNS = 'id, user_id, company_name, employee_count, yearly_revenue, net_revenue, ebitda, equity';
const CHECKS = 'select * from public.grant_call_checks order by call_code, position';
const TABLES = ['grant_call_texts', 'grant_call_rules', 'grant_call_checks'];

before(async () => {
  db = new PGlite();
  await db.exec(FIXTURE);
  original = await rows(`select ${OLD_COLUMNS} from public.business_profiles order by user_id`);
  await db.exec(MIGRATION);
  await db.exec(MIGRATION); // a replay changes nothing and does not fail
  firstChecks = await rows(CHECKS);
  await db.exec(SENTENCES);
  await db.exec(SENTENCES);
});
after(async () => { await db?.close(); });

test('no existing value changes, and every new answer starts as "not given"', async () => {
  assert.deepEqual(await rows(`select ${OLD_COLUMNS} from public.business_profiles order by user_id`), original);
  const given = await one(`select count(*)::int as n from public.business_profiles where num_nonnulls(avg_headcount, closed_years, closed_years_on, project_county, company_size, legal_form, operating_result) > 0`);
  assert.equal(given.n, 0);
});

test('the rows are the ones the evaluator is tested on', async () => {
  const calls = (await rows(`
    select t.call_code, t.document_url, t.document_date::text as document_date,
      (select jsonb_agg(jsonb_build_object('condition', condition, 'active', active, 'applies', applies, 'min_value', min_value, 'accepted', accepted,
        'refused', refused, 'requirement', requirement, 'derived_note', derived_note, 'undecided_note', undecided_note, 'quote', quote, 'quote_page', quote_page) order by condition)
        from public.grant_call_rules r where r.call_code = t.call_code) as rules,
      (select jsonb_agg(jsonb_build_object('position', position, 'sentence', sentence, 'condition', condition) order by position)
        from public.grant_call_checks c where c.call_code = t.call_code) as checks
    from public.grant_call_texts t order by t.call_code`)).map((r) => ({ ...r }));
  if (process.env.WRITE_FIXTURE) writeFileSync(FIXTURE_FILE, `${JSON.stringify(calls, null, 1)}\n`);
  assert.deepEqual(calls, JSON.parse(readFileSync(FIXTURE_FILE, 'utf8')));
});

test('nine calls, eight conditions each, every one with its sentence, page and official link', async () => {
  const all = await one(`select count(*)::int as n, count(distinct call_code)::int as calls, bool_and(quote <> '' and quote_page > 0) as sourced from public.grant_call_rules`);
  assert.deepEqual(all, { n: 72, calls: 9, sourced: true });
  assert.equal((await one(`select bool_and(document_url like 'https://www.palyazat.gov.hu/api/download/%' and checked_on = '2026-12-10') as ok from public.grant_call_texts`)).ok, true);
  assert.deepEqual(await one(`select count(*)::int as n, count(distinct call_code)::int as calls, count(condition)::int as linked from public.grant_call_checks`), { n: 36, calls: 9, linked: 9 });
  // A threshold the text does not state says how it was worked out.
  assert.deepEqual(
    (await rows(`select call_code || ' ' || condition as r from public.grant_call_rules where derived_note is not null and active order by 1`)).map((x) => x.r),
    ['2025-1.1.1-BAY_VOUCHER revenue', 'DIMOP_PLUSZ-1.2.3/A-24 revenue', 'GINOP_PLUSZ-2.1.3-24 location', 'GINOP_PLUSZ-2.1.3-24 revenue'],
  );
});

test('the operating result and the equity are in but off, and one statement switches them on', async () => {
  const off = async () => (await rows(`select condition, count(*)::int as n from public.grant_call_rules where not active group by 1 order by 1`));
  assert.deepEqual(await off(), [{ condition: 'equity', n: 9 }, { condition: 'operating_result', n: 9 }]);
  const statement = MIGRATION.match(/^--\s+(UPDATE public\.grant_call_rules SET active = true .*;)$/m)[1];
  await db.exec('begin');
  await db.exec(statement);
  assert.deepEqual(await off(), []);
  await db.exec('rollback');
});

test('a rule that says nothing to compare with, or a condition we do not know, is refused', async () => {
  const add = (condition, applies, min, accepted, requirement) => db.query(
    `insert into public.grant_call_rules (call_code, condition, applies, min_value, accepted, requirement, quote, quote_page) values ('X', $1, $2, $3, $4, $5, 'q', 1)`,
    [condition, applies, min, accepted, requirement]);
  await db.exec('begin');
  await db.exec(`insert into public.grant_call_texts values ('X', 'u', 't', '2026-12-10', '2026-12-10')`);
  for (const [bad, why] of [
    [['headcount', true, null, null, 'r'], 'a number is missing'],
    [['headcount', true, 1, null, null], 'the words are missing'],
    [['headcount', true, 1, ['a'], 'r'], 'a list on a number'],
    [['size', true, null, null, 'r'], 'a list is missing'],
    [['size', true, 1, ['micro'], 'r'], 'a number on a list'],
    [['size', false, null, ['micro'], null], 'a value on "no such condition"'],
    [['age', true, 1, null, 'r'], 'an unknown condition'],
  ]) {
    await db.exec('savepoint s');
    await assert.rejects(add(...bad), /check constraint/, why);
    await db.exec('rollback to s');
  }
  await add('headcount', true, 1, null, 'r');
  await add('size', false, null, null, null);
  await db.exec('rollback');
});

test('closed years keep the day of the answer, whatever day is sent along; saving another field does not touch it', async () => {
  const today = (await one(`select (now() at time zone 'Europe/Budapest')::date::text as d`)).d;
  const day = async () => (await one(`select closed_years_on::text as d from public.business_profiles where user_id = '${A}'`)).d;
  await db.exec('begin');
  await db.exec(`update public.business_profiles set closed_years = 2, closed_years_on = '2020-01-01' where user_id = '${A}'`);
  assert.equal(await day(), today);
  // An answer from last year: confirming the same number moves the day, saving something else does not.
  await db.exec(`update public.business_profiles set closed_years_on = '2025-11-05' where user_id = '${A}'`);
  await db.exec(`update public.business_profiles set legal_form = 'company' where user_id = '${A}'`);
  assert.equal(await day(), '2025-11-05');
  await db.exec(`update public.business_profiles set closed_years = 2 where user_id = '${A}'`);
  assert.equal(await day(), today);
  await db.exec(`update public.business_profiles set closed_years = null where user_id = '${A}'`);
  assert.equal(await day(), null);
  await db.exec('rollback');
});

test('only the answers the check knows are accepted; 0 and a loss are real values', async () => {
  const set = (assignment) => as('authenticated', A, `update public.business_profiles set ${assignment} where user_id = '${A}' returning 1`);
  for (const good of [`avg_headcount = 0`, `avg_headcount = 2.6`, `closed_years = 0`, `project_county = 'Pest'`, `company_size = 'micro'`, `legal_form = 'sole_trader'`, `operating_result = -1000000`]) {
    assert.equal((await set(good)).length, 1, good);
  }
  for (const bad of [`avg_headcount = -1`, `closed_years = -1`, `project_county = 'Zala vármegye'`, `company_size = 'tiny'`, `legal_form = 'kft'`]) {
    await assert.rejects(set(bad), /check constraint/, bad);
  }
});

test('two users: each reads and writes only the own answers, both read the same rules, neither can write one', async () => {
  await as('authenticated', A, `update public.business_profiles set project_county = 'Vas', operating_result = 1, closed_years = 4`, true);
  assert.deepEqual(await as('authenticated', A, 'select project_county, closed_years from public.business_profiles'), [{ project_county: 'Vas', closed_years: 4 }]);
  assert.deepEqual(await as('authenticated', B, 'select project_county, closed_years from public.business_profiles'), [{ project_county: null, closed_years: null }]);
  assert.deepEqual(await as('authenticated', B, `update public.business_profiles set project_county = 'Zala' where user_id = '${A}' returning 1`), []);
  assert.deepEqual(await as('anon', '', `select 1 from public.business_profiles where false`), []);

  const seen = [];
  for (const u of [A, B]) {
    const counts = [];
    for (const t of TABLES) {
      counts.push((await as('authenticated', u, `select * from public.${t}`)).length);
      for (const denied of [`insert into public.${t} (call_code) values ('x')`, `update public.${t} set call_code = 'x'`, `delete from public.${t}`]) {
        await assert.rejects(as('authenticated', u, denied), /permission denied/, denied);
      }
    }
    seen.push(counts);
  }
  assert.deepEqual(seen, [[9, 72, 36], [9, 72, 36]]);
  for (const t of TABLES) {
    await assert.rejects(as('anon', A, `select * from public.${t}`), /permission denied/);
    assert.ok((await as('service_role', A, `select * from public.${t}`)).length > 0);
  }
  for (const role of ['anon', 'authenticated']) {
    assert.equal((await one(`select has_function_privilege('${role}', 'public.set_closed_years_on()', 'execute') as ok`)).ok, false);
  }
});

// The statements of a migration's "-- ROLLBACK" comment.
const rollbackOf = (sql, end) => sql.slice(sql.indexOf('-- ROLLBACK'), sql.indexOf(end)).split('\n').slice(1).filter((l) => l.startsWith('--   ')).map((l) => l.replace(/^--/, '')).join('\n');

test('the second check changes five sentences and nothing else, and its rollback puts them back', async () => {
  const now = await rows(CHECKS);
  const changed = now.filter((x, i) => x.sentence !== firstChecks[i].sentence);
  assert.deepEqual(changed.map((x) => `${x.call_code} ${x.position}`), ['2025-1.1.1-BAY_VOUCHER 4', 'GINOP_PLUSZ-2.1.3-24 1', 'GINOP_PLUSZ-2.1.3-24 4', 'KEHOP_PLUSZ-4.1.6-25 3', 'KEHOP_PLUSZ-5.1.0-26 2']);
  assert.deepEqual(now.map((x, i) => ({ ...x, sentence: firstChecks[i].sentence })), firstChecks);
  await db.exec('begin');
  await db.exec(rollbackOf(SENTENCES, 'DO $$'));
  assert.deepEqual(await rows(CHECKS), firstChecks);
  await db.exec('rollback');
});

test('without one of the five rows the sentences stop with an error and change nothing', async () => {
  const before = await rows(CHECKS);
  await db.exec(`begin; delete from public.grant_call_checks where call_code = 'KEHOP_PLUSZ-5.1.0-26' and position = 2`);
  await assert.rejects(db.exec(SENTENCES), /5 rows expected, 4 found/);
  await db.exec('rollback');
  assert.deepEqual(await rows(CHECKS), before);
});

test('the rollback from the header: the new tables and columns go, every old value stays', async () => {
  const statements = rollbackOf(MIGRATION, 'ALTER TABLE public.business_profiles\n');
  assert.match(statements, /DROP TABLE IF EXISTS public\.grant_call_checks/);
  await db.exec(statements);
  const left = await rows(`select column_name as c from information_schema.columns where table_schema = 'public' and table_name = 'business_profiles' order by ordinal_position`);
  assert.equal(left.map((x) => x.c).join(', '), OLD_COLUMNS);
  assert.deepEqual(await rows(`select ${OLD_COLUMNS} from public.business_profiles order by user_id`), original);
  assert.equal((await one(`select count(*)::int as n from information_schema.tables where table_schema = 'public' and table_name like 'grant_call_%'`)).n, 0);
  assert.equal((await one(`select count(*)::int as n from pg_proc where proname = 'set_closed_years_on'`)).n, 0);
  await as('authenticated', A, `update public.business_profiles set company_name = 'A2 Kft.'`);
});
