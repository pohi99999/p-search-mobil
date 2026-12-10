import React from 'react';
import { Platform, StyleSheet, useWindowDimensions, View, type TextStyle } from 'react-native';
import { Text } from 'react-native-paper';
import { heroDays, type DeadlineInfo } from '../../lib/deadline';
import { GrantKindBadge } from '../GrantKindBadge';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';

// Moved to lib/deadline (the action plan's head uses it too); re-exported for the existing imports.
export { heroDays };

interface GrantHeroProps {
  title: string;
  grantType?: string | null;
  provider?: string | null;
  deadline: DeadlineInfo;
  /** "Újra nyílik: 2027. 04. 02.": the call has a later submission window too. */
  reopens?: string | null;
  /** The exact amount ("5 000 000 Ft - 25 000 000 Ft"), or null when the listing does not say it clearly. */
  amount: string | null;
  score: number;
  /** A match the latest scan did not re-score: its old score is said in a sentence, not drawn as a bar. */
  stale: boolean;
  /** Round 12-10 (C3): surely excluded, or not scored yet after it was; no percentage then. */
  unscored?: boolean;
  /** The grant title's heading level: 2 under the screen's own heading. */
  titleLevel?: number;
}

/** The amount with its digit groups and "Ft" held together: at a large font it breaks only at the dash. */
export function unbreakableAmount(amount: string): string {
  return amount.replace(/(\d) (?=\d)/g, '$1\u00A0').replace(/ Ft/g, '\u00A0Ft');
}

const TITLE_SIZE = 24;
/** The block's own padding and the page's, on both sides. */
const TITLE_INSET = 2 * (16 + 18);

/**
 * How many letters of the title surely fit one line. A letter of the title's font is 0.52 of its size wide on average,
 * and 0.62 in the widest of the calls' long words ("dokumentumból", 474 measured, 12-10). The widest counts: a word
 * hyphenated early is better than one cut without a hyphen.
 */
export function lettersPerLine(width: number, fontScale: number): number {
  return Math.floor((width - TITLE_INSET) / (0.63 * TITLE_SIZE * fontScale));
}

/**
 * Does the title have a word too wide for its line ("versenyképességének" on a 320 px screen with large text)? Such a
 * word was cut anywhere; then, and only then, the title is hyphenated.
 */
export function needsHyphens(title: string, width: number, fontScale: number): boolean {
  const longest = Math.max(...title.split(/[\s-]+/).map((w) => w.length));
  return longest > lettersPerLine(width, fontScale);
}

/** The browser's own hyphenation, only for the words that may not fit ("kiírás" stays whole); not in RN's style types. */
const webHyphens = (letters: number) => ({ hyphens: 'auto', hyphenateLimitChars: `${letters + 1} 3 3` }) as unknown as TextStyle;

export const HERO_AMOUNT_MISSING = 'Az összeget a kiírás nem adja meg egyértelműen, nézd meg a hivatalos kiírásban.';

/**
 * "B) Idővonal" (Péter 20098, Marveen 10667, PR 3): the top of the detail view as one night-blue block. The kind and
 * the title, the provider, then the two things to decide on: the days to the deadline (big, as on the timeline card)
 * with the date and the exact amount beside it, and the match. The block's texts sit on `hero` (tokens test: onHero,
 * onHero2 and accent at least 4.5:1 on it). The row wraps, so a large font stacks it instead of pushing it off screen
 * (the old deadline label ran 12 px out at 360 px ×1.3).
 */
