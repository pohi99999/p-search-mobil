import React from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { TaskItem } from '../TaskItem';
import type { ActionTask } from '../../../types/database';
import type { StepState } from '../../../lib/planSteps';
import { tokens } from '../../../config/tokens';
import { contrastRatio } from '../../../test-utils/contrast';
import { DEADLINE_PILL_BG, deadlineStyles } from '../../MatchPills';

// Card a96dd8e2 #11: the titles may be long; since PR #205 the descriptions are the step's real sub-points.
const TASK = { id: 't1', plan_id: 'p1', title: 'Részletes Pályázati Felhívás Elemzése és jogosultsági ellenőrzés', description: 'Haladéktalanul tanulmányozza át a hivatalos felhívást.', status: 'todo', order_index: 1 } as unknown as ActionTask;

function renderStep(state: StepState, task: ActionTask = TASK, extra: { onHelp?: () => void } = {}) {
  const onSetStatus = jest.fn();
  let root!: renderer.ReactTestRenderer;
  act(() => { root = renderer.create(<TaskItem task={task} index={2} state={state} isLast={false} onSetStatus={onSetStatus} {...extra} />); });
  const byId = (id: string) => root.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
  const hostText = (id: string) => root.root.findAll((n) => n.props.testID === id && typeof n.type === 'string')[0];
  return { root, onSetStatus, byId, hostText };
}

