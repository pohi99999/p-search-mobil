// The match ownership check of the Copilot chat. The match is read with the service role, so without the check a
// foreign match_id put another company's matched grant into the prompt. The handler runs here with fake clients.
import { assert, assertEquals, assertMatch, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import CALLS from '../../../src/lib/__tests__/fixtures/callTexts.json' with { type: 'json' };
import { CHAT_FAILED_TEXT, handler, type Deps } from './index.ts';

const CALLER = 'u-1';
const OWN_PROFILE = 'bp-own';
const OTHER_PROFILE = 'bp-other';

// deno-lint-ignore no-explicit-any
type World = { matchBusinessId: string | null; grant?: any; profile?: any; tables?: Record<string, any[]>; hits?: any[]; search?: () => Promise<{ data: unknown; error: unknown }>; found?: any[]; foundError?: unknown };

function setup(w: World) {
  const calls = { rpc: [] as string[], reads: [] as string[], updates: [] as string[], written: [] as [string, unknown][] };
  const userClient = {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: CALLER } }, error: null }) },
  };
  const rowsFor = (table: string, select: string, f: Record<string, string>) => {
    if (table === 'grant_matches' && select === 'business_id') {
      return w.matchBusinessId === null ? null : { business_id: w.matchBusinessId };
    }
    if (table === 'grant_matches') return { id: f.id, business_id: w.matchBusinessId, grants: w.grant ?? { id: 'g-1', title: 'Pályázat' } };
    if (table === 'business_profiles') {
      const owned = f.id === OWN_PROFILE;
      if (f.user_id !== undefined) return owned && f.user_id === CALLER ? { id: f.id } : null;
      return { id: f.id, user_id: owned ? CALLER : 'u-2', company_name: 'Teszt Kft', ...w.profile };
    }
    if (table === 'profiles') return { daily_chat_count: 1, daily_chat_date: new Date().toISOString().slice(0, 10) };
    const rows = w.tables?.[table] ?? [];
    return table === 'grants' && select.includes('title') ? rows.map((r) => Object.fromEntries(select.split(', ').map((c) => [c, r[c] ?? null]))) : rows;
  };
  const serviceClient = {
    rpc: (name: string) => { calls.rpc.push(name); if (name === 'match_grant_chunks' && w.search) return w.search(); if (name === 'search_grants') return Promise.resolve({ data: w.foundError ? null : w.found ?? [], error: w.foundError ?? null }); return Promise.resolve({ data: name === 'match_grant_chunks' ? w.hits ?? [] : [{ allowed: true }], error: null }); },
    from: (table: string) => {
      let select = '';
      const f: Record<string, string> = {};
      const done = () => { calls.reads.push(`${table}:${select}`); return Promise.resolve({ data: rowsFor(table, select, f), error: null }); };
      const b = {
        select: (s: string) => { select = s; return b; },
        eq: (c: string, v: string) => { f[c] = v; return b; },
        in: () => b,
        gt: () => b,
        order: () => b,
        limit: () => b,
        maybeSingle: done,
        single: done,
        update: (row?: unknown) => { calls.updates.push(table); calls.written.push([table, row]); return b; },
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => done().then(ok, bad),
      };
      return b;
    },
  };
  const env: Record<string, string | undefined> = { SUPABASE_URL: 'http://x', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  const deps: Deps = {
    // deno-lint-ignore no-explicit-any
    createClient: ((_u: string, key: string) => (key === 'service' ? serviceClient : userClient)) as any,
    env: (n) => env[n],
  };
  return { deps, calls };
}

const req = (body: unknown) =>
  new Request('http://x/chat-with-gemini', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
    body: JSON.stringify(body),
  });

Deno.test('a foreign match_id: 403 in Hungarian, the daily chat cap is not consumed, the match is not read', async () => {
  const { deps, calls } = setup({ matchBusinessId: OTHER_PROFILE });
  const res = await handler(req({ message: 'Mennyi a határidő?', match_id: 'm-foreign' }), deps);
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error, 'Nincs jogosultság a megadott pályázati találathoz');
  assertEquals(calls.rpc, [], 'consume_daily_chat must not run');
  assert(!calls.reads.includes('grant_matches:*, grants(*)'), calls.reads.join(', '));
  assertEquals(calls.updates, []);
});

