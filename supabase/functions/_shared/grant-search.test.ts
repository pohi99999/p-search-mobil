// The words of the grant search (card 63a125ae), and the two places that use them. What the database does with the words
// is measured on a real Postgres engine in supabase/tests/search-grants.pglite.mjs.
import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { chunksForQuestion, companySearchWords, questionSearchWords, searchGrantIds, wordSearchOn } from './grant-search.ts';
import { collectCandidateGrants, runMatchingForProfile } from './matching.ts';

type Row = Record<string, unknown>;

function fakeDb(grants: Row[], answer: { ids?: string[]; error?: { code: string; message: string } } = {}) {
  const rpc: [string, Row][] = [];
  const db = {
    rpc: (name: string, args: Row) => {
      rpc.push([name, args]);
      return Promise.resolve(answer.error ? { data: null, error: answer.error } : { data: (answer.ids ?? []).map((grant_id, i) => ({ grant_id, rank: 1 - i / 100 })), error: null });
    },
    from(table: string) {
      let rows = table === 'grants' ? [...grants] : table === 'business_profiles' ? [{ id: 'b1', company_name: 'Minta Kft.', goals: 'CNC gép' }] : [];
      const b = {
        select: () => b, eq: () => b, or: () => b, is: () => b, order: () => b, limit: () => b, not: () => b, gt: () => b, update: () => b,
        in(c: string, ids: unknown[]) { rows = rows.filter((r) => ids.includes((r as Row)[c])); return b; },
        single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok, ko),
      };
      return b;
    },
  };
  return { db, rpc };
}
const grant = (id: string, over: Row = {}): Row => ({ id, title: `Kiírás ${id}`, description: `Leírás ${id}.`, deadline: null, eligibility_criteria: 'Mikrovállalkozás', amount_min: null, amount_max: 5_000_000, ...over });
const has = (words: string[], ...wanted: string[]) => assert(wanted.every((w) => words.includes(w)), `${wanted} in ${words}`);
const hasNot = (words: string[], ...not: string[]) => assert(!not.some((w) => words.includes(w)), `none of ${not} in ${words}`);

Deno.test('the switch: only GRANT_SEARCH=words turns the word search on', () => {
  const on = (v?: string) => wordSearchOn((n) => (n === 'GRANT_SEARCH' ? v : 'words'));
  assertEquals([on('words'), on('vector'), on(''), on(undefined)], [true, false, false, false]);
});

Deno.test("the company's goals, and what the calls call the same thing", () => {
  const words = companySearchWords('Új kemence vásárlása');
  has(words, 'kemence', 'vásárlása', 'beruházás', 'technológiai', 'gép');
  hasNot(words, 'ingatlan', 'energia', 'kockázati tőke');
});

Deno.test('without accents and in capitals it is the same topic', () => {
  const topic = (goals: string) => companySearchWords(goals).filter((w) => !/szigetel|futes|fűtés|epulet|épület/i.test(w));
  assertEquals(topic('EPULET SZIGETELESE, FUTES'), topic('épület szigetelése, fűtés'));
  has(topic('EPULET SZIGETELESE, FUTES'), 'energiahatékonyság');
});

Deno.test('a word inside another one is not its topic', () => {
  hasNot(companySearchWords('automatizálás'), 'haszongépjármű');
  hasNot(companySearchWords('több megrendelő, több vásárló'), 'ingatlan', 'gép');
  has(companySearchWords('két autó'), 'haszongépjármű');
  has(companySearchWords('új rendelő nyitása'), 'ingatlan');
});

Deno.test('no goals, or none that says a topic: the words of an investment', () => {
  for (const goals of [null, undefined, '', '  ', 'növekedés']) has(companySearchWords(goals), 'beruházás', 'tárgyi eszköz');
});

Deno.test('words that stand in every call, or only ask, are not looked for; a long text is cut', () => {
  assertEquals(questionSearchWords('Milyen pályázatot ajánlasz, van nyitott támogatás?'), ['van']);
  assertEquals(companySearchWords(Array.from({ length: 500 }, (_, i) => `szó${i}`).join(' ')).length, 64);
});

Deno.test('a question without a topic gets no topic words', () => {
  hasNot(questionSearchWords('Mi a határideje?'), 'beruházás');
  has(questionSearchWords('Gépbeszerzésre mit találok?'), 'gép', 'beruházás');
});

