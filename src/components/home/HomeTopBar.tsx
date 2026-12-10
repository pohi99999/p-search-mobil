import React from 'react';
import { StyleSheet, View } from 'react-native';
import { IconButton, Text } from 'react-native-paper';
import { LogoMark } from '../brand/LogoMark';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';

interface Props {
  isPro: boolean;
  searching: boolean;
  /** Starts a new AI search; without it the bar shows no search button (a failed load: a search would not help). */
  onSearch?: () => void;
}

/** The name was cut to "P-Sear…" above this beside the Pro badge at 320 px; it is the logo's text, drawn large anyway. */
export const MAX_NAME_FONT_SCALE = 1.1;

/**
 * The home screen's top bar ("B) Idővonal", Péter 20098): the mark, the name, the Pro badge and the new AI search.
 * The search lives here now instead of the round floating button, which stood on the cards' buttons.
 */
export function HomeTopBar({ isPro, searching, onSearch }: Props) {
  return (
    <View style={styles.row} testID="home-top-bar">
      <LogoMark />
      <Text role="heading" aria-level={1} accessibilityRole="header" style={styles.name} numberOfLines={1} maxFontSizeMultiplier={MAX_NAME_FONT_SCALE}>
        P-Search
      </Text>
      {isPro ? (
        <View style={styles.pro} accessible accessibilityLabel="Pro előfizetés" testID="home-pro-badge">
          <Text style={styles.proText} maxFontSizeMultiplier={MAX_NAME_FONT_SCALE}>PRO</Text>
        </View>
      ) : null}
      {onSearch ? (
      <IconButton
        icon={searching ? 'progress-clock' : 'magnify'}
        mode="outlined"
        size={22}
        iconColor={tokens.ink}
        style={styles.search}
        onPress={() => { if (!searching) onSearch(); }}
        accessibilityLabel={searching ? 'Keresés folyamatban' : 'Új AI keresés indítása'}
        accessibilityState={{ busy: searching }}
        testID="home-search-button"
      />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56 },
  name: { flex: 1, fontFamily: FONT.title, fontWeight: 'normal', fontSize: 24, lineHeight: 30, color: tokens.heading },
  pro: { backgroundColor: tokens.accent, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  proText: { fontFamily: FONT.bold, fontWeight: 'normal', fontSize: 13, letterSpacing: 0.8, color: tokens.onAccent },
  // 48 px: the IconButton's 22 px icon + its own padding; the outline in lineStrong.
  search: { margin: 0, width: 48, height: 48, borderRadius: 14, borderColor: tokens.lineStrong },
});
