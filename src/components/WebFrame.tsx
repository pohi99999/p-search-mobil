import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { tokens } from '../config/tokens';
import { WIDE_MAX_WIDTH } from '../lib/layoutMode';

/** The widest the app's content gets in a browser (a laptop showed a 1192 px wide button, 2026-11-13). */
export const WEB_MAX_CONTENT_WIDTH = 960;

// On the web the screens sit in a centred column; on a phone this is a plain pass-through.
// `wide` (feature 6, 12-05): the home screen's list and details side by side get up to WIDE_MAX_WIDTH; every other
// screen keeps the reading width. `full` (round 12-10): the screen fills the window and sets its own widths (the
// sign-in screen's two panels, and the main screens beside the side menu).
export function WebFrame({ children, wide = false, full = false }: { children: React.ReactNode; wide?: boolean; full?: boolean }) {
  if (Platform.OS !== 'web') return <>{children}</>;
  return (
    <View style={styles.outer}>
      <View style={[styles.column, wide && styles.columnWide, full && styles.columnFull]} testID="web-frame">
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1, backgroundColor: tokens.bg },
  column: { flex: 1, width: '100%', maxWidth: WEB_MAX_CONTENT_WIDTH, alignSelf: 'center' },
  columnWide: { maxWidth: WIDE_MAX_WIDTH },
  columnFull: { maxWidth: '100%' },
});
