import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, Text, Button, TouchableRipple } from 'react-native-paper';
import type { MatchWithGrant } from '../hooks/useHomeData';
import { formatGrantAmount } from '../lib/grantAmount';
import { grantKindLabel } from '../lib/grantKind';
import { STALE_MATCH_STATUS } from '../lib/matchStatus';
import { formatDeadline } from '../lib/deadline';
import { GrantKindBadge } from './GrantKindBadge';
import { MatchPills } from './MatchPills';
import { MatchFeedback } from './MatchFeedback';
import { tokens } from '../config/tokens';

// The round search button floats over the list's right edge: 56 px wide with a 16 px margin, and the card itself has
// a 16 px margin. The actions keep out of that column at any scroll position, on any screen width (P2-3).
const SEARCH_BUTTON_GUTTER = 64;

/** Round 11-21 (#2): the "Új" label's background; white text on it. */
export const NEW_BADGE_BG = tokens.fill;

interface MatchCardProps {
  item: MatchWithGrant;
  onPress: () => void;
  /** [G2]: 1-based position in the list; with it the card shows the feedback buttons. */
  rank?: number;
  /** Round 11-21 (#2): the match came in after the user's previous visit; the card says "Új". */
  isNew?: boolean;
  /** Feature 6 (12-05): on a wide screen the card whose details show on the right is marked. */
  selected?: boolean;
}

/**
 * The stale card's own background (round 6 follow-up, Ellenőr 9293). The card used to fade with opacity 0.75, and every
 * text on it faded too: four of its eight text colours fell under AA (the "soon" deadline 3.28:1, the amount and the
 * buttons' blue 3.56:1). Now the card keeps full colours on this cool grey, and every text colour on it is at least
 * 4.79:1 (MatchCard test). The text says it is an older result ("Korábbi keresés találata"), the outline marks the card.
 */
export const STALE_CARD_BG = tokens.surface2;

