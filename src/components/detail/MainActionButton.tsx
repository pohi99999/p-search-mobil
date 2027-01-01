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
 *
 * `note` is a smaller line under the label, part of the button: it wraps too, and a screen reader hears both.
 */
export function MainActionButton({
  children,
  note,
  onPress,
  testID,
  style,
  waiting = false,
}: {
  children: string;
  note?: string;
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
      accessibilityLabel={note ? `${children}. ${note}` : undefined}
      accessibilityState={waiting ? { disabled: true, busy: true } : undefined}
      // The browser gets `busy` from this one: there Pressable writes its own state and leaves the other out.
      aria-busy={waiting || undefined}
      testID={testID}
      style={({ pressed }) => [styles.button, waiting ? styles.waiting : { backgroundColor: colors.primary }, pressed && styles.pressed, style]}
    >
      <Text style={[styles.label, { color: waiting ? tokens.ink2 : colors.onPrimary }]}>{children}</Text>
      {note ? <Text style={[styles.note, { color: waiting ? tokens.ink2 : colors.onPrimary }]}>{keepTogether(note)}</Text> : null}
    </Pressable>
  );
}

export const MAIN_ACTION_MIN_HEIGHT = 52;

/** For the eye only: "14 napig" and "kártya nélkül" do not part at the end of a line (at 360 px "nélkül" stood alone). */
const keepTogether = (note: string) => note.replace(/(\d) /g, '$1\u00a0').replace('kártya nélkül', 'kártya\u00a0nélkül');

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
  note: {
    fontFamily: FONT.medium,
    fontWeight: 'normal',
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
});
