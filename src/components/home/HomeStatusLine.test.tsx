import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import { HomeStatusLine } from './HomeStatusLine';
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

  it('the calm trial, the new matches and the freshness in one line', () => {
    const t = render({ countdown: running(11), freshness: fresh, newCount: 2 });
    expect(line(t)).toBe('Pro-próba: még 11 nap · 2 új · frissítve dec. 3.');
  });

  it('a trial in its last days or ended is not here (the card with the Pro button has it)', () => {
    expect(line(render({ countdown: running(2, true), freshness: fresh }))).toBe('frissítve dec. 3.');
    expect(line(render({ countdown: { state: 'ended', title: '', detail: '' }, freshness: fresh }))).toBe('frissítve dec. 3.');
  });

  it('every part is readable on the line’s background', () => {
    const t = render({ countdown: running(11), freshness: fresh, newCount: 2 });
    for (const id of ['trial', 'new', 'fresh']) {
      const n = t.root.find((x) => typeof x.type === 'string' && x.props.testID === `home-status-${id}`);
      expect([id, contrastRatio(textColor(n.props.style), tokens.surface2) >= 4.5]).toEqual([id, true]);
    }
  });
});
