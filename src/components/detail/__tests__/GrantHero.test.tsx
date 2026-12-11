import React from 'react';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { GrantHero, hyphenateFrom, LOAN_NOTE, SCORE_MEANING } from '../GrantHero';
import { formatDeadline } from '../../../lib/deadline';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));

// Round 12-10: a word wider than the line was cut anywhere ("technológiaintenzí-v" without the hyphen).
const LONG = 'Vállalkozások versenyképességének növelése';

// Round 2026-12-29 (P5): the issuer came as the database wrote it, "Széchenyi Terv Plusz / GINOP_PLUSZ".
describe('the issuer under the title', () => {
  const providerOf = (provider: string | null) => {
    (useWindowDimensions as jest.Mock).mockReturnValue({ width: 360, height: 588, fontScale: 1, scale: 1 });
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<GrantHero title="Kiírás" provider={provider} deadline={formatDeadline(null)} amount={null} score={80} stale={false} />); });
    const found = t.root.findAll((n) => n.props.testID === 'grant-hero-provider' && typeof n.type === 'string');
    const shown = found.length ? found[0].props.children : null;
    const all = JSON.stringify(t.toJSON());
    act(() => { t.unmount(); });
    return { shown, all };
  };

  it('is written without the underscore of the code, and nowhere with it', () => {
    const { shown, all } = providerOf('Széchenyi Terv Plusz / GINOP_PLUSZ');
    expect(shown).toBe('Széchenyi Terv Plusz / GINOP Plusz');
    expect(all).not.toContain('GINOP_PLUSZ');
    expect(providerOf('Nemzetgazdasági Minisztérium').shown).toBe('Nemzetgazdasági Minisztérium');
  });

  it('no line without an issuer', () => {
    expect(providerOf(null).shown).toBeNull();
    expect(providerOf('  ').shown).toBeNull();
  });
});

// Round 12-31 (Stratéga 7): five of seven matches were loans, and only the small label said so.
it.each([
  ['hitel', true], ['Pénzügyi eszköz– hitel', true],
  ['Vissza nem térítendő támogatás (VNT)', false], ['Vissza nem térítendő és hitel', false], ['Pénzügyi eszköz – kockázati tőke', false], [null, false],
])('"%s": the line that it is paid back is there: %s, with or without an amount', (grantType, there) => {
  (useWindowDimensions as jest.Mock).mockReturnValue({ width: 360, height: 588, fontScale: 1, scale: 1 });
  for (const amount of ['5 000 000 Ft - 250 000 000 Ft', null]) {
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<GrantHero title="Kiírás" grantType={grantType} deadline={formatDeadline(null)} amount={amount} score={80} stale={false} />); });
    expect(JSON.stringify(t.toJSON()).includes(LOAN_NOTE)).toBe(there);
    act(() => { t.unmount(); });
  }
});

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

// P4 (Péter, 12-29): a company owner read the percentage as the chance of winning.
describe('what the score means', () => {
  beforeEach(() => (useWindowDimensions as jest.Mock).mockReturnValue({ width: 360, height: 588, fontScale: 1, scale: 2 }));
  const hero = (props: { stale?: boolean; unscored?: boolean }) => {
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<GrantHero title="Minta kiírás" deadline={formatDeadline(null)} amount={null} score={88} stale={false} {...props} />); });
    return t;
  };
  const note = (t: renderer.ReactTestRenderer) => t.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'grant-hero-score-note');

  it('the owner\'s sentence, word for word', () => {
    expect(SCORE_MEANING).toBe('Azt mutatja, mennyire illik a kiírás a megadott cégadataidhoz. Nem a nyerés esélye.');
  });

  it('stands with the percentage, inside the score row and after the bar', () => {
    const t = hero({});
    expect(note(t)).toHaveLength(1);
    expect(note(t)[0].props.children).toBe(SCORE_MEANING);
    const row = t.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'grant-hero-score')[0];
    expect(row.findAll((n) => n.props.testID === 'grant-hero-score-note').length).toBeGreaterThan(0);
    const text = JSON.stringify(t.toJSON());
    expect(text.indexOf('88')).toBeLessThan(text.indexOf(SCORE_MEANING));
  });

  it('is not there without a percentage: a match not scored again, or one that has no score', () => {
    expect(note(hero({ stale: true }))).toHaveLength(0);
    expect(note(hero({ unscored: true }))).toHaveLength(0);
  });
});