describe('TaskItem: one step on the "Út a beadásig" line (B) Idővonal, PR 4)', () => {
  afterEach(() => jest.clearAllMocks());

  it('the current step opens into a panel: the label, the title, the description, "Kész" and "Segítség"', () => {
    const onHelp = jest.fn();
    const { root, onSetStatus, byId } = renderStep('current', TASK, { onHelp });
    const text = JSON.stringify(root.toJSON());
    expect(text).toContain('MOST EZEN DOLGOZOL');
    expect(text).toContain(TASK.title);
    expect(text).toContain(TASK.description);
    act(() => byId('task-done-t1').props.onPress());
    expect(onSetStatus).toHaveBeenCalledWith(TASK, 'done');
    act(() => byId('task-help-t1').props.onPress());
    expect(onHelp).toHaveBeenCalled();
  });

  // Ellenőr 10717 (E8, the #338 B9): the node is the step's only touch target in todo/done.
  it('the node is a touch target of at least 44 x 44 px in every state', () => {
    for (const state of ['todo', 'current', 'done'] as const) {
      const { byId } = renderStep(state);
      const box = StyleSheet.flatten(byId('task-node-t1').props.style) as { width?: number; height?: number };
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });

  it('without a match there is no "Segítség" (the Copilot needs a grant)', () => {
    const { byId } = renderStep('current');
    expect(byId('task-help-t1')).toBeUndefined();
    expect(byId('task-done-t1')).toBeDefined();
  });

  it('a step ahead or done shows its title only, with no buttons besides its node', () => {
    for (const state of ['todo', 'done'] as const) {
      const { root, byId } = renderStep(state);
      expect(JSON.stringify(root.toJSON())).not.toContain('MOST EZEN DOLGOZOL');
      expect(JSON.stringify(root.toJSON())).not.toContain(TASK.description);
      expect(byId('task-done-t1')).toBeUndefined();
    }
  });

  it('the node is the step\'s checkbox: named with its number and title; a press marks it done, or back to todo', () => {
    const ahead = renderStep('todo');
    const node = ahead.byId('task-node-t1');
    expect(node.props.role).toBe('checkbox');
    expect(node.props['aria-checked']).toBe(false);
    expect(node.props.accessibilityLabel).toBe(`3. lépés: ${TASK.title}`);
    act(() => node.props.onPress());
    expect(ahead.onSetStatus).toHaveBeenCalledWith(TASK, 'done');

    const done = renderStep('done', { ...TASK, status: 'done' } as ActionTask);
    expect(done.byId('task-node-t1').props['aria-checked']).toBe(true);
    act(() => done.byId('task-node-t1').props.onPress());
    expect(done.onSetStatus).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), 'todo');
  });

  // Marveen 10686: a step stored in progress (old "Elkezd") is never quietly put back to todo.
  it('a step stored in progress is unchecked, and its node and "Kész" both mark it done', () => {
    const started = { ...TASK, status: 'in_progress' } as ActionTask;
    const s = renderStep('current', started);
    expect(s.byId('task-node-t1').props['aria-checked']).toBe(false);
    act(() => s.byId('task-node-t1').props.onPress());
    act(() => s.byId('task-done-t1').props.onPress());
    expect(s.onSetStatus.mock.calls.map((c) => c[1])).toEqual(['done', 'done']);
  });

  // Card 83c9d624: "Megfelelőség-viz|sgálat" - on Android the title broke in the middle of a word.
  it('the title wraps at word boundaries on Android, and is not cut to one line', () => {
    for (const state of ['todo', 'current'] as const) {
      const title = renderStep(state).hostText('task-title-t1');
      expect(title.props.textBreakStrategy).toBe('simple');
      expect(title.props.android_hyphenationFrequency).toBe('none');
      expect(title.props.numberOfLines).toBeUndefined();
    }
  });

  // Round 2 (Lumen P2-7): a done title was 2.67:1. Now quieter but readable on the page, not struck through.
  it('a done title is at least 4.5:1 on the page colour', () => {
    const style = StyleSheet.flatten(renderStep('done').hostText('task-title-t1').props.style);
    expect(style.textDecorationLine).toBeUndefined();
    expect(contrastRatio(String(style.color), tokens.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('the current step\'s number is readable on the saffron node, the label on the panel', () => {
    expect(contrastRatio(tokens.onAccent, tokens.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens.accentInk, tokens.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens.ink2, tokens.bg)).toBeGreaterThanOrEqual(4.5);
  });
});

// Round 12-09 (3): the step's due date under its title, in the grant card's deadline colours.
describe('TaskItem: the due date', () => {
  beforeAll(() => { jest.useFakeTimers({ now: new Date(2026, 11, 5, 12, 0) }); });
  afterAll(() => { jest.useRealTimers(); });

  const pill = (state: StepState, task: ActionTask) => {
    const { root, hostText } = renderStep(state, task);
    const box = hostText('task-due-t1');
    if (!box) return null;
    const text = hostText('task-due-text-t1');
    const icon = root.root.findAll((n) => typeof n.props.source === 'string' && n.props.source.startsWith('calendar-'))[0];
    return {
      bg: StyleSheet.flatten(box.props.style).backgroundColor,
      color: StyleSheet.flatten(text.props.style).color,
      label: text.props.children,
      icon: icon.props.source,
    };
  };
  const on = (due_date: string | null, over: Partial<ActionTask> = {}) => ({ ...TASK, due_date, ...over }) as ActionTask;
  const colorOf = (tone: 'expired' | 'soon' | 'normal') => StyleSheet.flatten(deadlineStyles[tone]).color;

  it('there is no pill without a due date, in any state', () => {
    for (const state of ['todo', 'current', 'done'] as const) {
      expect(pill(state, TASK)).toBeNull();
      expect(pill(state, on(null))).toBeNull();
    }
  });

  it('a close date is amber with the days left, on the current step and on one ahead', () => {
    for (const state of ['todo', 'current'] as const) {
      expect(pill(state, on('2026-12-10'))).toEqual({
        bg: DEADLINE_PILL_BG.soon, color: colorOf('soon'), icon: 'calendar-clock', label: 'Határidő: 2026. 12. 10. (még 5 nap)',
      });
    }
  });

  it('a passed date is red with a crossed calendar; on a done step it is the date only, neutral', () => {
    expect(pill('current', on('2026-11-30'))).toEqual({
      bg: DEADLINE_PILL_BG.expired, color: colorOf('expired'), icon: 'calendar-remove', label: 'Lejárt: 2026. 11. 30.',
    });
    expect(pill('done', on('2026-11-30', { status: 'done' }))).toEqual({
      bg: DEADLINE_PILL_BG.normal, color: colorOf('normal'), icon: 'calendar-clock', label: 'Határidő: 2026. 11. 30.',
    });
  });

  it('every tone is readable on its own background', () => {
    for (const tone of ['expired', 'soon', 'normal'] as const) {
      expect(contrastRatio(String(colorOf(tone)), DEADLINE_PILL_BG[tone])).toBeGreaterThanOrEqual(4.5);
    }
  });
});
