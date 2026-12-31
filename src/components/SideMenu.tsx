import React from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { openFromMenu, TABS, type MenuNavigation, type TabRoute } from './AppTabBar';
import { LogoMark } from './brand/LogoMark';
import { SEARCH_LABEL, SEARCH_NAME, SEARCHING_NAME } from './home/HomeTopBar';
import { WEB_MAX_CONTENT_WIDTH } from './WebFrame';
import { WIDE_MAX_WIDTH } from '../lib/layoutMode';
import { FONT } from '../config/fonts';
import { tokens } from '../config/tokens';

/**
 * Round 12-10 (Péter 20778): the main menu on the left of a wide browser window, on the four main screens: the name,
 * the new AI search and the same four places as the phone's bottom bar. It replaces the home screen's top bar and its
 * row of three buttons there, so every main screen is one click from every other.
 */
export const SIDE_MENU_WIDTH = 224;
/** Under FULL_MENU_MIN_WIDTH the labels stand under the icons. Both widths are minimums: enlarged text widens them. */
export const SIDE_RAIL_WIDTH = 88;
/**
 * From here the menu has its labels beside the icons. The home screen needs 480 px for its list; at 1024 px the full
 * menu would leave 320 px for the grant's details, the narrow one leaves 456.
 */
export const FULL_MENU_MIN_WIDTH = 1200;

/** The screens with the menu beside them on a wide window; the web frame gives them the whole window. */
export const MENU_ROUTES: readonly string[] = [...TABS.map((t) => t.route), 'ActionPlan', 'CopilotChat', 'AllGrants', 'Paywall', 'Onboarding'];
/** The company form of a new account has no menu beside it, so for the frame it is not the route above. */
export const menuRouteName = (route?: { name: string; params?: object }) =>
  (route?.name === 'Onboarding' && !(route.params as { edit?: boolean } | undefined)?.edit ? 'FirstCompany' : route?.name);

interface Props {
  /** The place the open screen is; none beside a screen the menu does not lead to (the action plan). */
  current?: TabRoute;
  navigation: MenuNavigation;
  isPro: boolean;
  searching?: boolean;
  /** Starts a new AI search; without it there is no search button (a failed load: a search would not help). */
  onSearch?: () => void;
}

