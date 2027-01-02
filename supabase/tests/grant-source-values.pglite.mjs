// A name, type or amount the source changed reaches a loaded row, and a value corrected by hand stays (migrations
// 20270106080000 and 20270106080100, card addebf0b), on a real Postgres engine (PGlite) after the real ingest
// migrations. Both rollbacks are run as the migrations' headers give them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const sql = (name) => readFileSync(join(MIGRATIONS_DIR, name), 'utf8');
const VALUES = '20270106080000_grant_source_values.sql';
const FIX = '20270106080100_fix_grant_types_and_names.sql';
/** The statements of a header's rollback: the comment lines from `from` to the next non-comment line. */
const rollback = (name, from) => {
  const text = sql(name);
  const lines = text.slice(text.indexOf(from)).split('\n').slice(1);
  const end = lines.findIndex((l) => !l.startsWith('--'));
  return lines.slice(0, end).map((l) => l.replace(/^--\s?/, '')).filter((l) => !l.startsWith('ROLLBACK')).join('\n');
};

// The grants table and its updated_at trigger as 20260618102838 made them (that file also needs pgvector).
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
  create function public.update_updated_at_column() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end; $$;
  create trigger set_grants_updated_at before update on public.grants for each row execute function public.update_updated_at_column();
  alter table public.grants enable row level security;
  grant select, insert, update, delete on public.grants to service_role;
`;

const LOAN = 'Pénzügyi eszköz– hitel';
const BOTH = 'Vissza nem térítendő és hitel';
const LINK = 'https://www.palyazat.gov.hu/palyazatok/redirect?program=Sz%C3%A9chenyi%20Terv%20Plusz&op=';
const GANZ = 'Ganz Ábrahám Európai Uniós Vállalati Hitelprogram - ';

let db;
const url = (code) => `https://x/${code}`;
const src = (code, over = {}) => ({ source_url: url(code), title: `Kiírás ${code}`, grant_type: LOAN, amount_min: 5, amount_max: 150, ...over });
const add = (code, over = {}) => {
  const s = src(code, over);
  return db.query('insert into public.grants (source_url, title, grant_type, amount_min, amount_max, deadline) values ($1, $2, $3, $4, $5, $6)',
    [s.source_url, s.title, s.grant_type, s.amount_min, s.amount_max, '2027-06-29T22:00:00Z']);
};
const refresh = async (...source) => (await db.query('select public.ingest_grants_refresh($1::jsonb) as r', [JSON.stringify(source)])).rows[0].r.changed;
const row = async (code) => (await db.query(
  'select id, title, grant_type, amount_min::int as amount_min, amount_max::int as amount_max, deadline::text, updated_at::text from public.grants where source_url = $1', [url(code)])).rows[0];
const shown = async (code) => { const r = await row(code); return [r.title, r.grant_type, r.amount_min, r.amount_max]; };

before(async () => {
  db = new PGlite();
  await db.exec(FIXTURE);
  for (const m of ['20260912140000_grants_source_url_unique.sql', '20261025141000_grants_source_closed_at.sql', '20261113120000_grant_ingest_daily.sql', '20261210170000_grant_changes.sql']) await db.exec(sql(m));
  await db.exec(sql(VALUES));
  await db.exec(sql(VALUES)); // a replay changes nothing and does not fail
});
after(async () => { await db?.close(); });

test('the first load only takes the values down: the row and its updated_at stay as they were', async () => {
  await add('OLD', { title: 'Régi név', amount_max: 100 });
  const before = await row('OLD');
  assert.deepEqual(await refresh(src('OLD')), []);
  assert.deepEqual(await row('OLD'), before);
  const v = (await db.query('select title, grant_type, amount_max::int as m, previous_values, changed_at from public.grant_source_values where grant_id = $1', [before.id])).rows[0];
  assert.deepEqual(v, { title: 'Kiírás OLD', grant_type: LOAN, m: 150, previous_values: null, changed_at: null });
});

test('a row that differed at the first load keeps its value, even when the source changes again', async () => {
  assert.deepEqual(await refresh(src('OLD', { title: 'Harmadik név', amount_max: 300 })), []);
  assert.deepEqual(await shown('OLD'), ['Régi név', LOAN, 5, 100]);
});

