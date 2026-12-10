import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tokens } from '../config/tokens';

/**
 * Around every screen of the navigator (App.tsx, screenLayout): keeps it below the phone's status bar. The app draws
 * edge to edge on Android and has no native header, so without this the search button stood under the battery icon
 * (Péter's phone, vc26, 2026-12-10). In one place, so a new screen cannot forget it. In a browser the inset is 0.
 */
export function ScreenFrame({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.frame, { paddingTop: insets.top }]} testID="screen-frame">
      {children}
    </View>
  );
}

/** The navigator's `screenLayout`; at module level, so the screens keep their identity between renders. */
export const screenFrameLayout = ({ children }: { children: React.ReactElement }) => <ScreenFrame>{children}</ScreenFrame>;

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: tokens.bg },
});
