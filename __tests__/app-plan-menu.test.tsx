// Round 12-24 (D3, Péter 22213): in App the action plan stands beside the side menu and its frame fills the window, from
// WIDE_MIN_WIDTH in a browser. Under it and on a phone the screen and its frame are what they were.
import React from 'react';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { WEB_MAX_CONTENT_WIDTH } from '../src/components/WebFrame';
import { WIDE_MIN_WIDTH } from '../src/lib/layoutMode';

jest.mock('../src/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: { user: { id: 'u1' } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('react-native-google-mobile-ads', () => () => ({ initialize: () => Promise.resolve() }));
jest.mock('@sentry/react-native', () => ({ init: jest.fn() }));
jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'MaterialCommunityIcons' }));
let mockRoute = 'ActionPlan';
jest.mock('@react-navigation/native', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    ...jest.requireActual('@react-navigation/native'),
    NavigationContainer: ({ children, onReady }: any) => { useEffect(() => { onReady(); }, [onReady]); return children; },
    useNavigationContainerRef: () => ({ getCurrentRoute: () => ({ name: mockRoute }) }),
  };
});
// Only the open screen is mounted, with a navigation of its own.
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({
    Navigator: ({ children }: any) => children,
    Screen: ({ name, component: Screen }: any) => (name === mockRoute ? <Screen navigation={{ popTo: jest.fn(), navigate: jest.fn(), replace: jest.fn(), reset: jest.fn() }} route={{ name }} /> : null),
  }),
}));
jest.mock('../src/context/BillingContext', () => ({ BillingProvider: ({ children }: any) => children, useBilling: () => ({ isPro: true }) }));
jest.mock('../src/context/ProfileContext', () => ({ ProfileProvider: ({ children }: any) => children }));
for (const name of ['Auth', 'Home', 'Onboarding', 'Paywall', 'ActionPlan', 'CopilotChat', 'Settings', 'DocumentUpload', 'GrantDetail', 'FollowedGrants', 'AllGrants']) {
  jest.doMock(`../src/screens/${name}Screen`, () => ({ [`${name}Screen`]: () => `${name} screen` }));
}
jest.mock('../src/components/WebNotifier', () => ({ WebNotifier: () => null }));
jest.mock('../src/components/EmailConfirmationGate', () => ({ EmailConfirmationGate: ({ children }: any) => children }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const App = require('../App').default;
const os = Object.getOwnPropertyDescriptor(Platform, 'OS')!;

let tree: renderer.ReactTestRenderer | undefined;
async function open(route: string, width: number, platform = 'web') {
  mockRoute = route;
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => platform });
  (useWindowDimensions as jest.Mock).mockReturnValue({ width, height: 800, scale: 1, fontScale: 1 });
  await act(async () => { tree = renderer.create(<App />); });
  const hosts = (id: string) => tree!.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
  const frame = hosts('web-frame')[0];
  return {
    menus: hosts('side-menu').length,
    frame: frame ? StyleSheet.flatten(frame.props.style).maxWidth : undefined,
    shown: JSON.stringify(tree!.toJSON()).includes(`${route} screen`),
  };
}

afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined;
  Object.defineProperty(Platform, 'OS', os);
});

describe('the action plan in App', () => {
  it.each([WIDE_MIN_WIDTH, 1440])('a %s px browser window: the menu beside it, in a frame as wide as the window', async (width) => {
    expect(await open('ActionPlan', width)).toEqual({ menus: 1, frame: '100%', shown: true });
  });

  it.each([WIDE_MIN_WIDTH - 1, 390])('a %s px browser window: no menu, the reading width, as before', async (width) => {
    expect(await open('ActionPlan', width)).toEqual({ menus: 0, frame: WEB_MAX_CONTENT_WIDTH, shown: true });
  });

  it('a phone or a tablet: no menu, however wide it is', async () => {
    expect(await open('ActionPlan', 1280, 'android')).toMatchObject({ menus: 0, shown: true });
  });

  it('the chat keeps its own screen without the menu, on a wide window too', async () => {
    expect(await open('CopilotChat', 1440)).toEqual({ menus: 0, frame: WEB_MAX_CONTENT_WIDTH, shown: true });
  });
});
