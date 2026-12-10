import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { AUTH_TAB_COLORS, AuthModeTabs, type AuthMode } from '../AuthModeTabs';
import { contrastRatio } from '../../../test-utils/contrast';

// Round 12-10: sign-up and sign-in side by side.
describe('AuthModeTabs', () => {
  const os = Platform.OS;
  afterEach(() => { (Platform as { OS: string }).OS = os; });
  const render = (mode: AuthMode, onChange = jest.fn()) => { let t!: renderer.ReactTestRenderer; act(() => { t = renderer.create(<AuthModeTabs mode={mode} onChange={onChange} />); }); return { t, onChange }; };
  const tab = (t: renderer.ReactTestRenderer, mode: AuthMode) => t.root.findAll((n) => n.props.testID === `auth-tab-${mode}` && typeof n.props.onPress === 'function')[0];

  // The owner's request is sign-up first; a swapped order passed every test (Ellenőr 11582).
  it.each(['signup', 'signin'] as const)('sign-up is the first tab, whichever is open (%s)', (mode) => {
    const ids = render(mode).t.root.findAll((n) => typeof n.type === 'string' && /^auth-tab-/.test(n.props.testID ?? '')).map((n) => n.props.testID);
    expect(ids).toEqual(['auth-tab-signup', 'auth-tab-signin']);
  });

  it('a press on the other tab changes the mode, on the open one it does nothing', () => {
    const { t, onChange } = render('signup');
    act(() => tab(t, 'signup').props.onPress());
    expect(onChange).not.toHaveBeenCalled();
    act(() => tab(t, 'signin').props.onPress());
    expect(onChange.mock.calls).toEqual([['signin']]);
  });

  it('web: the space bar works too and does not scroll the page; other keys are left alone', () => {
    (Platform as { OS: string }).OS = 'web';
    const { t, onChange } = render('signup');
    const key = (k: string) => { const preventDefault = jest.fn(); act(() => tab(t, 'signin').props.onKeyDown({ key: k, preventDefault })); return preventDefault.mock.calls.length; };
    expect([key('Tab'), key('a'), onChange.mock.calls.length]).toEqual([0, 0, 0]);
    expect([key(' '), onChange.mock.calls]).toEqual([1, [['signin']]]);
  });

  it('native: no key handler is passed', () => {
    (Platform as { OS: string }).OS = 'android';
    expect(tab(render('signup').t, 'signin').props.onKeyDown).toBeUndefined();
  });

  it('each tab is at least 44 px tall, and both states are AA', () => {
    const { t } = render('signin');
    for (const m of ['signup', 'signin'] as const) {
      const style = tab(t, m).props.style;
      expect(StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style).minHeight).toBeGreaterThanOrEqual(44);
    }
    for (const [fg, bg] of Object.values(AUTH_TAB_COLORS)) expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
});
