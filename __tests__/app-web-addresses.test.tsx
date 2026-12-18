// Round 12-18 (web review, item 4): App hands the addresses to the navigator in a browser only, and mounts it there once
// the stored session is read: the navigator reads the address a single time, and before that it knows the sign-in only.
import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { linking } from '../src/config/linking';

const mockGetSession = jest.fn();
jest.mock('../src/lib/supabase', () => ({
  supabase: { auth: { getSession: () => mockGetSession(), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } },
}));
jest.mock('react-native-google-mobile-ads', () => () => ({ initialize: () => Promise.resolve() }));
jest.mock('@sentry/react-native', () => ({ init: jest.fn() }));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  NavigationContainer: 'NavigationContainer',
  useNavigationContainerRef: () => ({ getCurrentRoute: () => undefined }),
}));
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({ Navigator: ({ children }: any) => children, Screen: 'StackScreen' }),
}));
jest.mock('../src/context/BillingContext', () => ({ BillingProvider: ({ children }: any) => children }));
jest.mock('../src/context/ProfileContext', () => ({ ProfileProvider: ({ children }: any) => children }));
for (const name of ['Auth', 'Home', 'Onboarding', 'Paywall', 'ActionPlan', 'CopilotChat', 'Settings', 'DocumentUpload', 'GrantDetail', 'FollowedGrants']) {
  jest.doMock(`../src/screens/${name}Screen`, () => ({ [`${name}Screen`]: () => null }));
}
// The web's own pieces, not under test here.
jest.mock('../src/components/WebNotifier', () => ({ WebNotifier: () => null }));
jest.mock('../src/components/EmailConfirmationGate', () => ({ EmailConfirmationGate: ({ children }: any) => children }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const App = require('../App').default;
const os = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
const on = (value: string) => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => value });

let tree: renderer.ReactTestRenderer | undefined;
const mount = async () => { await act(async () => { tree = renderer.create(<App />); }); };
const containers = () => tree!.root.findAllByType('NavigationContainer' as never);
const screens = () => tree!.root.findAllByType('StackScreen' as never).map((s) => s.props.name);

afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined;
  Object.defineProperty(Platform, 'OS', os);
});

describe('the addresses in App', () => {
  it('web: nothing is mounted until the stored session is read, then the signed-in screens at once, with the addresses', async () => {
    on('web');
    let answer!: (v: unknown) => void;
    mockGetSession.mockReturnValue(new Promise((r) => { answer = r; }));
    await mount();
    expect(containers()).toHaveLength(0);
    await act(async () => { answer({ data: { session: { user: { id: 'u1' } } } }); });
    expect(containers()).toHaveLength(1);
    expect(containers()[0].props.linking).toBe(linking);
    expect(screens()).toContain('Settings');
    expect(screens()).not.toContain('Auth');
  });

  it('web: a session that cannot be read opens the sign-in, it does not keep the page waiting', async () => {
    on('web');
    mockGetSession.mockRejectedValue(new Error('storage'));
    await mount();
    expect(screens()).toEqual(['Auth']);
  });

  it('phone: no addresses, and the navigator is there from the first frame', async () => {
    on('android');
    mockGetSession.mockReturnValue(new Promise(() => {}));
    await mount();
    expect(containers()).toHaveLength(1);
    expect(containers()[0].props.linking).toBeUndefined();
  });
});
