import React from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import { FONT } from '../../config/fonts';

/**
 * The detail view's one main action, filled with the theme's primary (Paper's contained button colours), whose label
 * wraps. Ellenőr 10682 (12-05): Paper's Button fixes its label to one line (numberOfLines={1}, a prop no style
 * overrides), and at 360 px with the font at x1.3 "Akcióterv megnyitása" was cut to "Akcióterv megnyit…" (221 px of
 * text in 212). Here a long label takes a second line instead.
 */
export function MainActionButton({
  children,
  onPress,
  testID,
  style,
}: {
  children: string;
  onPress: () => void;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => [styles.button, { backgroundColor: colors.primary }, pressed && styles.pressed, style]}
    >
      <Text style={[styles.label, { color: colors.onPrimary }]}>{children}</Text>
    </Pressable>
  );
}

export const MAIN_ACTION_MIN_HEIGHT = 52;

const styles = StyleSheet.create({
  // 52 px: the screen's one main action.
  button: {
    minHeight: MAIN_ACTION_MIN_HEIGHT,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.85,
  },
  label: {
    fontFamily: FONT.semibold,
    fontWeight: 'normal',
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
  },
});
