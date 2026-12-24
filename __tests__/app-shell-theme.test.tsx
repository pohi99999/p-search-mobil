// "B) Idővonal" (Ellenőr 10671 after #335): the dark look reaches the frame around the screens, not only the screens.
// (A) The web shell paints tokens.bg before the bundle runs (it was transparent: a white page on a slow load).
// (B) App hands the navigation container the token colours and loads the app's font files; removing either left
//     every test green before (Ellenőr's mutants M7, M10, M11).
import React from 'react';
import fs from 'fs';
import path from 'path';
import renderer, { act } from 'react-test-renderer';
import { tokens, ACTIVE_TOKEN_SET } from '../src/config/tokens';
import { APP_FONT_FILES } from '../src/config/fonts';

const mockUseFonts = jest.fn((..._args: unknown[]) => [true, null]);
jest.mock('expo-font', () => ({ useFonts: (...args: unknown[]) => mockUseFonts(...args) }));
jest.mock('../src/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));
jest.mock('react-native-google-mobile-ads', () => () => ({ initialize: () => Promise.resolve() }));
jest.mock('@sentry/react-native', () => ({ init: jest.fn() }));
// The container is a host element here, so the test reads the theme App gives it.
jest.mock('@react-navigation/native', () => ({
  NavigationContainer: 'NavigationContainer',
  DarkTheme: { dark: true, colors: { background: 'rgb(1, 1, 1)' }, fonts: {} },
  DefaultTheme: { dark: false, colors: { background: 'rgb(242, 242, 242)' }, fonts: {} },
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

// eslint-disable-next-line @typescript-eslint/no-require-imports
const App = require('../App').default;

describe('the frame around the screens', () => {
  it('the navigation container gets the token colours, on the dark base in the dark set', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<App />); });
    const theme = tree.root.findByType('NavigationContainer' as any).props.theme;
    expect(theme.colors).toEqual(expect.objectContaining({ background: tokens.bg, card: tokens.surface, text: tokens.ink, border: tokens.line, primary: tokens.fill }));
    expect(theme.dark).toBe(ACTIVE_TOKEN_SET === 'iranytuDark');
    act(() => tree.unmount());
  });

  it('App loads the app font files', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<App />); });
    expect(mockUseFonts).toHaveBeenCalledWith(APP_FONT_FILES);
    act(() => tree.unmount());
  });

  // Measured in Chrome (12-24); here that the rule stays and names lists the app really has.
  it('the web shell keeps the scrollbar\'s room on the lists the reader comes back to', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    const rule = html.match(/<style id="list-scrollbar">([^{]*)\{([^}]*)\}/);
    expect(rule?.[2].trim()).toBe('scrollbar-gutter: stable;');
    const lists = [...(rule?.[1] ?? '').matchAll(/#root \[data-testid="([^"]+)"\]/g)].map((m) => m[1]);
    expect(lists).toEqual(['home-list', 'all-grants-list']);
    const screens = ['HomeScreen.tsx', 'AllGrantsScreen.tsx'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', f), 'utf8'));
    lists.forEach((id, i) => expect(screens[i]).toContain(`testID="${id}"`));
  });

  // Measured in Chrome (12-24); here only that neither of the two clipped boxes is left out again.
  it('the web shell lets the accent of a capital show over a field\'s label', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    const rule = html.match(/<style id="field-labels">([^{]*)\{([^}]*)\}/);
    expect(rule?.[1].split(',').map((s) => s.trim())).toEqual([
      '#root [data-testid$="-label-active"]',
      '#root [data-testid$="-label-inactive"]',
      '#root div:has(> div > div > [data-testid$="-label-active"])',
    ]);
    expect(rule?.[2].replace(/\s+/g, ' ').trim()).toBe('overflow: clip; overflow-clip-margin: 4px;');
  });

  it('the web shell paints the page colour (tokens.bg) before the app runs', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    const rule = html.match(/html,\s*body\s*\{([^}]*)\}/);
    expect(rule?.[1]).toContain(`background-color: ${tokens.bg};`);
    // Ellenőr 10676 (S4): the browser's own parts (scrollbar, form controls) dark too.
    expect(rule?.[1]).toContain('color-scheme: dark;');
    expect(html).toContain(`<meta name="theme-color" content="${tokens.bg}" />`);
  });
});
