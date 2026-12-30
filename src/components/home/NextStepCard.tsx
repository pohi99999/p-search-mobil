import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Icon, Text, TouchableRipple } from 'react-native-paper';
import { nextPlanStepSpoken, type NextPlanStep } from '../../lib/nextPlanStep';
import { DEADLINE_PILL_BG, deadlineStyles } from '../MatchPills';
import { tokens } from '../../config/tokens';

interface Props {
  next: NextPlanStep;
  /** Opens the plan the step is in. */
  onOpen: () => void;
  /** Between two match cards (under the first match) instead of at the list's top: the cards' own distance on both sides. */
  between?: boolean;
}

/**
 * Under this window height the card is the short one. Measured in a browser at 360x588 (about the owner's phone with
 * the browser's bars): with the whole card only 14 px of the first match showed above the tab bar; with the short one
 * the first line of its title does.
 */
export const SHORT_WINDOW_HEIGHT = 640;

/**
 * The step to do next, at the top of the home list (round 2026-12-29, P3). One press opens its plan. The step's day
 * is the pill the plan screen shows by the same step (formatTaskDue), in the same colours; a step without a day has none.
 * In a short window the grant's line is left out and the card is tighter: the step itself is never cut for room
 * (Marveen 15081). The spoken name keeps the grant. Between two matches the grant's line stays at every height.
 */
export function NextStepCard({ next, onOpen, between = false }: Props) {
  const short = useWindowDimensions().height < SHORT_WINDOW_HEIGHT;
  return (
    <TouchableRipple
      onPress={onOpen}
      borderless
      style={[styles.card, short && styles.cardShort, between && styles.cardBetween]}
      accessibilityRole="button"
      accessibilityLabel={nextPlanStepSpoken(next)}
      testID="home-next-step"
    >
      <View>
        <View style={styles.row}>
          <View style={styles.text}>
            <Text variant="labelMedium" style={styles.eyebrow} testID="home-next-step-eyebrow">
              Következő teendőd
            </Text>
            <Text variant="titleSmall" numberOfLines={2} style={styles.step} testID="home-next-step-title">
              {next.step}
            </Text>
          </View>
          <Icon source="chevron-right" size={24} color={tokens.ink2} />
        </View>
        {/* Under the arrow's row, at the card's whole width: at 360 px the day beside the arrow broke into two lines. */}
        {next.due ? (
          <View style={[styles.duePill, { backgroundColor: DEADLINE_PILL_BG[next.due.tone] }]} testID="home-next-step-due">
            <Icon
              source={next.due.tone === 'expired' ? 'calendar-remove' : 'calendar-clock'}
              size={14}
              color={String(StyleSheet.flatten(deadlineStyles[next.due.tone]).color)}
            />
            <Text variant="labelMedium" style={[styles.dueText, deadlineStyles[next.due.tone]]}>
              {next.due.label}
            </Text>
          </View>
        ) : null}
        {/* Under a match the card must say whose step it is: without the name it reads as that match's own (Marveen 15185). */}
        {short && !between ? null : (
          <Text variant="bodySmall" numberOfLines={1} style={styles.grant} testID="home-next-step-grant">
            {next.grantTitle}
          </Text>
        )}
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tokens.line,
    backgroundColor: tokens.surface,
    // 44 px: the smallest comfortable touch target; the card is taller with its three lines.
    minHeight: 44,
  },
  cardShort: {
    marginTop: 8,
    paddingVertical: 8,
  },
  // A match card has 6 px above and below it (MatchCard): with the same, the three cards are 12 px apart.
  cardBetween: {
    marginTop: 6,
    marginBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  text: {
    flex: 1,
  },
  eyebrow: {
    color: tokens.ink2,
  },
  step: {
    color: tokens.ink,
    fontWeight: '700',
    marginTop: 2,
  },
  duePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  dueText: {
    flexShrink: 1,
  },
  grant: {
    color: tokens.ink2,
    marginTop: 6,
  },
});
