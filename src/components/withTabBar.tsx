import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { RootStackNavigationProp } from '../types/navigation';
import { AppTabBar, type TabRoute } from './AppTabBar';
import { SideMenuLayout } from './SideMenu';
import { useBilling } from '../context/BillingContext';
import { useLayoutMode } from '../lib/layoutMode';

type Navigation = Pick<RootStackNavigationProp, 'reset' | 'navigate' | 'popTo' | 'replace'>;

/** A main screen beside the menu. Its search runs on the home screen: 'idle' starts none beside a running one. */
function WithSideMenu({ route, navigation, children }: { route: TabRoute; navigation: Navigation; children: React.ReactNode }) {
  const { isPro } = useBilling();
  return (
    <SideMenuLayout current={route} navigation={navigation} isPro={isPro} onSearch={() => navigation.popTo('Home', { search: 'idle' })}>
      {children}
    </SideMenuLayout>
  );
}

/**
 * Feature 5: one of the four main screens with the bottom tab bar under it, in the compact layout; on a wide window
 * with the side menu (round 12-10). The bar takes the bottom safe-area inset. The home screen places the menu itself:
 * its button shows the running search.
 */
export function withTabBar<P extends { navigation: Navigation }>(Screen: React.ComponentType<P>, route: TabRoute) {
  function WithTabBar(props: P) {
    const mode = useLayoutMode();
    if (mode !== 'compact') {
      if (route === 'Home') return <Screen {...props} />;
      return <WithSideMenu route={route} navigation={props.navigation}><Screen {...props} /></WithSideMenu>;
    }
    return (
      <View style={styles.fill}>
        <View style={styles.fill}>
          <Screen {...props} />
        </View>
        <AppTabBar current={route} navigation={props.navigation} />
      </View>
    );
  }
  WithTabBar.displayName = `withTabBar(${route})`;
  return WithTabBar;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
