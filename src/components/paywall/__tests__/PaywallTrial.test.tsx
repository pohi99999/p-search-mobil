import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { PaywallTrialOffer, PaywallTrialRunning, TRIAL_BUTTON_LABEL, TRIAL_COLORS, TRIAL_KEEP_PRO_TEXT, TRIAL_KEEP_PRO_TEXT_WEB, TRIAL_RESULT_TEXT, trialEndText, trialKeepProText } from '../PaywallTrial';
import { contrastRatio } from '../../../test-utils/contrast';

// P-Search kör 12-03: the 14-day trial on our own server (route B, Kenshin #312/#314).
describe('PaywallTrial', () => {
  it('the end date in Hungarian spelling, from the device calendar', () => {
    // with the time: the trial ends at the hour it started, not at the end of the day (Ellenőr 10260 (b))
    expect(trialEndText(new Date(2026, 11, 17, 15, 30))).toBe('2026. 12. 17. 15:30-ig');
    expect(trialEndText(new Date(2027, 0, 5, 0, 1))).toBe('2027. 01. 05. 00:01-ig');
  });

  it('the offer: the fixed 14-day label, a 48 px button that starts it, no card, nothing to cancel', () => {
    const onStart = jest.fn();
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<PaywallTrialOffer onStart={onStart} busy={false} result={null} />); });
    const btn = t.root.findAll((n) => n.props.testID === 'paywall-trial-start' && typeof n.props.onPress === 'function')[0];
    expect(btn.props.children).toBe(TRIAL_BUTTON_LABEL);
    expect(TRIAL_BUTTON_LABEL).toBe('14 napos ingyenes próba');
    expect(btn.props.contentStyle.minHeight).toBeGreaterThanOrEqual(48);
    act(() => btn.props.onPress());
    expect(onStart).toHaveBeenCalledTimes(1);
    const text = JSON.stringify(t.toJSON());
    expect(text).toContain('Kártya nélkül');
    expect(text).not.toMatch(/automatikusan megújul|fizetős lesz|levonjuk/i);
  });

  it.each([
    ['used', false],
    ['already_pro', false],
    ['signed_out', true],
    ['failed', true],
  ] as const)('the "%s" answer is said as a status; the button stays: %s', (r, buttonStays) => {
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<PaywallTrialOffer onStart={jest.fn()} busy={false} result={r} />); });
    const msg = t.root.findAll((n) => n.props.testID === 'paywall-trial-result' && n.props.role === 'status')[0];
    expect(msg.props.children).toBe(TRIAL_RESULT_TEXT[r]);
    // Ellenőr 10260 (a): after "already used" / "already Pro" pressing again would only say the same
    expect(t.root.findAll((n) => n.props.testID === 'paywall-trial-start').length > 0).toBe(buttonStays);
  });

  it('while starting, the button is busy and does nothing', () => {
    const onStart = jest.fn();
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<PaywallTrialOffer onStart={onStart} busy result={null} />); });
    const btn = t.root.findAll((n) => n.props.testID === 'paywall-trial-start' && typeof n.props.onPress === 'function')[0];
    expect(btn.props.disabled).toBe(true);
    expect(btn.props.accessibilityState).toEqual({ busy: true, disabled: true });
  });

  // Kenshin 10254: Play charges at the purchase, the remaining trial days are not added; the copy must not suggest
  // "subscribe now, pay at the end".
  it('the running trial names its end, and says paying starts at the purchase', () => {
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<PaywallTrialRunning endsAt={new Date(2026, 11, 17, 12)} justStarted />); });
    const text = JSON.stringify(t.toJSON());
    expect(text).toContain('Elindult a 14 napos próba.');
    expect(text).toContain('Próba: 2026. 12. 17. 12:00-ig. ');
    expect(TRIAL_KEEP_PRO_TEXT).toBe('Ha a Pro-t a próba után is szeretnéd, fizess elő; a fizetés a vásárláskor indul.');
    expect(text).toContain(TRIAL_KEEP_PRO_TEXT);
    expect(text).not.toMatch(/a próba végén fizetsz|csak a próba után fizetsz|addig előfizetsz/i);
    // Ellenőr 10260 (c): on the web, where no package can be bought, the way is the mobile app
    expect(trialKeepProText('web')).toBe(TRIAL_KEEP_PRO_TEXT_WEB);
    expect(TRIAL_KEEP_PRO_TEXT_WEB).toBe('Ha a Pro-t a próba után is szeretnéd, a mobilappban fizethetsz elő; a fizetés a vásárláskor indul.');
    expect(trialKeepProText('android')).toBe(TRIAL_KEEP_PRO_TEXT);
  });

  it('every text is AA on its background', () => {
    for (const [fg, bg] of Object.values(TRIAL_COLORS)) expect([fg, bg, contrastRatio(fg, bg) >= 4.5]).toEqual([fg, bg, true]);
  });
});
