import React from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import {
  AUTH_HEADLINE, AUTH_HERO_COLORS, AUTH_PRO_TEXT, AUTH_PRO_TITLE, AUTH_SAMPLE_LABEL, AUTH_SAMPLES, AUTH_SUBLINE, AuthHero, showsSample,
} from '../AuthHero';
import { scorePillColors } from '../../MatchPills';
import { contrastRatio } from '../../../test-utils/contrast';
import { tokens } from '../../../config/tokens';

// Round 12-10 (Péter 20774): the blue panel of the sign-in screen, by the approved picture.
describe('AuthHero', () => {
  const size = (height: number, fontScale = 1) =>
    jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 360, height, scale: 1, fontScale });
  beforeEach(() => { size(780); });
  afterEach(() => jest.restoreAllMocks());
  const render = (wide: boolean, top = 0, bottom = 0) => { let t!: renderer.ReactTestRenderer; act(() => { t = renderer.create(<AuthHero wide={wide} insets={{ top, bottom }} />); }); return t; };
  const cards = (t: renderer.ReactTestRenderer) =>
    t.root.findAll((n) => n.props.testID === 'auth-sample-card' && typeof n.type === 'string').map((n) => n.props.accessibilityLabel);

  it('says exactly the approved words', () => {
    // the no-break spaces only keep an article or a number with its word
    expect([AUTH_HEADLINE, AUTH_SUBLINE, AUTH_SAMPLE_LABEL, `${AUTH_PRO_TITLE} ${AUTH_PRO_TEXT}`].map((s) => s.replace(/\u00a0/g, ' '))).toEqual([
      'Pályázatok és hitelek a vállalkozásodhoz illesztve',
      'Megtalálod, követed és felkészülsz a beadásra.',
      'Így néznek ki a találataid (minta)',
      'Pro, ha komolyra fordul. Akcióterv és dokumentumvázlat a beadáshoz, 14 napig ingyen, kártya nélkül.',
    ]);
  });

  it('the samples are said to be samples, on screen and for the screen reader, and name no real programme', () => {
    const t = render(true);
    const text = JSON.stringify(t.toJSON());
    expect(text).toContain(AUTH_SAMPLE_LABEL);
    expect(cards(t)).toEqual([
      'Minta találat: Energetikai felújítás támogatása, egyezés 74 százalék, beadás még 12 nap',
      'Minta találat: Eszközbeszerzési támogatás, egyezés 87 százalék, beadás még 45 nap',
      'Minta találat: Kedvezményes beruházási hitel, egyezés 71 százalék, beadás még 110 nap',
    ]);
    expect(text).not.toMatch(/GINOP|DIMOP|TOP Plusz|KKV Digitalizációs|MNB|Széchenyi/);
    // no amount and no calendar date: nothing that reads as a real call's figure
    expect(text).not.toMatch(/Ft|\d{4}\. \d{2}\. \d{2}/);
  });

  it('a phone shows the headline and the middle sample, without the Pro line', () => {
    const t = render(false);
    const text = JSON.stringify(t.toJSON());
    expect(cards(t)).toEqual(['Minta találat: Eszközbeszerzési támogatás, egyezés 87 százalék, beadás még 45 nap']);
    expect(text).toContain(AUTH_HEADLINE);
    expect(text).not.toContain(AUTH_SUBLINE);
    expect(text).not.toMatch(/kártya|14\s*nap|Pro,/);
    expect(JSON.stringify(render(true).toJSON())).toContain(AUTH_PRO_TEXT);
  });

  // [room between the system bars, font scale]; the measured need is 610, 689 and 742 dp
  it('where the sample would push the sign-up button off the first screen it steps aside; a wide window keeps all three', () => {
    expect([[700, 1], [700, 1.18], [700, 1.3], [615, 1], [614, 1], [560, 1], [700, 0]].map(([h, f]) => showsSample(h, f))).toEqual([true, true, false, true, false, false, true]);
    size(690);
    expect(cards(render(false))).toHaveLength(1);
    const t = render(false, 32, 48); // the same window with the system bars in it
    expect(cards(t)).toEqual([]);
    expect(JSON.stringify(t.toJSON())).not.toContain(AUTH_SAMPLE_LABEL);
    expect(cards(render(true, 32, 48))).toHaveLength(3);
  });

  it('a phone browser\'s keyboard shrinks the window: the sample stays where it was', () => {
    const t = render(false);
    size(400);
    act(() => t.update(<AuthHero wide={false} insets={{ top: 0, bottom: 0 }} />));
    expect(cards(t)).toHaveLength(1);
    // the system bars, told after the first frame, do count
    act(() => t.update(<AuthHero wide={false} insets={{ top: 120, bottom: 48 }} />));
    expect(cards(t)).toHaveLength(0);
  });

  it('the headline is the page heading, and no text has a line limit, so a large font wraps', () => {
    const t = render(true);
    const h = t.root.findAll((n) => n.props.testID === 'auth-headline' && typeof n.type === 'string')[0];
    expect([h.props.role, h.props['aria-level']]).toEqual(['heading', 1]);
    expect(t.root.findAll((n) => n.props.numberOfLines != null)).toHaveLength(0);
  });

  it('the content starts under the status bar, the blue runs up behind it', () => {
    const top = (inset: number) => StyleSheet.flatten(render(false, inset).root.findAll((n) => n.props.testID === 'auth-hero')[0].props.style).paddingTop;
    expect((top(32) as number) - (top(0) as number)).toBe(32);
  });

  it('every text is AA on its own background', () => {
    const scores = AUTH_SAMPLES.map((s) => [scorePillColors(s.score).fg, tokens.surface]);
    const days = AUTH_SAMPLES.map((s) => [s.dayColor, tokens.surface2]);
    for (const [fg, bg] of [...Object.values(AUTH_HERO_COLORS), ...scores, ...days]) expect([fg, bg, contrastRatio(fg, bg) >= 4.5]).toEqual([fg, bg, true]);
  });
});
