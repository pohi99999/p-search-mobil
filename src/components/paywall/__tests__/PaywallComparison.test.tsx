import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { COMPARISON_COLORS, PaywallComparison, comparisonRows, proPriceText, shownLabel } from '../PaywallComparison';
import { contrastRatio } from '../../../test-utils/contrast';
import { tokens } from '../../../config/tokens';

const pkg = (identifier: string, packageType: string, priceString: string) =>
  ({ identifier, packageType, product: { identifier, title: identifier, priceString, introPrice: null, discounts: [] } }) as any;

// UX round 2026-12-03 (Lumen #4): free vs Pro side by side; the price only from the store; no new promise.
describe('PaywallComparison', () => {
  beforeEach(() => { process.env.EXPO_PUBLIC_ADS_ON = 'true'; });
  afterEach(() => { delete process.env.EXPO_PUBLIC_ADS_ON; });

  it('while the ads are off only the ads row goes, and the phone shows the same rows as the web', () => {
    const packages = [pkg('m', 'MONTHLY', '2 990 Ft')];
    const on = comparisonRows(packages, false, 'android');
    delete process.env.EXPO_PUBLIC_ADS_ON;
    const off = comparisonRows(packages, false, 'android');
    expect(off).toEqual(on.filter((r) => r.key !== 'ads'));
    expect(off).toHaveLength(on.length - 1);
    expect(off).toEqual(comparisonRows(packages, false, 'web'));
  });

  it('the price cell is the store price of each package, in the store order; none without a package; loading says so', () => {
    expect(proPriceText([pkg('annual', 'ANNUAL', '29 990 Ft'), pkg('monthly', 'MONTHLY', '2 990 Ft')])).toBe('Éves: 29 990 Ft\nHavi: 2 990 Ft');
    expect(proPriceText([])).toBe('Jelenleg nem vásárolható');
    expect(proPriceText([pkg('m', 'MONTHLY', '2 990 Ft')], true)).toBe('Betöltés…');
  });

  it('the rows and their numbers: the server caps and the approved line, nothing else (Android, with a package)', () => {
    const rows = comparisonRows([pkg('m', 'MONTHLY', '2 990 Ft')], false, 'android');
    expect(rows.map((r) => [r.label, r.free.text, r.pro.text])).toEqual([
      ['Akcióterv és dokumentumvázlat a kiíráshoz, PDF-ben', 'Nincs', 'Van'],
      ['Ár', '0 Ft', 'Havi: 2 990 Ft'],
      ['Új keresés', 'Naponta 3', 'Ahányszor módosítod a cégprofilod'],
      ['Kérdések az AI-segítőhöz', 'Naponta 5', 'Korlátlan'],
      ['Automatikus figyelés', 'Hetente', 'Akár naponta'],
      ['Követett pályázat', 'Legfeljebb 3', 'Korlátlan'],
      ['Hirdetések', 'Vannak', 'Nincsenek'],
    ]);
    const all = JSON.stringify(comparisonRows([], false, 'android'));
    // no trial, no discount, no reminder, no invented price
    expect(all).not.toMatch(/próba|ingyenes időszak|kedvezmény|emlékeztet|LEGNÉPSZERŰBB/i);
    expect(all).not.toMatch(/[1-9][0-9 ]* Ft/);
  });

  // Ellenőr 10173 (a) and (b).
  it('the ads row only on Android; with no store package no price row (the card says it), while loading it says so', () => {
    const keys = (p: any[], loading: boolean, os: string) => comparisonRows(p, loading, os).map((r) => r.key);
    expect(keys([], false, 'web')).toEqual(['plan', 'search', 'copilot', 'scan', 'follow']);
    expect(keys([], false, 'ios')).not.toContain('ads');
    expect(keys([], false, 'android')).toEqual(['plan', 'search', 'copilot', 'scan', 'follow', 'ads']);
    expect(keys([], true, 'web')).toContain('price');
    expect(keys([pkg('m', 'MONTHLY', '2 990 Ft')], false, 'web')).toContain('price');
  });

  // Round 12-10 (A3): it was the last row, below the fold on a phone (948 px down at 360 px with the trial offer).
  it('the plan and document are the first row on every platform, the price right after it', () => {
    for (const os of ['web', 'ios', 'android']) {
      const rows = comparisonRows([pkg('m', 'MONTHLY', '2 990 Ft')], false, os);
      expect(rows.map((row) => row.key).slice(0, 2)).toEqual(['plan', 'price']);
      expect(comparisonRows([], true, os)[0].key).toBe('plan');
    }
  });

  it('one sentence a row for the screen reader; the header row is hidden from it', () => {
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<PaywallComparison packages={[pkg('m', 'MONTHLY', '2 990 Ft')]} />); });
    const label = (key: string) => t.root.findAll((n) => n.props.testID === `paywall-row-${key}` && n.props.accessible)[0].props.accessibilityLabel;
    expect(label('search')).toBe('Új keresés: ingyen naponta 3, Pro ahányszor módosítod a cégprofilod');
    expect(label('copilot')).toBe('Kérdések az AI-segítőhöz: ingyen naponta 5, Pro korlátlan');
    expect(label('plan')).toBe('Akcióterv és dokumentumvázlat a kiíráshoz, PDF-ben: ingyen nincs, Pro van');
    expect(label('price')).toBe('Ár: ingyen 0 ft, Pro havi: 2 990 ft');
    const flat = JSON.stringify(t.toJSON());
    // The long word of the first label may break at a soft hyphen on the screen (360 px cut it after its eleventh letter); the name
    // read out has none, and no other label is changed.
    expect(flat).toContain('Akcióterv és dokumentum\u00advázlat a kiíráshoz, PDF\u2011ben');
    expect(flat).not.toContain('dokumentumvázlat a kiíráshoz, PDF-ben"');
    // "AI-segítőhöz" stays one word on the screen: its hyphen is drawn as the non-breaking one (U+2011; 390 px broke the
    // label after "AI-"). The name read out keeps the plain hyphen.
    expect(flat).toContain('Kérdések az AI\u2011segítőhöz');
    expect(flat).not.toContain('Kérdések az AI-segítőhöz"');
    for (const key of ['plan', 'search', 'copilot', 'scan', 'follow', 'price']) expect(label(key)).not.toMatch(/[\u00ad\u2011]/);
    for (const r of comparisonRows([pkg('m', 'MONTHLY', '2 990 Ft')], false, 'android')) {
      expect(shownLabel(r.label).replace(/\u00ad/g, '').replace(/\u2011/g, '-')).toBe(r.label);
      expect(shownLabel(r.label) === r.label).toBe(r.key !== 'plan' && r.key !== 'copilot');
    }
    expect(flat).toContain('Havi: 2 990 Ft');
    const hidden = t.root.findAll((n) => n.props.accessibilityElementsHidden === true);
    expect(hidden.length).toBeGreaterThan(0);
  });

  it('every row is at least 44 px and the text colours are AA on their cells', () => {
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<PaywallComparison packages={[pkg('m', 'MONTHLY', '2 990 Ft')]} />); });
    const { StyleSheet } = require('react-native');
    const rows = t.root.findAll((n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('paywall-row-') && n.props.accessible && typeof n.type === 'string');
    // jest's react-native preset is iOS: no ads row there
    expect(rows).toHaveLength(6);
    for (const r of rows) expect(StyleSheet.flatten(r.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(contrastRatio(COMPARISON_COLORS.text, COMPARISON_COLORS.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(COMPARISON_COLORS.proText, COMPARISON_COLORS.proBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens.good, COMPARISON_COLORS.proBg)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(tokens.ink3, COMPARISON_COLORS.bg)).toBeGreaterThanOrEqual(3);
  });
});
