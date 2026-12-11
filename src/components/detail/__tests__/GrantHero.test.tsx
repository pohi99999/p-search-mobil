import React from 'react';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { GrantHero, hyphenateFrom } from '../GrantHero';
import { formatDeadline } from '../../../lib/deadline';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));

// Round 12-10: a word wider than the line was cut anywhere ("technológiaintenzí-v" without the hyphen).
const LONG = 'Vállalkozások versenyképességének növelése';

describe('a title with a word too wide for its line', () => {
  it('only on a narrow screen or with large text, and by the parts of a hyphenated word', () => {
    expect(hyphenateFrom(LONG, 360, 1)).toBeNull();
    expect(hyphenateFrom('Vállalkozások digitalizációja', 320, 1)).toBeNull();
    // Ellenőr 11561: measured in the browser, this word does not fit a 412 px screen at x1.3.
    expect(hyphenateFrom('Vállalkozások nemzetköziesedésének támogatása', 412, 1.3)).toBe(18);
    expect(hyphenateFrom(LONG, 320, 1.3)).toBe(13);
    expect(hyphenateFrom(LONG, 360, 1.3)).toBe(15);
    expect(hyphenateFrom('Zöld hitel', 320, 2)).toBeNull();
    expect(hyphenateFrom('Mikro-, kis- és közép-vállalkozások', 360, 1.3)).toBeNull();
  });

  // Ellenőr 11643: a capital is wider than a small letter, so a title in capitals was still cut without a hyphen.
  it('counts a capital wider, and switches at the exact letter', () => {
    // 412 px at x1.5: the line is 9.56 sizes wide, 15 small letters or 11 capitals
    expect(hyphenateFrom('a'.repeat(15), 412, 1.5)).toBeNull();
    expect(hyphenateFrom('a'.repeat(16), 412, 1.5)).toBe(16);
    expect(hyphenateFrom('A'.repeat(11), 412, 1.5)).toBeNull();
    expect(hyphenateFrom('A'.repeat(12), 412, 1.5)).toBe(12);
    expect(hyphenateFrom('VÁLLALKOZÁSOK VERSENYKÉPESSÉGÉNEK', 360, 1)).toBe(16);
    // the rest of a hyphenated word has to be hyphenated again: the limit is what may not fit, not the word's length
    expect(hyphenateFrom('NÖVELÉS: KIS ÉS KÖZÉPVÁLLALKOZÁSOK', 320, 2)).toBe(7);
  });

  // Ellenőr 11669: one limit serves the whole title, so a single too wide word in capitals sets it.
  it('takes the limit of the capitals when only one of the too wide words is in capitals', () => {
    const small = 'a'.repeat(16);
    const capital = 'A'.repeat(12);
    expect(hyphenateFrom(`${capital} ${small}`, 412, 1.5)).toBe(12);
    expect(hyphenateFrom(`${small} ${capital}`, 412, 1.5)).toBe(12);
    // a word in capitals that fits its line does not count
    expect(hyphenateFrom(`KKV ${small}`, 412, 1.5)).toBe(16);
  });

  it.each([
    ['android', LONG, 360, 1, 'none', undefined, undefined],
    ['android', LONG, 360, 1.5, 'full', undefined, undefined],
    ['web', LONG, 360, 1, 'none', undefined, undefined],
    // only the words that may not fit can be broken, not "kiírás:" (Ellenőr 11561)
    ['web', LONG, 360, 1.5, 'full', 'auto', '13 3 3'],
    ['web', LONG, 412, 1.5, 'full', 'auto', '16 3 3'],
    ['web', LONG.toUpperCase(), 320, 2, 'full', 'auto', '7 3 3'],
  ])('%s, "%s" at %i px x%s: hyphenated only when a word may not fit', (os, title, width, fontScale, android, web, limit) => {
    const real = Platform.OS;
    (useWindowDimensions as jest.Mock).mockReturnValue({ width, height: 780, scale: 2, fontScale });
    (Platform as { OS: string }).OS = os;
    try {
      let t!: renderer.ReactTestRenderer;
      act(() => { t = renderer.create(<GrantHero title={title} deadline={formatDeadline(null)} amount={null} score={80} stale={false} />); });
      const shown = t.root.findAll((n) => n.props.testID === 'grant-hero-title' && n.props.android_hyphenationFrequency)[0];
      expect(shown.props.android_hyphenationFrequency).toBe(android);
      const style = StyleSheet.flatten(shown.props.style) as { hyphens?: string; hyphenateLimitChars?: string };
      expect(style.hyphens).toBe(web);
      expect(style.hyphenateLimitChars).toBe(limit);
    } finally {
      (Platform as { OS: string }).OS = real;
    }
  });
});
