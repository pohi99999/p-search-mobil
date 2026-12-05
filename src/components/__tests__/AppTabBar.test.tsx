// Feature 5 (Péter 20014, 12-05): the bottom tab bar on a phone.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppTabBar, TABS, tabStack, TAB_BAR_HEIGHT } from '../AppTabBar';
import { layoutMode, WIDE_MIN_WIDTH } from '../../lib/layoutMode';

jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'MaterialCommunityIcons' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 24, left: 0, right: 0 }) }));

const render = (current: (typeof TABS)[number]['route']) => {
  const navigation = { reset: jest.fn() };
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(<AppTabBar current={current} navigation={navigation as any} />);
  });
  const tab = (route: string) => t.root.findAll((n) => n.props.testID === `tab-${route}` && typeof n.props.onPress === 'function')[0];
  return { t, navigation, tab };
};

describe('AppTabBar', () => {
  it('has the four tabs Péter approved, in this order', () => {
    expect(TABS.map((x) => x.label)).toEqual(['Találatok', 'Követett', 'Dokumentumok', 'Beállítások']);
  });

  it('each tab is a named tab with its selected state; the visible label is the name', () => {
    const { tab } = render('FollowedGrants');
    for (const x of TABS) {
      const node = tab(x.route);
      expect(node.props.accessibilityRole).toBe('tab');
      expect(node.props.accessibilityLabel).toBe(x.label);
      expect(node.props.accessibilityState).toEqual({ selected: x.route === 'FollowedGrants' });
    }
  });

  it('a tab resets the stack to Home (+ the tab), so back goes to the matches; the current tab does nothing', () => {
    const { tab, navigation } = render('Home');
    act(() => tab('Settings').props.onPress());
    expect(navigation.reset).toHaveBeenLastCalledWith({ index: 1, routes: [{ name: 'Home' }, { name: 'Settings' }] });
    act(() => tab('Home').props.onPress());
    expect(navigation.reset).toHaveBeenCalledTimes(1);
    expect(tabStack('Home')).toEqual({ index: 0, routes: [{ name: 'Home' }] });
  });

  it('the targets are at least 44 px tall, and the bar takes the bottom inset', () => {
    expect(TAB_BAR_HEIGHT).toBeGreaterThanOrEqual(44);
    const { t } = render('Home');
    const bar = t.root.find((n) => n.props.testID === 'app-tab-bar' && n.props.style !== undefined);
    const style = [bar.props.style].flat(3).reduce((a: any, x: any) => ({ ...a, ...(x || {}) }), {});
    expect(style.paddingBottom).toBe(24);
  });
});

describe('layoutMode', () => {
  it('a phone is compact at any width; the web is wide from 1024 px', () => {
    expect(layoutMode(2000, 'android')).toBe('compact');
    expect(layoutMode(WIDE_MIN_WIDTH - 1, 'web')).toBe('compact');
    expect(layoutMode(WIDE_MIN_WIDTH, 'web')).toBe('wide');
  });
});
