import React from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';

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
  waiting = false,
}: {
  children: string;
  onPress: () => void;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  /** Holds the action's place while what it will be is not known yet: cannot be pressed, and says it is busy. */
  waiting?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={waiting}
      accessibilityRole="button"
      accessibilityState={waiting ? { disabled: true, busy: true } : undefined}
      // The browser gets `busy` from this one: there Pressable writes its own state and leaves the other out.
      aria-busy={waiting || undefined}
      testID={testID}
      style={({ pressed }) => [styles.button, waiting ? styles.waiting : { backgroundColor: colors.primary }, pressed && styles.pressed, style]}
    >
      <Text style={[styles.label, { color: waiting ? tokens.ink2 : colors.onPrimary }]}>{children}</Text>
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
  // Not the primary colour: it is no offer to press. The same size, so the bar does not jump when the action arrives.
  waiting: {
    backgroundColor: tokens.surface,
    borderWidth: 1,
    borderColor: tokens.line,
  },
  label: {
    fontFamily: FONT.semibold,
    fontWeight: 'normal',
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
  },
});
