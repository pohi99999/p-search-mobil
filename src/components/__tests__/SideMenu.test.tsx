// Round 12-10 (Péter 20778): the side menu of a wide browser window, on the four main screens.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Platform, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { FULL_MENU_MIN_WIDTH, MENU_ROUTES, menuRouteName, SideMenu, SideMenuLayout, SIDE_MENU_WIDTH, SIDE_RAIL_WIDTH } from '../SideMenu';
import { openFromMenu, TABS, type TabRoute } from '../AppTabBar';
import { withMenuBesideEdit, withSideMenu, withTabBar } from '../withTabBar';
import { WEB_MAX_CONTENT_WIDTH } from '../WebFrame';
import { WIDE_MAX_WIDTH, WIDE_MIN_WIDTH } from '../../lib/layoutMode';
import { LIST_PANE_WIDTH } from '../../screens/HomeScreen';
import { contrastRatio } from '../../test-utils/contrast';
import { tokens } from '../../config/tokens';

jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'MaterialCommunityIcons' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../context/BillingContext', () => ({ useBilling: () => ({ isPro: true }) }));
let mockMode = 'wide';
jest.mock('../../lib/layoutMode', () => ({ ...jest.requireActual('../../lib/layoutMode'), useLayoutMode: () => mockMode }));
// Only LIST_PANE_WIDTH is used from it.
jest.mock('../../screens/HomeScreen', () => ({ LIST_PANE_WIDTH: 480 }));

const windowOf = (width: number) => (useWindowDimensions as jest.Mock).mockReturnValue({ width, height: 800, scale: 1, fontScale: 1 });
const nav = () => ({ navigate: jest.fn(), popTo: jest.fn(), replace: jest.fn(), reset: jest.fn() });
const mount = (element: React.ReactElement) => {
  let t!: renderer.ReactTestRenderer;
  act(() => { t = renderer.create(element); });
  const host = (id: string) => t.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id)[0];
  const button = (id: string) => t.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
  const strings = (n: renderer.ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(strings).join(''));
  return { t, host, button, text: (id: string) => strings(host(id)) };
};

beforeEach(() => { mockMode = 'wide'; windowOf(1280); });