Deno.test('searchGrantIds: the parameters and the order; nothing to look for is no query; an error is thrown without its text', async () => {
  const { db, rpc } = fakeDb([], { ids: ['g2', 'g1'] });
  assertEquals(await searchGrantIds(db, ['gép'], '2026-12-10T23:00:00.000Z', 40), ['g2', 'g1']);
  assertEquals(rpc, [['search_grants', { search_words: ['gép'], open_from: '2026-12-10T23:00:00.000Z', match_count: 40 }]]);
  assertEquals(await searchGrantIds(db, [], 'x', 40), []);
  assertEquals(rpc.length, 1);
  const err = await assertRejects(() => searchGrantIds(fakeDb([], { error: { code: '42883', message: 'titkos kérdés' } }).db, ['gép'], 'x', 1), Error);
  assertEquals([err.message, (err as unknown as Row).code], ['search_grants', '42883']);
});

Deno.test('the chat: each call once, in the order of the search, without the ones no company may apply to', async () => {
  const grants = [grant('g1'), grant('g2', { eligibility_criteria: 'Költségvetési szervek' }), grant('g3', { eligibility_criteria: null }), grant('g4')];
  const out = await chunksForQuestion(fakeDb(grants, { ids: ['g4', 'g2', 'g3', 'g1'] }).db, 'Gépre van valami?', 'x');
  assertEquals(out.map((c) => c.grant_id), ['g4', 'g3', 'g1']);
  assertEquals(out[0], { grant_id: 'g4', grant_title: 'Kiírás g4', content: 'Leírás g4. Feltételek: Mikrovállalkozás', similarity: 1 });
  assertEquals(out[1].content, 'Leírás g3.');
  assertEquals(await chunksForQuestion(fakeDb(grants, { ids: [] }).db, 'Gépre van valami?', 'x'), []);
});

Deno.test('the matching: the word hits come first, the newest ones fill up, and nothing is embedded', async () => {
  const grants = Array.from({ length: 15 }, (_, i) => grant(`g${i}`));
  const { db, rpc } = fakeDb(grants, { ids: ['g9', 'g3'] });
  let embedded = 0;
  const embed = () => { embedded++; return Promise.resolve([0]); };
  const { candidates } = await collectCandidateGrants(db, 'profil', '', embed, new Set(), undefined, [], ['gép']);
  assertEquals(candidates.map((g) => g.id), ['g9', 'g3', 'g0', 'g1', 'g2', 'g4', 'g5', 'g6', 'g7', 'g8', 'g10', 'g11']);
  assertEquals([embedded, rpc.map(([name]) => name)], [0, ['search_grants']]);
});

Deno.test('the search fails (say, before its migration): the newest open calls are still scored', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { db } = fakeDb([grant('g0'), grant('g1')], { error: { code: 'PGRST202', message: 'no function' } });
    assertEquals((await collectCandidateGrants(db, 'profil', '', undefined, new Set(), undefined, [], ['gép'])).candidates.map((g) => g.id), ['g0', 'g1']);
  } finally {
    console.warn = warn;
  }
});

Deno.test('the whole run: with the switch the goals are looked for, without it the profile is embedded', async () => {
  const real = { fetch: globalThis.fetch, get: Deno.env.get, warn: console.warn };
  const hosts: string[] = [];
  Deno.env.get = (name) => (name === 'ANTHROPIC_API_KEY' ? 'k' : undefined);
  console.warn = () => {};
  globalThis.fetch = ((url: string | URL | Request) => {
    hosts.push(new URL(String(url)).hostname);
    return Promise.resolve(new Response(JSON.stringify({ content: [{ type: 'text', text: '[]' }], embedding: { values: Array(768).fill(0.1) }, stop_reason: 'end_turn' })));
  }) as typeof fetch;
  try {
    const words = fakeDb([grant('g0')], { ids: ['g0'] });
    await runMatchingForProfile(words.db, 'b1', '', true);
    assertEquals([hosts.splice(0), words.rpc[0][0]], [['api.anthropic.com'], 'search_grants']);
    has(words.rpc[0][1].search_words as string[], 'CNC', 'gép', 'beruházás');
    hasNot(words.rpc[0][1].search_words as string[], 'Minta', 'Kft');
    const old = fakeDb([grant('g0')], { ids: ['g0'] });
    await runMatchingForProfile(old.db, 'b1', 'key');
    assertEquals([hosts, old.rpc[0][0]], [['generativelanguage.googleapis.com', 'api.anthropic.com'], 'match_grant_chunks']);
  } finally {
    globalThis.fetch = real.fetch;
    Deno.env.get = real.get;
    console.warn = real.warn;
  }
});
