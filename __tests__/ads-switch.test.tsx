// Ads are off in the build unless EXPO_PUBLIC_ADS_ON is "true" (Marveen 13876, 13878): the app asks for no consent yet.
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { PaywallActivePro } from '../src/components/paywall/PaywallActivePro';
import { PaywallSuccess } from '../src/components/paywall/PaywallSuccess';
import { adsOn } from '../src/config/ads';

const mockInitialize = jest.fn(() => Promise.resolve());
jest.mock('../src/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: { user: { id: 'u1' } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));
jest.mock('react-native-google-mobile-ads', () => () => ({ initialize: () => mockInitialize() }));
jest.mock('@sentry/react-native', () => ({ init: jest.fn() }));
jest.mock('@react-navigation/native', () => ({
  NavigationContainer: ({ children }: any) => children,
  useNavigationContainerRef: () => ({ getCurrentRoute: () => undefined }),
}));
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({ Navigator: ({ children }: any) => children, Screen: 'StackScreen' }),
}));
// It reads the address on the web, and there is no window.location here.
jest.mock('../src/components/EmailConfirmationGate', () => ({ EmailConfirmationGate: ({ children }: any) => children ?? null }));
jest.mock('../src/context/BillingContext', () => ({ BillingProvider: ({ children }: any) => children }));
jest.mock('../src/context/ProfileContext', () => ({ ProfileProvider: ({ children }: any) => children }));
for (const name of ['Auth', 'Home', 'Onboarding', 'Paywall', 'ActionPlan', 'CopilotChat', 'Settings', 'DocumentUpload', 'GrantDetail', 'FollowedGrants', 'AllGrants']) {
  jest.doMock(`../src/screens/${name}Screen`, () => ({ [`${name}Screen`]: () => null }));
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const App = require('../App').default;

const was = { os: Platform.OS, flag: process.env.EXPO_PUBLIC_ADS_ON };
const set = (os: string, flag?: string) => {
  Platform.OS = os as typeof Platform.OS;
  if (flag === undefined) delete process.env.EXPO_PUBLIC_ADS_ON;
  else process.env.EXPO_PUBLIC_ADS_ON = flag;
};
afterEach(() => {
  set(was.os, was.flag);
  mockInitialize.mockClear();
});

it.each([
  ['android', undefined, false],
  ['android', '', false],
  ['android', 'false', false],
  ['android', '1', false],
  ['android', 'true', true],
  ['web', 'true', false],
  ['ios', 'true', false],
])('on %s with EXPO_PUBLIC_ADS_ON=%p the app starts the ad SDK: %s', async (os, flag, on) => {
  set(os, flag);
  expect(adsOn()).toBe(on);
  let tree: any;
  await act(async () => { tree = renderer.create(<App />); });
  expect(mockInitialize).toHaveBeenCalledTimes(on ? 1 : 0);
  act(() => tree.unmount());
});

// The SDK also starts by itself at the first ad request, so a new place that uses the package must be seen here, and
// each place must ask the switch. What each does with it is measured in its own test.
it('only the three known places use the ad package, and each asks the switch', () => {
  const root = join(__dirname, '..');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (e.name === '__tests__' ? [] : files(join(dir, e.name))) : /\.(ts|tsx|js|jsx)$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dir, e.name)] : [],
    );
  const users = [join(root, 'App.tsx'), join(root, 'index.ts'), ...files(join(root, 'src'))].filter((f) => /(from|import|require\()\s*['"]react-native-google-mobile-ads/.test(readFileSync(f, 'utf8')));
  expect(users.map((f) => relative(root, f)).sort()).toEqual(['App.tsx', 'src/components/AdBanner.tsx', 'src/hooks/useInterstitialAd.ts']);
  for (const f of users) expect(readFileSync(f, 'utf8')).toMatch(/\badsOn\(\)/);
});

it('no build profile turns the ads on, and the native part waits too', () => {
  const read = (f: string) => JSON.parse(readFileSync(join(__dirname, '..', f), 'utf8'));
  expect(JSON.stringify(read('eas.json'))).not.toContain('EXPO_PUBLIC_ADS_ON');
  const plugin = read('app.json').expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'react-native-google-mobile-ads');
  expect(plugin[1].delayAppMeasurementInit).toBe(true);
});

const words = (el: React.ReactElement) => {
  let tree: any;
  act(() => { tree = renderer.create(el); });
  const out = tree.root.findAll((n: any) => n.type === 'Text').map((n: any) => [n.props.children].flat().join('')).join(' | ');
  act(() => tree.unmount());
  return out;
};
describe.each([
  ['an active Pro', <PaywallActivePro key="a" onClose={() => {}} onRestore={() => {}} busy={false} />, 'A Pro funkciók elérhetők: akcióterv, dokumentum-vázlat PDF-ben.', 'dokumentum-vázlat PDF-ben, hirdetések nélkül.'],
  ['a new Pro', <PaywallSuccess key="b" onBack={() => {}} />, 'az összes prémium funkcióhoz.', 'az összes prémium funkcióhoz reklámok nélkül.'],
])('the words for %s', (_who, el, off, on) => {
  it('say nothing of ads while they are off, the same on a phone and on the web', () => {
    set('android');
    const phone = words(el);
    expect(phone).toContain(off);
    expect(phone).not.toMatch(/hirdet|reklám/i);
    set('web');
    expect(words(el)).toBe(phone);
  });
  it('say it once the ads are on', () => {
    set('android', 'true');
    expect(words(el)).toContain(on);
  });
});
