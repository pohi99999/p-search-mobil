import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import type { PurchasesPackage } from 'react-native-purchases';
import { packageLabel, PRO_BRAND } from '../../lib/packageLabel';
import { FREE_DAILY_COPILOT_MESSAGES, FREE_DAILY_SEARCHES, FREE_FOLLOW_LIMIT } from '../../lib/planLimits';
import { adsOn } from '../../config/ads';
import { tokens } from '../../config/tokens';

type Cell = { text: string; yes?: boolean };
export type ComparisonRow = { key: string; label: string; free: Cell; pro: Cell };

/**
 * The label as it is drawn: a soft hyphen (U+00AD) says where a long word may break. Without it the narrow first column of a 360 px
 * screen cuts "dokumentumvázlat" after its eleventh letter. And the hyphens of "AI-segítőhöz" and "PDF-ben" are the non-breaking
 * one (U+2011): at 390 px the label broke after "AI-". Only for the eye: the row's name for a screen reader is the plain label.
 */
export const shownLabel = (label: string): string =>
  label.replace('dokumentumvázlat', 'dokumentum\u00advázlat').replace('AI-segítő', 'AI\u2011segítő').replace('PDF-ben', 'PDF\u2011ben');

/** "P-Search Pro havi" -> "Havi". */
const shortLabel = (pkg: PurchasesPackage) => {
  const rest = packageLabel(pkg).replace(`${PRO_BRAND} `, '');
  return rest.charAt(0).toUpperCase() + rest.slice(1);
};

/**
 * The price cell of the Pro column: only the store's own prices (one line per package, in the store's order). With no
 * store package (web, or RevenueCat not set up) no price is shown, the same as the package card below says.
 */
export function proPriceText(packages: PurchasesPackage[], loading = false): string {
  if (loading) return 'Betöltés…';
  if (packages.length === 0) return 'Jelenleg nem vásárolható';
  return packages.map((p) => `${shortLabel(p)}: ${p.product.priceString}`).join('\n');
}

/**
 * The rows, each from a source: the caps from planLimits (= the server), the rest from the owner-approved paywall
 * text (Telegram 6057, 17591: daily watching for Pro, weekly free; plan and document; no ads). No new promise here.
 * Owner, Telegram 23026 (2027-01-01): the list under the table said all this a second time and is gone; the one thing
 * only the list said, that the plan comes as a PDF, is in the first row.
 * Ellenőr 10173: (a) the ads row is there only where the free plan has ads (adsOn: on Android, once turned on);
 * (b) with no store package the card under the table already says so, so the price row is left out (once loaded).
 */
export function comparisonRows(packages: PurchasesPackage[], loading = false, platform: string = Platform.OS): ComparisonRow[] {
  const rows: ComparisonRow[] = [
    // Round 12-10 (A3, Stratéga 4): the plan leads. It was the last row, under the search and message counts, although it
    // is what the user came for from a grant, and the one thing the free plan does not have at all.
    { key: 'plan', label: 'Akcióterv és dokumentumvázlat a kiíráshoz, PDF-ben', free: { text: 'Nincs', yes: false }, pro: { text: 'Van', yes: true } },
    { key: 'price', label: 'Ár', free: { text: '0 Ft' }, pro: { text: proPriceText(packages, loading) } },
    // P6 (Péter, 12-29): "Új keresés, ahányszor módosítod a cégprofilod", in the owner's words; the free cap is unchanged.
    { key: 'search', label: 'Új keresés', free: { text: `Naponta ${FREE_DAILY_SEARCHES}` }, pro: { text: 'Ahányszor módosítod a cégprofilod' } },
    { key: 'copilot', label: 'Kérdések az AI-segítőhöz', free: { text: `Naponta ${FREE_DAILY_COPILOT_MESSAGES}` }, pro: { text: 'Korlátlan' } },
    { key: 'scan', label: 'Automatikus figyelés', free: { text: 'Hetente' }, pro: { text: 'Akár naponta' } },
    { key: 'follow', label: 'Követett pályázat', free: { text: `Legfeljebb ${FREE_FOLLOW_LIMIT}` }, pro: { text: 'Korlátlan' } },
    { key: 'ads', label: 'Hirdetések', free: { text: 'Vannak' }, pro: { text: 'Nincsenek' } },
  ];
  return rows.filter((r) => {
    if (r.key === 'ads') return adsOn(platform);
    if (r.key === 'price') return loading || packages.length > 0;
    return true;
  });
}

