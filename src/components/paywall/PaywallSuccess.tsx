import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Button, IconButton } from 'react-native-paper';
import { adsOn } from '../../config/ads';
import { tokens } from '../../config/tokens';

interface PaywallSuccessProps {
  onBack: () => void;
}

export const PaywallSuccess = ({ onBack }: PaywallSuccessProps) => {
  return (
    <View style={styles.centered}>
      <IconButton icon="star-circle" iconColor="#FFD700" size={80} style={styles.proIcon} />
      <Text variant="headlineMedium" style={styles.successTitle}>
        Sikeres Pro előfizetés! 🎉
      </Text>
      <Text variant="bodyLarge" style={styles.successSubtitle}>
        {`Köszönjük a bizalmat! Mostantól korlátlan hozzáférésed van az összes prémium funkcióhoz${adsOn() ? ' reklámok nélkül' : ''}.`}
      </Text>
      <Button mode="contained" onPress={onBack} style={styles.backButtonPro} contentStyle={styles.target44}>
        Vissza a kezdőlapra
      </Button>
    </View>
  );
};

const styles = StyleSheet.create({
  // Paper's Button is 40 px tall; 44 px is the smallest comfortable touch target (visual review 12-05).
  target44: {
    minHeight: 44,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: tokens.bg,
  },
  proIcon: {
    marginBottom: 16,
  },
  successTitle: {
    fontWeight: 'bold',
    color: tokens.good,
    textAlign: 'center',
    marginBottom: 12,
  },
  successSubtitle: {
    textAlign: 'center',
    color: tokens.ink2,
    lineHeight: 24,
    marginBottom: 32,
    paddingHorizontal: 16,
  },
  backButtonPro: {
    borderRadius: 12,
    paddingHorizontal: 24,
    backgroundColor: tokens.good,
  },
});
