import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { TIMELINE_LABELS, type TimelineGroup } from '../../lib/timeline';
import { tokens } from '../../config/tokens';

/** The dot's colour by group: urgent warm, 1-3 months saffron, the rest quiet. */
export const GROUP_DOT: Record<TimelineGroup, string> = {
  urgent: tokens.warn,
  months: tokens.accent,
  later: tokens.ink3,
  none: tokens.ink3,
  expired: tokens.bad,
  excluded: tokens.ink3,
};

/** "B) Idővonal": a group's title on the timeline ("SÜRGŐS · 30 NAPON BELÜL"); a heading, so a screen reader can jump. */
/** `first`: right under the list's controls, it needs no gap to a group before it. */
export function TimelineGroupHeader({ group, first = false }: { group: TimelineGroup; first?: boolean }) {
  return (
    <View style={[styles.row, first && styles.firstRow]} testID={`timeline-group-${group}`}>
      <View style={[styles.dot, { backgroundColor: GROUP_DOT[group] }]} />
      <Text role="heading" aria-level={2} accessibilityRole="header" variant="labelLarge" style={styles.label}>
        {TIMELINE_LABELS[group].toUpperCase()}
      </Text>
    </View>
  );
}

/** The timeline's line runs at this x; the cards start right of it (see TIMELINE_CARD). */
export const TIMELINE_LINE_X = 25;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: TIMELINE_LINE_X - 5, paddingRight: 16, marginTop: 18, marginBottom: 6, minHeight: 28 },
  firstRow: { marginTop: 4 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  label: { flex: 1, color: tokens.ink2, letterSpacing: 1 },
});
