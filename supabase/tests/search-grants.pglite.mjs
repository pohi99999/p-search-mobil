// The grant search by words (migration 20261211160000) on a real Postgres engine (PGlite): the Hungarian word forms, the
// order, the open calls only, odd characters in the words, who may call it, and the rollback of the migration's header.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const MIGRATION = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations', '20261211160000_search_grants.sql'), 'utf8');
const FROM = '2026-12-10T23:00:00Z';

const FIXTURE = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  -- A new Supabase project lets everybody run a new function; the migration must take that away itself.
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create table public.grants (
    id uuid primary key default gen_random_uuid(), title text not null, grant_type text, description text,
    eligibility_criteria text, deadline timestamptz, source_closed_at timestamptz
  );
  alter table public.grants enable row level security;
  create policy "Anyone can read grants" on public.grants for select using (true);
  grant select on public.grants to anon, authenticated, service_role;
`;
const CALLS = [
  ['title', 'Gépek beszerzése', null, 'Termelő cégeknek.', null],
  ['text', 'Beruházási hitel', 'Hitel', 'Új gépet is vehetsz belőle.', null],
  ['long', 'Vegyes program', null, `Egy gép is belefér, akár két gép. ${'Sok egyéb részlet olvasható itt. '.repeat(40)}`, null],
  ['criteria', 'Egyéb felhívás', null, null, 'Szálláshelyek üzemeltetői'],
  ['type', 'Harmadik felhívás', 'Lízing', 'Semmi más.', null],
  ['rd', 'K+F+I szolgáltatások', null, 'Kutatóknak.', null],
];

let db;
const names = new Map();
const find = async (words, { from = FROM, count = 40 } = {}) =>
  (await db.query('select * from public.search_grants($1, $2, $3)', [words, from, count])).rows.map((r) => names.get(r.grant_id));
const add = async (name, title, type, description, criteria, deadline = null, closed = null) => {
  const { rows } = await db.query(
    'insert into public.grants (title, grant_type, description, eligibility_criteria, deadline, source_closed_at) values ($1,$2,$3,$4,$5,$6) returning id',
    [title, type, description, criteria, deadline, closed],
  );
  names.set(rows[0].id, name);
};

before(async () => {
  db = new PGlite();
  await db.exec(FIXTURE);
  await db.exec(MIGRATION);
  for (const c of CALLS) await add(...c);
});
after(() => db.close());

test('a word finds its other forms; the title weighs more than the text, and length does not help', async () => {
  assert.deepEqual(await find(['gép']), ['title', 'text', 'long']);
  assert.deepEqual(await find(['szálláshelyet']), ['criteria']);
  assert.deepEqual(await find(['lízinget']), ['type']);
});

test('any of the words is enough, and more of them is better', async () => {
  assert.equal((await find(['hitelt', 'gépet', 'szálláshely']))[0], 'text');
  assert.deepEqual(new Set(await find(['hitelt', 'szálláshely'])), new Set(['text', 'criteria']));
});

test('nothing to find: no words, only words without a meaning, a word that stands nowhere', async () => {
  for (const words of [[], ['a', 'és'], [''], ['kriptovaluta'], null]) assert.deepEqual(await find(words), [], String(words));
});

test('what a user types is never an operator', async () => {
  assert.deepEqual(await find(["gép' | 'kutat", 'x']), []);
  for (const odd of ["'", '\\', '&', '!gép', '(', 'gép:*', '<->', "o'neil"]) assert.ok(Array.isArray(await find([odd, 'lízing'])), odd);
  assert.deepEqual(await find(['!', 'lízing']), ['type']);
  assert.deepEqual(await find(['K+F', 'lízing']), ['rd', 'type'], 'a word of two parts stays one condition beside the others');
});

test('only the open calls, the best first, and not more than asked', async () => {
  await add('past', 'Gép gép', null, null, null, '2026-12-10T22:59:59Z');
  await add('today', 'Gép gép ma', null, null, null, FROM);
  await add('closed', 'Gép gép zárt', null, null, null, null, '2026-12-01T00:00:00Z');
  const found = await find(['gép']);
  assert.ok(found.includes('today') && !found.includes('past') && !found.includes('closed'), found.join());
  assert.deepEqual(await find(['gép'], { count: 2 }), found.slice(0, 2));
});

test('only the service role may call it', async () => {
  const as = async (role) => {
    await db.exec(`begin; set local role ${role}`);
    try {
      return (await db.query('select count(*)::int as n from public.search_grants($1, $2, 5)', [['gép'], FROM])).rows[0].n;
    } finally {
      await db.exec('rollback');
    }
  };
  assert.ok(await as('service_role') > 0);
  for (const role of ['anon', 'authenticated']) await assert.rejects(() => as(role), /permission denied for function/);
  // The defaults of the fixture are on: a function without the migration's REVOKE is open to anon by its own grant, not only through
  // PUBLIC. Without the second line here the fixture's "alter default privileges" could be deleted unnoticed, and from then on a
  // migration that revokes from PUBLIC alone would pass (review of #412).
  await db.exec('create function public.left_open() returns int language sql as $$ select 1 $$');
  await db.exec('revoke execute on function public.left_open() from public');
  const open = await db.query("select has_function_privilege('anon', 'public.left_open()', 'execute') as anon");
  assert.equal(open.rows[0].anon, true);
});

test('it can run twice, and the rollback of the header takes it away', async () => {
  await db.exec(MIGRATION);
  const rollback = MIGRATION.split('\n').find((l) => l.startsWith('--   DROP FUNCTION')).slice(2);
  await db.exec(rollback);
  await assert.rejects(() => find(['gép']), /does not exist/);
  await db.exec(MIGRATION);
  assert.ok((await find(['gép'])).length > 0);
});
