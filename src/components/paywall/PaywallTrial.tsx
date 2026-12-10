import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Button, Icon, Text } from 'react-native-paper';
import type { StartTrialResult } from '../../context/BillingContext';
import { tokens } from '../../config/tokens';

/** The trial's length is fixed in the copy (Péter's decision); the end date itself always comes from the server. */
export const TRIAL_KEEP_PRO_TEXT = 'Ha a Pro-t a próba után is szeretnéd, fizess elő; a fizetés a vásárláskor indul.';
/** The web has no store packages (the card says so), so there the way to subscribe is the mobile app (Ellenőr 10260 (c)). */
export const TRIAL_KEEP_PRO_TEXT_WEB = 'Ha a Pro-t a próba után is szeretnéd, a mobilappban fizethetsz elő; a fizetés a vásárláskor indul.';

export function trialKeepProText(platform: string = Platform.OS): string {
  return platform === 'web' ? TRIAL_KEEP_PRO_TEXT_WEB : TRIAL_KEEP_PRO_TEXT;
}
export const TRIAL_BUTTON_LABEL = '14 napos ingyenes próba';

/**
 * "2026. 12. 17. 15:30-ig": when the trial ends, on the device's clock (the server gives the moment). With the time,
 * because the trial ends at the hour it was started, not at the end of the day (Ellenőr 10260 (b)).
 */
export function trialEndText(endsAt: Date): string {
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${endsAt.getFullYear()}. ${p2(endsAt.getMonth() + 1)}. ${p2(endsAt.getDate())}. ${p2(endsAt.getHours())}:${p2(endsAt.getMinutes())}-ig`;
}

/** What the user reads after pressing the button; 'started' needs none (the screen turns into the running trial). */
export const TRIAL_RESULT_TEXT: Record<Exclude<StartTrialResult, 'started'>, string> = {
  used: 'Ezen a fiókon a próbát már igénybe vetted.',
  already_pro: 'Már Pro vagy, a próbára nincs szükség.',
  signed_out: 'A próbához jelentkezz be.',
  failed: 'Most nem sikerült elindítani a próbát. Kérjük, próbáld újra később.',
};

interface OfferProps {
  onStart: () => void;
  busy: boolean;
  result: Exclude<StartTrialResult, 'started'> | null;
}

/**
 * P-Search kör 12-03 (route B, Péter 19601; Kenshin #312 server, #314 client): the 14-day trial on our own server.
 * No card and no store purchase: nothing to cancel, at the end the account stays on the free plan (the server's
 * has_pro() counts the trial only until trial_ends_at). Shown only while useBilling().trial.available.
 */
export const PaywallTrialOffer = ({ onStart, busy, result }: OfferProps) => {
  // After "already used" or "already Pro" pressing again would only say the same (Ellenőr 10260 (a)): no button then.
  const final = result === 'used' || result === 'already_pro';
  return (
  <View style={styles.offer} testID="paywall-trial-offer">
    <Text variant="titleMedium" style={styles.offerTitle} accessibilityRole="header">
      Próbáld ki a Pro-t 14 napig ingyen
    </Text>
    <Text variant="bodyMedium" style={styles.offerText}>
      Kártya nélkül. A 14 nap végén magától az ingyenes csomag marad, nem kell lemondanod.
    </Text>
    {final ? null : (
    <Button
      mode="contained"
      icon="gift-outline"
      onPress={onStart}
      loading={busy}
      disabled={busy}
      contentStyle={styles.target48}
      accessibilityLabel={busy ? 'A próba indítása folyamatban' : TRIAL_BUTTON_LABEL}
      accessibilityState={{ busy, disabled: busy }}
      testID="paywall-trial-start"
    >
      {TRIAL_BUTTON_LABEL}
    </Button>
    )}
    {result ? (
      <Text variant="bodyMedium" style={styles.result} role="status" accessibilityLiveRegion="polite" testID="paywall-trial-result">
        {TRIAL_RESULT_TEXT[result]}
      </Text>
    ) : null}
  </View>
  );
};

/**
 * The running trial: until when, and how to keep Pro after it. Kenshin 10254: Google Play charges at the purchase and
 * does not add the remaining trial days (the trial is our server's, Play does not know it), so the copy says that
 * paying starts at the purchase; "subscribe until then and Pro stays" could read as "pay only at the end".
 *
 * Round 12-10 (A2): `next` is the way on after the start. Without it the only button on the screen was "Bezárás"
 * (measured at 360-1280 px), and the user had to find the action plan they came for again.
 */
export const PaywallTrialRunning = ({ endsAt, justStarted, next }: {
  endsAt: Date | null;
  justStarted: boolean;
  next?: { label: string; onPress: () => void };
}) => (
  <View style={styles.runningBlock}>
  <View style={styles.running} testID="paywall-trial-running" role="status" accessibilityLiveRegion="polite">
    <Icon source="check-circle" size={22} color={tokens.good} />
    <View style={styles.runningText}>
      <Text variant="titleSmall" style={styles.runningTitle}>
        {justStarted ? 'Elindult a 14 napos próba.' : 'Fut a Pro-próbád.'}
      </Text>
      <Text variant="bodyMedium" style={styles.runningBody} testID="paywall-trial-ends">
        {endsAt ? `Próba: ${trialEndText(endsAt)}. ` : ''}{trialKeepProText()}
      </Text>
    </View>
  </View>
  {next ? (
    <Button mode="contained" onPress={next.onPress} contentStyle={styles.target48} style={styles.nextButton} testID="paywall-trial-next">
      {next.label}
    </Button>
  ) : null}
  </View>
);

// On white: #1A237E 13.2:1, #424242 10.4:1; result #8A4F00 6.0:1. On #E8F5E9: #1B5E20 7.0:1, #263238 13.3:1.
export const TRIAL_COLORS = {
  offerTitle: [tokens.heading, tokens.surface],
  offerText: [tokens.ink2, tokens.surface],
  result: [tokens.warn, tokens.surface],
  runningTitle: [tokens.good, tokens.goodSoft],
  runningBody: [tokens.ink, tokens.goodSoft],
} as const;

const styles = StyleSheet.create({
  offer: {
    width: '100%',
    backgroundColor: TRIAL_COLORS.offerTitle[1],
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: tokens.lineStrong,
    padding: 16,
    gap: 10,
    marginBottom: 20,
  },
  offerTitle: {
    color: TRIAL_COLORS.offerTitle[0],
    fontWeight: 'bold',
  },
  offerText: {
    color: TRIAL_COLORS.offerText[0],
  },
  target48: {
    minHeight: 48,
  },
  result: {
    color: TRIAL_COLORS.result[0],
    fontWeight: '600',
  },
  running: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    backgroundColor: TRIAL_COLORS.runningTitle[1],
    borderRadius: 12,
    padding: 14,
    marginBottom: 20,
  },
  runningText: {
    flex: 1,
    gap: 2,
  },
  runningBlock: {
    width: '100%',
  },
  nextButton: {
    marginBottom: 16,
  },
  runningTitle: {
    color: TRIAL_COLORS.runningTitle[0],
    fontWeight: 'bold',
  },
  runningBody: {
    color: TRIAL_COLORS.runningBody[0],
  },
});
