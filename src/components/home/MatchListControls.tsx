import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Chip, Text } from 'react-native-paper';
import { SORT_LABELS, type KindOption, type MatchSort } from '../../lib/matchSort';
import type { GrantKind } from '../../lib/grantKind';

interface Props {
  /** Matches shown after the filter. */
  shown: number;
  /** Matches on the fresh list before the filter. */
  total: number;
  sort: MatchSort;
  onSort: (s: MatchSort) => void;
  kinds: KindOption[];
  kind: GrantKind | null;
  onKind: (k: GrantKind | null) => void;
  /** The new-search action in the header row (the round button no longer stands on the list at rest). */
  onSearch?: () => void;
  searching?: boolean;
}

/** "5 találat" or, with a filter on, "2 találat a 5 közül". */
export function matchCountText(shown: number, total: number): string {
  return shown === total ? `${total} találat` : `${shown} találat a ${total} közül`;
}

/**
 * P-Search UX round 2026-12-03 (Lumen #3): the number of matches, the order and, when the list has at least two grant
 * kinds, a kind filter. Sits in the list header under the status lines. Every control is a 44 px tall target.
 */
export function MatchListControls({ shown, total, sort, onSort, kinds, kind, onKind, onSearch, searching = false }: Props) {
  return (
    <View style={styles.wrap} testID="match-list-controls">
      <View style={styles.topRow}>
        <Text variant="titleSmall" style={styles.count} accessibilityRole="header" testID="match-list-count">
          {matchCountText(shown, total)}
        </Text>
        {onSearch ? (
          <Button
            mode="contained-tonal"
            icon={searching ? 'progress-clock' : 'magnify'}
            onPress={() => { if (!searching) onSearch(); }}
            contentStyle={styles.target}
            accessibilityLabel={searching ? 'Keresés folyamatban' : 'Új AI keresés indítása'}
            accessibilityState={{ busy: searching }}
            testID="match-list-search"
          >
            {searching ? 'Keresés…' : 'Új AI-keresés'}
          </Button>
        ) : null}
      </View>
      {/* Chips, not Paper's SegmentedButtons: those are 34 px tall at the small density (measured on web), the chips 44. */}
      <View style={styles.kinds} accessibilityRole="radiogroup" accessibilityLabel="Rendezés">
        {(Object.keys(SORT_LABELS) as MatchSort[]).map((s) => (
          <Chip
            key={s}
            selected={sort === s}
            showSelectedCheck={false}
            icon={s === 'deadline' ? 'calendar-clock' : s === 'amount' ? 'cash' : 'star-outline'}
            onPress={() => onSort(s)}
            style={[styles.chip, sort === s && styles.chipOn]}
            textStyle={sort === s ? styles.chipOnText : styles.chipText}
            selectedColor={sort === s ? '#FFFFFF' : '#263238'}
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
      ) : null}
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
  // #263238 on the list's #f5f5f5: 13.9:1.
  count: {
    color: '#263238',
    flexShrink: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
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
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#B0BEC5',
  },
  // Selected: white on #0D47A1 (9.6:1); not selected: #263238 on white (15.4:1).
  chipOn: {
    backgroundColor: '#0D47A1',
    borderColor: '#0D47A1',
  },
  chipOnText: {
    color: '#FFFFFF',
  },
  chipText: {
    color: '#263238',
  },
});
