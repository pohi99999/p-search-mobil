import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Text, TouchableRipple } from 'react-native-paper';
import { nextPlanStepSpoken, type NextPlanStep } from '../../lib/nextPlanStep';
import { DEADLINE_PILL_BG, deadlineStyles } from '../MatchPills';
import { tokens } from '../../config/tokens';

interface Props {
  next: NextPlanStep;
  /** Opens the plan the step is in. */
  onOpen: () => void;
}

/**
 * The step to do next, at the top of the home list (round 2026-12-29, P3). One press opens its plan. The step's day
 * is the pill the plan screen shows by the same step (formatTaskDue), in the same colours; a step without a day has none.
 */
export function NextStepCard({ next, onOpen }: Props) {
  return (
    <TouchableRipple
      onPress={onOpen}
      borderless
      style={styles.card}
      accessibilityRole="button"
      accessibilityLabel={nextPlanStepSpoken(next)}
      testID="home-next-step"
    >
      <View style={styles.row}>
        <View style={styles.text}>
          <Text variant="labelMedium" style={styles.eyebrow} testID="home-next-step-eyebrow">
            Következő teendőd
          </Text>
          <Text variant="titleSmall" numberOfLines={2} style={styles.step} testID="home-next-step-title">
            {next.step}
          </Text>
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
          <Text variant="bodySmall" numberOfLines={1} style={styles.grant} testID="home-next-step-grant">
            {next.grantTitle}
          </Text>
        </View>
        <Icon source="chevron-right" size={24} color={tokens.ink2} />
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
