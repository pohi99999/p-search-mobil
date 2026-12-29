import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { LogoMark } from '../brand/LogoMark';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';

interface Props {
  isPro: boolean;
  searching: boolean;
  /** Starts a new AI search; without it the bar shows no search button (a failed load: a search would not help). */
  onSearch?: () => void;
}

/** The same words here and in the side menu of a wide window. */
export const SEARCH_LABEL = 'Új AI-keresés';
export const SEARCH_NAME = 'Új AI-keresés indítása';
export const SEARCHING_NAME = 'Keresés folyamatban';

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
      <Pressable
        style={({ pressed }) => [styles.search, pressed && styles.pressed]}
        onPress={() => { if (!searching) onSearch(); }}
        accessibilityRole="button"
        accessibilityLabel={searching ? SEARCHING_NAME : SEARCH_NAME}
        accessibilityState={{ busy: searching }}
        aria-busy={searching}
        testID="home-search-button"
      >
        <Icon source={searching ? 'progress-clock' : 'magnify'} size={20} color={tokens.ink} />
        <Text style={styles.searchLabel} maxFontSizeMultiplier={MAX_NAME_FONT_SCALE}>{searching ? 'Keresés…' : SEARCH_LABEL}</Text>
      </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56 },
  // Keeps its width: on the narrowest phone the button's label breaks into two lines instead.
  name: { flexGrow: 1, flexShrink: 0, fontFamily: FONT.title, fontWeight: 'normal', fontSize: 24, lineHeight: 30, color: tokens.heading },
  pro: { backgroundColor: tokens.accent, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  proText: { fontFamily: FONT.bold, fontWeight: 'normal', fontSize: 13, letterSpacing: 0.8, color: tokens.onAccent },
  search: { flexShrink: 1, minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 14, borderWidth: 1, borderColor: tokens.lineStrong },
  pressed: { backgroundColor: tokens.surface2 },
  searchLabel: { fontFamily: FONT.medium, fontWeight: 'normal', fontSize: 12, lineHeight: 16, letterSpacing: 0, textAlign: 'center', color: tokens.ink },
});
