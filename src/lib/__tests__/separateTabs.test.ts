/**
 * @jest-environment node
 */
// Two tabs of one browser, each a REAL auth client with a storage of its own, as in src/lib/supabase.ts. Only the
// server is a stand-in. Node's BroadcastChannel carries the messages between them, as the browser's does.
import { createClient } from '@supabase/supabase-js';
import { separateTabs } from '../separateTabs';

const g = globalThis as Record<string, unknown>;
const open: BroadcastChannel[] = [];
const clients: { auth: { dispose: () => Promise<void> } }[] = [];
const asked: string[] = [];
let refused = 'nothing';

const jwt = (user: string) => ['{"alg":"HS256"}', JSON.stringify({ sub: user, exp: Math.floor(Date.now() / 1000) + 3600 }), 'x']
  .map((part) => Buffer.from(part).toString('base64url')).join('.');

const server = async (input: unknown, init?: { body?: unknown }) => {
  const url = String(input);
  asked.push(url.replace(/^.*\/auth\/v1/, ''));
  if (url.includes(refused)) throw new TypeError('Failed to fetch');
  if (url.includes('/logout')) return new Response(null, { status: 204 });
  const id = String(JSON.parse(String(init?.body)).email).split('@')[0];
  return new Response(JSON.stringify({
    access_token: jwt(id), refresh_token: `r-${id}`, token_type: 'bearer', expires_in: 3600, user: { id, email: `${id}@pelda.test`, aud: 'authenticated' },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

function tab(apart = true) {
  const stored = new Map<string, string>();
  const seen: string[] = [];
  const { auth } = createClient('http://127.0.0.1:1', 'anon', {
    global: { fetch: server as unknown as typeof fetch },
    // CI's Node 20 has no WebSocket, and without one the client throws half made, its channel open: then jest never ends.
    realtime: { transport: class {} as unknown as typeof WebSocket },
    auth: {
      autoRefreshToken: false, persistSession: true, detectSessionInUrl: false,
      storage: {
        getItem: async (k) => stored.get(k) ?? null,
        setItem: async (k, v) => { stored.set(k, v); },
        removeItem: async (k) => { stored.delete(k); },
      },
    },
  });
  clients.push({ auth: auth as unknown as { dispose: () => Promise<void> } });
  if (apart) open.push(separateTabs(auth, (name) => new BroadcastChannel(name)));
  auth.onAuthStateChange((event, session) => { seen.push(`${event}:${session?.user.id ?? '-'}`); });
  return { auth, stored, seen, signIn: (who: string) => auth.signInWithPassword({ email: `${who}@pelda.test`, password: 'x' }) };
}
const settle = () => new Promise((done) => setTimeout(done, 60));

beforeEach(() => {
  // The client opens its channel only in a browser.
  g.window = { addEventListener: () => {}, removeEventListener: () => {} };
  g.document = { visibilityState: 'visible' };
  refused = 'nothing';
  asked.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => {}); // the client prints the failed request
  jest.spyOn(console, 'warn').mockImplementation(() => {}); // more than one client in one page: that is the point here
});
afterEach(async () => {
  open.splice(0).forEach((channel) => channel.close());
  await Promise.all(clients.splice(0).map(({ auth }) => auth.dispose()));
  delete g.window;
  delete g.document;
  jest.restoreAllMocks();
});

it('without it, a tab hears of a sign-in it has no session of: the fault, and the proof that this test sees it', async () => {
  const [a, b] = [tab(false), tab(false)];
  await b.signIn('anna');
  await settle();
  expect(a.seen).toContain('SIGNED_IN:anna');
  expect(a.stored.size).toBe(0);
});

it('a sign-in stays on its own tab', async () => {
  const [a, b] = [tab(), tab()];
  await b.signIn('anna');
  await settle();
  expect(b.seen).toContain('SIGNED_IN:anna');
  expect(b.stored.size).toBe(1);
  expect(a.seen).toEqual(['INITIAL_SESSION:-']);
  expect(a.stored.size).toBe(0);
});

it('signing out reaches the other tab of the same user, which forgets its session too, and says it once', async () => {
  const [a, b] = [tab(), tab()];
  await a.signIn('anna');
  await b.signIn('anna');
  await b.auth.signOut();
  await settle();
  for (const { seen, stored } of [a, b]) {
    expect(seen.filter((event) => event === 'SIGNED_OUT:-')).toHaveLength(1);
    expect(stored.size).toBe(0);
  }
  // The other tab ends its own session only: a new sign-in elsewhere in the meantime must not be thrown out.
  expect(asked.filter((path) => path.startsWith('/logout'))).toEqual(['/logout?scope=global', '/logout?scope=local']);
});

it('another user on the other tab stays signed in', async () => {
  const [a, b] = [tab(), tab()];
  await a.signIn('bela');
  await b.signIn('anna');
  await b.auth.signOut();
  await settle();
  expect(a.seen).not.toContain('SIGNED_OUT:-');
  expect((await a.auth.getSession()).data.session?.user.id).toBe('bela');
});

it('a sign-out that failed signs nobody out', async () => {
  const [a, b] = [tab(), tab()];
  await a.signIn('anna');
  await b.signIn('anna');
  refused = 'scope=global';
  expect((await b.auth.signOut()).error).toBeTruthy();
  await settle();
  for (const { seen, stored } of [a, b]) {
    expect(seen).not.toContain('SIGNED_OUT:-');
    expect(stored.size).toBe(1);
  }
});

it('signed in again at once: the other tab signing out does not come back as an echo', async () => {
  const [a, b] = [tab(), tab()];
  await a.signIn('anna');
  await b.signIn('anna');
  await b.auth.signOut();
  await b.signIn('anna');
  await settle();
  expect(a.stored.size).toBe(0);
  expect(b.stored.size).toBe(1);
});

it('a tab where nobody is signed in stays as it is', async () => {
  const [a, b] = [tab(), tab()];
  await b.signIn('anna');
  await b.auth.signOut();
  await settle();
  expect(a.seen).toEqual(['INITIAL_SESSION:-']);
});
