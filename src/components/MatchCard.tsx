import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, Text, TouchableRipple } from 'react-native-paper';
import type { MatchWithGrant } from '../hooks/useHomeData';
import { grantKindLabel } from '../lib/grantKind';
import { AWAITS_SCORE, storedAsExcluded } from '../lib/awaitingScore';
import { isListedOnly } from '../lib/listedGrant';
import { STALE_MATCH_STATUS } from '../lib/matchStatus';
import type { DeadlineInfo } from '../lib/deadline';
import { grantDeadline } from '../lib/grantSchedule';
import { shortAmount } from '../lib/timeline';
import { unbreakableAmount } from './detail/GrantHero';
import { GrantKindBadge } from './GrantKindBadge';
import { scorePillColors } from './MatchPills';
import { MatchFeedback } from './MatchFeedback';
import { FONT } from '../config/fonts';
import { tokens } from '../config/tokens';

/** Round 11-21 (#2): the "Új" label's background; onFill text on it. */
export const NEW_BADGE_BG = tokens.fill;

/**
 * The stale card's own background (round 6 follow-up, Ellenőr 9293): no opacity (it faded every text under AA), a
 * cooler surface and a thin outline mark the older result, and the text says so.
 */
export const STALE_CARD_BG = tokens.surface2;

/** Round 12-10 (Marveen 11533): we have not read this call. Quiet: it is not a fault of the grant. */
export const CONDITIONS_UNREAD = 'Feltételek: még nem ellenőriztük';

/** Round 12-24 (D2): in the percentage's place, where the AI gave none. */
export const NO_SCORE = 'Nincs AI-pontszám';

interface MatchCardProps {
  item: MatchWithGrant;
  onPress: () => void;
  /** [G2]: 1-based position in the list; with it the card shows the feedback buttons. */
  rank?: number;
  /** Round 11-21 (#2): the match came in after the user's previous visit; the card says "Új". */
  isNew?: boolean;
  /** Feature 6 (12-05): on a wide screen the card whose details show on the right is marked. */
  selected?: boolean;
  /** The timeline sets the card's left margin (it sits right of the timeline's line). */
  style?: StyleProp<ViewStyle>;
}

/** The day box's look by how close the deadline is: under 14 days warm red, within 30 saffron, else quiet. */
export function dayBoxColors(info: DeadlineInfo, stale = false): { bg: string; fg: string } {
  if (info.tone === 'expired') return { bg: tokens.badSoft, fg: tokens.bad };
  // Not open yet: there is nothing to hurry for, whatever its closing day is.
  if (info.opens) return { bg: stale ? tokens.surface : tokens.surface2, fg: tokens.ink };
  if (info.tone === 'soon') return { bg: tokens.warnSoft, fg: tokens.warn };
  if (info.daysLeft !== undefined && info.daysLeft <= 30) return { bg: tokens.accentSoft, fg: tokens.accent };
  return { bg: stale ? tokens.surface : tokens.surface2, fg: tokens.ink };
}

/** What the day box says, big and small, and how it is read out. */
export function dayBoxText(info: DeadlineInfo): { big: string; small: string; spoken: string } {
  if (info.tone === 'expired') return { big: 'Lejárt', small: info.date ?? '', spoken: info.label };
  if (info.opens) return { big: info.opens.short, small: 'nyílik', spoken: `Nyílik: ${info.opens.date}, beadási határidő: ${info.date ?? 'nincs megadva'}` };
  if (info.daysLeft === undefined) return { big: 'nincs', small: 'határidő', spoken: 'Nincs megadott határidő' };
  if (info.daysLeft === 0) return { big: 'ma', small: 'jár le', spoken: `Ma jár le, ${info.date}` };
  return { big: String(info.daysLeft), small: 'nap', spoken: `Még ${info.daysLeft} nap a beadásig, ${info.date}` };
}

/**
 * "B) Idővonal" (Péter 20098, 12-05): one match on the home timeline. The days to the deadline lead (quick fix 5: the
 * date goes to the details), then the title, the kind, the match as a bar and the short amount. The whole card opens
 * the details: it is the screen's one main action. The two quiet feedback icons stay on every card (Marveen 10667:
 * Irisz's relevance measure must not lose answers), outside the open area, so no button sits inside another one.
 */
