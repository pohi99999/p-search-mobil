// Round 2026-12-29 (P3): the step to do next, at the top of the home list.
import React from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import { NextStepCard } from './NextStepCard';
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

const render = (next: NextPlanStep, onOpen = jest.fn()) => {
  let t!: renderer.ReactTestRenderer;
  act(() => { t = renderer.create(<PaperProvider><NextStepCard next={next} onOpen={onOpen} /></PaperProvider>); });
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
