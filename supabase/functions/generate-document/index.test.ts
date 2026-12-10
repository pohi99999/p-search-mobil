// The wiring of the document (Ellenőr 11450): the model gets the closing of the window that counts now. The real handler
// runs over a fake database; the model refuses, so nothing after the prompt is looked at.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { handler } from './index.ts';

const USER = '00000000-0000-4000-8000-000000000001';
const GRANT = {
  id: 'g1', title: 'GINOP Plusz 2.1.3', grant_type: 'VNT', deadline: '2099-05-03T22:00:00Z',
  source_url: 'https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=GINOP_PLUSZ-2.1.3-24',
};
const WINDOW = { call_code: 'GINOP_PLUSZ-2.1.3-24', label: '4', opens_at: null, closes_at: '2098-02-02T11:00:00Z', amount_min: null, amount_max: null, checked_on: '2026-12-10' };
const ENV = { SUPABASE_URL: 'http://db.test', SUPABASE_ANON_KEY: 'anon', GEMINI_API_KEY: 'g' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function prompt(windows: object[]): Promise<string> {
  const sent: string[] = [];
  const rows: Record<string, unknown[]> = {
    profiles: [{ id: USER, subscription_tier: 'pro', trial_ends_at: null }],
    business_profiles: [{ id: 'b1', user_id: USER, company_name: 'Minta Kft.' }],
    grant_matches: [{ id: 'm1', business_id: 'b1', grants: GRANT }],
    grant_windows: windows,
  };
  const real = { fetch: globalThis.fetch, env: Object.keys(ENV).map((k) => [k, Deno.env.get(k)] as const) };
  for (const [k, v] of Object.entries(ENV)) Deno.env.set(k, v);
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== 'db.test') {
      sent.push(String(init?.body));
      return Promise.resolve(json({ error: { code: 400, message: 'x', status: 'INVALID_ARGUMENT' } }, 400));
    }
    if (url.pathname.startsWith('/auth/')) return Promise.resolve(json({ id: USER }));
    const found = rows[url.pathname.split('/').pop()!] ?? [];
    return Promise.resolve(json(new Headers(init?.headers).get('Accept')?.includes('object') ? found[0] ?? null : found));
  }) as typeof fetch;
  try {
    const res = await handler(new Request('http://x/generate-document', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_profile_id: 'b1', match_id: 'm1' }),
    }));
    assertEquals(res.status, 500, await res.text());
    assert(sent.length > 0, 'the model was not asked');
    return sent[0];
  } finally {
    globalThis.fetch = real.fetch;
    for (const [k, v] of real.env) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

Deno.test('the document is written for the window that counts now, and without windows for the one deadline', async () => {
  assertStringIncludes(await prompt([WINDOW]), 'Beadási határidő: 2098. 02. 02. 12:00');
  assertStringIncludes(await prompt([]), 'Beadási határidő: 2099. 05. 04.');
});
