// Round 2026-12-29 (P3): the step to do next, at the top of the home list.
import React from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import { NextStepCard, SHORT_WINDOW_HEIGHT } from './NextStepCard';
import type { NextPlanStep } from '../../lib/nextPlanStep';
import { contrastRatio } from '../../test-utils/contrast';
import { tokens } from '../../config/tokens';

jest.mock('../../lib/supabase', () => ({ supabase: {} }));

const NEXT: NextPlanStep = {
  matchId: 'm1',
  deadline: '2027-03-01T10:00:00Z',
  grantTitle: 'Eszközbeszerzési kiírás',
  step: 'Kérj be három árajánlatot',
  due: { tone: 'soon', label: 'Határidő: 2027. 01. 04. (még 6 nap)' },
  left: 2,
  total: 3,
};

const window = (height: number) =>
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 360, height, scale: 1, fontScale: 1 });
beforeEach(() => { window(800); });
afterEach(() => { jest.restoreAllMocks(); });

const render = (next: NextPlanStep, onOpen = jest.fn(), between = false) => {
  let t!: renderer.ReactTestRenderer;
  act(() => { t = renderer.create(<PaperProvider><NextStepCard next={next} onOpen={onOpen} between={between} /></PaperProvider>); });
  const text = (id: string) => t.root.findAll((n) => n.props.testID === id && typeof n.type === 'string').map((n) => n.props.children);
  const card = t.root.findAll((n) => n.props.testID === 'home-next-step' && typeof n.props.onPress === 'function')[0];
  return { t, text, card, onOpen };
};

