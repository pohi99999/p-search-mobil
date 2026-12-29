import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { Provider as PaperProvider } from 'react-native-paper';
import { HomeTopBar, MAX_NAME_FONT_SCALE } from './HomeTopBar';
import { LOGO_COLORS } from '../brand/LogoMark';
import { contrastRatio, textColor } from '../../test-utils/contrast';
import { tokens } from '../../config/tokens';

const render = (props: Partial<React.ComponentProps<typeof HomeTopBar>> = {}) => {
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(
      <PaperProvider>
        <HomeTopBar isPro={false} searching={false} onSearch={jest.fn()} {...props} />
      </PaperProvider>
    );
  });
  return t;
};
const hostText = (t: renderer.ReactTestRenderer, s: string) =>
  t.root.findAll((n) => typeof n.type === 'string' && [].concat(n.props.children).join('') === s);

describe('HomeTopBar ("B) Idővonal")', () => {
  it('"P-Search" is the one level-1 heading, readable on the page', () => {
    const t = render();
    const headings = t.root.findAll((n) => typeof n.type === 'string' && n.props.role === 'heading');
    expect(headings).toHaveLength(1);
    expect(headings[0].props['aria-level']).toBe(1);
    expect([].concat(headings[0].props.children).join('')).toBe('P-Search');
    expect(contrastRatio(textColor(headings[0].props.style), tokens.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('the mark is hidden from screen readers, and its "P" is readable on its square', () => {
    const t = render();
    const mark = t.root.find((n) => typeof n.type === 'string' && n.props.testID === 'logo-mark');
    expect(mark.props['aria-hidden']).toBe(true);
    expect(contrastRatio(LOGO_COLORS.fg, LOGO_COLORS.bg)).toBeGreaterThanOrEqual(4.5);
  });

  // Measured at 320 px beside the badge: the name has 123 px and is 107 px wide at the normal size.
  it('the name and the badge stop growing before the name is cut on a narrow phone', () => {
    const t = render({ isPro: true });
    for (const s of ['P-Search', 'PRO']) expect(hostText(t, s)[0].props.maxFontSizeMultiplier).toBe(MAX_NAME_FONT_SCALE);
    expect(107 * MAX_NAME_FONT_SCALE).toBeLessThanOrEqual(123);
  });

  it.each([true, false])('the PRO badge only for Pro (isPro=%s), readable', (isPro) => {
    const t = render({ isPro });
    const badge = hostText(t, 'PRO');
    expect(badge).toHaveLength(isPro ? 1 : 0);
    if (isPro) expect(contrastRatio(textColor(badge[0].props.style), tokens.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([false, true])('the search button is a named 48 px target and searches only when idle (searching=%s)', (searching) => {
    const onSearch = jest.fn();
    const t = render({ searching, onSearch });
    const btn = t.root.findAll((n) => n.props.testID === 'home-search-button' && typeof n.props.onPress === 'function')[0];
    expect(btn.props.accessibilityLabel).toBe(searching ? 'Keresés folyamatban' : 'Új AI-keresés indítása');
    expect(btn.props.accessibilityState).toEqual(expect.objectContaining({ busy: searching }));
    const host = t.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'home-search-button')[0];
    const flat = StyleSheet.flatten(host.props.style) as { minWidth?: number; minHeight?: number };
    expect(flat.minWidth).toBeGreaterThanOrEqual(48);
    expect(flat.minHeight).toBeGreaterThanOrEqual(48);
    // round 12-29: what the magnifier does is written under it, not only told to a screen reader
    expect(hostText(t, searching ? 'Keresés…' : 'Új AI-keresés')).toHaveLength(1);
    act(() => btn.props.onPress());
    expect(onSearch).toHaveBeenCalledTimes(searching ? 0 : 1);
  });

  it('without onSearch there is no search button', () => {
    const t = render({ onSearch: undefined });
    expect(t.root.findAll((n) => n.props.testID === 'home-search-button')).toHaveLength(0);
  });
});
