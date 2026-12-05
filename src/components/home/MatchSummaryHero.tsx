import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { nearestLine, summaryLine } from '../../lib/homeSummary';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';

interface Props {
  /** Open grants on the list (grantFreshness); null when unread. */
  openCount: number | null;
  /** Fresh matches (before the kind filter). */
  matchCount: number;
  /** Days to the nearest open deadline among them; null when none has one. */
  nearestDays: number | null;
}

/**
 * The summary at the top of the match list ("B) Idővonal"): "55 -> 5" in large saffron Fraunces on night blue, and
 * one sentence each for the count and the nearest deadline. One accessible text, read as the two sentences.
 */
export function MatchSummaryHero({ openCount, matchCount, nearestDays }: Props) {
  const line = summaryLine(openCount, matchCount);
  const near = nearestDays !== null ? nearestLine(nearestDays) : null;
  const showFrom = openCount !== null && openCount >= matchCount;
  return (
    <View style={styles.box} accessible accessibilityLabel={[line, near].filter(Boolean).join(' ')} testID="home-summary-hero">
      <View style={styles.numbers}>
        {showFrom ? (
          <>
            <Text style={styles.big}>{openCount}</Text>
            <Text style={styles.arrow}>→</Text>
          </>
        ) : null}
        <Text style={styles.big}>{matchCount}</Text>
      </View>
      <Text variant="bodyLarge" style={styles.line}>
        {line}
        {near ? ` ${near}` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 20,
    paddingVertical: 18,
    borderRadius: 18,
    backgroundColor: tokens.hero,
  },
  numbers: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 10 },
  big: { fontFamily: FONT.title, fontWeight: 'normal', fontSize: 48, lineHeight: 56, color: tokens.accent },
  arrow: { fontFamily: FONT.semibold, fontWeight: 'normal', fontSize: 28, lineHeight: 56, color: tokens.accent },
  line: { marginTop: 6, color: tokens.onHero },
});
