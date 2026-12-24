import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Chip, Icon, Modal, Portal, Text } from 'react-native-paper';
import { SORT_LABELS, type KindOption, type MatchSort } from '../../lib/matchSort';
import { huArticleForNumber } from '../../lib/huArticle';
import type { GrantKind } from '../../lib/grantKind';
import { tokens } from '../../config/tokens';

interface Props {
  /** Matches shown after the filter. */
  shown: number;
  /** Matches on the fresh list before the filter. */
  total: number;
  /** Full list only: how many the filter found among the calls that are not for companies (they stand below, card b560b412). */
  others?: number;
  sort: MatchSort;
  onSort: (s: MatchSort) => void;
  kinds: KindOption[];
  kind: GrantKind | null;
  onKind: (k: GrantKind | null) => void;
}

/** The order as the summary line says it ("Határidő szerint · 5 találat"). */
export const SORT_PHRASES: Record<MatchSort, string> = {
  deadline: 'Határidő szerint',
  recommended: 'Ajánlott sorrend',
  amount: 'Összeg szerint',
};
/** The sheet lists the timeline's own order first. */
const SHEET_SORTS: MatchSort[] = ['deadline', 'recommended', 'amount'];

/**
 * "5 találat" or, with a filter on, "2 találat a 4 közül" / "2 találat az 5 közül". On the full list a filter may find some among the
 * other calls too: then both numbers are said, or "0 találat" would stand over a list with results (Ellenőr 13861).
 */
export function matchCountText(shown: number, total: number, others = 0): string {
  if (others > 0 && (shown !== total || shown === 0)) return `${shown} találat a cégeknek szólók között, ${others} az egyéb kiírások között`;
  return shown === total ? `${total} találat` : `${shown} találat ${huArticleForNumber(total)} ${total} közül`;
}

/**
 * The list's order and kind filter. UX round 2026-12-03 (Lumen #3) put them in the list header as chips, which took
 * five rows on Péter's phone at a large font. "B) Idővonal" (quick fix 3): one line says the order and the count, and
 * a "Szűrés" button opens the same chips in a sheet. Every control is a 44 px tall target.
 */
