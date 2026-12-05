import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootStackNavigationProp, RootStackParamList } from '../types/navigation';
import { tokens } from '../config/tokens';

/**
 * Feature 5 (Péter 20014, 12-05; the Iránytű prototype's phone view): the four main screens at the bottom, instead of
 * the home header's icon row, which took the top of the phone from the matches. Shown in the compact layout only
 * (useLayoutMode); a laptop keeps the header row.
 *
 * Each tab resets the stack to Home (+ the tab's screen), so the system back from a tab goes to the matches, and
 * switching tabs does not pile screens up.
 */
export type TabRoute = 'Home' | 'FollowedGrants' | 'DocumentUpload' | 'Settings';

type Tab = {
  route: TabRoute;
  label: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  activeIcon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
};

export const TABS: Tab[] = [
  { route: 'Home', label: 'Találatok', icon: 'format-list-bulleted', activeIcon: 'format-list-bulleted' },
  { route: 'FollowedGrants', label: 'Követett', icon: 'bookmark-multiple-outline', activeIcon: 'bookmark-multiple' },
  { route: 'DocumentUpload', label: 'Dokumentumok', icon: 'file-document-outline', activeIcon: 'file-document' },
  { route: 'Settings', label: 'Beállítások', icon: 'cog-outline', activeIcon: 'cog' },
];

/** The bar's own height above the safe-area inset; the home FAB sits above it. */
export const TAB_BAR_HEIGHT = 64;

// #0D47A1 on #E3F2FD 7.6:1 (active), #424242 on white 10.05:1 (inactive), as the rest of the app.
const ACTIVE = tokens.accentInk;
const ACTIVE_BG = tokens.accentSoft;
const INK = tokens.ink2;

/** Pure: the stack a tab opens. Home alone, or Home under the tab's screen. */
export function tabStack(route: TabRoute): { index: number; routes: { name: keyof RootStackParamList }[] } {
  return route === 'Home' ? { index: 0, routes: [{ name: 'Home' }] } : { index: 1, routes: [{ name: 'Home' }, { name: route }] };
}

interface Props {
  current: TabRoute;
  navigation: Pick<RootStackNavigationProp, 'reset'>;
}

export function AppTabBar({ current, navigation }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom }]} role="tablist" testID="app-tab-bar">
      {TABS.map((t) => {
        const active = t.route === current;
        return (
          <Pressable
            key={t.route}
            onPress={() => {
              if (!active) navigation.reset(tabStack(t.route));
            }}
            role="tab"
            accessibilityRole="tab"
            accessibilityLabel={t.label}
            accessibilityState={{ selected: active }}
            aria-selected={active}
            testID={`tab-${t.route}`}
            style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
          >
            <View style={[styles.iconWrap, active && styles.iconWrapActive]}>
              <MaterialCommunityIcons name={active ? t.activeIcon : t.icon} size={22} color={active ? ACTIVE : INK} />
            </View>
            <Text variant="labelMedium" style={[styles.label, active && styles.labelActive]} numberOfLines={1}>
              {t.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: tokens.surface,
    borderTopWidth: 1,
    borderTopColor: tokens.line,
  },
  tab: {
    flex: 1,
    minHeight: TAB_BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    gap: 2,
  },
  pressed: {
    backgroundColor: tokens.bg,
  },
  iconWrap: {
    width: 56,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapActive: {
    backgroundColor: ACTIVE_BG,
  },
  // No letter spacing (Paper's labelMedium has 0.5): at 360 px a tab is 90 px wide, and "Dokumentumok" was cut to
  // "Dokumentu..." (measured 12-05).
  label: {
    color: INK,
    letterSpacing: 0,
  },
  // Not bold: bold "Dokumentumok" is 98 px at 360 px (a tab is 90). The colour, the filled icon and its pill mark it.
  labelActive: {
    color: ACTIVE,
  },
});