describe('NextStepCard', () => {
  it('shows the step, its day and the grant, and one press opens the plan', () => {
    const { t, text, card, onOpen } = render(NEXT);
    expect(text('home-next-step-eyebrow')).toEqual(['Következő teendőd']);
    expect(text('home-next-step-title')).toEqual(['Kérj be három árajánlatot']);
    expect(text('home-next-step-grant')).toEqual(['Eszközbeszerzési kiírás']);
    expect(JSON.stringify(t.toJSON())).toContain('Határidő: 2027. 01. 04. (még 6 nap)');
    act(() => { card.props.onPress(); });
    expect(onOpen).toHaveBeenCalledTimes(1);
    act(() => t.unmount());
  });

  it('is one button for a screen reader, named by the whole of it', () => {
    const { t, card } = render(NEXT);
    expect(card.props.accessibilityRole).toBe('button');
    expect(card.props.accessibilityLabel).toBe('Következő teendőd: Kérj be három árajánlatot. Határidő: 2027. 01. 04. (még 6 nap). Eszközbeszerzési kiírás. Megnyitás az akciótervben.');
    act(() => t.unmount());
  });

  it('a step without a day has no pill; a long step is cut at two lines, the grant at one', () => {
    const { t, text } = render({ ...NEXT, due: null });
    expect(t.root.findAll((n) => n.props.testID === 'home-next-step-due')).toHaveLength(0);
    expect(text('home-next-step-title')).toEqual(['Kérj be három árajánlatot']);
    const lines = (id: string) => t.root.findAll((n) => n.props.testID === id && n.props.numberOfLines !== undefined)[0].props.numberOfLines;
    expect([lines('home-next-step-title'), lines('home-next-step-grant')]).toEqual([2, 1]);
    act(() => t.unmount());
  });

  it('in a short window the grant line is left out and the card is tighter; the step, its two lines and its day stay', () => {
    window(588);
    const { t, text, card, onOpen } = render(NEXT);
    expect(text('home-next-step-grant')).toEqual([]);
    expect(text('home-next-step-eyebrow')).toEqual(['Következő teendőd']);
    expect(text('home-next-step-title')).toEqual(['Kérj be három árajánlatot']);
    expect(t.root.findAll((n) => n.props.testID === 'home-next-step-title' && n.props.numberOfLines !== undefined)[0].props.numberOfLines).toBe(2);
    expect(JSON.stringify(t.toJSON())).toContain('Határidő: 2027. 01. 04. (még 6 nap)');
    const box = (n: renderer.ReactTestInstance) => StyleSheet.flatten(n.props.style);
    const outer = t.root.findAll((n) => n.props.testID === 'home-next-step' && typeof n.type === 'string')[0];
    expect([box(outer).paddingVertical, box(outer).marginTop, box(outer).minHeight]).toEqual([8, 8, 44]);
    // the grant is still said
    expect(card.props.accessibilityLabel).toContain('Eszközbeszerzési kiírás');
    act(() => { card.props.onPress(); });
    expect(onOpen).toHaveBeenCalledTimes(1);
    act(() => t.unmount());
  });

  // Marveen 15185: under the first match a card without the grant's name reads as that match's own step and day, though
  // it may be another grant's. So between two matches the name is on it at every window height.
  it('between two matches the grant\'s name is on the card in a short window too, cut at one line; at the top the short card still has none', () => {
    for (const height of [588, 639, 640, 800]) {
      window(height);
      const between = render(NEXT, jest.fn(), true);
      expect(between.text('home-next-step-grant')).toEqual(['Eszközbeszerzési kiírás']);
      expect(between.t.root.findAll((n) => n.props.testID === 'home-next-step-grant' && n.props.numberOfLines !== undefined)[0].props.numberOfLines).toBe(1);
      // the step and its day are there as at the top
      expect(between.text('home-next-step-title')).toEqual(['Kérj be három árajánlatot']);
      expect(JSON.stringify(between.t.toJSON())).toContain('Határidő: 2027. 01. 04. (még 6 nap)');
      act(() => between.t.unmount());
      const top = render(NEXT, jest.fn(), false);
      expect(top.text('home-next-step-grant')).toEqual(height < 640 ? [] : ['Eszközbeszerzési kiírás']);
      act(() => top.t.unmount());
    }
  });

  // Round 2026-12-30 (Marveen 15139): beside the trial's countdown card it stands between the first two matches.
  it('between two matches it keeps the cards\' own distance on both sides (6 + 6 px), in a short window too; at the top it has none below', () => {
    const margins = (height: number, between: boolean) => {
      window(height);
      const { t } = render(NEXT, jest.fn(), between);
      const outer = t.root.findAll((n) => n.props.testID === 'home-next-step' && typeof n.type === 'string')[0];
      const box = StyleSheet.flatten(outer.props.style);
      act(() => t.unmount());
      return [box.marginTop, box.marginBottom ?? 0];
    };
    expect(margins(800, true)).toEqual([6, 6]);
    expect(margins(588, true)).toEqual([6, 6]);
    expect(margins(800, false)).toEqual([12, 0]);
    expect(margins(588, false)).toEqual([8, 0]);
  });

  it('the day and the grant stand under the row of the arrow, at the whole width of the card', () => {
    const { t } = render(NEXT);
    const has = (n: renderer.ReactTestInstance, id: string) => n.findAll((x) => x.props.testID === id).length > 0;
    const rows = t.root.findAll((n) => typeof n.type === 'string' && StyleSheet.flatten(n.props.style)?.flexDirection === 'row' && has(n, 'home-next-step-eyebrow'));
    expect(rows).toHaveLength(1);
    expect([has(rows[0], 'home-next-step-title'), has(rows[0], 'home-next-step-due'), has(rows[0], 'home-next-step-grant')]).toEqual([true, false, false]);
    act(() => t.unmount());
  });

  it('the short card starts under the measured height, not at it', () => {
    expect(SHORT_WINDOW_HEIGHT).toBe(640);
    window(SHORT_WINDOW_HEIGHT);
    const whole = render(NEXT);
    expect(whole.text('home-next-step-grant')).toEqual(['Eszközbeszerzési kiírás']);
    const outer = whole.t.root.findAll((n) => n.props.testID === 'home-next-step' && typeof n.type === 'string')[0];
    expect(StyleSheet.flatten(outer.props.style).marginTop).toBe(12);
    act(() => whole.t.unmount());
    window(SHORT_WINDOW_HEIGHT - 1);
    const short = render(NEXT);
    expect(short.text('home-next-step-grant')).toEqual([]);
    act(() => short.t.unmount());
  });

  it.each(['expired', 'soon', 'normal'] as const)('the %s day is readable on its pill, and the texts on the card', (tone) => {
    const { t } = render({ ...NEXT, due: { tone, label: 'Határidő' } });
    const pill = t.root.findAll((n) => n.props.testID === 'home-next-step-due' && typeof n.type === 'string')[0];
    const bg = StyleSheet.flatten(pill.props.style).backgroundColor as string;
    const label = pill.findAll((n) => typeof n.type === 'string' && n.props.children === 'Határidő')[0];
    expect(contrastRatio(StyleSheet.flatten(label.props.style).color as string, bg)).toBeGreaterThanOrEqual(4.5);
    for (const ink of [tokens.ink, tokens.ink2]) expect(contrastRatio(ink, tokens.surface)).toBeGreaterThanOrEqual(4.5);
    act(() => t.unmount());
  });
});
