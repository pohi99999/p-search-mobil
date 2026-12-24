import React from 'react';
import { StyleSheet } from 'react-native';
import { Button } from 'react-native-paper';
import { tokens } from '../config/tokens';

export const ABOUT_PRO = 'Mit ad a Pro?';

/** The quiet way to the paywall from a place where a free account has reached its end (Ellenőr's walkthrough, 12-24). */
export function AboutProButton({ onPress, testID }: { onPress: () => void; testID: string }) {
  return (
    <Button mode="text" onPress={onPress} textColor={tokens.accentInk} contentStyle={styles.target44} testID={testID}>
      {ABOUT_PRO}
    </Button>
  );
}

const styles = StyleSheet.create({
  target44: { minHeight: 44 },
});
