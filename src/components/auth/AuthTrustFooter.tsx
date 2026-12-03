import React from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { PRIVACY_POLICY_URL, TERMS_URL } from '../../lib/legalLinks';
import { logger } from '../../utils/logger';

/**
 * Who stands behind the app, shown under the sign-in card. Deliberately empty for now: the live terms list P-Search
 * among Pohánka és Társa Kft.'s services, while the live privacy notice (v1.3) names a private person as controller.
 * The owner decides which one this line names (asked 2026-12-03, Marveen 10175); until then only the legal links show.
 * Set it from a live legal page, never from memory.
 */
export const APP_OPERATOR: { name: string; contact: string } | null = null;

const open = (url: string) => {
  Linking.openURL(url).catch((err) => logger.error('A jogi oldal nem nyílt meg:', err));
};

/** P-Search UX round 2026-12-03 (Lumen #1): the trust footer. Both links are 44 px tall targets. */
export const AuthTrustFooter = ({ operator = APP_OPERATOR }: { operator?: { name: string; contact: string } | null }) => (
  <View style={styles.wrap} testID="auth-trust-footer">
    {operator ? (
      <Text variant="bodySmall" style={styles.operator} testID="auth-operator">
        {`${operator.name} · ${operator.contact}`}
      </Text>
    ) : null}
    <View style={styles.links}>
      <Button
        mode="text"
        compact
        onPress={() => open(TERMS_URL)}
        contentStyle={styles.target}
        labelStyle={styles.linkLabel}
        accessibilityRole="link"
        testID="auth-footer-terms"
      >
        ÁSZF
      </Button>
      <Button
        mode="text"
        compact
        onPress={() => open(PRIVACY_POLICY_URL)}
        contentStyle={styles.target}
        labelStyle={styles.linkLabel}
        accessibilityRole="link"
        testID="auth-footer-privacy"
      >
        Adatkezelési tájékoztató
      </Button>
    </View>
  </View>
);

// On the screen's background (#F5F5F5 from the theme, also checked on white): #0D47A1 8.3:1, #455A64 6.7:1.
export const AUTH_FOOTER_COLORS = { link: '#0D47A1', operator: '#455A64' } as const;

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    marginTop: 16,
    gap: 4,
  },
  operator: {
    color: AUTH_FOOTER_COLORS.operator,
    textAlign: 'center',
  },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  target: {
    minHeight: 44,
  },
  linkLabel: {
    color: AUTH_FOOTER_COLORS.link,
    textDecorationLine: 'underline',
  },
});
