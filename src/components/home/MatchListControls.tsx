import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Chip, Icon, Text } from 'react-native-paper';
import { SORT_LABELS, type KindOption, type MatchSort } from '../../lib/matchSort';
import type { GrantKind } from '../../lib/grantKind';
import { tokens } from '../../config/tokens';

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

/**
 * The Hungarian article before a number written in digits: "az" when the number is read with a vowel first (1 egy,
 * 5 öt, 50 ötven, 500, 1000 ezer, 1 000 000 egymillió), "a" otherwise (2, 10 tíz, 100 száz, 2000 kétezer).
 * Ellenőr 10165 (b): "a 5 közül" was wrong.
 */
export function huArticleForNumber(n: number): 'a' | 'az' {
  const s = String(Math.abs(Math.trunc(n)));
  if (s[0] === '5') return 'az';
  if (s[0] === '1' && s.length % 3 === 1) return 'az';
  return 'a';
}

/** "5 találat" or, with a filter on, "2 találat a 4 közül" / "2 találat az 5 közül". */
export function matchCountText(shown: number, total: number): string {
  return shown === total ? `${total} találat` : `${shown} találat ${huArticleForNumber(total)} ${total} közül`;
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
    color: tokens.ink,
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
  chipOnText: {
    color: tokens.onFill,
  },
  chipText: {
    color: tokens.ink,
  },
});
