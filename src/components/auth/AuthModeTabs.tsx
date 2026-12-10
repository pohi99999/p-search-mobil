import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';

export type AuthMode = 'signup' | 'signin';

const TABS: { mode: AuthMode; label: string }[] = [
  { mode: 'signup', label: 'Regisztráció' },
  { mode: 'signin', label: 'Bejelentkezés' },
];

/** [text, background] of the two states; each at least 4.5:1 (AuthModeTabs test). */
export const AUTH_TAB_COLORS = {
  active: [tokens.ink, tokens.surface2],
  inactive: [tokens.ink2, tokens.surface],
} as const;

/** React Native Web presses a tab on Enter only; the space bar works on a tab in a browser as well (measured 12-10). */
const pressOnSpace = (press: () => void) =>
  Platform.OS === 'web'
    ? { onKeyDown: (e: { key: string; preventDefault: () => void }) => { if (e.key === ' ') { e.preventDefault(); press(); } } }
    : null;

/**
 * The two faces of the form side by side (round 12-10), instead of a text link under it: at 360x780 that link, the
 * way to a new account, stood under the first screen. Both tabs are 44 px tall; a long label wraps at a large font.
 */
export function AuthModeTabs({ mode, onChange }: { mode: AuthMode; onChange: (mode: AuthMode) => void }) {
  return (
    <View style={styles.row} role="tablist" testID="auth-mode-tabs">
      {TABS.map((t) => {
        const active = t.mode === mode;
        const press = () => { if (!active) onChange(t.mode); };
        return (
          <Pressable
            key={t.mode}
            onPress={press}
            {...pressOnSpace(press)}
            role="tab"
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            // React Native Web drops accessibilityState, so the browser gets the aria-* prop too (as in AppTabBar).
            aria-selected={active}
            testID={`auth-tab-${t.mode}`}
            style={({ pressed }) => [styles.tab, active && styles.tabActive, pressed && styles.pressed]}
          >
            <Text style={[styles.label, active && styles.labelActive]}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: tokens.line,
    backgroundColor: AUTH_TAB_COLORS.inactive[1],
  },
  tab: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 4,
    paddingVertical: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: { backgroundColor: AUTH_TAB_COLORS.active[1] },
  pressed: { opacity: 0.6 },
  label: { fontFamily: FONT.medium, fontWeight: 'normal', fontSize: 15, lineHeight: 20, textAlign: 'center', color: AUTH_TAB_COLORS.inactive[0] },
  labelActive: { fontFamily: FONT.semibold, color: AUTH_TAB_COLORS.active[0] },
});
