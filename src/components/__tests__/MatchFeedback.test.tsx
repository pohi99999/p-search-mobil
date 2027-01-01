// Card [G2]: the "Hasznos / Nem releváns" buttons save the answer, a second press clears it, a failure reverts it.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { MatchFeedback } from '../MatchFeedback';
import { MatchCard } from '../MatchCard';
import { setMatchFeedback } from '../../services/events';
import { resetMatchFeedbackStoreForTest } from '../../lib/matchFeedbackStore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HIDE_HINT_KEY, hideHintMatch, resetHideHintForTest } from '../../lib/hideHint';
import type { MatchWithGrant } from '../../hooks/useHomeData';
import { QUIET_SELECTED_BG } from '../MatchFeedback';
import { tokens } from '../../config/tokens';

jest.mock('../../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));

const ref = { match_id: 'm-1', grant_id: 'g-1', rank: 4, score_band: '60-79' };

async function render(initial: 'useful' | 'not_relevant' | null = null) {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<MatchFeedback matchId="m-1" grantId="g-1" score={65} rank={4} initial={initial} />);
  });
  const button = (id: string) => tree!.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
  const selected = (id: string) => button(id).props.accessibilityState?.selected;
  return { tree: tree!, button, selected };
}

beforeEach(() => {
  jest.clearAllMocks();
  resetMatchFeedbackStoreForTest();
  (setMatchFeedback as jest.Mock).mockResolvedValue(undefined);
});

it('a press saves the answer with the match, its rank and score band, and marks it chosen', async () => {
  const { button, selected } = await render();
  await act(async () => { button('feedback-useful-m-1').props.onPress(); });
  expect(setMatchFeedback).toHaveBeenCalledWith(ref, 'useful');
  expect(selected('feedback-useful-m-1')).toBe(true);
  expect(selected('feedback-not-relevant-m-1')).toBe(false);
});

it('pressing the chosen answer again clears it (null)', async () => {
  const { button, selected } = await render('not_relevant');
  expect(selected('feedback-not-relevant-m-1')).toBe(true);
  await act(async () => { button('feedback-not-relevant-m-1').props.onPress(); });
  expect(setMatchFeedback).toHaveBeenCalledWith(ref, null);
  expect(selected('feedback-not-relevant-m-1')).toBe(false);
});

it('a failed save goes back to the previous answer and says so', async () => {
  (setMatchFeedback as jest.Mock).mockRejectedValue(new Error('match not found'));
  const { tree, button, selected } = await render('useful');
  await act(async () => { button('feedback-not-relevant-m-1').props.onPress(); });
  expect(selected('feedback-useful-m-1')).toBe(true);
  expect(selected('feedback-not-relevant-m-1')).toBe(false);
  expect(JSON.stringify(tree.toJSON())).toContain('Nem sikerült menteni');
});

it('the match card shows the buttons only when it knows its rank', async () => {
  const item = { id: 'm-1', grant_id: 'g-1', match_score: 65, status: 'new', grants: { title: 'T' } } as unknown as MatchWithGrant;
  let withRank: renderer.ReactTestRenderer;
  let withoutRank: renderer.ReactTestRenderer;
  await act(async () => { withRank = renderer.create(<MatchCard item={item} onPress={jest.fn()} rank={1} />); });
  await act(async () => { withoutRank = renderer.create(<MatchCard item={item} onPress={jest.fn()} />); });
  const has = (t: renderer.ReactTestRenderer) => t.root.findAll((n) => n.props.testID === 'feedback-useful-m-1').length > 0;
  expect(has(withRank!)).toBe(true);
  expect(has(withoutRank!)).toBe(false);
});

it('an answer given on one (the detail view) shows on the other (the card still mounted under it)', async () => {
  let card: renderer.ReactTestRenderer;
  let detail: renderer.ReactTestRenderer;
  await act(async () => { card = renderer.create(<MatchFeedback matchId="m-1" grantId="g-1" score={65} rank={4} initial={null} />); });
  await act(async () => { detail = renderer.create(<MatchFeedback matchId="m-1" grantId="g-1" score={65} rank={4} initial={null} />); });
  const btn = (t: renderer.ReactTestRenderer, id: string) => t.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
  await act(async () => { btn(detail!, 'feedback-not-relevant-m-1').props.onPress(); });
  expect(btn(card!, 'feedback-not-relevant-m-1').props.accessibilityState.selected).toBe(true);
  // A different match is not affected.
  let other: renderer.ReactTestRenderer;
  await act(async () => { other = renderer.create(<MatchFeedback matchId="m-2" grantId="g-2" score={65} rank={5} initial={null} />); });
  expect(btn(other!, 'feedback-not-relevant-m-2').props.accessibilityState.selected).toBe(false);
});