Deno.test('a foreign match_id next to the caller\'s own profile id is still refused', async () => {
  const { deps, calls } = setup({ matchBusinessId: OTHER_PROFILE });
  const res = await handler(req({ message: 'Szia', business_profile_id: OWN_PROFILE, match_id: 'm-foreign' }), deps);
  assertEquals(res.status, 403);
  assertEquals(calls.rpc, []);
});

Deno.test('an own match_id passes: the cap is consumed and the discussed grant is read', async () => {
  const { deps, calls } = setup({ matchBusinessId: OWN_PROFILE });
  // No ANTHROPIC_API_KEY in the fake env, so the run stops before any AI call (503, the cap given back).
  const res = await handler(req({ message: 'Mennyi a határidő?', match_id: 'm-own' }), deps);
  assert(res.status !== 403, `status ${res.status}`);
  assertEquals(calls.rpc, ['consume_daily_chat']);
  assert(calls.reads.includes('grant_matches:*, grants(*)'), calls.reads.join(', '));
  assert(calls.reads.includes('business_profiles:*'), 'the match profile is used as company data');
});

Deno.test('an unknown match_id: no 403, the chat goes on without reading a grant', async () => {
  const { deps, calls } = setup({ matchBusinessId: null });
  const res = await handler(req({ message: 'Szia', match_id: 'm-missing' }), deps);
  assert(res.status !== 403, `status ${res.status}`);
  assertEquals(calls.rpc, ['consume_daily_chat']);
  assert(!calls.reads.includes('grant_matches:*, grants(*)'), calls.reads.join(', '));
});

// The provider answers without a network: `answer` says what each model endpoint returns.
async function withModel(answer: (url: string) => Response, run: () => Promise<Response>): Promise<Response> {
  const real = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request) => Promise.resolve(answer(input instanceof Request ? input.url : String(input)))) as typeof fetch;
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}
const QUOTED = 'Invalid value: TITKOS-KERDES';
const refuse = () => new Response(JSON.stringify({ error: { code: 400, message: QUOTED, status: 'INVALID_ARGUMENT' } }), { status: 400 });
const withKey = (deps: Deps): Deps => ({ ...deps, sleep: () => Promise.resolve(), env: (n) => (n === 'GEMINI_API_KEY' || n === 'ANTHROPIC_API_KEY' ? 'k' : deps.env(n)) });

Deno.test("no answer from the model: 503 with our own Hungarian text, the chat given back, not the provider's error text", async () => {
  const { deps, calls } = setup({ matchBusinessId: OWN_PROFILE });
  const res = await withModel(refuse, () => handler(req({ message: 'TITKOS-KERDES', match_id: 'm-own' }), withKey(deps)));
  assertEquals(res.status, 503);
  assertEquals(await res.json(), { code: 'gemini_busy', error: 'Az AI-szolgáltatás most nem elérhető, a hiba nálunk van. Próbáld újra később.' });
  assertEquals(calls.updates, ['profiles']);
});

Deno.test('a failed knowledge search does not put the error text next to a good reply', async () => {
  const reply = { content: [{ type: 'text', text: JSON.stringify({ reply: 'Szia!' }) }], stop_reason: 'end_turn' };
  const { deps } = setup({ matchBusinessId: null });
  const res = await withModel(
    (url) => (url.includes('embed') ? refuse() : new Response(JSON.stringify(reply), { headers: { 'Content-Type': 'application/json' } })),
    () => handler(req({ message: 'Szia' }), withKey(deps)),
  );
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals([body.reply, body.debug.embed_error], ['Szia!', 'failed']);
  assert(!JSON.stringify(body).includes('TITKOS'), JSON.stringify(body));
});

// Marveen 11376: the chat must not contradict the eligibility check, and names the closing that counts now.
const G213 = {
  id: 'g-1', title: 'GINOP Plusz 2.1.3', deadline: '2099-05-03T22:00:00Z',
  source_url: 'https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=GINOP_PLUSZ-2.1.3-24',
};
const WINDOWS = [{ call_code: 'GINOP_PLUSZ-2.1.3-24', label: '4', opens_at: null, closes_at: '2098-02-02T11:00:00Z', amount_min: null, amount_max: null, checked_on: '2026-12-10' }];

