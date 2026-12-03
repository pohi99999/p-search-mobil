import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Linking } from 'react-native';
import { APP_OPERATOR, AUTH_FOOTER_COLORS, AuthTrustFooter } from '../AuthTrustFooter';
import { PRIVACY_POLICY_URL, TERMS_URL } from '../../../lib/legalLinks';
import { contrastRatio } from '../../../test-utils/contrast';

// UX round 2026-12-03 (Lumen #1): the trust footer of the opening screen.
describe('AuthTrustFooter', () => {
  const render = (props = {}) => { let t!: renderer.ReactTestRenderer; act(() => { t = renderer.create(<AuthTrustFooter {...props} />); }); return t; };
  const btn = (t: renderer.ReactTestRenderer, id: string) => t.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];

  it('opens the terms and the privacy notice, each a 44 px link target', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
    const t = render();
    for (const [id, url] of [['auth-footer-terms', TERMS_URL], ['auth-footer-privacy', PRIVACY_POLICY_URL]]) {
      const b = btn(t, id);
      expect(b.props.accessibilityRole).toBe('link');
      expect(b.props.contentStyle.minHeight).toBeGreaterThanOrEqual(44);
      await act(async () => { b.props.onPress(); });
      expect(open).toHaveBeenLastCalledWith(url);
    }
    open.mockRestore();
  });

  it('names no operator until the owner decides (the live terms and privacy notice differ)', () => {
    expect(APP_OPERATOR).toBeNull();
    expect(render().root.findAll((n) => n.props.testID === 'auth-operator')).toHaveLength(0);
  });

  it('shows the operator line once it is set', () => {
    const t = render({ operator: { name: 'Teszt Kft.', contact: 'teszt@example.test' } });
    expect(JSON.stringify(t.toJSON())).toContain('Teszt Kft. · teszt@example.test');
  });

  it('the colours are AA on the screen background and on white', () => {
    for (const c of Object.values(AUTH_FOOTER_COLORS)) {
      expect(contrastRatio(c, '#F5F5F5')).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    }
  });
});
