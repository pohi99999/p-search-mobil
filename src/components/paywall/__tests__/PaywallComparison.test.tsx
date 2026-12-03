import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { COMPARISON_COLORS, PaywallComparison, comparisonRows, proPriceText } from '../PaywallComparison';
import { contrastRatio } from '../../../test-utils/contrast';

const pkg = (identifier: string, packageType: string, priceString: string) =>
  ({ identifier, packageType, product: { identifier, title: identifier, priceString, introPrice: null, discounts: [] } }) as any;

// UX round 2026-12-03 (Lumen #4): free vs Pro side by side; the price only from the store; no new promise.
describe('PaywallComparison', () => {
  it('the price cell is the store price of each package, in the store order; none without a package; loading says so', () => {
    expect(proPriceText([pkg('annual', 'ANNUAL', '29 990 Ft'), pkg('monthly', 'MONTHLY', '2 990 Ft')])).toBe('Éves: 29 990 Ft\nHavi: 2 990 Ft');
    expect(proPriceText([])).toBe('Jelenleg nem vásárolható');
    expect(proPriceText([pkg('m', 'MONTHLY', '2 990 Ft')], true)).toBe('Betöltés…');
  });

  it('the rows and their numbers: the server caps and the approved line, nothing else', () => {
    const rows = comparisonRows([]);
    expect(rows.map((r) => [r.label, r.free.text, r.pro.text])).toEqual([
      ['Ár', '0 Ft', 'Jelenleg nem vásárolható'],
      ['AI-keresés', 'Naponta 3', 'Korlátlan'],
      ['Copilot-üzenet', 'Naponta 5', 'Korlátlan'],
      ['Automatikus figyelés', 'Hetente', 'Akár naponta'],
      ['Követett pályázat', 'Legfeljebb 3', 'Korlátlan'],
      ['Akcióterv és dokumentum', 'Nincs', 'Van'],
      ['Hirdetések', 'Vannak', 'Nincsenek'],
    ]);
    const all = JSON.stringify(rows);
    // no trial, no discount, no reminder, no invented price
    expect(all).not.toMatch(/próba|ingyenes időszak|kedvezmény|emlékeztet|LEGNÉPSZERŰBB/i);
    expect(all).not.toMatch(/[1-9][0-9 ]* Ft/);
  });

  it('one sentence a row for the screen reader; the header row is hidden from it', () => {
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<PaywallComparison packages={[pkg('m', 'MONTHLY', '2 990 Ft')]} />); });
    const label = (key: string) => t.root.findAll((n) => n.props.testID === `paywall-row-${key}` && n.props.accessible)[0].props.accessibilityLabel;
    expect(label('search')).toBe('AI-keresés: ingyen naponta 3, Pro korlátlan');
    expect(label('price')).toBe('Ár: ingyen 0 ft, Pro havi: 2 990 ft');
    const flat = JSON.stringify(t.toJSON());
    expect(flat).toContain('Havi: 2 990 Ft');
    const hidden = t.root.findAll((n) => n.props.accessibilityElementsHidden === true);
    expect(hidden.length).toBeGreaterThan(0);
  });

  it('every row is at least 44 px and the text colours are AA on their cells', () => {
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<PaywallComparison packages={[]} />); });
    const { StyleSheet } = require('react-native');
    const rows = t.root.findAll((n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('paywall-row-') && n.props.accessible && typeof n.type === 'string');
    expect(rows).toHaveLength(7);
    for (const r of rows) expect(StyleSheet.flatten(r.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(contrastRatio(COMPARISON_COLORS.text, COMPARISON_COLORS.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(COMPARISON_COLORS.proText, COMPARISON_COLORS.proBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#1B5E20', COMPARISON_COLORS.proBg)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio('#616161', COMPARISON_COLORS.bg)).toBeGreaterThanOrEqual(3);
  });
});
