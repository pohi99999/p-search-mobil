// The match ownership check of the Copilot chat. The match is read with the service role, so without the check a
// foreign match_id put another company's matched grant into the prompt. The handler runs here with fake clients.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { CHAT_FAILED_TEXT, handler, type Deps } from './index.ts';

const CALLER = 'u-1';
const OWN_PROFILE = 'bp-own';
const OTHER_PROFILE = 'bp-other';

type World = { matchBusinessId: string | null; search?: () => Promise<{ data: unknown; error: unknown }> };

function setup(w: World) {
  const calls = { rpc: [] as string[], reads: [] as string[], updates: [] as string[] };
  const userClient = {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: CALLER } }, error: null }) },
  };
  const rowsFor = (table: string, select: string, f: Record<string, string>) => {
    if (table === 'grant_matches' && select === 'business_id') {
      return w.matchBusinessId === null ? null : { business_id: w.matchBusinessId };
    }
    if (table === 'grant_matches') return { id: f.id, business_id: w.matchBusinessId, grants: { id: 'g-1', title: 'Pályázat' } };
    if (table === 'business_profiles') {
      const owned = f.id === OWN_PROFILE;
      if (f.user_id !== undefined) return owned && f.user_id === CALLER ? { id: f.id } : null;
      return { id: f.id, user_id: owned ? CALLER : 'u-2', company_name: 'Teszt Kft' };
    }
    if (table === 'profiles') return { daily_chat_count: 1, daily_chat_date: new Date().toISOString().slice(0, 10) };
    return [];
  };
  const serviceClient = {
    rpc: (name: string) => { calls.rpc.push(name); if (name === 'match_grant_chunks' && w.search) return w.search(); return Promise.resolve({ data: [{ allowed: true }], error: null }); },
    from: (table: string) => {
      let select = '';
      const f: Record<string, string> = {};
      const done = () => { calls.reads.push(`${table}:${select}`); return Promise.resolve({ data: rowsFor(table, select, f), error: null }); };
      const b = {
        select: (s: string) => { select = s; return b; },
        eq: (c: string, v: string) => { f[c] = v; return b; },
        in: () => b,
        order: () => b,
        limit: () => b,
        maybeSingle: done,
        single: done,
        update: () => { calls.updates.push(table); return b; },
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
  // No GEMINI_API_KEY in the fake env, so the run stops before any AI call (500, the cap given back).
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
const withKey = (deps: Deps): Deps => ({ ...deps, env: (n) => (n === 'GEMINI_API_KEY' ? 'k' : deps.env(n)) });

Deno.test("a failed run answers in our own words, not with the provider's error text", async () => {
  const { deps } = setup({ matchBusinessId: OWN_PROFILE });
  const res = await withModel(refuse, () => handler(req({ message: 'TITKOS-KERDES', match_id: 'm-own' }), withKey(deps)));
  assertEquals(res.status, 500);
  assertEquals(await res.json(), { error: CHAT_FAILED_TEXT });
});

Deno.test('a failed knowledge search does not put the error text next to a good reply', async () => {
  const reply = { candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify({ reply: 'Szia!' }) }] }, finishReason: 'STOP' }] };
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

// Ellenőr 11364 (E16, E17): Postgres quotes the refused value too.
Deno.test('a knowledge search that fails in the database, or throws, does not put its text next to a good reply', async () => {
  const reply = { candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify({ reply: 'Szia!' }) }] }, finishReason: 'STOP' }] };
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
