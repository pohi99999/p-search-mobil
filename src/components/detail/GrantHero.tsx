import React from 'react';
import { Platform, StyleSheet, useWindowDimensions, View, type TextStyle } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { heroDays, type DeadlineInfo } from '../../lib/deadline';
import { GrantKindBadge } from '../GrantKindBadge';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';
import { providerLabel } from '../../lib/glossary';
import { grantKindLabel, LOAN_NOTE } from '../../lib/grantKind';

// Moved to lib/deadline (the action plan's head uses it too) and to lib/grantKind (the shared text says it too);
// re-exported for the existing imports.
export { heroDays, LOAN_NOTE };

interface GrantHeroProps {
  title: string;
  grantType?: string | null;
  provider?: string | null;
  deadline: DeadlineInfo;
  /** "Újra nyílik: 2027. 04. 02.": the call has a later submission window too. */
  reopens?: string | null;
  /** The exact amount ("5 000 000 Ft - 25 000 000 Ft"), or null when the listing does not say it clearly. */
  amount: string | null;
  /** The amount names the programme's whole budget, so it is not what one company can apply for. */
  amountIsBudget?: boolean;
  score: number;
  /** A match the latest scan did not re-score: its old score is said in a sentence, not drawn as a bar. */
  stale: boolean;
  /** Round 12-10 (C3): surely excluded, or not scored yet after it was; no percentage then. */
  unscored?: boolean;
  /** "Kizáró ok: éves árbevétel": what rules the company out, right under the title; the numbers stand in the check. */
  excludedBy?: string | null;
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
 * How wide a letter of the title's font is in the widest of the calls' long words, as a share of its size: 0.62 in
 * "dokumentumból" (474 words measured, 12-10), 0.77 in "DOKUMENTUMBÓL" and 0.80 in "MAMMUTPROGRAM" (12-11). The widest
 * counts: a word hyphenated early is better than one cut without a hyphen.
 */
const SMALL_LETTER = 0.63;
const CAPITAL = 0.8;

/**
 * Does the title have a word too wide for its line ("versenyképességének" on a 320 px screen with large text)? Such a
 * word was cut anywhere; then, and only then, the title is hyphenated. The answer is the fewest letters that may not fit
 * one line, or null when every word fits. It is not the length of the word itself: the browser holds the rest of an
 * already hyphenated word to the same limit, and cut "VERSENYK-ÉPESSÉGÉNE|K" when only the whole word was long enough.
 */
export function hyphenateFrom(title: string, width: number, fontScale: number): number | null {
  const line = (width - TITLE_INSET) / (TITLE_SIZE * fontScale);
  const tooWide = title
    .split(/[\s-]+/)
    .filter((word) => [...word].reduce((sum, c) => sum + (c === c.toLowerCase() ? SMALL_LETTER : CAPITAL), 0) > line);
  if (tooWide.length === 0) return null;
  const inCapitals = tooWide.some((word) => word.slice(1) !== word.slice(1).toLowerCase());
  return Math.floor(line / (inCapitals ? CAPITAL : SMALL_LETTER)) + 1;
}

/** The browser's own hyphenation, only for the words that may not fit ("kiírás" stays whole); not in RN's style types. */
const webHyphens = (letters: number) => ({ hyphens: 'auto', hyphenateLimitChars: `${letters} 3 3` }) as unknown as TextStyle;

export const HERO_AMOUNT_LABEL = 'Igényelhető összeg';
export const HERO_AMOUNT_MISSING = 'Az összeget a kiírás nem adja meg egyértelműen, nézd meg a hivatalos kiírásban.';
/** P4: the owner's sentence (Péter, 12-29, word for word): the score is a fit to the company data, not a chance of winning. */
export const SCORE_MEANING = 'Azt mutatja, mennyire illik a kiírás a megadott cégadataidhoz. Nem a nyerés esélye.';

/**
 * "B) Idővonal" (Péter 20098, Marveen 10667, PR 3): the top of the detail view as one night-blue block. The kind and
 * the title, the provider, then the two things to decide on: the days to the deadline (big, as on the timeline card)
 * with the date and the exact amount beside it, and the match. The block's texts sit on `hero` (tokens test: onHero,
 * onHero2 and accent at least 4.5:1 on it). The row wraps, so a large font stacks it instead of pushing it off screen
 * (the old deadline label ran 12 px out at 360 px ×1.3).
 */
export function GrantHero({ title, grantType, provider, deadline, reopens = null, amount, amountIsBudget = false, score, stale, unscored = false, excludedBy = null, titleLevel = 2 }: GrantHeroProps) {
  const days = heroDays(deadline);
  const { width, fontScale } = useWindowDimensions();
  const hyphensFrom = hyphenateFrom(title, width, fontScale);
  const expired = deadline.tone === 'expired';
  const staleLine = unscored ? 'Korábbi keresés találata' : `Korábbi keresés találata (egyezés akkor: ${score}%)`;
  return (
    <View style={styles.hero} testID="grant-hero">
      <GrantKindBadge grantType={grantType} variant="detail" style={styles.kind} />
      <Text
        role="heading"
        aria-level={titleLevel}
        style={[styles.title, hyphensFrom !== null && Platform.OS === 'web' && webHyphens(hyphensFrom)]}
        android_hyphenationFrequency={hyphensFrom !== null ? 'full' : 'none'}
        testID="grant-hero-title"
      >
        {title}
      </Text>
      {excludedBy ? (
        <View style={styles.excluded} testID="grant-hero-excluded">
          <Icon source="alert-circle-outline" size={20} color={tokens.accent} />
          <Text variant="bodyLarge" style={styles.excludedText}>{excludedBy}</Text>
        </View>
      ) : null}
      {providerLabel(provider) ? (
        <Text variant="bodyMedium" style={styles.provider} testID="grant-hero-provider">
          {providerLabel(provider)}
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
          {amount && !amountIsBudget ? (
            <Text variant="bodyMedium" style={styles.amountLabel} testID="grant-hero-amount-label">
              {HERO_AMOUNT_LABEL}
            </Text>
          ) : null}
          <Text variant={amount ? 'bodyLarge' : 'bodyMedium'} style={amount ? styles.fact : styles.missing} testID="grant-hero-amount">
            {amount ? unbreakableAmount(amount) : HERO_AMOUNT_MISSING}
          </Text>
          {grantKindLabel(grantType)?.kind === 'loan' ? (
            <Text variant="bodyMedium" style={styles.fact} testID="grant-hero-loan">
              {LOAN_NOTE}
            </Text>
          ) : null}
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
          {/* P4 (Péter, 12-29): what the number is, and what it is not. The whole width, under the bar. */}
          <Text variant="bodyMedium" style={[styles.small, styles.scoreNote]} testID="grant-hero-score-note">
            {SCORE_MEANING}
          </Text>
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
  excluded: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  excludedText: {
    flex: 1,
    color: tokens.onHero,
  },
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
  // Belongs to the number under it, not to the date above.
  amountLabel: {
    color: tokens.onHero2,
    marginTop: 6,
    marginBottom: -2,
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 12,
  },
  scoreNote: {
    // a full row of the wrapping score line; the row's gap is taken back so it sits close under the bar
    flexBasis: '100%',
    marginTop: -4,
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
