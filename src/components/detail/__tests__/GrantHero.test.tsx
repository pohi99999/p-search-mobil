import React from 'react';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { GrantHero, needsHyphens } from '../GrantHero';
import { formatDeadline } from '../../../lib/deadline';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));

// Round 12-10: a word wider than the line was cut anywhere ("technológiaintenzí-v" without the hyphen).
const LONG = 'Vállalkozások versenyképességének növelése';

describe('a title with a word too wide for its line', () => {
  it('only on a narrow screen or with large text, and by the longest part of a hyphenated word', () => {
    expect(needsHyphens(LONG, 360, 1)).toBe(false);
    expect(needsHyphens('Vállalkozások digitalizációja', 320, 1)).toBe(false);
    // Ellenőr 11561: measured in the browser, this word does not fit a 412 px screen at x1.3.
    expect(needsHyphens('Vállalkozások nemzetköziesedésének támogatása', 412, 1.3)).toBe(true);
    expect(needsHyphens(LONG, 320, 1.3)).toBe(true);
    expect(needsHyphens(LONG, 360, 1.3)).toBe(true);
    expect(needsHyphens('Zöld hitel', 320, 2)).toBe(false);
    expect(needsHyphens('Mikro-, kis- és közép-vállalkozások', 360, 1.3)).toBe(false);
  });

  it.each([['android', 1, 'none', undefined], ['android', 1.5, 'full', undefined], ['web', 1.5, 'full', 'auto'], ['web', 1, 'none', undefined]])(
    '%s at x%s: the title is hyphenated only then',
    (os, fontScale, android, web) => {
      const real = Platform.OS;
      (useWindowDimensions as jest.Mock).mockReturnValue({ width: 360, height: 780, scale: 2, fontScale });
      (Platform as { OS: string }).OS = os as string;
      try {
        let t!: renderer.ReactTestRenderer;
        act(() => { t = renderer.create(<GrantHero title={LONG} deadline={formatDeadline(null)} amount={null} score={80} stale={false} />); });
        const title = t.root.findAll((n) => n.props.testID === 'grant-hero-title' && n.props.android_hyphenationFrequency)[0];
        expect(title.props.android_hyphenationFrequency).toBe(android);
        const style = StyleSheet.flatten(title.props.style) as { hyphens?: string; hyphenateLimitChars?: string };
        expect(style.hyphens).toBe(web);
        // 360 px at x1.5: 12 letters fit, so only longer words may be broken, not "kiírás:" (Ellenőr 11561)
        expect(style.hyphenateLimitChars).toBe(web && '13 3 3');
      } finally {
        (Platform as { OS: string }).OS = real;
      }
    },
  );
});
