import React, { useMemo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import type { RootStackNavigationProp } from '../types/navigation';
import { AppTabBar, type TabRoute } from './AppTabBar';
import { SideMenuLayout } from './SideMenu';
import { useBilling } from '../context/BillingContext';
import { useLayoutMode } from '../lib/layoutMode';

type Navigation = Pick<RootStackNavigationProp, 'reset' | 'navigate' | 'popTo' | 'replace'>;

/** A screen beside the menu. Its search runs on the home screen: 'idle' starts none beside a running one. */
function WithSideMenu({ route, navigation, shown, twoColumns, below, children }: { route?: TabRoute; navigation: Navigation; shown: boolean; twoColumns?: boolean; below?: React.ReactNode; children: React.ReactNode }) {
  const { isPro } = useBilling();
  return (
    <SideMenuLayout current={route} shown={shown} twoColumns={twoColumns} below={below} navigation={navigation} isPro={isPro} onSearch={() => navigation.popTo('Home', { search: 'idle' })}>
      {children}
    </SideMenuLayout>
  );
}

/**
 * Feature 5: one of the four main screens with the bottom tab bar under it, in the compact layout; on a wide window
 * with the side menu (round 12-10). The bar takes the bottom safe-area inset. The home screen places the menu itself:
 * its button shows the running search. The screen keeps its place in the tree in both layouts (see SideMenuLayout).
 */
export function withTabBar<P extends { navigation: Navigation }>(Screen: React.ComponentType<P>, route: TabRoute) {
  function WithTabBar(props: P) {
    const wide = useLayoutMode() === 'wide';
    const tabBar = wide ? null : <AppTabBar current={route} navigation={props.navigation} />;
    if (route !== 'Home') {
      return <WithSideMenu route={route} navigation={props.navigation} shown={wide} below={tabBar}><Screen {...props} /></WithSideMenu>;
    }
    return (
      <View style={styles.fill}>
        <View style={styles.fill}>
          <Screen {...props} />
        </View>
        {tabBar}
      </View>
    );
  }
  WithTabBar.displayName = `withTabBar(${route})`;
  return WithTabBar;
}

/**
 * Round 12-24 (D3, Péter 22213): a screen that is none of the four main ones, with the side menu on a wide window, so
 * the page does not jump to the middle when it opens. On a phone and in a narrower window it is the screen alone; in a
 * browser the screen keeps its place in the tree, so it goes on where it was when the window crosses the limit.
 * `twoColumns`: the width for two; such a screen keeps to the reading width itself while it shows one.
 */
export function withSideMenu<P extends { navigation: Navigation }>(Screen: React.ComponentType<P>, twoColumns = false) {
  function BesideMenu(props: P) {
    const wide = useLayoutMode() === 'wide';
    if (!wide && Platform.OS !== 'web') return <Screen {...props} />;
    return <WithSideMenu navigation={props.navigation} shown={wide} twoColumns={twoColumns}><Screen {...props} /></WithSideMenu>;
  }
  return BesideMenu;
}

/**
 * The company form, which is also the first screen of a new account: the menu stands beside it only while a stored
 * company is edited (round 12-31), since without a company it would lead nowhere. The menu closes the form (popTo), so
 * no second one can open over it; what was typed is kept (OnboardingScreen).
 */
export function withMenuBesideEdit<P extends { navigation: Navigation; route?: { params?: { edit?: boolean } } }>(Screen: React.ComponentType<P>) {
  function BesideMenuInEdit(props: P) {
    const { navigation } = props;
    const shown = useLayoutMode() === 'wide' && props.route?.params?.edit === true;
    const closing = useMemo(() => ({ ...navigation, navigate: navigation.popTo }) as Navigation, [navigation]);
    return <WithSideMenu navigation={closing} shown={shown}><Screen {...props} /></WithSideMenu>;
  }
  return BesideMenuInEdit;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