export function MatchCard({ item, onPress, rank, isNew = false, selected = false, style }: MatchCardProps) {
  const title = item.grants?.title || 'Ismeretlen pályázat';
  // Card 2428c38f: a match the latest scan did not re-score says so; its old score is not drawn as a bar.
  const stale = item.status === STALE_MATCH_STATUS;
  const deadline = grantDeadline(item.grants);
  const day = dayBoxText(deadline);
  const dayColors = dayBoxColors(deadline, stale);
  const amount = shortAmount(item.grants?.amount_min, item.grants?.amount_max);
  const kind = grantKindLabel(item.grants?.grant_type);
  const score = scorePillColors(item.match_score);
  // Round 12-10 (C3): a surely excluded grant says why instead of a percentage: the two together would contradict.
  const excluded = item.exclusion_reason ?? null;
  const waits = !excluded && item.awaits_score === true;
  // Round 12-24 (D2): a call of the full list the AI gave no points to; a stored exclusion's 0 is not the AI's either.
  const noScore = !excluded && !waits && (isListedOnly(item) || storedAsExcluded(item));
  const unscored = !!excluded || waits || noScore;
  // Not on a closed grant, nor where the last search did check it and stored the reason.
  const unread = item.conditions_unread === true && deadline.tone !== 'expired' && !storedAsExcluded(item);
  const staleLine = unscored ? 'Korábbi keresés találata' : `Korábbi keresés találata (egyezés akkor: ${item.match_score}%)`;
  // One name for the whole open area: what it shows, in reading order.
  const spoken = [
    isNew ? 'Új' : null,
    title,
    day.spoken,
    kind?.label,
    excluded,
    stale ? staleLine : unscored ? null : `Egyezés ${item.match_score}%`,
    waits ? AWAITS_SCORE : noScore ? NO_SCORE : null,
    amount ? `Összeg: ${amount.spoken}` : null,
    unread ? CONDITIONS_UNREAD : null,
  ]
    .filter(Boolean)
    .join('. ');
  return (
    <View
      style={[styles.card, stale && styles.staleCard, selected && styles.selectedCard, style]}
      testID={selected ? 'match-card-selected' : 'match-card'}
    >
      <TouchableRipple
        onPress={onPress}
        borderless
        style={styles.openArea}
        accessibilityRole="button"
        accessibilityLabel={spoken}
        accessibilityHint="Megnyitja a részleteket"
        accessibilityState={{ selected }}
        // accessibilityState reaches Android/iOS only; React Native Web drops it, so the web gets the aria-* prop too
        // (measured 12-05: no aria-* in the DOM without it).
        aria-current={selected ? 'true' : undefined}
        testID="match-card-open"
      >
        <View style={styles.row}>
          <View style={[styles.dayBox, { backgroundColor: dayColors.bg }]} testID="match-day-box">
            <Text style={[day.big.length > 3 ? styles.dayWord : styles.dayNumber, { color: dayColors.fg }]} testID="match-day-big">
              {day.big}
            </Text>
            {day.small ? (
              <Text variant="labelMedium" style={styles.daySmall}>
                {day.small}
              </Text>
            ) : null}
          </View>
          <View style={styles.body}>
            {isNew ? (
              <View style={styles.newBadge} testID="match-new-badge">
                <Text variant="labelMedium" style={styles.newBadgeText}>
                  Új
                </Text>
              </View>
            ) : null}
            <Text variant="titleMedium" numberOfLines={3} style={styles.title} testID="match-title">
              {title}
            </Text>
            <View style={styles.meta}>
              <GrantKindBadge grantType={item.grants?.grant_type} />
              {stale || unscored ? null : (
                <View style={styles.score} testID="match-score">
                  <Text variant="labelLarge" style={[styles.scoreText, { color: score.fg }]}>
                    {item.match_score}%
                  </Text>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${Math.max(0, Math.min(100, item.match_score))}%`, backgroundColor: score.fg }]} />
                  </View>
                </View>
              )}
              {amount ? (
                <Text variant="bodyMedium" style={styles.amount} testID="match-amount">
                  {amount.text}
                </Text>
              ) : null}
            </View>
            {excluded ? (
              <View style={styles.excluded} testID="match-excluded">
                <Icon source="alert-circle-outline" size={18} color={tokens.warn} />
                <Text variant="bodyMedium" style={styles.excludedText}>
                  {unbreakableAmount(excluded)}
                </Text>
              </View>
            ) : null}
            {waits ? (
              <Text variant="bodyMedium" style={styles.staleLine} testID="match-awaits-score">
                {AWAITS_SCORE}
              </Text>
            ) : null}
            {noScore ? (
              <Text variant="bodyMedium" style={styles.staleLine} testID="match-no-score">
                {NO_SCORE}
              </Text>
            ) : null}
            {stale ? (
              <Text variant="bodySmall" style={styles.staleLine} testID="match-stale-line">
                {staleLine}
              </Text>
            ) : null}
          </View>
        </View>
      </TouchableRipple>
      <View style={styles.foot}>
        {/* Beside the two icons, so the card does not grow. Read out with the open area's name, not again here. */}
        {unread ? (
          <Text
            variant="bodySmall"
            style={styles.unread}
            aria-hidden
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            testID="match-conditions-unread"
          >
            {CONDITIONS_UNREAD}
          </Text>
        ) : null}
        {rank !== undefined && (
          <MatchFeedback
            matchId={item.id}
            grantId={item.grant_id}
            score={item.match_score}
            rank={rank}
            initial={item.feedback ?? null}
            style={styles.feedback}
            quiet
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginVertical: 6,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: tokens.line,
    backgroundColor: tokens.surface,
    overflow: 'hidden',
  },
  // No opacity (it faded the text under AA); a cooler surface marks the older result, the text names it.
  staleCard: {
    backgroundColor: STALE_CARD_BG,
  },
  // Feature 6: the card whose details show on the right; 2 px, at least 3:1 on the page (WCAG 1.4.11).
  selectedCard: {
    borderWidth: 2,
    borderColor: tokens.accentInk,
  },
  openArea: {
    borderRadius: 18,
  },
  row: {
    flexDirection: 'row',
    gap: 14,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
  },
  // Spacing in dp, the text in sp: at a large font the box grows with its number (minWidth, not width).
  dayBox: {
    minWidth: 64,
    minHeight: 64,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  dayNumber: {
    fontFamily: FONT.title,
    fontWeight: 'normal',
    fontSize: 28,
    lineHeight: 32,
  },
  dayWord: {
    fontFamily: FONT.title,
    fontWeight: 'normal',
    fontSize: 17,
    lineHeight: 22,
  },
  daySmall: {
    color: tokens.ink2,
  },
  body: {
    flex: 1,
    gap: 8,
  },
  newBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: NEW_BADGE_BG,
  },
  newBadgeText: {
    color: tokens.onFill,
  },
  title: {
    color: tokens.ink,
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 6,
  },
  score: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scoreText: {
    fontFamily: FONT.semibold,
    fontWeight: 'normal',
  },
  // The bar is decoration; the percentage next to it carries the number.
  track: {
    width: 64,
    height: 6,
    borderRadius: 3,
    backgroundColor: tokens.lineStrong,
    overflow: 'hidden',
  },
  fill: {
    height: 6,
    borderRadius: 3,
  },
  amount: {
    color: tokens.ink2,
  },
  staleLine: {
    color: tokens.ink2,
  },
  excluded: {
    flexDirection: 'row',
    gap: 6,
  },
  excludedText: {
    flex: 1,
    color: tokens.ink,
  },
  // It wraps only when an answer could not be saved: that message takes the line under the text.
  foot: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  unread: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 120,
    color: tokens.ink2,
    paddingLeft: 14,
    paddingBottom: 6,
  },
  // The two 44 px icons at the card's bottom right, under the open area.
  feedback: {
    marginTop: 0,
    flexShrink: 1,
    paddingRight: 8,
    paddingBottom: 6,
  },
});

// Moved to MatchPills (feature 4, 12-05); re-exported for the existing imports and tests.
export { scorePillColors, DEADLINE_PILL_BG } from './MatchPills';
