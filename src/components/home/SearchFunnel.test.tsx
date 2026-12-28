import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AccessibilityInfo, Platform } from 'react-native';
import { Provider as PaperProvider } from 'react-native-paper';
import { MAX_STEP_FONT_SCALE, SearchFunnel } from './SearchFunnel';
import { searchFunnel } from '../../lib/searchFunnel';
import { contrastRatio, textColor } from '../../test-utils/contrast';
import { tokens } from '../../config/tokens';

const mounted: renderer.ReactTestRenderer[] = [];
afterEach(() => {
  act(() => { mounted.splice(0).forEach((t) => t.unmount()); });
  jest.restoreAllMocks();
});
const render = async (over: Partial<Parameters<typeof searchFunnel>[0]>, reduceMotion = false) => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
  const funnel = searchFunnel({ searching: false, openCount: 63, lastSearch: null, matchCount: 4, nearestDays: 9, ...over })!;
  let t!: renderer.ReactTestRenderer;
  await act(async () => {
    t = renderer.create(<PaperProvider><SearchFunnel funnel={funnel} /></PaperProvider>);
  });
  mounted.push(t);
  return t;
};
const host = (t: renderer.ReactTestRenderer, id: string) => t.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const texts = (t: renderer.ReactTestRenderer) =>
  t.root.findAll((n) => typeof n.type === 'string' && n.props.children !== undefined && typeof [].concat(n.props.children)[0] !== 'object')
    .map((n) => ({ text: [].concat(n.props.children).join(''), style: n.props.style }));
const shown = (t: renderer.ReactTestRenderer) => texts(t).map((x) => x.text);
const done = { lastSearch: { matchesFound: 4, candidatesConsidered: 12 } };

describe('SearchFunnel (round 12-10, A4)', () => {
  it('while searching: 63, a turning indicator and a question mark; no other number', async () => {
    const t = await render({ searching: true, ...done });
    expect(shown(t).filter((x) => /[0-9?%]/.test(x))).toEqual(['63', '?']);
    expect(host(t, 'home-funnel-running')).toHaveLength(1);
    expect(t.root.findAll((n) => (n.type as unknown) === 'ActivityIndicator')).not.toHaveLength(0);
  });

  it('with less motion asked for, the indicator stands still', async () => {
    const t = await render({ searching: true }, true);
    expect(host(t, 'home-funnel-running')).toHaveLength(1);
    expect(t.root.findAll((n) => (n.type as unknown) === 'ActivityIndicator')).toHaveLength(0);
  });

  it('when done: 63, 12, 4; the two that came with the answer rise in, the open count stays', async () => {
    const t = await render(done);
    expect(shown(t).filter((x) => /^[0-9?]+$/.test(x))).toEqual(['63', '12', '4']);
    expect(host(t, 'home-funnel-running')).toHaveLength(0);
    const rising = (id: string) => host(t, id)[0].findAll((n) => typeof n.type === 'string' && n.props.testID === 'appear-in').length;
    expect([rising('home-funnel-open'), rising('home-funnel-closest'), rising('home-funnel-fits')]).toEqual([0, 1, 1]);
  });

  it('on a later visit: 63 and 4, with no entrance', async () => {
    const t = await render({});
    expect(shown(t).filter((x) => /^[0-9?]+$/.test(x))).toEqual(['63', '4']);
    expect(host(t, 'appear-in')).toHaveLength(0);
  });

  it('is read as one text: the open count, then the sentence', async () => {
    const label = async (over: object) => host(await render(over), 'home-funnel')[0].props.accessibilityLabel;
    expect(await label(done)).toBe('63 nyitott kiírás cégeknek. A 12 legközelebbit az AI értékelte, 4 illik a cégedhez. A legközelebbi határidő 9 nap múlva jár le.');
    expect(await label({ searching: true, openCount: null })).toBe('Az AI most veti össze a cégprofilodat a hozzád legközelebb álló kiírásokkal.');
  });

  it('web: an image with that label and its parts hidden, so a browser reads the sentence, once; a phone needs neither', async () => {
    const os = Platform.OS;
    const roles = async (v: string) => {
      (Platform as { OS: string }).OS = v;
      const box = host(await render(done), 'home-funnel')[0];
      const parts = (box.children as renderer.ReactTestInstance[]).map((c) => c.props['aria-hidden']);
      return [box.props.role, parts];
    };
    try {
      expect(await roles('web')).toEqual(['img', [true, true, true]]); // the shape, the steps, the note
      expect(await roles('android')).toEqual([undefined, [true, undefined, undefined]]);
    } finally { (Platform as { OS: string }).OS = os; }
  });

  // At a x2 system font "4000 AI értékelte" grew out of the box in the production build (Ellenőr 11462).
  it('the side-by-side steps grow a little with the system font, the note grows freely', async () => {
    expect(MAX_STEP_FONT_SCALE).toBeGreaterThan(1);
    expect(MAX_STEP_FONT_SCALE).toBeLessThanOrEqual(1.15);
    const t = await render(done);
    const inSteps = t.root.findAll((n) => /^home-funnel-(open|closest|fits)$/.test(n.props.testID ?? '') && typeof n.type === 'string')
      .flatMap((s) => s.findAll((n) => (n.type as unknown) === 'Text'));
    expect(inSteps).toHaveLength(6); // a number and a label in each
    for (const n of inSteps) expect(n.props.maxFontSizeMultiplier).toBe(MAX_STEP_FONT_SCALE);
    expect(host(t, 'home-funnel-note')[0].props.maxFontSizeMultiplier).toBeUndefined();
  });

  it('no note, no empty line for it', async () => {
    expect(host(await render(done), 'home-funnel-note')).toHaveLength(1);
    expect(host(await render({ ...done, nearestDays: null }), 'home-funnel-note')).toHaveLength(0);
  });

  it('every text is readable on the night blue and on the lighter band', async () => {
    for (const over of [done, { searching: true }, {}]) {
      for (const { text, style } of texts(await render(over))) {
        const large = /^[0-9?›]+$/.test(text);
        for (const ground of [tokens.hero, tokens.heroShape]) {
          expect([text, contrastRatio(textColor(style), ground) >= (large ? 3 : 4.5)]).toEqual([text, true]);
        }
      }
    }
  });
});