async function chat(w: Partial<World>, replies: (string | null)[], body: Record<string, unknown> = { match_id: 'm-own' }) {
  const { deps, calls } = setup({ matchBusinessId: OWN_PROFILE, grant: G213, profile: { yearly_revenue: 5_000_000 }, tables: { grant_call_texts: CALLS, grant_windows: WINDOWS }, ...w });
  const prompts: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const sent = JSON.parse(init?.body ? String(init.body) : await (input as Request).text());
    if (sent.content) return new Response(JSON.stringify({ embedding: { values: Array(768).fill(0.1) } }));
    prompts.push(sent.system);
    const reply = replies[prompts.length - 1];
    if (reply === null || reply === undefined) return refuse();
    const answer = { content: [{ type: 'text', text: reply }], stop_reason: 'end_turn' };
    return new Response(JSON.stringify(answer), { headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  try {
    const res = await handler(req({ message: 'Elég az árbevételem és a létszámom?', ...body }), withKey(deps));
    const sent = await res.json();
    return { status: res.status, reply: sent.reply as string, prompts, updated: sent.database_updated as boolean, written: calls.written };
  } finally {
    globalThis.fetch = real;
  }
}
const says = (reply: string) => JSON.stringify({ reply });
const EXCLUDED = /^Kizáró ok: éves árbevétel \(a kiírásban: legalább 42.857.143 Ft, a profilodban: 5.000.000 Ft\) \(a felhívás 2026\. 11\. 13-i szövege alapján\)\./;

Deno.test('the model gets the check of the discussed grant for this company, and the closing that counts', async () => {
  const r = await chat({}, [says('Kizáró ok: éves árbevétel.')]);
  assertEquals([r.status, r.prompts.length], [200, 1]);
  assertMatch(r.reply, EXCLUDED);
  assertMatch(r.prompts[0], /\nEredmény: Kizáró ok: éves árbevétel \(a kiírásban: legalább 42.857.143 Ft, a profilodban: 5.000.000 Ft\)\n/);
  assertStringIncludes(r.prompts[0], 'Beadási határidő: 2098. 02. 02. 12:00');
  const unknown = await chat({ profile: {} }, [says('Nem tudjuk.')]);
  assertStringIncludes(unknown.prompts[0], 'Eredmény: Nem tudjuk, hiányzik: ');
});

Deno.test('a database before the migrations: the chat answers, and says that nothing was checked', async () => {
  const r = await chat({ tables: {} }, [says('Szia!')]);
  assert(/^Ennek a kiírásnak a jogosultsági feltételeit nem ellenőriztük, .*\n\nSzia!$/.test(r.reply), r.reply);
  assertStringIncludes(r.prompts[0], 'Eredmény: ennek a kiírásnak a feltételeit nem ellenőriztük');
  assertStringIncludes(r.prompts[0], 'Beadási határidő: 2099. 05. 04.');
});

Deno.test('a reply that claims eligibility is asked again once, with a reminder', async () => {
  const r = await chat({}, [says('A létszámnál megfelelsz.'), says('A kiírás legalább 3 főt kér.')]);
  assertEquals(r.prompts.length, 2);
  assertMatch(r.reply, EXCLUDED);
  assert(r.reply.endsWith('\n\nA kiírás legalább 3 főt kér.'), r.reply);
  assert(r.prompts[1].startsWith(r.prompts[0].split('\n\nA válaszod KIZÁRÓLAG')[0]) && r.prompts[1].includes('Az előző változatod azt állította'), r.prompts[1].slice(-300));
});

// "Nincs ilyen feltétel." is a claim only next to the answer (Ellenőr 11535, H1).
Deno.test('a claim that the answer makes one is asked again too', async () => {
  const rest = 'A kiírás legalább 3 főt kér.';
  const r = await chat({}, [says(`Nincs ilyen feltétel. ${rest}`), says(rest)]);
  assertEquals(r.prompts.length, 2);
  assert(r.reply.endsWith(`\n\n${rest}`) && !r.reply.includes('Nincs ilyen'), r.reply);
});

Deno.test("claimed twice, or the second call fails: the check's own words go out", async () => {
  for (const second of [says('A céged jogosult.'), null, 'Nem JSON: megfelelsz.']) {
    const r = await chat({}, [says('Megfelelsz.'), second]);
    assertEquals(r.status, 200);
    assertMatch(r.reply, EXCLUDED);
  }
  const general = await chat({ matchBusinessId: null }, [says('Megfelelsz.'), says('Megfelelsz.')], {});
  assertEquals(general.reply.startsWith('Azt, hogy a céged indulhat-e egy pályázaton, itt nem tudom megmondani.'), true, general.reply);
});

Deno.test('the live sentence of 12-10: asked again, and when it stays, it is taken out and the rest goes out', async () => {
  const rest = 'A beadási határidő 2098. 02. 02. 12:00, a támogatás aránya pedig legfeljebb 70% lehet a projekt költségéből.';
  const live = says(`Nincs árbevételi küszöb. ${rest}`);
  const r = await chat({}, [live, live]);
  assertEquals(r.prompts.length, 2);
  assertMatch(r.reply, EXCLUDED);
  assert(r.reply.endsWith(`\n\n${rest}`) && !r.reply.includes('Nincs árbevételi'), r.reply);
});

Deno.test("the check's sentence stands in front by the question or by the answer, and once in a conversation", async () => {
  const closing = 'A határidő 2098. 02. 02. 12:00.';
  assertEquals((await chat({}, [says(closing)], { match_id: 'm-own', message: 'Mennyi a határidő?' })).reply, closing);
  const byAnswer = await chat({}, [says('A kiírás legalább 3 fős létszámot kér.')], { match_id: 'm-own', message: 'És az én esetemben?' });
  assertMatch(byAnswer.reply, EXCLUDED);
  const history = [{ id: '1', sender: 'user', text: 'Elég?' }, { id: '2', sender: 'ai', text: byAnswer.reply }];
  const again = await chat({}, [says('Nézd meg a felhívást.')], { match_id: 'm-own', history });
  assertEquals(again.reply, 'A kizáró ok továbbra is fennáll: éves árbevétel.\n\nNézd meg a felhívást.');
});

Deno.test('a figure given now: the answer goes out with the result for that one', async () => {
  const reply = JSON.stringify({ reply: 'Rögzítettem az árbevételt.', profile_updates: { revenue: 90_000_000 } });
  const r = await chat({}, [reply], { match_id: 'm-own', message: 'Az árbevételünk 90 millió.' });
  assertStringIncludes(r.prompts[0], 'Eredmény: Kizáró ok: éves árbevétel');
  assert(r.reply.startsWith('Nem tudjuk, hiányzik: ') && r.reply.endsWith('\n\nRögzítettem az árbevételt.'), r.reply);
  const other = await chat({ profile: { yearly_revenue: 5_000_000, avg_headcount: 1 } }, [reply], { match_id: 'm-own', message: 'Az árbevételünk 90 millió.' });
  assert(other.reply.startsWith('Kizáró ok: létszám (a kiírásban: legalább 3 fő, a profilodban: 1 fő) ('), other.reply);
});

// Review of PR #437, note 3: the model's figures went into the profile as they came.
Deno.test("the model's figure goes into the profile only whole, not negative and within the app's limits", async () => {
  const figures = (w: { written: [string, unknown][] }) => w.written.filter(([t]) => t === 'business_profiles').map(([, row]) => {
    const { updated_at: _at, ...rest } = row as Record<string, unknown>;
    return rest;
  });
  const give = (profile_updates: unknown) => chat({}, [JSON.stringify({ reply: 'Rendben.', profile_updates })], { match_id: 'm-own', message: 'Új adat.' });

  const good = await give({ revenue: 90_000_000, employee_count: 12 });
  assertEquals([figures(good), good.updated], [[{ yearly_revenue: 90_000_000, employee_count: 12 }], true]);

  for (const bad of [{ revenue: -5 }, { employee_count: 1.5 }, { employee_count: 1_000_001 }, { revenue: 1e20 }, { revenue: 1e15 }, { revenue: -1, employee_count: 2_147_483_648 }]) {
    const r = await give(bad);
    assertEquals([figures(r), r.updated, r.status], [[], false, 200], JSON.stringify(bad));
  }

  const half = await give({ revenue: -5, employee_count: 12 });
  assertEquals([figures(half), half.updated], [[{ employee_count: 12 }], true]);
});

Deno.test('without a match, the similar grants have the closing that counts too', async () => {
  const tables = { grant_windows: WINDOWS, grants: [{ ...G213, grant_type: 'hitel' }] };
  const r = await chat({ matchBusinessId: null, tables, hits: [{ grant_id: 'g-1', content: 'Részlet.', similarity: 0.7 }] }, [says('Szia!')], {});
  assertStringIncludes(r.prompts[0], '- Pályázat címe: GINOP Plusz 2.1.3 (típus: hitel, beadási határidő: 2098. 02. 02. 12:00)\n  Tartalom: Részlet.');
});

// Ellenőr 11364 (E16, E17): Postgres quotes the refused value too.
Deno.test('a knowledge search that fails in the database, or throws, does not put its text next to a good reply', async () => {
  const reply = { content: [{ type: 'text', text: JSON.stringify({ reply: 'Szia!' }) }], stop_reason: 'end_turn' };
  const cases: [string, NonNullable<World['search']>][] = [
    ['rpc_error', () => Promise.resolve({ data: null, error: { code: '22P02', message: QUOTED } })],
    ['rpc_exception', () => Promise.reject(new TypeError(QUOTED))],
  ];
  for (const [field, search] of cases) {
    const { deps } = setup({ matchBusinessId: null, search });
    const res = await withModel(
      (url) => new Response(JSON.stringify(url.includes('embed') ? { embedding: { values: Array(768).fill(0.1) } } : reply), { headers: { 'Content-Type': 'application/json' } }),
      () => handler(req({ message: 'Szia' }), withKey(deps)),
    );
    const body = await res.json();
    assertEquals([res.status, body.reply, body.debug[field]], [200, 'Szia!', 'failed']);
    assert(!JSON.stringify(body).includes('TITKOS-KERDES'), JSON.stringify(body));
  }
});

// Card 63a125ae: with GRANT_SEARCH=words the question is looked for in the calls' own text, and is sent to no one but Claude.
Deno.test('the search by words: no embedding, the found open calls are the knowledge and the sources', async () => {
  const reply = { content: [{ type: 'text', text: JSON.stringify({ reply: 'Szia!' }) }], stop_reason: 'end_turn' };
  const row = (id: string, title: string, over = {}) => ({ id, title, description: `Leírás ${id}`, eligibility_criteria: null, amount_min: null, amount_max: 1, deadline: null, source_closed_at: null, source_url: null, ...over });
  const { deps, calls } = setup({
    matchBusinessId: null,
    found: [{ grant_id: 'g-2', rank: 1 }, { grant_id: 'g-1', rank: 0.5 }],
    tables: { grants: [row('g-1', 'Első'), row('g-2', 'Második')], grant_windows: [] },
  });
  const urls: string[] = [];
  const words: Deps = { ...withKey(deps), env: (n) => (n === 'GRANT_SEARCH' ? 'words' : withKey(deps).env(n)) };
  const res = await withModel((url) => { urls.push(new URL(url).hostname); return new Response(JSON.stringify(reply)); }, () => handler(req({ message: 'Gépre van valami?' }), words));
  const body = await res.json();
  assertEquals([res.status, body.sources], [200, ['Második', 'Első']]);
  assertEquals(urls, ['api.anthropic.com']);
  assertEquals(calls.rpc, ['consume_daily_chat', 'search_grants']);

  // With a discussed grant its own text is the knowledge, as before: nothing is searched.
  const own = setup({ matchBusinessId: OWN_PROFILE });
  await withModel(() => new Response(JSON.stringify(reply)), () => handler(req({ message: 'Gépre van valami?', match_id: 'm-own' }), { ...words, createClient: own.deps.createClient }));
  assertEquals(own.calls.rpc, ['consume_daily_chat']);
});

Deno.test('the search by words fails: the chat answers without the knowledge, and the error text stays inside', async () => {
  const reply = { content: [{ type: 'text', text: JSON.stringify({ reply: 'Szia!' }) }], stop_reason: 'end_turn' };
  const { deps } = setup({ matchBusinessId: null, foundError: { code: 'PGRST202', message: QUOTED } });
  const words: Deps = { ...withKey(deps), env: (n) => (n === 'GRANT_SEARCH' ? 'words' : withKey(deps).env(n)) };
  const body = await (await withModel(() => new Response(JSON.stringify(reply)), () => handler(req({ message: 'Gépre van valami?' }), words))).json();
  assertEquals([body.reply, body.debug.rpc_error, body.sources], ['Szia!', 'failed', []]);
  assert(!JSON.stringify(body).includes('TITKOS-KERDES'), JSON.stringify(body));
});
