// The wiring of the two e-mails (Ellenőr 11450): the columns they read and the submission windows put on every grant.
// The real handlers run over a fake database that gives only the columns asked for, with a set clock.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { handler as weeklyDigest } from '../weekly-digest/index.ts';
import { handler as deadlineReminders } from './index.ts';

const USER = '00000000-0000-4000-8000-000000000001';
const SOURCE = 'https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=GINOP_PLUSZ-2.1.3-24';
const GRANT = {
  id: 'g213', title: 'GINOP 2.1.3', provider: 'p', grant_type: 'VNT', amount_min: 20_000_000, amount_max: 50_000_000,
  deadline: '2027-05-03T22:00:00Z', source_closed_at: null, source_url: SOURCE, description: 'x',
};
const WINDOW = { call_code: 'GINOP_PLUSZ-2.1.3-24', amount_min: 30_000_000, amount_max: 100_000_000, checked_on: '2026-12-10' };
const WINDOWS = [
  { ...WINDOW, label: '4', opens_at: '2026-12-01T08:00:00Z', closes_at: '2027-02-02T11:00:00Z' },
  { ...WINDOW, label: '5', opens_at: '2027-04-02T07:00:00Z', closes_at: '2027-05-04T10:00:00Z' },
];
const ENV: Record<string, string> = {
  SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', SCHEDULER_SECRET: 's', RESEND_API_KEY: 'r',
  REMINDERS_ENABLED: 'true', DIGEST_ENABLED: 'true', DIGEST_ALLOWLIST: USER,
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** One scheduled run at `at`; the texts of the e-mails sent. */
async function run(handler: (req: Request) => Promise<Response>, at: string, o: { windows?: boolean; from: 'followed' | 'match' }): Promise<string[]> {
  const sent: string[] = [];
  const RealDate = Date;
  const now = RealDate.parse(at);
  const real = { fetch: globalThis.fetch, env: Object.keys(ENV).map((k) => [k, Deno.env.get(k)] as const) };
  for (const [k, v] of Object.entries(ENV)) Deno.env.set(k, v);
  globalThis.Date = class extends RealDate {
    constructor(...a: unknown[]) {
      super(...(a.length > 0 ? a : [now]) as [number]);
    }
    static override now = () => now;
  } as DateConstructor;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === 'api.resend.com') {
      const mail = JSON.parse(String(init?.body));
      sent.push(`${mail.subject}\n${mail.text}`);
      return Promise.resolve(json({ id: 'x' }));
    }
    assertEquals(url.hostname, 'db.test');
    if (url.pathname.startsWith('/auth/')) return Promise.resolve(json({ id: USER, email: 'a@example.test' }));
    if (init?.method && init.method !== 'GET') return Promise.resolve(json([], 201));
    const columns = (url.searchParams.get('select') ?? '').match(/grants\(([^)]*)\)/)?.[1].split(',').map((c) => c.trim()) ?? [];
    const grant = Object.fromEntries(Object.entries(GRANT).filter(([k]) => columns.includes(k)));
    const rows: Record<string, unknown[]> = {
      profiles: [{ id: USER, weekly_digest_last_sent_at: null, subscription_tier: 'pro', trial_ends_at: null }],
      business_profiles: [{ id: 'b1', company_name: 'Minta Kft.' }],
      followed_grants: o.from === 'followed' ? [{ grants: grant }] : [],
      grant_matches: o.from === 'match' ? [{ id: 'm1', match_score: 80, status: 'new', feedback: null, created_at: at, grants: grant }] : [],
      grant_windows: WINDOWS,
    };
    const table = url.pathname.split('/').pop()!;
    if (table === 'grant_windows' && o.windows === false) return Promise.resolve(json({ code: 'PGRST205', message: 'x' }, 404));
    return Promise.resolve(json(rows[table] ?? []));
  }) as typeof fetch;
  try {
    const res = await handler(new Request('http://x/', { method: 'POST', headers: { Authorization: 'Bearer s', 'Content-Type': 'application/json' }, body: '{}' }));
    assertEquals(res.status, 200, await res.text());
    return sent;
  } finally {
    globalThis.Date = RealDate;
    globalThis.fetch = real.fetch;
    for (const [k, v] of real.env) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

Deno.test('the reminder goes 14 days before the closing of the open window, and before the next opening', async () => {
  const at = (iso: string, windows = true) => run(deadlineReminders, iso, { from: 'followed', windows });
  const [closing, ...more] = await at('2027-01-19T06:10:00Z');
  assertEquals(more, []);
  assertStringIncludes(closing, 'GINOP 2.1.3: beadási határidő 2027. 02. 02.');
  assertStringIncludes((await at('2027-03-19T06:10:00Z'))[0], 'GINOP 2.1.3: a benyújtás kezdete 2027. 04. 02.');
  // Without the table the one deadline counts, as before.
  assertEquals(await at('2027-01-19T06:10:00Z', false), []);
  assertStringIncludes((await at('2027-04-20T05:10:00Z', false))[0], 'GINOP 2.1.3: beadási határidő 2027. 05. 04.');
});

Deno.test('the weekly e-mail has the closing and the amount of the window, for a match and for a followed grant', async () => {
  for (const from of ['match', 'followed'] as const) {
    const [letter] = await run(weeklyDigest, '2027-01-25T06:10:00Z', { from });
    assertStringIncludes(letter, 'GINOP 2.1.3: 2027. 02. 02.', from);
    if (from === 'match') assert(/100\s*(?:M|millió|000 000)/.test(letter.replaceAll(' ', ' ')), letter);
  }
  // Without the table the call is far from its one deadline: the followed grant alone sends nothing.
  assertEquals(await run(weeklyDigest, '2027-01-25T06:10:00Z', { from: 'followed', windows: false }), []);
});
