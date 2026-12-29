import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { tokens } from '../../config/tokens';

/**
 * Round 12-10 (A5): the first question in one tap. They ask about the listing, not for a verdict on the company
 * ("Jogosult a cégem?" would invite a yes the AI cannot vouch for).
 */
export const STARTER_QUESTIONS = ['Milyen feltételeknek kell megfelelnem?', 'Milyen iratok kellenek?', 'Mennyi önerő kell?'];

interface Props {
  questions?: string[];
  onPick: (question: string) => void;
  /** What a press does, before the question itself, for a screen reader. */
  action: string;
  testID: string;
}

export function StarterQuestions({ questions = STARTER_QUESTIONS, onPick, action, testID }: Props) {
  return (
    <View style={styles.list} testID={testID}>
      {questions.map((q) => (
        <Pressable
          key={q}
          onPress={() => onPick(q)}
          accessibilityRole="button"
          accessibilityLabel={`${action}: ${q}`}
          style={({ pressed }) => [styles.question, pressed && styles.pressed]}
        >
          <Text variant="bodyMedium" style={styles.text}>{q}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { alignItems: 'flex-start', gap: 8, marginTop: 10 },
  question: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: tokens.lineStrong,
  },
  pressed: { backgroundColor: tokens.surface2 },
  text: { color: tokens.accentInk, fontWeight: '600' },
});
