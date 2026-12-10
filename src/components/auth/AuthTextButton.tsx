import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Text, useTheme } from 'react-native-paper';

/**
 * A text button whose label wraps (Marveen 10693, 12-05). Paper's Button fixes its label to one line
 * (numberOfLines={1}, a prop no style overrides), and at 360 px with the phone's font at x1.3 "Nincs még fiókod?
 * Regisztrálj!" was cut (266 px of text in 256 px, measured on the live sign-in screen). Same text, Paper's text-button
 * colour, at least 44 px tall; a long label takes a second line instead of losing its end.
 */
export function AuthTextButton({
  children,
  onPress,
  disabled,
  accessibilityLabel,
  testID,
}: {
  children: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      aria-disabled={!!disabled}
      testID={testID}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Text variant="labelLarge" style={[styles.label, { color: disabled ? colors.onSurfaceDisabled : colors.primary }]}>
        {children}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The two text links were 38 px tall; 44 px is the smallest comfortable touch target.
  button: {
    marginTop: 8,
    minHeight: 44,
    alignSelf: 'center',
    maxWidth: '100%',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  pressed: {
    opacity: 0.6,
  },
  label: {
    textAlign: 'center',
  },
});
