// The app's own client is the one that is set apart (src/lib/supabase.ts), on the web only.
class Channel {
  closed = false;
  onmessage: unknown = null;
  constructor(readonly name: string) {}
  close() { this.closed = true; }
  postMessage() {}
}

function load(os: string, win?: unknown) {
  const own = new Channel('of the auth client');
  const auth = { broadcastChannel: own as Channel | null, signOut: jest.fn(), getSession: jest.fn() };
  const signOut = auth.signOut;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: { OS: os } }));
    jest.doMock('expo-secure-store', () => ({}));
    jest.doMock('react-native-url-polyfill/auto', () => ({}));
    jest.doMock('@supabase/supabase-js', () => ({ createClient: () => ({ auth }) }));
    jest.doMock('../../config/env', () => ({ SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_ANON_KEY: 'k' }));
    if (win) (globalThis as Record<string, unknown>).window = win;
    require('../supabase');
  });
  return { own, auth, apart: own.closed && auth.broadcastChannel === null && auth.signOut !== signOut };
}

const before = (globalThis as Record<string, unknown>).window;
afterEach(() => {
  (globalThis as Record<string, unknown>).window = before;
  jest.resetModules();
});

it('in a browser the tabs are set apart', () => {
  expect(load('web', { BroadcastChannel: Channel }).apart).toBe(true);
});

it('a browser without BroadcastChannel still starts, and so does the phone app, untouched', () => {
  expect(load('web', {}).own.closed).toBe(false);
  expect(load('android', { BroadcastChannel: Channel }).own.closed).toBe(false);
});
