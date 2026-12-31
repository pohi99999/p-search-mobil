import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import type { TrialCountdown } from '../../lib/trialCountdown';
import type { GrantFreshness } from '../../lib/homeStatusText';
import { shortDay } from '../../lib/homeSummary';
import { REQUIRED_TESTER_DAYS } from '../../hooks/useTesterDays';
import { tokens } from '../../config/tokens';

/** Round 12-31 (Stratéga 2): the company was edited, and the list is still the search before that. */
export const RESULTS_OUTDATED = 'A cégadataid változtak, ezek még a régi adatok szerinti találatok.';

interface Props {
  /** The running trial while it is not yet in its last days (those keep the card with the Pro button). */
  countdown: TrialCountdown | null;
  freshness: GrantFreshness | null;
  /** Matches newer than the previous visit. */
  newCount: number;
  /** AI searches left today on a free account, by the server's count; null when there is none to tell. */
  searchesLeft?: number | null;
  /** The closed test's active days so far; null when there is nothing to show (useTesterDays). */
  testerDays?: number | null;
  /** The matches were scored from older company data: this is said in place of the line, not above it (Lumen: height). */
  outdated?: boolean;
}

/**
 * One quiet line under the funnel: the calm trial, the new matches, the grant list's freshness and the closed test's
 * days. "B) Idővonal" made it one line instead of three blocks; round 12-10 (A4) took its box away and moved the
 * tester card into it. Nothing is shown when there is nothing to say; a failed read is never a guess.
 */
export function HomeStatusLine({ countdown, freshness, newCount, searchesLeft = null, testerDays = null, outdated = false }: Props) {
  if (outdated) {
    return (
      <View style={styles.row} testID="home-results-outdated">
        <Text style={[styles.text, styles.accent]}>{RESULTS_OUTDATED}</Text>
      </View>
    );
  }
  const trial = countdown && countdown.state === 'running' && !countdown.soon ? `Pro-próba: még ${countdown.daysLeft} nap` : null;
  const day = freshness ? shortDay(freshness.updatedAt) : null;
  const parts: { key: string; text: string; style: object }[] = [];
  if (trial) parts.push({ key: 'trial', text: trial, style: styles.good });
  if (searchesLeft !== null) {
    const text = searchesLeft > 0 ? `ma még ${searchesLeft} keresésed van` : 'ma nincs több keresésed';
    parts.push({ key: 'searches', text: parts.length === 0 ? `M${text.slice(1)}` : text, style: styles.muted });
  }
  if (newCount > 0) parts.push({ key: 'new', text: `${newCount} új`, style: styles.accent });
  if (day) parts.push({ key: 'fresh', text: `${parts.length === 0 ? 'Frissítve' : 'frissítve'} ${day}`, style: styles.muted });
  if (testerDays !== null) parts.push({ key: 'tester', text: `Béta-teszt: ${testerDays}/${REQUIRED_TESTER_DAYS} nap`, style: styles.muted });
  if (parts.length === 0) return null;
  return (
    <View style={styles.row} testID="home-status-line">
      <Text style={styles.text}>
        {parts.map((p, i) => (
          <Text key={p.key} style={p.style} testID={`home-status-${p.key}`}>
            {i > 0 ? ' · ' : ''}
            {p.text}
          </Text>
        ))}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { marginHorizontal: 18, marginTop: 6 },
  text: { fontSize: 13, lineHeight: 18, color: tokens.ink2 },
  good: { color: tokens.good, fontWeight: '600' },
  accent: { color: tokens.accentInk, fontWeight: '600' },
  muted: { color: tokens.ink2 },
});
