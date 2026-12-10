import React from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { PRIVACY_POLICY_URL, TERMS_URL } from '../../lib/legalLinks';
import { logger } from '../../utils/logger';
import { tokens } from '../../config/tokens';

type Operator = { name: string; contact?: string };

/**
 * Who stands behind the app, shown under the sign-in card. Owner decision 2026-12-03 (Péter, Telegram 19611 via
 * Marveen 10186): P-Search stays with the private person the live privacy notice (v1.3, section 1) names as
 * controller; the name only, no e-mail or phone on this screen (they are in the privacy notice), and not the Kft.
 * Taken from the live notice, not from memory.
 */
export const APP_OPERATOR: Operator | null = { name: 'Pohánka József Péter' };

const open = (url: string) => {
  Linking.openURL(url).catch((err) => logger.error('A jogi oldal nem nyílt meg:', err));
};

/** P-Search UX round 2026-12-03 (Lumen #1): the trust footer. Both links are 44 px tall targets. */
export const AuthTrustFooter = ({ operator = APP_OPERATOR }: { operator?: Operator | null }) => (
  <View style={styles.wrap} testID="auth-trust-footer">
    {operator ? (
      <Text variant="bodySmall" style={styles.operator} testID="auth-operator">
        {operator.contact ? `${operator.name} · ${operator.contact}` : operator.name}
      </Text>
    ) : null}
    <View style={styles.links}>
      <Button
        mode="text"
        compact
        onPress={() => open(TERMS_URL)}
        style={styles.link}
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
        style={styles.link}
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
export const AUTH_FOOTER_COLORS = { link: tokens.accentInk, operator: tokens.ink2 } as const;

const styles = StyleSheet.create({
  // One row where it fits (round 12-10); it wraps on a narrow phone or at a large font.
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: 4,
  },
  operator: {
    color: AUTH_FOOTER_COLORS.operator,
    textAlign: 'center',
  },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 4,
  },
  link: {
    minWidth: 0,
  },
  target: {
    minHeight: 44,
  },
  linkLabel: {
    marginHorizontal: 6,
    fontSize: 12,
    color: AUTH_FOOTER_COLORS.link,
    textDecorationLine: 'underline',
  },
});