describe('SideMenu', () => {
  it('is a named navigation with the same four places as the phone, the current one marked', () => {
    const { t, host, button, text } = mount(<SideMenu current="DocumentUpload" navigation={nav()} isPro onSearch={jest.fn()} />);
    expect(host('side-menu').props).toMatchObject({ role: 'navigation', 'aria-label': 'Főmenü' });
    for (const tab of TABS) {
      const item = button(`menu-${tab.route}`);
      // a "link" without an href does not open on Enter in a browser (measured 12-10)
      expect(item.props).toMatchObject({ accessibilityRole: 'button', accessibilityLabel: tab.fullName ?? tab.label, 'aria-current': tab.route === 'DocumentUpload' ? 'page' : undefined });
      expect(text(`menu-${tab.route}`)).toBe(tab.label);
      // WCAG 2.5.3: the visible label opens the name
      expect(item.props.accessibilityLabel.startsWith(tab.label)).toBe(true);
    }
    // the screen's own title is the first heading there
    expect(t.root.findAll((n) => n.props.role === 'heading')).toHaveLength(0);
  });

  it('on the home screen "P-Search" is the first heading; the badge only for Pro', () => {
    const pro = mount(<SideMenu current="Home" navigation={nav()} isPro />);
    const headings = pro.t.root.findAll((n) => typeof n.type === 'string' && n.props.role === 'heading');
    expect(headings.map((h) => [h.props['aria-level'], h.children.join('')])).toEqual([[1, 'P-Search']]);
    expect(pro.host('home-pro-badge')).toBeDefined();
    expect(mount(<SideMenu current="Home" navigation={nav()} isPro={false} />).host('home-pro-badge')).toBeUndefined();
  });

  it('the search: named, starts one, not a second while it runs; no button without a way to search', () => {
    const onSearch = jest.fn();
    const idle = mount(<SideMenu current="Home" navigation={nav()} isPro onSearch={onSearch} />);
    expect(idle.button('home-search-button').props.accessibilityLabel).toBe('Új AI-keresés indítása');
    act(() => { idle.button('home-search-button').props.onPress(); });
    expect(onSearch).toHaveBeenCalledTimes(1);
    const busy = mount(<SideMenu current="Home" navigation={nav()} isPro searching onSearch={onSearch} />);
    expect(busy.button('home-search-button').props).toMatchObject({ accessibilityLabel: 'Keresés folyamatban', 'aria-busy': true });
    act(() => { busy.button('home-search-button').props.onPress(); });
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(mount(<SideMenu current="Home" navigation={nav()} isPro />).button('home-search-button')).toBeUndefined();
  });

  it('keeps the home screen in the stack: pushed from it, popped to, and the others replace each other', () => {
    const go = (from: TabRoute, to: TabRoute) => { const n = nav(); openFromMenu(n, from, to); return [n.navigate.mock.calls, n.popTo.mock.calls, n.replace.mock.calls]; };
    expect(go('Home', 'Settings')).toEqual([[['Settings']], [], []]);
    expect(go('Settings', 'Home')).toEqual([[], [['Home']], []]);
    expect(go('Settings', 'DocumentUpload')).toEqual([[], [], [['DocumentUpload']]]);
    expect(go('Settings', 'Settings')).toEqual([[], [], []]);
    const n = nav();
    const { button } = mount(<SideMenu current="Home" navigation={n} isPro />);
    act(() => { button('menu-FollowedGrants').props.onPress(); });
    expect(n.navigate).toHaveBeenCalledWith('FollowedGrants');
  });

  it('beside a screen that is none of the four: no place is marked, and each opens on top of it, so Back returns there', () => {
    const n = nav();
    const { t, button } = mount(<SideMenu navigation={n} isPro onSearch={jest.fn()} />);
    expect(t.root.findAll((x) => x.props['aria-current'] === 'page')).toHaveLength(0);
    for (const route of ['FollowedGrants', 'DocumentUpload', 'Settings'] as const) {
      act(() => { button(`menu-${route}`).props.onPress(); });
      expect(n.navigate).toHaveBeenLastCalledWith(route);
    }
    act(() => { button('menu-Home').props.onPress(); });
    expect(n.popTo).toHaveBeenCalledWith('Home');
    expect(n.replace).not.toHaveBeenCalled();
  });

  it('narrow under FULL_MENU_MIN_WIDTH, so the details beside the list keep at least 450 px', () => {
    const menuWidth = (w: number) => { windowOf(w); return StyleSheet.flatten(mount(<SideMenu current="Home" navigation={nav()} isPro />).host('side-menu').props.style).minWidth; };
    expect(menuWidth(FULL_MENU_MIN_WIDTH)).toBe(SIDE_MENU_WIDTH);
    expect(menuWidth(FULL_MENU_MIN_WIDTH - 1)).toBe(SIDE_RAIL_WIDTH);
    expect(WIDE_MIN_WIDTH - SIDE_RAIL_WIDTH - LIST_PANE_WIDTH).toBeGreaterThanOrEqual(450);
    expect(FULL_MENU_MIN_WIDTH - SIDE_MENU_WIDTH - LIST_PANE_WIDTH).toBeGreaterThanOrEqual(450);
  });

  it.each([1024, 1280])('at %s px the targets are at least 48 px tall, and every label is readable', (w) => {
    windowOf(w);
    const { button } = mount(<SideMenu current="Home" navigation={nav()} isPro onSearch={jest.fn()} />);
    for (const id of ['home-search-button', ...TABS.map((t) => `menu-${t.route}`)]) {
      const style = StyleSheet.flatten(button(id).props.style({ pressed: false }));
      expect(style.minHeight).toBeGreaterThanOrEqual(48);
    }
    expect(contrastRatio(tokens.ink2, tokens.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens.ink, tokens.surface2)).toBeGreaterThanOrEqual(4.5);
  });

  it('the screen has the width of two columns or the reading width, and starts at the menu on each', () => {
    const page = (current: TabRoute, twoColumns = false) => StyleSheet.flatten(mount(<SideMenuLayout current={current} twoColumns={twoColumns} navigation={nav()} isPro><Text>x</Text></SideMenuLayout>).host('side-menu-page').props.style);
    expect(page('Home', true).maxWidth).toBe(WIDE_MAX_WIDTH);
    expect(page('Settings').maxWidth).toBe(WEB_MAX_CONTENT_WIDTH);
    for (const t of TABS) {
      const { margin, marginLeft, marginHorizontal, alignSelf } = page(t.route);
      expect([margin, marginLeft, marginHorizontal, alignSelf]).toEqual([undefined, undefined, undefined, undefined]);
    }
  });
});

describe('withTabBar', () => {
  const Page = () => <Text testID="page">x</Text>;
  const wrapped = (route: TabRoute, n = nav()) => { const Tab = withTabBar(Page, route); return mount(<Tab navigation={n as never} />); };

  it('wide: the menu beside the screen; its search runs on the home screen, unless one runs already', () => {
    const n = nav();
    const { host, button } = wrapped('Settings', n);
    expect(host('page')).toBeDefined();
    expect(host('app-tab-bar')).toBeUndefined();
    act(() => { button('home-search-button').props.onPress(); });
    expect(n.popTo).toHaveBeenCalledWith('Home', { search: 'idle' });
  });

  it('wide: the home screen places the menu itself, so there are not two', () => {
    expect(wrapped('Home').host('side-menu')).toBeUndefined();
  });

  it.each(['Home', 'FollowedGrants', 'DocumentUpload', 'Settings'] as const)('a phone has the bottom bar and no side menu (%s)', (route) => {
    mockMode = 'compact';
    const { host } = wrapped(route);
    expect(host('app-tab-bar')).toBeDefined();
    expect(host('side-menu')).toBeUndefined();
  });
});

