import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FONT } from '../config/fonts';
import { tokens } from '../config/tokens';

// The way from the home screen to the full list of open calls (round 12-24, D2). The label and the count are of the calls for
// companies, which come first there (card b560b412). The count is left out while unread.
export function AllGrantsLink({ count, onPress }: { count: number | null; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" testID="home-all-grants" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Text style={styles.label}>{count === null ? 'Nyitott kiírások cégeknek' : `Nyitott kiírások cégeknek (${count})`}</Text>
      <MaterialCommunityIcons name="chevron-right" size={22} color={tokens.accentInk} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 44, marginHorizontal: 8, paddingHorizontal: 8, borderRadius: 12 },
  pressed: { backgroundColor: tokens.surface2 },
  label: { flexShrink: 1, fontFamily: FONT.semibold, fontWeight: 'normal', fontSize: 15, lineHeight: 20, color: tokens.accentInk },
});
