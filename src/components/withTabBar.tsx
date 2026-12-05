import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { RootStackNavigationProp } from '../types/navigation';
import { AppTabBar, type TabRoute } from './AppTabBar';
import { useLayoutMode } from '../lib/layoutMode';

/**
 * Feature 5: one of the four main screens with the bottom tab bar under it, in the compact layout. Wrapping in App.tsx
 * keeps the screens themselves unchanged; the bar takes the bottom safe-area inset.
 */
export function withTabBar<P extends { navigation: Pick<RootStackNavigationProp, 'reset'> }>(Screen: React.ComponentType<P>, route: TabRoute) {
  function WithTabBar(props: P) {
    const mode = useLayoutMode();
    if (mode !== 'compact') return <Screen {...props} />;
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
