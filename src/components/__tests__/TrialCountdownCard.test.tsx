// Feature 1 (Péter 20014): the countdown card. The Pro button only near the end and after it, as a 44 px target.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import { TrialCountdownCard } from '../TrialCountdownCard';
import type { TrialCountdown } from '../../lib/trialCountdown';

const render = (countdown: TrialCountdown) => {
  const onPro = jest.fn();
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(
      <PaperProvider>
        <TrialCountdownCard countdown={countdown} onPro={onPro} />
      </PaperProvider>
    );
  });
  const button = () => t.root.findAll((n) => n.props.testID === 'trial-countdown-pro' && typeof n.props.onPress === 'function')[0];
  return { t, onPro, button };
};

describe('TrialCountdownCard', () => {
  it('calm while days are left: the title, no button', () => {
    const { t, button } = render({ state: 'running', daysLeft: 9, soon: false, title: 'Még 9 nap a Pro-próbádból', detail: 'x-ig tart.' });
    expect(JSON.stringify(t.toJSON())).toContain('Még 9 nap a Pro-próbádból');
    expect(button()).toBeUndefined();
  });

  it('near the end: "Pro megtartása", 44 px, opens Pro', () => {
    const { t, onPro, button } = render({ state: 'running', daysLeft: 2, soon: true, title: 'Még 2 nap a Pro-próbádból', detail: 'x-ig tart.' });
    expect(button().props.contentStyle.minHeight).toBeGreaterThanOrEqual(44);
    expect(JSON.stringify(t.toJSON())).toContain('Pro megtartása');
    act(() => button().props.onPress());
    expect(onPro).toHaveBeenCalledTimes(1);
  });

  it('after the end: "Előfizetés a Pro-ra"', () => {
    const { t, button } = render({ state: 'ended', title: 'Véget ért a Pro-próbád', detail: 'y' });
    expect(button()).toBeDefined();
    expect(JSON.stringify(t.toJSON())).toContain('Előfizetés a Pro-ra');
  });
});
