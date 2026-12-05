import React, { useState, useSyncExternalStore } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button, IconButton, Text } from 'react-native-paper';
import { scoreBand, setMatchFeedback, type MatchFeedback as Value } from '../services/events';
import { logger } from '../utils/logger';
import { getMatchFeedback, setStoredMatchFeedback, subscribeMatchFeedback } from '../lib/matchFeedbackStore';
import { tokens } from '../config/tokens';

// Card [G2]: the "Hasznos / Nem releváns" answer on a match, for the relevance metric of the closed test (Irisz M3-M5).
// Pressing the chosen answer again clears it. The look is a first version; Lumen owns the final design.
interface Props {
  matchId: string;
  grantId: string;
  score: number;
  /** 1-based position in the home list. */
  rank: number;
  initial?: Value | null;
  /** Placement of the whole block (the card puts it in its actions row, the detail view under the reasoning). */
  style?: StyleProp<ViewStyle>;
  /**
   * On the list card ("B) Idővonal", Marveen 10667): two 44 px icon buttons. The card itself is the main action, so a
   * chosen answer is quiet too (a grey background and a filled icon), never filled with the main colour: Péter's phone
   * showed a chosen "Nem releváns" as the strongest thing on the card. The detail view keeps the outlined pair.
   */
  quiet?: boolean;
}

export function MatchFeedback({ matchId, grantId, score, rank, initial = null, style, quiet = false }: Props) {
  // The answer given in this session wins over the one loaded with the list, so the card and the detail view agree.
  const stored = useSyncExternalStore(subscribeMatchFeedback, () => getMatchFeedback(matchId));
  const value: Value | null = stored !== undefined ? stored : initial;
  const setValue = (v: Value | null) => setStoredMatchFeedback(matchId, v);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const choose = async (next: Value) => {
    if (saving) return;
    const target = value === next ? null : next;
    const before = value;
    setValue(target);
    setSaving(true);
    setFailed(false);
    try {
      await setMatchFeedback({ match_id: matchId, grant_id: grantId, rank, score_band: scoreBand(score) }, target);
    } catch (e) {
      logger.warn('match feedback not saved:', e);
      setValue(before);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const error = failed ? (
    <Text variant="bodySmall" style={styles.error} testID={`feedback-error-${matchId}`}>
      Nem sikerült menteni, próbáld újra.
    </Text>
  ) : null;

  if (quiet) {
    const icon = (v: Value) => {
      const on = value === v;
      const base = v === 'useful' ? 'thumb-up' : 'thumb-down';
      return (
        <IconButton
          key={v}
          icon={on ? base : `${base}-outline`}
          size={20}
          iconColor={on ? tokens.ink : tokens.ink2}
          containerColor={on ? QUIET_SELECTED_BG : undefined}
          style={styles.icon}
          onPress={() => choose(v)}
          accessibilityLabel={v === 'useful' ? 'Hasznos találat' : 'Nem releváns találat'}
          accessibilityState={{ selected: on, busy: saving }}
          // accessibilityState reaches Android/iOS only; React Native Web drops it, so the web gets the aria-* prop too
          // (measured 12-05: no aria-* in the DOM without it).
          aria-pressed={on}
          aria-busy={saving}
          testID={v === 'useful' ? `feedback-useful-${matchId}` : `feedback-not-relevant-${matchId}`}
        />
      );
    };
    return (
      <View style={[styles.wrap, style]}>
        <View style={styles.iconRow}>
          {icon('useful')}
          {icon('not_relevant')}
        </View>
        {error}
      </View>
    );
  }

  const idle = 'outlined';
  // UX round 2026-12-03 (Lumen #5): the detail view's outlined pair is a 44 px target too (it was Paper's 40).
  const contentStyle = styles.quietContent;
  return (
    <View style={[styles.wrap, style]}>
      <View style={styles.row}>
        <Button
          compact
          mode={value === 'useful' ? 'contained' : idle}
          contentStyle={contentStyle}
          // Chosen: our blue with white text (4.60:1); not chosen: Paper's outlined (primary text on white).
          buttonColor={value === 'useful' ? SELECTED_BG : undefined}
          textColor={value === 'useful' ? tokens.onFill : undefined}
          accessibilityLabel="Hasznos találat"
          icon="thumb-up-outline"
          onPress={() => choose('useful')}
          accessibilityState={{ selected: value === 'useful', busy: saving }}
          testID={`feedback-useful-${matchId}`}
          style={styles.button}
        >
          Hasznos
        </Button>
        <Button
          compact
          mode={value === 'not_relevant' ? 'contained' : idle}
          contentStyle={contentStyle}
          // Chosen: our blue with white text (4.60:1); not chosen: Paper's outlined (primary text on white).
          buttonColor={value === 'not_relevant' ? SELECTED_BG : undefined}
          textColor={value === 'not_relevant' ? tokens.onFill : undefined}
          accessibilityLabel="Nem releváns találat"
          icon="thumb-down-outline"
          onPress={() => choose('not_relevant')}
          accessibilityState={{ selected: value === 'not_relevant', busy: saving }}
          testID={`feedback-not-relevant-${matchId}`}
          style={styles.button}
        >
          Nem releváns
        </Button>
      </View>
      {error}
    </View>
  );
}

const SELECTED_BG = tokens.fill;
/** The quiet chosen answer's background: a grey step above both card surfaces (fresh: surface, older: surface2). */
export const QUIET_SELECTED_BG = tokens.lineStrong;

const styles = StyleSheet.create({
  wrap: { marginTop: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { borderRadius: 8 },
  quietContent: { minHeight: 44 },
  iconRow: { flexDirection: 'row', gap: 4 },
  // 44 x 44 px targets; the IconButton's own margin would push them off the card's edge.
  icon: { margin: 0, width: 44, height: 44, borderRadius: 12 },
  // #B3261E on white is 6.54:1 (Paper's error colour).
  error: { color: tokens.bad, marginTop: 4 },
});