test('what the source changes reaches the row, each value on its own; the deadline stays; the old values are kept', async () => {
  await add('A');
  await refresh(src('A'));
  const before = await row('A');
  assert.deepEqual(await refresh(src('A', { title: 'Új név' })), [before.id]);
  assert.deepEqual(await shown('A'), ['Új név', LOAN, 5, 150]);
  assert.deepEqual(await refresh(src('A', { title: 'Új név', grant_type: BOTH })), [before.id]);
  assert.deepEqual(await refresh(src('A', { title: 'Új név', grant_type: BOTH, amount_min: 1, amount_max: 250 })), [before.id]);
  assert.deepEqual(await shown('A'), ['Új név', BOTH, 1, 250]);
  assert.equal((await row('A')).deadline, before.deadline);
  const kept = (await db.query('select previous_values from public.grant_source_values where grant_id = $1', [before.id])).rows[0].previous_values;
  assert.deepEqual(kept, { title: 'Új név', grant_type: BOTH, amount_min: 5, amount_max: 150 });
});

test('the same list again changes no row and no updated_at', async () => {
  const before = await row('A');
  assert.deepEqual(await refresh(src('A', { title: 'Új név', grant_type: BOTH, amount_min: 1, amount_max: 250 })), []);
  assert.deepEqual(await row('A'), before);
});

test('a value corrected by hand stays, the others on the same row still follow the source', async () => {
  await add('H');
  await refresh(src('H'));
  await db.query('update public.grants set title = $1, amount_max = 99 where source_url = $2', ['Kézzel javított név', url('H')]);
  assert.deepEqual(await refresh(src('H')), []);
  assert.equal((await refresh(src('H', { title: 'A forrás új neve', grant_type: BOTH, amount_max: 400 }))).length, 1);
  assert.deepEqual(await shown('H'), ['Kézzel javított név', BOTH, 5, 99]);
  // Once the source says the same as the correction, the row follows it again.
  await refresh(src('H', { title: 'Kézzel javított név', grant_type: BOTH, amount_max: 99 }));
  await refresh(src('H', { title: 'Még újabb név', grant_type: BOTH, amount_max: 120 }));
  assert.deepEqual(await shown('H'), ['Még újabb név', BOTH, 5, 120]);
});

test('a value the source leaves empty blanks nothing, and the row still follows when it comes back', async () => {
  await add('E');
  await refresh(src('E'));
  assert.deepEqual(await refresh(src('E', { grant_type: null, amount_min: null, amount_max: null }), src('E', { title: '  ' })), []);
  assert.deepEqual(await refresh(src('E', { grant_type: ' ', amount_min: null, amount_max: null })), []);
  assert.deepEqual(await shown('E'), ['Kiírás E', LOAN, 5, 150]);
  await refresh(src('E', { grant_type: BOTH, amount_max: 200 }));
  assert.deepEqual(await shown('E'), ['Kiírás E', BOTH, 5, 200]);
});

test('a value we did not have comes in when the source gives it', async () => {
  await add('N', { amount_max: null, grant_type: null });
  await refresh(src('N', { amount_max: null, grant_type: null }));
  assert.equal((await refresh(src('N'))).length, 1);
  assert.deepEqual(await shown('N'), ['Kiírás N', LOAN, 5, 150]);
});

test('a call that is not in our list, an empty list and no list do nothing', async () => {
  const before = (await db.query('select count(*)::int as n from public.grants')).rows[0].n;
  assert.deepEqual(await refresh(src('NINCS')), []);
  assert.deepEqual(await refresh(), []);
  assert.deepEqual((await db.query('select public.ingest_grants_refresh(null) as r')).rows[0].r.changed, []);
  assert.equal((await db.query('select count(*)::int as n from public.grants')).rows[0].n, before);
});

test('only the server reads or runs it, and the run log takes the count', async () => {
  const as = async (role, statement) => {
    await db.exec(`begin; set local role ${role}`);
    try { return (await db.query(statement)).rows; } finally { await db.exec('rollback'); }
  };
  for (const role of ['anon', 'authenticated']) {
    await assert.rejects(as(role, `select public.ingest_grants_refresh('[]'::jsonb)`), /permission denied/, role);
    await assert.rejects(as(role, 'select * from public.grant_source_values'), /permission denied/, role);
    assert.equal((await db.query(`select has_function_privilege('${role}', 'public.ingest_grants_refresh(jsonb)', 'EXECUTE') as ok`)).rows[0].ok, false, role);
  }
  assert.equal((await as('service_role', `select public.ingest_grants_refresh('${JSON.stringify([src('A', { title: 'Szerver' })])}'::jsonb) as r`))[0].r.changed.length, 1);
  await db.query(`insert into public.grant_ingest_runs (started_at, finished_at, status) values (now(), now(), 'ok')`);
  assert.equal((await db.query('select refreshed from public.grant_ingest_runs order by id desc limit 1')).rows[0].refreshed, 0);
});