const CellView = ({ cell, pro, testID }: { cell: Cell; pro: boolean; testID: string }) => (
  <View style={[styles.cell, pro && styles.proCell]} testID={testID}>
    {cell.yes !== undefined ? (
      <Icon source={cell.yes ? 'check-circle' : 'close-circle-outline'} size={18} color={cell.yes ? tokens.good : tokens.ink3} />
    ) : null}
    <Text variant="bodyMedium" style={[styles.cellText, pro && styles.proText]}>
      {cell.text}
    </Text>
  </View>
);

/**
 * P-Search UX round 2026-12-03 (Lumen #4): what free gives and what Pro adds, side by side: the plan first, then the
 * store price. A screen reader hears one sentence a row ("Kérdések az AI-segítőhöz: ingyen naponta 5, Pro korlátlan").
 */
export const PaywallComparison = ({ packages, loading = false }: { packages: PurchasesPackage[]; loading?: boolean }) => {
  const rows = comparisonRows(packages, loading);
  return (
    <View style={styles.table} testID="paywall-comparison">
      <View style={[styles.row, styles.headRow]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.labelCell} />
        <View style={styles.cell}>
          <Text variant="titleSmall" style={styles.headText}>Ingyen</Text>
        </View>
        <View style={[styles.cell, styles.proCell, styles.proHead]}>
          <Text variant="titleSmall" style={[styles.headText, styles.proText]}>Pro</Text>
        </View>
      </View>
      {rows.map((r, i) => (
        <View
          key={r.key}
          style={[styles.row, i === rows.length - 1 && styles.lastRow]}
          accessible
          accessibilityLabel={`${r.label}: ingyen ${r.free.text.toLowerCase()}, Pro ${r.pro.text.replace(/\n/g, ', ').toLowerCase()}`}
          testID={`paywall-row-${r.key}`}
        >
          <View style={styles.labelCell}>
            <Text variant="bodyMedium" style={styles.labelText}>{shownLabel(r.label)}</Text>
          </View>
          <CellView cell={r.free} pro={false} testID={`paywall-free-${r.key}`} />
          <CellView cell={r.pro} pro testID={`paywall-pro-${r.key}`} />
        </View>
      ))}
    </View>
  );
};

// Colours on their backgrounds: #263238 on white 15.4:1; #1A237E on #E8EAF6 11.06:1; #1B5E20 on #E8EAF6 6.6:1;
// #616161 on white 6.2:1 (checked in PaywallComparison.test.tsx).
export const COMPARISON_COLORS = { text: tokens.ink, proText: tokens.heading, proBg: tokens.line, bg: tokens.surface };

const styles = StyleSheet.create({
  table: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: tokens.accentSoft,
    backgroundColor: COMPARISON_COLORS.bg,
    overflow: 'hidden',
    marginBottom: 20,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: tokens.line,
    minHeight: 44,
  },
  lastRow: {
    borderBottomWidth: 0,
  },
  headRow: {
    minHeight: 40,
  },
  labelCell: {
    flex: 1.25,
    justifyContent: 'center',
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 6,
  },
  cell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  proCell: {
    backgroundColor: COMPARISON_COLORS.proBg,
  },
  proHead: {
    borderTopRightRadius: 14,
  },
  headText: {
    fontWeight: 'bold',
    color: COMPARISON_COLORS.text,
  },
  labelText: {
    color: COMPARISON_COLORS.text,
    fontWeight: '600',
  },
  cellText: {
    flexShrink: 1,
    color: COMPARISON_COLORS.text,
  },
  proText: {
    color: COMPARISON_COLORS.proText,
    fontWeight: 'bold',
  },
});
