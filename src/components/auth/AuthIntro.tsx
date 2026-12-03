import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { FREE_DAILY_SEARCHES } from '../../lib/planLimits';

/**
 * The free line on the opening screen. The numbers are the server's (planLimits = entitlement.ts, owner line GO 17591).
 */
export const AUTH_FREE_LINE = `Ingyenes: a regisztráció, naponta ${FREE_DAILY_SEARCHES} AI-keresés és a heti automatikus figyelés.`;

/**
 * P-Search UX round 2026-12-03 (Lumen #1): before the form, what a match looks like and what is free. Kept short: at
 * 360x780 a reason line pushed the sign-in button under the fold (measured); the promise lines say why a match fits. The sample card is
 * marked as a sample and names no real call: a title like a real one would be a claim about a grant that may not exist.
 * The labels use the match card's own look (score band and deadline colours of MatchCard).
 */
export const AuthIntro = () => (
  <View style={styles.wrap} testID="auth-intro">
    <Text variant="labelMedium" style={styles.sampleLabel}>Így néz ki egy találat (minta)</Text>
    <View
      style={styles.card}
      accessible
      accessibilityLabel="Minta találat: Eszközbeszerzési támogatás, egyezés 87 százalék, beadás még 45 nap"
      testID="auth-sample-card"
    >
      <Text variant="titleSmall" style={styles.cardTitle} numberOfLines={1}>Eszközbeszerzési támogatás</Text>
      <View style={styles.pills}>
        <View style={[styles.pill, styles.scorePill]}>
          <Text variant="labelMedium" style={styles.scoreText}>Egyezés: 87%</Text>
        </View>
        <View style={[styles.pill, styles.deadlinePill]}>
          <Icon source="calendar-clock" size={14} color="#424242" />
          <Text variant="labelMedium" style={styles.deadlineText}>Beadás: még 45 nap</Text>
        </View>
      </View>
    </View>
    <View style={styles.freeRow} testID="auth-free-line">
      <Icon source="gift-outline" size={18} color="#1B5E20" />
      <Text variant="bodyMedium" style={styles.freeText}>{AUTH_FREE_LINE}</Text>
    </View>
  </View>
);

// Colours (measured in AuthIntro.test.tsx): #546E7A on white 5.0:1; #263238 on #F7F9FC 14.6:1; #1B5E20 on #E8F5E9
// 6.9:1; #424242 on #F1F3F5 9.2:1; #1B5E20 on white 7.9:1.
export const AUTH_INTRO_COLORS = {
  sampleLabel: ['#546E7A', '#FFFFFF'],
  title: ['#263238', '#F7F9FC'],
  score: ['#1B5E20', '#E8F5E9'],
  deadline: ['#424242', '#F1F3F5'],
  free: ['#1B5E20', '#FFFFFF'],
} as const;

const styles = StyleSheet.create({
  wrap: {
    marginBottom: 16,
    gap: 8,
  },
  sampleLabel: {
    color: AUTH_INTRO_COLORS.sampleLabel[0],
  },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CFD8DC',
    backgroundColor: AUTH_INTRO_COLORS.title[1],
    padding: 12,
    gap: 8,
  },
  cardTitle: {
    color: AUTH_INTRO_COLORS.title[0],
    fontWeight: 'bold',
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  scorePill: {
    backgroundColor: AUTH_INTRO_COLORS.score[1],
  },
  scoreText: {
    color: AUTH_INTRO_COLORS.score[0],
    fontWeight: 'bold',
  },
  deadlinePill: {
    backgroundColor: AUTH_INTRO_COLORS.deadline[1],
  },
  deadlineText: {
    color: AUTH_INTRO_COLORS.deadline[0],
  },
  freeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  freeText: {
    flex: 1,
    color: AUTH_INTRO_COLORS.free[0],
    fontWeight: '600',
  },
});
