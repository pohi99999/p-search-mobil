import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { Button } from 'react-native-paper';
import { tokens } from '../config/tokens';
import { LOAD_RETRY_LABEL } from '../lib/loadRetry';

/** "Nem sikerült betölteni. Újra" beside something that is shown without a part of its data. Waits while it is read again. */
export function RetryButton({ onRetry, testID }: { onRetry: () => Promise<void>; testID: string }) {
  const [reading, setReading] = useState(false);
  const retry = async () => {
    setReading(true);
    try {
      await onRetry();
    } finally {
      setReading(false);
    }
  };
  return (
    <Button mode="outlined" icon="refresh" onPress={() => void retry()} loading={reading} disabled={reading} textColor={tokens.ink} style={styles.button} contentStyle={styles.target44} testID={testID}>
      {LOAD_RETRY_LABEL}
    </Button>
  );
}

const styles = StyleSheet.create({
  button: { alignSelf: 'flex-start' },
  target44: { minHeight: 44 },
});