export function GrantHero({ title, grantType, provider, deadline, reopens = null, amount, score, stale, unscored = false, titleLevel = 2 }: GrantHeroProps) {
  const days = heroDays(deadline);
  const { width, fontScale } = useWindowDimensions();
  const hyphens = needsHyphens(title, width, fontScale);
  const expired = deadline.tone === 'expired';
  const staleLine = unscored ? 'Korábbi keresés találata' : `Korábbi keresés találata (egyezés akkor: ${score}%)`;
  return (
    <View style={styles.hero} testID="grant-hero">
      <GrantKindBadge grantType={grantType} variant="detail" style={styles.kind} />
      <Text
        role="heading"
        aria-level={titleLevel}
        style={[styles.title, hyphens && Platform.OS === 'web' && webHyphens(lettersPerLine(width, fontScale))]}
        android_hyphenationFrequency={hyphens ? 'full' : 'none'}
        testID="grant-hero-title"
      >
        {title}
      </Text>
      {provider ? (
        <Text variant="bodyMedium" style={styles.provider} testID="grant-hero-provider">
          {provider}
        </Text>
      ) : null}

      <View style={styles.factsRow} testID="grant-hero-facts">
        <View style={styles.days} testID="grant-hero-days">
          {days ? (
            <>
              <Text style={[expired || deadline.opens ? styles.bigWord : styles.bigNumber, expired && styles.bigExpired]} testID="grant-hero-days-big">
                {days.big}
              </Text>
              <Text variant="bodyMedium" style={styles.small}>
                {days.small}
              </Text>
            </>
          ) : (
            <Text variant="bodyMedium" style={styles.small}>
              {deadline.label}
            </Text>
          )}
        </View>
        <View style={styles.facts}>
          {deadline.date && !expired ? (
            <Text variant="bodyLarge" style={styles.fact} testID="grant-hero-date">
              {deadline.opens ? `Beadási határidő: ${deadline.date}` : deadline.date}
            </Text>
          ) : null}
          {reopens && !expired ? (
            <Text variant="bodyMedium" style={styles.missing} testID="grant-hero-reopens">
              {reopens}
            </Text>
          ) : null}
          <Text variant={amount ? 'bodyLarge' : 'bodyMedium'} style={amount ? styles.fact : styles.missing} testID="grant-hero-amount">
            {amount ? unbreakableAmount(amount) : HERO_AMOUNT_MISSING}
          </Text>
        </View>
      </View>

      {stale ? (
        <Text variant="bodyMedium" style={styles.small} testID="grant-hero-stale">
          {staleLine}
        </Text>
      ) : unscored ? null : (
        <View style={styles.scoreRow} testID="grant-hero-score">
          <Text variant="bodyLarge" style={styles.small}>
            Egyezés
          </Text>
          <Text variant="bodyLarge" style={styles.scoreValue}>
            {score}%
          </Text>
          {/* Decoration: the percentage beside it carries the number. */}
          <View style={styles.track} aria-hidden>
            <View style={[styles.fill, { width: `${Math.max(0, Math.min(100, score))}%` }]} />
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: tokens.hero,
    borderRadius: 20,
    padding: 18,
    gap: 6,
  },
  kind: {
    marginBottom: 4,
  },
  title: {
    fontFamily: FONT.title,
    fontWeight: 'normal',
    fontSize: TITLE_SIZE,
    lineHeight: 30,
    color: tokens.onHero,
  },
  provider: {
    color: tokens.onHero2,
  },
  // Wraps: at a large font the facts go under the days instead of off the screen.
  factsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    columnGap: 24,
    rowGap: 8,
    marginTop: 12,
  },
  days: {
    minWidth: 96,
  },
  bigNumber: {
    fontFamily: FONT.title,
    fontWeight: 'normal',
    fontSize: 48,
    lineHeight: 52,
    color: tokens.accent,
  },
  bigWord: {
    fontFamily: FONT.title,
    fontWeight: 'normal',
    fontSize: 32,
    lineHeight: 40,
    color: tokens.accent,
  },
  bigExpired: {
    color: tokens.onHero,
  },
  small: {
    color: tokens.onHero2,
  },
  facts: {
    flexShrink: 1,
    minWidth: 160,
    gap: 2,
  },
  fact: {
    color: tokens.onHero,
  },
  missing: {
    color: tokens.onHero2,
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 12,
  },
  scoreValue: {
    fontFamily: FONT.semibold,
    fontWeight: 'normal',
    color: tokens.onHero,
  },
  track: {
    flexGrow: 1,
    maxWidth: 200,
    minWidth: 80,
    height: 8,
    borderRadius: 4,
    backgroundColor: tokens.lineStrong,
    overflow: 'hidden',
  },
  fill: {
    height: 8,
    borderRadius: 4,
    backgroundColor: tokens.good,
  },
});
