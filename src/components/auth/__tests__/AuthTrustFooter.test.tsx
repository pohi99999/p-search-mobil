import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Linking, StyleSheet } from 'react-native';
import { APP_OPERATOR, AUTH_FOOTER_COLORS, AuthTrustFooter } from '../AuthTrustFooter';
import { PRIVACY_POLICY_URL, TERMS_URL } from '../../../lib/legalLinks';
import { contrastRatio } from '../../../test-utils/contrast';
import { tokens } from '../../../config/tokens';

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
      const style = StyleSheet.flatten(b.props.style);
      expect(style.lineHeight + 2 * style.paddingVertical).toBeGreaterThanOrEqual(44);
      expect(style.textDecorationLine).toBe('underline'); // not by colour alone (Ellenőr 11589)
      await act(async () => { b.props.onPress(); });
      expect(open).toHaveBeenLastCalledWith(url);
    }
    open.mockRestore();
  });

  // Owner decision 2026-12-03 (Péter 19611, Marveen 10186): the private person of the privacy notice, the name only.
  it('names the operator of the privacy notice, without e-mail, phone or the Kft.', () => {
    expect(APP_OPERATOR).toEqual({ name: 'Pohánka József Péter' });
    const t = render();
    const line = t.root.findAll((n) => n.props.testID === 'auth-operator' && typeof n.props.children === 'string')[0];
    expect(line.props.children).toBe('Pohánka József Péter');
    const all = JSON.stringify(t.toJSON());
    expect(all).not.toMatch(/@|\+36|\d{2} ?\d{3} ?\d{4}|Kft|Társa/);
  });

  it('shows no operator line when it is null', () => {
    expect(render({ operator: null }).root.findAll((n) => n.props.testID === 'auth-operator')).toHaveLength(0);
  });

  it('shows the operator line once it is set', () => {
    const t = render({ operator: { name: 'Teszt Kft.', contact: 'teszt@example.test' } });
    expect(JSON.stringify(t.toJSON())).toContain('Teszt Kft. · teszt@example.test');
  });

  it('the colours are AA on the screen background and on the card surface', () => {
    for (const c of Object.values(AUTH_FOOTER_COLORS)) {
      expect(contrastRatio(c, tokens.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c, tokens.surface)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
