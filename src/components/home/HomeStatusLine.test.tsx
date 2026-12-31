import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import { HomeStatusLine, RESULTS_OUTDATED } from './HomeStatusLine';
import { contrastRatio, textColor } from '../../test-utils/contrast';
import { tokens } from '../../config/tokens';
import type { TrialCountdown } from '../../lib/trialCountdown';

const running = (daysLeft: number, soon = false): TrialCountdown => ({ state: 'running', daysLeft, soon, title: '', detail: '' });
const fresh = { updatedAt: '2026-12-03T09:00:00', openCount: 55 };
const render = (props: Partial<React.ComponentProps<typeof HomeStatusLine>>) => {
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(
      <PaperProvider>
        <HomeStatusLine countdown={null} freshness={null} newCount={0} {...props} />
      </PaperProvider>
    );
  });
  return t;
};
const line = (t: renderer.ReactTestRenderer) => {
  const parts = t.root.findAll((n) => typeof n.type === 'string' && /^home-status-/.test(n.props.testID ?? '') && n.props.testID !== 'home-status-line');
  return parts.map((p) => [].concat(p.props.children).join('')).join('');
};

describe('HomeStatusLine ("B) Idővonal", quick fix 4)', () => {
  it('nothing to say: nothing rendered (a failed read is never a guess)', () => {
    expect(render({}).root.findAll((n) => n.props.testID === 'home-status-line')).toHaveLength(0);
  });

  it('matches from older company data: the sentence stands in place of the line, not beside it', () => {
    const t = render({ countdown: running(11), freshness: fresh, newCount: 2, searchesLeft: 3, outdated: true });
    expect(line(t)).toBe('');
    const box = t.root.find((n) => typeof n.type === 'string' && n.props.testID === 'home-results-outdated');
    expect(box.findAll((n) => typeof n.type === 'string' && typeof n.props.children === 'string').map((n) => n.props.children)).toEqual([RESULTS_OUTDATED]);
  });

  it('the calm trial, the new matches and the freshness in one line', () => {
    const t = render({ countdown: running(11), freshness: fresh, newCount: 2 });
    expect(line(t)).toBe('Pro-próba: még 11 nap · 2 új · frissítve dec. 3.');
  });

  it('a trial in its last days or ended is not here (the card with the Pro button has it)', () => {
    expect(line(render({ countdown: running(2, true), freshness: fresh }))).toBe('Frissítve dec. 3.');
    expect(line(render({ countdown: { state: 'ended', title: '', detail: '' }, freshness: fresh }))).toBe('Frissítve dec. 3.');
  });

  // Round 12-10 (A4): the tester card became the line's last part.
  it('the closed test\'s days are the last part, alone too, and gone when there is nothing to say', () => {
    expect(line(render({ freshness: fresh, testerDays: 1 }))).toBe('Frissítve dec. 3. · Béta-teszt: 1/14 nap');
    expect(line(render({ testerDays: 0 }))).toBe('Béta-teszt: 0/14 nap');
    expect(line(render({ freshness: fresh, testerDays: null }))).toBe('Frissítve dec. 3.');
  });

  it('the searches left today, when the server\'s count is known', () => {
    expect(line(render({ searchesLeft: 2, freshness: fresh }))).toBe('Ma még 2 keresésed van · frissítve dec. 3.');
    expect(line(render({ searchesLeft: 0, newCount: 1 }))).toBe('Ma nincs több keresésed · 1 új');
    expect(line(render({ searchesLeft: null, freshness: fresh }))).toBe('Frissítve dec. 3.');
  });

  it('every part is readable on the page', () => {
    const t = render({ countdown: running(11), searchesLeft: 2, freshness: fresh, newCount: 2, testerDays: 3 });
    for (const id of ['trial', 'searches', 'new', 'fresh', 'tester']) {
      const n = t.root.find((x) => typeof x.type === 'string' && x.props.testID === `home-status-${id}`);
      expect([id, contrastRatio(textColor(n.props.style), tokens.bg) >= 4.5]).toEqual([id, true]);
    }
  });
});
