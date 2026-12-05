import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Icon, Text } from 'react-native-paper';
import type { TrialCountdown } from '../lib/trialCountdown';
import { tokens } from '../config/tokens';

interface Props {
  countdown: TrialCountdown;
  /** Opens the paywall. */
  onPro: () => void;
}

/**
 * The trial's countdown at the top of the home list (feature 1, Péter 20014). Calm while days are left; from
 * TRIAL_SOON_DAYS and after the end it gets the warm colour and the button to Pro.
 * Colours: the token roles good on goodSoft (running) and warn on warnSoft (soon / ended), as the match and deadline
 * labels; tokens.test keeps every text role at 4.5:1 or more on its soft background.
 */
export function TrialCountdownCard({ countdown, onPro }: Props) {
  const warm = countdown.state === 'ended' || countdown.soon;
  const fg = warm ? tokens.warn : tokens.good;
  return (
    <View
      style={[styles.card, warm ? styles.warm : styles.calm]}
      role="status"
      accessibilityLiveRegion="polite"
      testID="trial-countdown"
    >
      <View style={styles.row}>
        <Icon source={countdown.state === 'ended' ? 'timer-off-outline' : 'timer-sand'} size={22} color={fg} />
        <View style={styles.text}>
          <Text variant="titleSmall" style={[styles.title, { color: fg }]} testID="trial-countdown-title">
            {countdown.title}
          </Text>
          <Text variant="bodyMedium" style={[styles.detail, { color: fg }]}>
            {countdown.detail}
          </Text>
        </View>
      </View>
      {warm ? (
        <Button
          mode="contained"
          icon="crown"
          onPress={onPro}
          style={styles.button}
          contentStyle={styles.target44}
          testID="trial-countdown-pro"
        >
          {countdown.state === 'ended' ? 'Előfizetés a Pro-ra' : 'Pro megtartása'}
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  calm: {
    backgroundColor: tokens.goodSoft,
    borderColor: tokens.line,
  },
  warm: {
    backgroundColor: tokens.warnSoft,
    borderColor: tokens.line,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  text: {
    flex: 1,
  },
  title: {
    fontWeight: '700',
  },
  detail: {
    marginTop: 2,
  },
  button: {
    marginTop: 12,
    alignSelf: 'flex-start',
  },
  target44: {
    minHeight: 44,
  },
});
