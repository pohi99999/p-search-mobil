import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { searchSummaryText, type SearchRunResult } from '../lib/searchSummary';

/**
 * Web only: a polite live region that exists from the first render, so a screen reader hears the summary when the
 * search ends (Ellenőr #268: announceForAccessibility gives nothing in a browser, and the modal it replaced did).
 * Native keeps announceForAccessibility in useHomeData; this renders nothing there, so nothing is heard twice.
 */
export function SearchAnnouncer({ result }: { result: SearchRunResult | null }) {
  if (Platform.OS !== 'web') return null;
  return (
    <View aria-live="polite" style={styles.visuallyHidden} testID="search-announcer">
      <Text>{result ? searchSummaryText(result) : ''}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Off-screen, still in the accessibility tree (not display: none, not opacity 0).
  visuallyHidden: {
    position: 'absolute',
    left: -10000,
    top: 0,
    width: 1,
    height: 1,
    overflow: 'hidden',
  },
});
