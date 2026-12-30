import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button, Text, TouchableRipple } from 'react-native-paper';
import type { MatchWithGrant } from '../../hooks/useHomeData';
import { useMatchFeedback } from '../../hooks/useMatchFeedback';
import { HIDE_HINT, hideHintMatch, subscribeHideHint } from '../../lib/hideHint';
import { tokens } from '../../config/tokens';

interface Props {
  item: MatchWithGrant;
  rank: number;
  /** Opens the details: an action plan on a hidden match is reached only from here. */
  onPress: () => void;
  /** 'inPlace': rejected just now, where its card stood. 'section': under "Elrejtettek". */
  where: 'inPlace' | 'section';
  style?: StyleProp<ViewStyle>;
}

/** A match marked "Nem releváns" (round 12-10): its title, and one button that takes the answer back. */
export function HiddenMatchRow({ item, rank, onPress, where, style }: Props) {
  const { saving, failed, answer } = useMatchFeedback({
    matchId: item.id,
    grantId: item.grant_id,
    score: item.match_score,
    rank,
    initial: item.feedback ?? null,
  });
  const title = item.grants?.title || 'Ismeretlen pályázat';
  const inPlace = where === 'inPlace';
  const undo = inPlace ? 'Visszavonás' : 'Visszahozom';
  // The first hide on this device (P8): what the press did, said once, where the card stood.
  const hinted = useSyncExternalStore(subscribeHideHint, hideHintMatch) === item.id && inPlace;

  // On the web the pressed button went away with its card, and the keyboard focus with it: the undo takes it.
  // (Paper's Button gives its ref to a wrapper that cannot be focused, so the button is looked up in the row.)
  const rowRef = useRef<View>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !inPlace || document.activeElement !== document.body) return;
    const row = rowRef.current as unknown as HTMLElement | null;
    row?.querySelector<HTMLElement>(`[data-testid="hidden-match-undo-${item.id}"]`)?.focus({ preventScroll: true });
  }, [inPlace, item.id]);

  return (
    <View ref={rowRef} style={[styles.box, style]} testID={`hidden-match-${item.id}`}>
      <View style={styles.row}>
        <TouchableRipple
          onPress={onPress}
          borderless
          style={styles.open}
          accessibilityRole="button"
          accessibilityLabel={`Elrejtve. ${title}`}
          accessibilityHint="Megnyitja a részleteket"
          testID={`hidden-match-open-${item.id}`}
        >
          <View>
            {inPlace ? (
              <Text variant="labelMedium" style={styles.state}>
                Elrejtve
              </Text>
            ) : null}
            <Text variant="bodyMedium" numberOfLines={2} style={styles.title}>
              {title}
            </Text>
          </View>
        </TouchableRipple>
        <Button
          mode="text"
          compact
          contentStyle={styles.target}
          textColor={tokens.accentInk}
          // Busy, not disabled: a disabled button cannot take the focus, and a press while saving is ignored anyway.
          accessibilityState={{ busy: saving }}
          onPress={() => void answer(null)}
          accessibilityLabel={`${undo}: ${title}`}
          testID={`hidden-match-undo-${item.id}`}
        >
          {undo}
        </Button>
      </View>
      {hinted ? (
        <Text variant="bodySmall" style={styles.hint} accessibilityLiveRegion="polite" testID={`hidden-match-hint-${item.id}`}>
          {HIDE_HINT}
        </Text>
      ) : null}
      {failed ? (
        <Text variant="bodySmall" style={styles.error} accessibilityLiveRegion="polite" testID={`hidden-match-error-${item.id}`}>
          Nem sikerült menteni, próbáld újra.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    marginHorizontal: 16,
    marginVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: tokens.line,
    backgroundColor: tokens.surface2,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 6 },
  open: { flex: 1, minWidth: 0, minHeight: 48, justifyContent: 'center', paddingVertical: 8, paddingLeft: 14, borderRadius: 14 },
  state: { color: tokens.ink2 },
  title: { color: tokens.ink },
  target: { minHeight: 44 },
  hint: { color: tokens.ink2, paddingHorizontal: 14, paddingBottom: 10 },
  error: { color: tokens.bad, paddingHorizontal: 14, paddingBottom: 8 },
});
