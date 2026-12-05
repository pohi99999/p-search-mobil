import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Icon, Text } from 'react-native-paper';
import type { TrialCountdown } from '../lib/trialCountdown';

interface Props {
  countdown: TrialCountdown;
  /** Opens the paywall. */
  onPro: () => void;
}

/**
 * The trial's countdown at the top of the home list (feature 1, Péter 20014). Calm while days are left; from
 * TRIAL_SOON_DAYS and after the end it gets the warm colour and the button to Pro.
 * Colours: #1B5E20 on #E8F5E9 7.0:1 (running), #633500 on #FFF3E0 9.9:1 (soon / ended), as the match and kind labels.
 */
export function TrialCountdownCard({ countdown, onPro }: Props) {
  const warm = countdown.state === 'ended' || countdown.soon;
  const fg = warm ? '#633500' : '#1B5E20';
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
    backgroundColor: '#E8F5E9',
    borderColor: '#C8E6C9',
  },
  warm: {
    backgroundColor: '#FFF3E0',
    borderColor: '#FFE0B2',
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