// Round 12-24 (D3): the action plan has the menu too, though the menu does not lead to it.
describe('withSideMenu', () => {
  const Page = () => <Text testID="page">x</Text>;
  const wrapped = (n = nav(), twoColumns?: boolean) => { const Plan = withSideMenu(Page, twoColumns); return mount(<Plan navigation={n as never} />); };

  it('wide: the menu beside the screen, in the reading width; its search runs on the home screen', () => {
    const n = nav();
    const { host, button } = wrapped(n);
    expect(host('page')).toBeDefined();
    expect(host('side-menu')).toBeDefined();
    expect(StyleSheet.flatten(host('side-menu-page').props.style).maxWidth).toBe(WEB_MAX_CONTENT_WIDTH);
    act(() => { button('home-search-button').props.onPress(); });
    expect(n.popTo).toHaveBeenCalledWith('Home', { search: 'idle' });
  });

  it('wide: a screen of two columns gets the room for them', () => {
    expect(StyleSheet.flatten(wrapped(nav(), true).host('side-menu-page').props.style).maxWidth).toBe(WIDE_MAX_WIDTH);
  });

  it('compact: the screen alone, without the menu and without the bottom bar it never had', () => {
    mockMode = 'compact';
    const { t, host } = wrapped();
    expect(t.toJSON()).toMatchObject({ props: { testID: 'page' } });
    expect(host('side-menu')).toBeUndefined();
    expect(host('app-tab-bar')).toBeUndefined();
  });

  // Ellenőr, 12-24: another tree on each side of 1024 px started the screen again, with its open dialog and running PDF lost.
  it.each(['plan', 'Home', 'FollowedGrants', 'DocumentUpload', 'Settings'] as const)('a browser window that crosses the limit, both ways, leaves the screen as it was (%s)', (screen) => {
    const os = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'web' });
    try {
      let mounts = 0;
      let busy: () => void = () => {};
      const Working = (_: { navigation: never }) => {
        const [state, setState] = React.useState('idle');
        busy = () => setState('busy');
        React.useEffect(() => { mounts += 1; }, []);
        return <Text testID="page">{state}</Text>;
      };
      const Plan = (screen === 'plan' ? withSideMenu(Working as never) : withTabBar(Working as never, screen)) as React.ComponentType<{ navigation: never }>;
      const n = nav() as never;
      const { t, host } = mount(<Plan navigation={n} />);
      act(() => busy());
      for (const [mode, menu] of [['compact', false], ['wide', true], ['compact', false]] as const) {
        mockMode = mode;
        act(() => { t.update(<Plan navigation={n} />); });
        // the home screen places its menu itself
        expect(Boolean(host('side-menu'))).toBe(menu && screen !== 'Home');
        expect(Boolean(host('app-tab-bar'))).toBe(!menu && screen !== 'plan');
        expect(host('page').props.children).toBe('busy');
      }
      // Narrow: nothing around the screen has a width, a colour or a direction of its own.
      if (screen !== 'Home') expect(StyleSheet.flatten(host('side-menu-page').props.style)).toEqual({ flex: 1 });
      expect(mounts).toBe(1);
    } finally {
      Object.defineProperty(Platform, 'OS', os);
    }
  });

  it('the frame fills the window on every screen with the menu, on no other', () => {
    expect([...MENU_ROUTES].sort()).toEqual(['ActionPlan', 'AllGrants', 'CopilotChat', 'DocumentUpload', 'FollowedGrants', 'Home', 'Onboarding', 'Paywall', 'Settings']);
    expect(MENU_ROUTES).toContain(menuRouteName({ name: 'Onboarding', params: { edit: true } }));
    expect(MENU_ROUTES).not.toContain(menuRouteName({ name: 'Onboarding' }));
    expect(menuRouteName({ name: 'Home', params: {} })).toBe('Home');
  });

  // Round 12-31: the company form had no menu on a wide window, and moved to the middle.
  it('the company form: the menu only while a stored company is edited, and the menu closes the form', () => {
    const Company = withMenuBesideEdit(Page as React.ComponentType<never>) as React.ComponentType<Record<string, unknown>>;
    const n = nav();
    const { host, button } = mount(<Company navigation={n} route={{ params: { edit: true } }} />);
    expect(host('side-menu')).toBeDefined();
    act(() => { button('menu-Settings').props.onPress(); });
    expect(n.popTo).toHaveBeenCalledWith('Settings');
    expect(n.navigate).not.toHaveBeenCalled();
    expect(mount(<Company navigation={n} route={{}} />).host('side-menu')).toBeUndefined();
    mockMode = 'compact';
    expect(mount(<Company navigation={n} route={{ params: { edit: true } }} />).host('side-menu')).toBeUndefined();
  });
});
