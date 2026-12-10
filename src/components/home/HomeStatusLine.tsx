import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import type { TrialCountdown } from '../../lib/trialCountdown';
import type { GrantFreshness } from '../../lib/homeStatusText';
import { shortDay } from '../../lib/homeSummary';
import { tokens } from '../../config/tokens';

interface Props {
  /** The running trial while it is not yet in its last days (those keep the card with the Pro button). */
  countdown: TrialCountdown | null;
  freshness: GrantFreshness | null;
  /** Matches newer than the previous visit. */
  newCount: number;
}

/**
 * One status line instead of three blocks ("B) Idővonal", 4th quick fix): the calm trial, the grant list's freshness
 * and the new matches. Nothing is shown when there is nothing to say; a failed read is never a guess.
 */
export function HomeStatusLine({ countdown, freshness, newCount }: Props) {
  const trial = countdown && countdown.state === 'running' && !countdown.soon ? `Pro-próba: még ${countdown.daysLeft} nap` : null;
  const day = freshness ? shortDay(freshness.updatedAt) : null;
  const parts: { key: string; text: string; style: object }[] = [];
  if (trial) parts.push({ key: 'trial', text: trial, style: styles.good });
  if (newCount > 0) parts.push({ key: 'new', text: `${newCount} új`, style: styles.accent });
  if (day) parts.push({ key: 'fresh', text: `frissítve ${day}`, style: styles.muted });
  if (parts.length === 0) return null;
  return (
    <View style={styles.row} testID="home-status-line">
      <Icon source="clock-outline" size={18} color={tokens.ink2} />
      <Text variant="bodyMedium" style={styles.text}>
        {parts.map((p, i) => (
          <Text key={p.key} variant="bodyMedium" style={p.style} testID={`home-status-${p.key}`}>
            {i > 0 ? ' · ' : ''}
            {p.text}
          </Text>
        ))}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: tokens.surface2,
  },
  text: { flex: 1, color: tokens.ink2 },
  good: { color: tokens.good, fontWeight: '600' },
  accent: { color: tokens.accentInk, fontWeight: '600' },
  muted: { color: tokens.ink2 },
});
