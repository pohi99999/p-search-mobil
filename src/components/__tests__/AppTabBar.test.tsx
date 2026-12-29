// Feature 5 (Péter 20014, 12-05): the bottom tab bar on a phone.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Platform, StyleSheet } from 'react-native';
import { AppTabBar, TABS, tabStack, TAB_BAR_HEIGHT, TAB_ACTIVE, TAB_ACTIVE_BG, TAB_INK, TAB_LABEL_MAX_SCALE } from '../AppTabBar';
import { SCREEN_TITLES, TAB_PAGE_HEADINGS } from '../../config/screenTitles';
import { tokens } from '../../config/tokens';
import { contrastRatio } from '../../test-utils/contrast';
import { layoutMode, WIDE_MIN_WIDTH } from '../../lib/layoutMode';

jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'MaterialCommunityIcons' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 24, left: 0, right: 0 }) }));

const render = (current: (typeof TABS)[number]['route']) => {
  const navigation = { reset: jest.fn(), navigate: jest.fn(), popTo: jest.fn(), replace: jest.fn() };
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(<AppTabBar current={current} navigation={navigation as any} />);
  });
  const tab = (route: string) => t.root.findAll((n) => n.props.testID === `tab-${route}` && typeof n.props.onPress === 'function')[0];
  return { t, navigation, tab };
};

describe('AppTabBar', () => {
  it('has the four tabs Péter approved, in this order', () => {
    // "B) Idővonal" (Marveen 10667): "Iratok" instead of "Dokumentumok".
    expect(TABS.map((x) => x.label)).toEqual(['Találatok', 'Követett', 'Iratok', 'Beállítások']);
  });

  // Stratéga 12-28, item 9: "Követett" opened "Saját pályázataim" and "Iratok" opened "Dokumentum feltöltése".
  it('the page a tab opens is headed with the tab\'s own word first; the spoken name and the browser tab say the same', () => {
    const paged = TABS.filter((x) => x.route !== 'Home');
    expect(Object.keys(TAB_PAGE_HEADINGS).sort()).toEqual(paged.map((x) => x.route).sort());
    for (const x of paged) {
      const heading = TAB_PAGE_HEADINGS[x.route as keyof typeof TAB_PAGE_HEADINGS];
      expect(heading.startsWith(x.label)).toBe(true);
      expect(x.fullName ?? x.label).toBe(heading);
      expect(SCREEN_TITLES[x.route]).toBe(`${heading} | P-Search`);
    }
    expect(TAB_PAGE_HEADINGS).toEqual({ FollowedGrants: 'Követett pályázataim', DocumentUpload: 'Iratok a cégedről', Settings: 'Beállítások' });
  });

  it('each tab is a named tab with its selected state; the visible label opens the name', () => {
    const { tab } = render('FollowedGrants');
    for (const x of TABS) {
      const node = tab(x.route);
      expect(node.props.accessibilityRole).toBe('tab');
      expect(node.props.accessibilityLabel).toBe(x.fullName ?? x.label);
      expect(node.props.accessibilityLabel.startsWith(x.label)).toBe(true);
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

  // Measured on the web build 2026-12-18: after a reset the browser's Back left the site from every tab.
  it('in a browser a tab keeps the history: over the home screen, in another tab\'s place, back to the home', () => {
    const os = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'web' });
    try {
      const home = render('Home');
      act(() => home.tab('Settings').props.onPress());
      act(() => home.tab('Home').props.onPress());
      expect(home.navigation.navigate.mock.calls).toEqual([['Settings']]);
      const settings = render('Settings');
      act(() => settings.tab('FollowedGrants').props.onPress());
      act(() => settings.tab('Home').props.onPress());
      expect(settings.navigation.replace.mock.calls).toEqual([['FollowedGrants']]);
      expect(settings.navigation.popTo.mock.calls).toEqual([['Home']]);
      expect([home, settings].map((r) => r.navigation.reset.mock.calls.length)).toEqual([0, 0]);
    } finally {
      Object.defineProperty(Platform, 'OS', os);
    }
  });

  it('the targets are at least 44 px tall, and the bar takes the bottom inset', () => {
    expect(TAB_BAR_HEIGHT).toBeGreaterThanOrEqual(44);
    const { t } = render('Home');
    const bar = t.root.find((n) => n.props.testID === 'app-tab-bar' && n.props.style !== undefined);
    const style = [bar.props.style].flat(3).reduce((a: any, x: any) => ({ ...a, ...(x || {}) }), {});
    expect(style.paddingBottom).toBe(24);
  });

  // "B) Idővonal" (board B, Marveen 10667): one emphasis per screen, so the current tab is quiet (not the saffron fill).
  it('the current tab is a quiet grey pill with the main text colour; every label readable on the bar', () => {
    const { t } = render('DocumentUpload');
    const labels = t.root.findAll((n) => typeof n.type === 'string' && n.props.maxFontSizeMultiplier !== undefined);
    expect(labels).toHaveLength(4);
    const colour = (n: renderer.ReactTestInstance) => String((StyleSheet.flatten(n.props.style) as { color?: string }).color);
    const active = labels.filter((n) => colour(n) === TAB_ACTIVE);
    expect(active.map((n) => [].concat(n.props.children).join(''))).toEqual(['Iratok']);
    // Nothing from the saffron family: that is the screen's main action.
    const saffron = [tokens.accent, tokens.accentSoft, tokens.accentInk, tokens.fill];
    expect(saffron).not.toContain(TAB_ACTIVE_BG);
    expect(saffron).not.toContain(TAB_ACTIVE);
    expect(contrastRatio(TAB_ACTIVE, TAB_ACTIVE_BG)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TAB_ACTIVE, tokens.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TAB_INK, tokens.surface)).toBeGreaterThanOrEqual(4.5);
  });

  // Péter's phone at a large font cut "Dokumentumok" to "Dokumen...": the labels stop growing at TAB_LABEL_MAX_SCALE.
  it('the labels grow with the font size only up to the cap, and stay on one line', () => {
    const { t } = render('Home');
    const labels = t.root.findAll((n) => typeof n.type === 'string' && n.props.maxFontSizeMultiplier !== undefined);
    expect(TAB_LABEL_MAX_SCALE).toBeGreaterThan(1);
    expect(TAB_LABEL_MAX_SCALE).toBeLessThanOrEqual(1.2);
    for (const l of labels) {
      expect(l.props.maxFontSizeMultiplier).toBe(TAB_LABEL_MAX_SCALE);
      expect(l.props.numberOfLines).toBe(1);
    }
  });
});

describe('layoutMode', () => {
  it('a phone is compact at any width; the web is wide from 1024 px', () => {
    expect(layoutMode(2000, 'android')).toBe('compact');
    expect(layoutMode(WIDE_MIN_WIDTH - 1, 'web')).toBe('compact');
    expect(layoutMode(WIDE_MIN_WIDTH, 'web')).toBe('wide');
  });
});