export function MatchCard({ item, onPress, rank, isNew = false, selected = false }: MatchCardProps) {
  // Card 378073ce: no invented ranges (placeholder 1 Ft minimum, programme budget as maximum).
  const amountLine = formatGrantAmount(item.grants?.amount_min, item.grants?.amount_max);
  // Card 2428c38f: a match the latest scan did not re-score says so, instead of showing an old
  // reasoning (written for an older profile) next to the fresh ones.
  const stale = item.status === STALE_MATCH_STATUS;
  // Card [A]: the deadline is the first thing to decide on; expired in red, under 14 days highlighted.
  const deadline = formatDeadline(item.grants?.deadline);
  const hasKind = grantKindLabel(item.grants?.grant_type) !== null;
  return (
    <Card style={[styles.card, stale && styles.staleCard, selected && styles.selectedCard]} mode="elevated" testID={selected ? 'match-card-selected' : undefined}>
      {/* Péter's test 2026-11-07 (P2-2): only "Részletek" opened the view, a tap on the title did nothing. The buttons
          stay outside this area, so no button sits inside another one. */}
      <TouchableRipple
        onPress={onPress}
        borderless
        style={styles.openArea}
        accessibilityRole="button"
        accessibilityHint="Megnyitja a részleteket"
        accessibilityState={{ selected }}
        testID="match-card-open"
      >
        <View>
          {hasKind || isNew ? (
            <View style={styles.badges}>
              {isNew && (
                <View
                  style={styles.newBadge}
                  testID="match-new-badge"
                  accessible
                  accessibilityLabel="Új találat a legutóbbi látogatásod óta"
                >
                  <Text variant="labelMedium" style={styles.newBadgeText}>
                    Új
                  </Text>
                </View>
              )}
              <GrantKindBadge grantType={item.grants?.grant_type} />
            </View>
          ) : null}
          <Card.Title
            title={item.grants?.title || 'Ismeretlen pályázat'}
            titleNumberOfLines={2}
            style={hasKind || isNew ? styles.titleAfterKind : styles.title}
            // UX round 2026-12-03: a fresh card shows the score as a label next to the deadline (below); the stale card keeps
            // its sentence here, it says the score is an old one.
            subtitle={stale ? `Korábbi keresés találata (egyezés akkor: ${item.match_score}%)` : undefined}
            // Péter's test 2026-11-07: the stale line was cut at "egyezés akk...", before the number it is there for.
            subtitleNumberOfLines={3}
            subtitleStyle={stale ? styles.staleSubtitle : undefined}
          />
          <Card.Content style={styles.content}>
            {/* UX round 2026-12-03 (Lumen #2): the two things to decide on first, as labels in one row (it wraps on a
                narrow screen). The deadline keeps its tone colours ([A]); the label gives them a background. */}
            <MatchPills score={item.match_score} stale={stale} deadline={deadline} style={styles.pills} />
            <Text variant="bodyMedium" style={{ marginBottom: 6, color: tokens.ink2 }}>
              {item.grants?.provider}
            </Text>
            {/* UX round 2026-12-03 (Lumen #2): 14 px instead of 12, at most four lines on the list (the detail view has all). */}
            <Text variant="bodyMedium" numberOfLines={4} style={styles.reason}>
              {item.match_reasoning || item.grants?.description}
            </Text>
            {amountLine && (
              // Not in the link blue: the amount is information, not a link (UX round 2026-12-03, Lumen #2).
              <Text variant="labelLarge" style={styles.amount}>
                Összeg: {amountLine}
              </Text>
            )}
          </Card.Content>
        </View>
      </TouchableRipple>
      {/* [G2]: the feedback answer sits in the actions row, before "Részletek"; on a narrow screen the row wraps and
          "Részletek" stays at the right. Card.Actions would make its 2nd child a contained button, hence the explicit mode. */}
      <Card.Actions style={styles.actions}>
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
        {/* Card [J]: every card's button read "Részletek"; the label names the grant. Round 2 (Lumen P2-6): the
            visible word comes first, so voice control finds the button by what it shows. */}
        {/* Round 6 (Lumen P2-1): the main action of a fresh card is filled; a stale card (an older search) keeps the
            outline, so the fresh results lead. */}
        <Button
          mode={stale ? 'outlined' : 'contained'}
          onPress={onPress}
          accessibilityLabel={`Részletek: ${item.grants?.title || 'Ismeretlen pályázat'}`}
          style={styles.details}
          contentStyle={styles.detailsContent}
          testID="match-card-details"
        >
          Részletek
        </Button>
      </Card.Actions>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginVertical: 8,
    backgroundColor: tokens.surface,
  },
  // Card.Title centres its content in a fixed 72 px row; a 2-line title touched the card's top edge.
  title: {
    paddingTop: 12,
    paddingBottom: 4,
  },
  titleAfterKind: {
    paddingTop: 4,
    paddingBottom: 4,
  },
  // The kind label and the "Új" label in one row; the same place the kind label had alone.
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 12,
    marginLeft: 16,
  },
  // White on NEW_BADGE_BG: at least 4.5:1 (MatchCard test). The stale card no longer fades, so no opacity to count in.
  newBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    backgroundColor: NEW_BADGE_BG,
  },
  newBadgeText: {
    color: tokens.onFill,
    fontWeight: 'bold',
  },
  // The ripple follows the card's rounded top corners.
  openArea: {
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
  },
  // Card.Content takes this padding from its siblings in the card, and inside the open area it has none.
  content: {
    paddingBottom: 8,
  },
  // Feature 6: the selected card (details on the right) has a night blue outline; the text says nothing new, the
  // outline only connects the two panes. 2 px, at least 3:1 on the page (WCAG 1.4.11).
  selectedCard: {
    borderWidth: 2,
    borderColor: tokens.accentInk,
  },
  // No opacity (it faded the text under AA); a cool grey and a thin outline mark the older result.
  staleCard: {
    backgroundColor: STALE_CARD_BG,
    borderWidth: 1,
    borderColor: tokens.line,
  },
  // Round 2 (Lumen P2-7): #9E9E9E was 2.67:1. #424242 on STALE_CARD_BG is 9.28:1.
  staleSubtitle: {
    color: tokens.ink2,
  },
  pills: {
    marginBottom: 8,
  },
  // #263238 on white: 15.4:1.
  reason: {
    color: tokens.ink,
  },
  // #1F2937 on white 14.7:1, on STALE_CARD_BG 13.6:1.
  amount: {
    marginTop: 8,
    color: tokens.ink,
    fontWeight: 'bold',
  },
  actions: {
    flexWrap: 'wrap',
    rowGap: 8,
    paddingRight: SEARCH_BUTTON_GUTTER,
  },
  // Card.Actions pads 8 px, Card.Content 16 px: the extra 8 px lines the buttons up with the card text.
  feedback: {
    marginTop: 0,
    marginLeft: 8,
    marginRight: 'auto',
    // On a narrow screen the two buttons wrap under each other, instead of running out at the card's left edge.
    flexShrink: 1,
  },
  details: {
    marginLeft: 'auto',
  },
  // 44 px tall target (round 6, P2-1).
  detailsContent: {
    minHeight: 44,
  },
});

// Moved to MatchPills (feature 4, 12-05); re-exported for the existing imports and tests.
export { scorePillColors, DEADLINE_PILL_BG } from './MatchPills';