// The five rows as they were live on 2026-12-31, and two beside them that must not move.
const LIVE = [
  ['DIMOP_PLUSZ&code=DIMOP_PLUSZ-1.2.3%2FA-24', 'Mikro-, kis- és középvállalkozások digitalizációjának támogatása egyműveletes kombinált hiteltermék keretében', LOAN, 20000000],
  ['DIMOP_PLUSZ&code=DIMOP_PLUSZ-1.2.3%2FB-24', 'Kis- és középvállalkozások digitalizációjának támogatása hitelprogram keretében', LOAN, 200000000],
  ['GINOP_PLUSZ&code=GINOP_PLUSZ-1.4.3-24', 'KKV Technológia Plusz Hitelprogram', LOAN, 150000000],
  ['GINOP_PLUSZ&code=GINOP_PLUSZ-1.4.4-24', 'KKV Technológia Plusz Budapest Hitelprogram', LOAN, 150000000],
  ['GINOP_PLUSZ&code=GINOP_PLUSZ-1.4.5-25', 'Nemzeti Bajnokok – Zöld és digitális átállást célzó egyműveletes kombinált Hitelprogram', BOTH, 1000000000],
  ['KEHOP_PLUSZ&code=KEHOP_PLUSZ-4.1.6-25', 'Vállalkozások energiahatékonysági fejlesztéseit elősegítő hitelkonstrukció', LOAN, 500000000],
  ['KEHOP_PLUSZ&code=KEHOP_PLUSZ-5.1.0-26', 'Igazságos Átmenet Alap (JTF) KKV Hitelprogram', LOAN, 500000000],
];
const FIXED = [
  [LIVE[0][1], BOTH, 20000000], LIVE[1].slice(1),
  [`${GANZ}KKV Technológia Plusz`, LOAN, 250000000], [`${GANZ}KKV Technológia Budapest Plusz`, LOAN, 250000000], [`${GANZ}Nemzeti Bajnokok`, BOTH, 1000000000],
  LIVE[5].slice(1), [LIVE[6][1], BOTH, 500000000],
];
const live = async () => (await db.query(`select title, grant_type, amount_max::int as m from public.grants where source_url like $1 order by source_url collate "C"`, [`${LINK}%`])).rows.map((r) => [r.title, r.grant_type, r.m]);

test('the data fix: exactly the five rows, twice the same, and the rollback gives back every value', async () => {
  for (const [code, title, type, max] of LIVE) {
    await db.query('insert into public.grants (source_url, title, grant_type, amount_min, amount_max) values ($1, $2, $3, 1, $4)', [LINK + code, title, type, max]);
  }
  assert.deepEqual(await live(), LIVE.map((l) => l.slice(1)));
  await db.exec(sql(FIX));
  assert.deepEqual(await live(), FIXED);
  await db.exec(sql(FIX));
  assert.deepEqual(await live(), FIXED);
  await db.exec(rollback(FIX, '-- ROLLBACK, part 1'));
  assert.deepEqual(await live(), LIVE.map((l) => l.slice(1)));
});

test('the data fix leaves a row alone that was changed since', async () => {
  const at = LINK + LIVE[2][0];
  await db.query('update public.grants set title = $1 where source_url = $2', ['Kézzel javítva', at]);
  await db.exec(sql(FIX));
  const r = (await db.query('select title, amount_max::int as m from public.grants where source_url = $1', [at])).rows[0];
  assert.deepEqual(r, { title: 'Kézzel javítva', m: 150000000 });
});

test('the rollback from the header: the new parts go, the grants stay, and the previous load works', async () => {
  const all = async () => (await db.query('select * from public.grants order by id')).rows;
  const before = await all();
  await db.exec(rollback(VALUES, '-- ROLLBACK (first'));
  assert.deepEqual(await all(), before);
  assert.equal((await db.query(`select to_regclass('public.grant_source_values') as t`)).rows[0].t, null);
  const r = (await db.query(`select public.ingest_grants_apply($1::jsonb, '[]'::jsonb, '{}'::text[], now()) as r`, [JSON.stringify([src('R')])])).rows[0].r;
  assert.deepEqual(r, { inserted: 1, updated: 0, closed: 0 });
});