// Round 6 (Lumen P2-1) drew the card's pair as text buttons with a filled chosen one. "B) Idővonal" (Marveen 10667):
// on the card they are two quiet icons, and a chosen answer is quiet too; the detail view keeps the outlined pair.
describe('the quiet variant ("B) Idővonal")', () => {
  const mount = async (quiet: boolean, initial: 'useful' | 'not_relevant' | null = null) => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<MatchFeedback matchId="m-1" grantId="g-1" score={65} rank={4} initial={initial} quiet={quiet} />);
    });
    const btn = (id: string) => tree.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
    const mode = (id: string) => btn(id).props.mode;
    return { tree, mode, btn };
  };

  it('quiet: two icons; a chosen answer gets a grey step and a filled icon, never the main colour', async () => {
    const idle = await mount(true);
    expect(idle.btn('feedback-useful-m-1').props.icon).toBe('thumb-up-outline');
    expect(idle.btn('feedback-not-relevant-m-1').props.containerColor).toBeUndefined();
    act(() => idle.tree.unmount());
    const chosen = await mount(true, 'useful');
    const on = chosen.btn('feedback-useful-m-1');
    expect(on.props.icon).toBe('thumb-up');
    expect(on.props.containerColor).toBe(QUIET_SELECTED_BG);
    expect(on.props.containerColor).not.toBe(tokens.fill);
    expect(on.props.accessibilityState).toEqual({ selected: true, busy: false });
    expect(chosen.btn('feedback-not-relevant-m-1').props.icon).toBe('thumb-down-outline');
    // a press on the chosen one still clears it ([G2])
    await act(async () => { on.props.onPress(); });
    expect(setMatchFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ match_id: 'm-1' }), null);
    act(() => chosen.tree.unmount());
  });

  // On the card the amount stands beside them: they must not move over it when the message makes the block wider.
  it('quiet: the two icons stay at the right edge when the answer could not be saved', async () => {
    (setMatchFeedback as jest.Mock).mockRejectedValue(new Error('no network'));
    const { tree, btn } = await mount(true);
    await act(async () => { btn('feedback-useful-m-1').props.onPress(); });
    expect(tree.root.findAll((n) => n.props.testID === 'feedback-error-m-1').length).toBeGreaterThan(0);
    const row = tree.root.findAll((n) => typeof n.type === 'string' && (StyleSheet.flatten(n.props.style) as { flexDirection?: string } | undefined)?.flexDirection === 'row')[0];
    expect((StyleSheet.flatten(row.props.style) as { alignSelf?: string }).alignSelf).toBe('flex-end');
  });

  it('not quiet (the detail view): the outlined pair as before', async () => {
    const { tree, mode } = await mount(false);
    expect(mode('feedback-useful-m-1')).toBe('outlined');
    expect(mode('feedback-not-relevant-m-1')).toBe('outlined');
    act(() => tree.unmount());
  });
});

// UX round 2026-12-03 (Lumen #5): the detail view's outlined pair (not quiet) is a 44 px target too.
it('the outlined answers of the detail view are 44 px tall targets', async () => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<MatchFeedback matchId="m-9" grantId="g-9" score={65} rank={1} />); });
  for (const label of ['Hasznos találat', 'Nem releváns találat']) {
    const b = tree.root.findAll((n) => n.props.accessibilityLabel === label && n.props.contentStyle)[0];
    expect(b.props.mode).toBe('outlined');
    expect(b.props.contentStyle.minHeight).toBeGreaterThanOrEqual(44);
  }
});

it('a second press while the first is being saved sends nothing, so two answers cannot arrive out of order', async () => {
  let done!: () => void;
  (setMatchFeedback as jest.Mock).mockReturnValue(new Promise<void>((r) => { done = r; }));
  const { button, selected } = await render();
  await act(async () => { button('feedback-useful-m-1').props.onPress(); });
  await act(async () => { button('feedback-not-relevant-m-1').props.onPress(); });
  expect(setMatchFeedback).toHaveBeenCalledTimes(1);
  expect(selected('feedback-useful-m-1')).toBe(true);
  await act(async () => { done(); });
  await act(async () => { button('feedback-not-relevant-m-1').props.onPress(); });
  expect(setMatchFeedback).toHaveBeenCalledTimes(2);
});

// Round 2026-12-29 (P8): the press that hides a match offers the one-time line; the device remembers only a saved hide.
describe('the line after the first hide', () => {
  beforeEach(async () => { resetHideHintForTest(); await AsyncStorage.clear(); });

  it('"Nem releváns" offers it for this match, and the saved hide is remembered on the device', async () => {
    const { button } = await render();
    await act(async () => { button('feedback-not-relevant-m-1').props.onPress(); });
    expect(hideHintMatch()).toBe('m-1');
    await expect(AsyncStorage.getItem(HIDE_HINT_KEY)).resolves.toBe('1');
  });

  it('a hide that could not be saved leaves no line and nothing on the device', async () => {
    (setMatchFeedback as jest.Mock).mockRejectedValue(new Error('match not found'));
    const { button } = await render();
    await act(async () => { button('feedback-not-relevant-m-1').props.onPress(); });
    expect(hideHintMatch()).toBeNull();
    await expect(AsyncStorage.getItem(HIDE_HINT_KEY)).resolves.toBeNull();
  });

  it('"Hasznos" and taking an answer back offer nothing', async () => {
    const { button } = await render('not_relevant');
    await act(async () => { button('feedback-useful-m-1').props.onPress(); });
    await act(async () => { button('feedback-useful-m-1').props.onPress(); });
    expect(hideHintMatch()).toBeNull();
    await expect(AsyncStorage.getItem(HIDE_HINT_KEY)).resolves.toBeNull();
  });
});
