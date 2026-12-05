import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { FONT } from '../../config/fonts';

/** The mark's own colours, the same in both themes (the 12-03/12-05 prototypes): paper "P" on night blue. */
export const LOGO_COLORS = { bg: '#1F3A5F', fg: '#FFFCF6', needle: '#E8A33D' } as const;

/**
 * The P-Search mark ("B) Idővonal", 12-05): a rounded night-blue square with a Fraunces "P" and a short saffron
 * compass needle at its corner. Decorative: the name next to it carries the meaning, so the mark is hidden from
 * screen readers.
 */
export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <View
      style={[styles.box, { width: size, height: size, borderRadius: Math.round(size * 0.28) }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      testID="logo-mark"
    >
      <Text allowFontScaling={false} style={[styles.p, { fontSize: Math.round(size * 0.62), lineHeight: Math.round(size * 0.8) }]}>
        P
      </Text>
      <View style={[styles.needle, { width: Math.max(2, Math.round(size / 12)), height: Math.round(size * 0.3), right: Math.round(size * 0.16), top: Math.round(size * 0.12) }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: LOGO_COLORS.bg, alignItems: 'center', justifyContent: 'center' },
  p: { fontFamily: FONT.title, fontWeight: 'normal', color: LOGO_COLORS.fg },
  needle: { position: 'absolute', backgroundColor: LOGO_COLORS.needle, borderRadius: 2, transform: [{ rotate: '35deg' }] },
});
