import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from 'react-native-paper';

interface Props {
  label: string;
  expanded: boolean;
  onToggle: () => void;
  /** `${testID}-section` and `${testID}-toggle`. */
  testID: string;
  children: React.ReactNode;
}

/** Under the home list: "Korábbi találatok (3)", "Elrejtettek (2)". One button opens and closes it. */
export function CollapsedSection({ label, expanded, onToggle, testID, children }: Props) {
  return (
    <View style={styles.section} testID={`${testID}-section`}>
      <Button
        mode="text"
        icon={expanded ? 'chevron-up' : 'chevron-down'}
        contentStyle={styles.toggleContent}
        style={styles.toggle}
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${label}, ${expanded ? 'összecsukás' : 'kibontás'}`}
        testID={`${testID}-toggle`}
      >
        {label}
      </Button>
      {expanded ? children : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 8 },
  toggle: { marginHorizontal: 8 },
  // the chevron after the label, the whole row a 48 dp touch target
  toggleContent: { flexDirection: 'row-reverse', minHeight: 48 },
});
