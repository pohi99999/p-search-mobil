import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import type { DeadlineInfo } from '../lib/deadline';
import { tokens } from '../config/tokens';

/**
 * The two things to decide on first, as labels in one row (it wraps on a narrow screen): the match score and the
 * deadline. UX round 2026-12-03 (Lumen #2) drew them on the list card; feature 4 (Péter 20014, 12-05) puts the same
 * labels on top of the detail view, so the two screens speak one language. One component, so they cannot drift.
 */

/** The score label's colours by band; each pair is at least 4.5:1 (MatchCard test). */
export function scorePillColors(score: number): { bg: string; fg: string } {
  if (score >= 80) return { bg: tokens.goodSoft, fg: tokens.good };
  if (score >= 60) return { bg: tokens.accentSoft, fg: tokens.accentInk };
  return { bg: tokens.surface2, fg: tokens.ink };
}

// Contrast on the white card: #B71C1C 6.57:1, #A15C00 5.19:1 (amber, apart from the red), #424242 10.4:1, #616161 6.19:1.
// UX round 2026-12-03: on the label backgrounds below each stays at least 4.5:1 (MatchCard test).
export const DEADLINE_PILL_BG = { expired: tokens.badSoft, soon: tokens.warnSoft, normal: tokens.surface2, unknown: tokens.surface2 } as const;
const deadlinePillBg = StyleSheet.create({
  expired: { backgroundColor: DEADLINE_PILL_BG.expired },
  soon: { backgroundColor: DEADLINE_PILL_BG.soon },
  normal: { backgroundColor: DEADLINE_PILL_BG.normal },
  unknown: { backgroundColor: DEADLINE_PILL_BG.unknown },
});
export const deadlineStyles = StyleSheet.create({
  expired: { color: tokens.bad, fontWeight: 'bold' },
  soon: { color: tokens.warn, fontWeight: 'bold' },
  normal: { color: tokens.ink2 },
  unknown: { color: tokens.ink3, fontWeight: 'normal' },
});

interface MatchPillsProps {
  score: number;
  /** A stale match shows no score label: its old score is said in a sentence elsewhere. */
  stale: boolean;
  deadline: DeadlineInfo;
  /** testID prefix: 'match' on the list card (match-score-pill, ...), 'grant-detail' on the detail view. */
  idPrefix?: string;
  /** The score label's text; the detail view names what the score is about. */
  scoreText?: (score: number) => string;
  style?: StyleProp<ViewStyle>;
}

export function MatchPills({ score, stale, deadline, idPrefix = 'match', scoreText, style }: MatchPillsProps) {
  const colors = scorePillColors(score);
  const deadlineColor = (deadlineStyles[deadline.tone] as { color: string }).color;
  return (
    <View style={[styles.pills, style]}>
      {!stale && (
        <View style={[styles.pill, { backgroundColor: colors.bg }]} testID={`${idPrefix}-score-pill`}>
          <Text variant="labelLarge" style={[styles.pillText, { color: colors.fg }]}>
            {scoreText ? scoreText(score) : `Egyezés: ${score}%`}
          </Text>
        </View>
      )}
      <View style={[styles.pill, deadlinePillBg[deadline.tone]]} testID={`${idPrefix}-deadline-pill`}>
        <Icon source={deadline.tone === 'expired' ? 'calendar-remove' : 'calendar-clock'} size={16} color={deadlineColor} />
        <Text variant="labelLarge" style={[styles.pillText, deadlineStyles[deadline.tone]]} testID={`${idPrefix}-deadline`}>
          {deadline.label}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The list card's values (UX round 2026-12-03), unchanged: the card looks the same after the move.
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  pillText: {
    flexShrink: 1,
  },
});
