import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootStackNavigationProp, RootStackParamList } from '../types/navigation';
import { FONT } from '../config/fonts';
import { TAB_PAGE_HEADINGS } from '../config/screenTitles';
import { tokens } from '../config/tokens';

/**
 * Feature 5 (Péter 20014, 12-05; the Iránytű prototype's phone view): the four main screens at the bottom, instead of
 * the home header's icon row, which took the top of the phone from the matches. Shown in the compact layout only
 * (useLayoutMode); a laptop has the side menu (SideMenu).
 *
 * Each tab resets the stack to Home (+ the tab's screen), so the system back from a tab goes to the matches, and
 * switching tabs does not pile screens up.
 */
export type TabRoute = 'Home' | 'FollowedGrants' | 'DocumentUpload' | 'Settings';

type Tab = {
  route: TabRoute;
  label: string;
  /**
   * The spoken name, where the short label differs from the heading of the screen it opens: that heading, which begins
   * with the visible label (WCAG 2.5.3; TAB_PAGE_HEADINGS).
   */
  fullName?: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  activeIcon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
};

export const TABS: Tab[] = [
  { route: 'Home', label: 'Találatok', icon: 'format-list-bulleted', activeIcon: 'format-list-bulleted' },
  { route: 'FollowedGrants', label: 'Követett', fullName: TAB_PAGE_HEADINGS.FollowedGrants, icon: 'bookmark-multiple-outline', activeIcon: 'bookmark-multiple' },
  // "B) Idővonal" (Marveen 10667): "Iratok", not "Dokumentumok": the long word was cut to "Dokumen..." on Péter's
  // phone at a large font, and it is the shorter, everyday word for the papers the user keeps here.
  { route: 'DocumentUpload', label: 'Iratok', fullName: TAB_PAGE_HEADINGS.DocumentUpload, icon: 'file-document-outline', activeIcon: 'file-document' },
  { route: 'Settings', label: 'Beállítások', icon: 'cog-outline', activeIcon: 'cog' },
];

/** The bar's own height above the safe-area inset; the home FAB sits above it. */
export const TAB_BAR_HEIGHT = 64;

// "B) Idővonal" (board B, Marveen 10667: one emphasis per screen): the current tab is quiet, a grey pill and the main
// text colour, not the saffron of the screen's main action. Each pair is at least 4.5:1 (AppTabBar test).
export const TAB_ACTIVE = tokens.ink;
export const TAB_ACTIVE_BG = tokens.lineStrong;
export const TAB_INK = tokens.ink2;
/**
 * The labels grow with the phone's font size up to this factor, then stop: four tabs share the width (90 px each at
 * 360 px), and at ×1.3 "Dokumentumok" was cut. The icons carry the meaning too, and the screens' own text has no cap.
 */
export const TAB_LABEL_MAX_SCALE = 1.2;
const ACTIVE = TAB_ACTIVE;
const ACTIVE_BG = TAB_ACTIVE_BG;
const INK = TAB_INK;

/** Pure: the stack a tab opens. Home alone, or Home under the tab's screen. */
export function tabStack(route: TabRoute): { index: number; routes: { name: keyof RootStackParamList }[] } {
  return route === 'Home' ? { index: 0, routes: [{ name: 'Home' }] } : { index: 1, routes: [{ name: 'Home' }, { name: route }] };
}

export type MenuNavigation = Pick<RootStackNavigationProp, 'navigate' | 'popTo' | 'replace'>;

/**
 * The side menu's way, and the tab bar's in a browser. The home screen stays in the stack, so the picked grant and the
 * loaded list are there on the way back. From a screen that is none of the four (the action plan, no `current`) the place
 * opens on top of it: Back returns to the plan the user was working on.
 */
export function openFromMenu(navigation: MenuNavigation, current: TabRoute | undefined, target: TabRoute) {
  if (target === current) return;
  if (target === 'Home') navigation.popTo('Home');
  else if (current === 'Home' || !current) navigation.navigate(target);
  else navigation.replace(target);
}

interface Props {
  current: TabRoute;
  navigation: MenuNavigation & Pick<RootStackNavigationProp, 'reset'>;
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
              if (active) return;
              // The same stack either way. A reset leaves no entry in the browser's history, so Back left the site
              // from every tab (measured 2026-12-18).
              if (Platform.OS === 'web') openFromMenu(navigation, current, t.route);
              else navigation.reset(tabStack(t.route));
            }}
            role="tab"
            accessibilityRole="tab"
            accessibilityLabel={t.fullName ?? t.label}
            accessibilityState={{ selected: active }}
            aria-selected={active}
            testID={`tab-${t.route}`}
            style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
          >
            <View style={[styles.iconWrap, active && styles.iconWrapActive]}>
              <MaterialCommunityIcons name={active ? t.activeIcon : t.icon} size={22} color={active ? ACTIVE : INK} />
            </View>
            <Text
              variant="labelMedium"
              style={[styles.label, active && styles.labelActive]}
              numberOfLines={1}
              maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE}
            >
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
  // No letter spacing (Paper's labelMedium has 0.5): at 360 px a tab is 90 px wide (measured 12-05).
  label: {
    color: INK,
    letterSpacing: 0,
  },
  // SemiBold, with the filled icon and its pill: "Beállítások", the longest label, still fits a 90 px tab.
  labelActive: {
    color: ACTIVE,
    fontFamily: FONT.semibold,
    fontWeight: 'normal',
  },
});