export function MatchListControls({ shown, total, others, sort, onSort, kinds, kind, onKind }: Props) {
  const [open, setOpen] = useState(false);
  const summary = `${SORT_PHRASES[sort]} · ${matchCountText(shown, total, others)}`;
  const kindName = kind ? kinds.find((k) => k.kind === kind)?.label : undefined;
  return (
    <View style={styles.wrap} testID="match-list-controls">
      <View style={styles.topRow}>
        <Text variant="titleSmall" style={styles.count} testID="match-list-count">
          {summary}
          {kindName ? ` · ${kindName}` : ''}
        </Text>
        <Button
          mode="outlined"
          icon="tune-variant"
          onPress={() => setOpen(true)}
          contentStyle={styles.target}
          style={styles.filterButton}
          textColor={tokens.ink}
          accessibilityLabel={`Szűrés és rendezés. ${summary}${kindName ? `, ${kindName}` : ''}`}
          testID="match-list-filter"
        >
          Szűrés
        </Button>
      </View>
      <Portal>
        <Modal visible={open} onDismiss={() => setOpen(false)} contentContainerStyle={styles.sheet} style={styles.sheetHost} testID="match-filter-sheet">
          <Text role="heading" accessibilityRole="header" variant="titleLarge" style={styles.sheetTitle}>
            Sorrend és szűrés
          </Text>
          <Text variant="labelLarge" style={styles.sheetLabel}>
            Sorrend
          </Text>
      {/* Chips, not Paper's SegmentedButtons: those are 34 px tall at the small density (measured on web), the chips 44. */}
      <View style={styles.kinds} accessibilityRole="radiogroup" accessibilityLabel="Rendezés">
        {SHEET_SORTS.map((s) => (
          <Chip
            key={s}
            selected={sort === s}
            showSelectedCheck={false}
            // The icon gets its colour here: Paper drew the chosen chip's icon in the theme blue on the dark chip
            // (1.5:1, the star was hard to see; visual review 12-05). Iránytű: white on night blue 11.5:1, night blue on paper 11.2:1.
            icon={({ size }) => (
              <Icon
                source={s === 'deadline' ? 'calendar-clock' : s === 'amount' ? 'cash' : 'star-outline'}
                size={size}
                color={sort === s ? tokens.onFill : tokens.accentInk}
              />
            )}
            onPress={() => onSort(s)}
            style={[styles.chip, sort === s && styles.chipOn]}
            textStyle={sort === s ? styles.chipOnText : styles.chipText}
            selectedColor={sort === s ? tokens.onFill : tokens.ink}
            accessibilityRole="radio"
            accessibilityLabel={`Rendezés: ${SORT_LABELS[s]}`}
            accessibilityState={{ selected: sort === s }}
            testID={`match-sort-${s}`}
          >
            {SORT_LABELS[s]}
          </Chip>
        ))}
      </View>
      {kinds.length >= 2 ? (
        <>
        <Text variant="labelLarge" style={styles.sheetLabel}>
          Típus
        </Text>
        <View style={styles.kinds} accessibilityRole="radiogroup" accessibilityLabel="Szűrés típus szerint">
          <Chip
            selected={kind === null}
            showSelectedCheck={false}
            onPress={() => onKind(null)}
            style={[styles.chip, kind === null && styles.chipOn]}
            textStyle={kind === null ? styles.chipOnText : styles.chipText}
            accessibilityRole="radio"
            accessibilityState={{ selected: kind === null }}
            testID="match-kind-all"
          >
            Mind ({total})
          </Chip>
          {kinds.map((k) => (
            <Chip
              key={k.kind}
              selected={kind === k.kind}
              showSelectedCheck={false}
              onPress={() => onKind(kind === k.kind ? null : k.kind)}
              style={[styles.chip, kind === k.kind && styles.chipOn]}
              textStyle={kind === k.kind ? styles.chipOnText : styles.chipText}
              accessibilityRole="radio"
              accessibilityState={{ selected: kind === k.kind }}
              testID={`match-kind-${k.kind}`}
            >
              {`${k.label} (${k.count})`}
            </Chip>
          ))}
        </View>
        </>
      ) : null}
          <Button mode="contained" onPress={() => setOpen(false)} contentStyle={styles.target} style={styles.done} testID="match-filter-done">
            Kész
          </Button>
        </Modal>
      </Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 4,
    gap: 8,
  },
  // At a large font the text wraps next to the button; the button never drops to a row of its own (Péter's phone, 12-10).
  count: {
    color: tokens.ink2,
    flex: 1,
    minWidth: 0,
  },
  filterButton: {
    borderColor: tokens.lineStrong,
    borderRadius: 14,
  },
  // The sheet sits at the bottom of the screen, like the board's (tabla-2-B), and scrolls nowhere: it is short.
  sheetHost: {
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: tokens.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    paddingBottom: 28,
    gap: 10,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  sheetTitle: {
    color: tokens.heading,
  },
  sheetLabel: {
    color: tokens.ink2,
    marginTop: 6,
  },
  done: {
    marginTop: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  target: {
    minHeight: 44,
  },
  kinds: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  // 46, not 44: the pressable inside Paper's Chip is the box minus its 1 px border (measured 42 at 44, Ellenőr 10165 (a)).
  chip: {
    minHeight: 46,
    justifyContent: 'center',
    backgroundColor: tokens.surface,
    borderWidth: 1,
    borderColor: tokens.lineStrong,
  },
  // Selected: onFill on fill (light: white on night blue 11.5:1; dark: ink on saffron 7.2:1); not selected: ink on the surface.
  chipOn: {
    backgroundColor: tokens.fill,
    borderColor: tokens.fill,
  },
  // The label's margins make the chip's inside 44 px tall: with Paper's 6 px it was 32, so on the web the label sat at the
  // top (7 px above, 19 below; round 12-18) and on a phone only the middle 32 px of the chip could be pressed.
  chipOnText: {
    color: tokens.onFill,
    marginVertical: 12,
  },
  chipText: {
    color: tokens.ink,
    marginVertical: 12,
  },
});

/** The chips' look, for the full list's deadline filter (AllGrantsScreen). */
export const chipStyles = { row: styles.kinds, chip: styles.chip, chipOn: styles.chipOn, chipText: styles.chipText, chipOnText: styles.chipOnText };