export function SideMenu({ current, navigation, isPro, searching = false, onSearch }: Props) {
  const { width } = useWindowDimensions();
  const rail = width < FULL_MENU_MIN_WIDTH;
  const item = rail ? styles.railItem : styles.item;
  const label = rail ? styles.railLabel : styles.label;
  return (
    <View role="navigation" aria-label="Főmenü" style={[styles.menu, rail ? styles.menuRail : styles.menuFull]} testID="side-menu">
      <ScrollView contentContainerStyle={styles.content}>
        <View style={rail ? styles.railBrand : styles.brand}>
          <LogoMark />
          {/* The other screens have their own title as the first heading. */}
          <Text {...(current === 'Home' ? { role: 'heading', 'aria-level': 1 } as const : {})} style={rail ? styles.railName : styles.name} numberOfLines={1}>
            P-Search
          </Text>
          {isPro ? (
            <View style={[styles.pro, rail ? null : styles.proRight]} accessible accessibilityLabel="Pro előfizetés" testID="home-pro-badge">
              <Text style={styles.proText}>PRO</Text>
            </View>
          ) : null}
        </View>
        {onSearch ? (
          <Pressable
            onPress={() => { if (!searching) onSearch(); }}
            accessibilityRole="button"
            accessibilityLabel={searching ? SEARCHING_NAME : SEARCH_NAME}
            accessibilityState={{ busy: searching }}
            aria-busy={searching}
            testID="home-search-button"
            style={({ pressed }) => [item, styles.search, pressed && styles.active]}
          >
            <MaterialCommunityIcons name={searching ? 'progress-clock' : 'magnify'} size={22} color={tokens.ink} />
            <Text style={[label, styles.labelInk]}>{searching ? 'Keresés…' : rail ? 'Keresés' : SEARCH_LABEL}</Text>
          </Pressable>
        ) : null}
        {TABS.map((t) => {
          const active = t.route === current;
          return (
            <Pressable
              key={t.route}
              onPress={() => openFromMenu(navigation, current, t.route)}
              // Not a "link": react-native-web leaves Enter on that role to the browser, which does nothing without an href.
              accessibilityRole="button"
              accessibilityLabel={t.fullName ?? t.label}
              aria-current={active ? 'page' : undefined}
              testID={`menu-${t.route}`}
              style={({ pressed }) => [item, t.route === 'Settings' && styles.last, (active || pressed) && styles.active]}
            >
              <MaterialCommunityIcons name={active ? t.activeIcon : t.icon} size={22} color={active ? tokens.ink : tokens.ink2} />
              <Text style={[label, active && styles.labelActive]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/**
 * The menu, and right beside it the screen: two columns (the home, the action plan), or the reading width. Not in the middle of the rest:
 * the widths differ, so its left edge would move on every change of screen (at 1920 px from 432 to 592 px).
 *
 * `shown` false: the screen alone, at the same place in the tree, so a window made narrower or a tablet turned round does
 * not start the screen again (it lost an open dialog and a running PDF's state; Ellenőr, 12-24). `below`: the tab bar
 * under a narrow screen.
 */
export function SideMenuLayout({ children, shown = true, twoColumns = false, below, ...menu }: Props & { children: React.ReactNode; shown?: boolean; twoColumns?: boolean; below?: React.ReactNode }) {
  return (
    <View style={shown ? styles.row : styles.fill}>
      {shown ? <SideMenu {...menu} /> : null}
      <View style={shown ? [styles.page, twoColumns && styles.pageTwoColumns] : styles.fill} testID="side-menu-page">
        {children}
      </View>
      {below}
    </View>
  );
}

/**
 * The header of a main screen beside the menu: no back arrow (the menu leads everywhere), and the title starts on the
 * same line as the cards under it, which stand 16 px from the edge.
 */
export const MENU_PAGE_HEADER = { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 12, backgroundColor: tokens.bg, elevation: 0 } as const;
// The header with a back arrow, on a phone: 64 px with the 44 px arrow, as on the full list and the details. Three screens
// had 72 or 88 px and a band of their own, so the title jumped between two of them (round 12-31).
export const PAGE_HEADER = { paddingHorizontal: 8, paddingVertical: 4 } as const;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flex: 1, flexDirection: 'row', backgroundColor: tokens.bg },
  page: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, maxWidth: WEB_MAX_CONTENT_WIDTH },
  pageTwoColumns: { maxWidth: WIDE_MAX_WIDTH },
  menu: { flexShrink: 0, backgroundColor: tokens.surface, borderRightWidth: 1, borderRightColor: tokens.line },
  menuFull: { minWidth: SIDE_MENU_WIDTH },
  menuRail: { minWidth: SIDE_RAIL_WIDTH },
  content: { flexGrow: 1, paddingVertical: 16, paddingHorizontal: 8, gap: 4 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6, paddingBottom: 14 },
  railBrand: { alignItems: 'center', gap: 6, paddingBottom: 12 },
  name: { fontFamily: FONT.title, fontWeight: 'normal', fontSize: 21, lineHeight: 28, color: tokens.heading },
  railName: { fontFamily: FONT.title, fontWeight: 'normal', fontSize: 14, lineHeight: 18, color: tokens.heading },
  pro: { backgroundColor: tokens.accent, borderRadius: 7, paddingHorizontal: 7, paddingVertical: 1 },
  proRight: { marginLeft: 'auto' },
  proText: { fontFamily: FONT.bold, fontWeight: 'normal', fontSize: 12, lineHeight: 18, letterSpacing: 0.8, color: tokens.onAccent },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, borderRadius: 12, paddingHorizontal: 14 },
  railItem: { alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 56, borderRadius: 12, paddingHorizontal: 4, paddingVertical: 6 },
  // The same 48 px button as on the phone's top bar, with its name beside the icon.
  search: { borderWidth: 1, borderColor: tokens.lineStrong, marginBottom: 12 },
  // The settings at the bottom, as in the approved picture.
  last: { marginTop: 'auto' },
  active: { backgroundColor: tokens.surface2 },
  label: { fontFamily: FONT.medium, fontWeight: 'normal', fontSize: 15, lineHeight: 20, color: tokens.ink2 },
  railLabel: { fontFamily: FONT.medium, fontWeight: 'normal', fontSize: 12, lineHeight: 16, letterSpacing: 0, textAlign: 'center', color: tokens.ink2 },
  labelInk: { color: tokens.ink },
  labelActive: { color: tokens.ink, fontFamily: FONT.semibold },
});
