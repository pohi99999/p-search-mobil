import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AUTH_FREE_LINE, AUTH_INTRO_COLORS, AuthIntro } from '../AuthIntro';
import { FREE_DAILY_SEARCHES } from '../../../lib/planLimits';
import { contrastRatio } from '../../../test-utils/contrast';

// UX round 2026-12-03 (Lumen #1): a sample match and the free line on the opening screen.
describe('AuthIntro', () => {
  const render = () => { let t!: renderer.ReactTestRenderer; act(() => { t = renderer.create(<AuthIntro />); }); return t; };

  it('the sample is said to be a sample, on screen and for the screen reader, and names no real programme', () => {
    const t = render();
    const text = JSON.stringify(t.toJSON());
    expect(text).toContain('Így néz ki egy találat (minta)');
    const card = t.root.findAll((n) => n.props.testID === 'auth-sample-card' && n.props.accessible)[0];
    expect(card.props.accessibilityLabel).toMatch(/^Minta találat:/);
    expect(text).not.toMatch(/GINOP|DIMOP|TOP Plusz|KKV Digitalizációs|MNB|Széchenyi/);
    // no amount and no calendar date: nothing that reads as a real call's figure
    expect(text).not.toMatch(/Ft|\d{4}\. \d{2}\. \d{2}/);
  });

  // Marveen 10693 (12-05): at 320 px and x1.3 the one-line title was cut; it may take a second line now.
  it('the sample title may wrap to a second line instead of being cut', () => {
    const t = render();
    const title = t.root.findAll((n) => n.props.testID === 'auth-sample-title' && typeof n.type === 'string')[0];
    expect(title.props.numberOfLines).toBe(2);
  });

  it('the free line uses the server cap and promises nothing Pro', () => {
    expect(AUTH_FREE_LINE).toBe(`Ingyenes: regisztráció, napi ${FREE_DAILY_SEARCHES} AI-keresés, heti automatikus figyelés.`);
    expect(AUTH_FREE_LINE).not.toMatch(/korlátlan|akcióterv|dokumentum|próba/i);
    expect(JSON.stringify(render().toJSON())).toContain(AUTH_FREE_LINE);
  });

  it('every text is AA on its own background', () => {
    for (const [fg, bg] of Object.values(AUTH_INTRO_COLORS)) expect([fg, bg, contrastRatio(fg, bg) >= 4.5]).toEqual([fg, bg, true]);
  });
});
