import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  IconButton,
  List,
  Snackbar,
  Surface,
  Text,
  TextInput,
} from 'react-native-paper';
import { adsOn } from '../config/ads';
import { RetryButton } from '../components/RetryButton';
import { PRO_SEARCH_AND_QUESTIONS } from '../lib/proWording';
import { supabase } from '../lib/supabase';
import { logger } from '../utils/logger';
import { formatNextScan, formatScheduleTime } from '../lib/scheduleLabel';
import { getErrorMessage } from '../utils/error';
import { getAppVersionLabel } from '../lib/appVersion';
import { useBilling } from '../context/BillingContext';
import { trialSettingsLine } from '../lib/trialCountdown';
import { clearStoredChatHistory } from '../hooks/useCopilotChat';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PRIVACY_POLICY_URL } from '../lib/legalLinks';
import { DigestSwitch } from '../components/DigestSwitch';
import { MENU_PAGE_HEADER, PAGE_HEADER } from '../components/SideMenu';
import { useLayoutMode } from '../lib/layoutMode';
import { markAccountDeleted } from '../lib/accountDeleted';
import { bringIntoView } from '../lib/bringIntoView';
import { TAB_PAGE_HEADINGS } from '../config/screenTitles';
export { PRIVACY_POLICY_URL };
import type { SettingsScreenProps } from '../types/navigation';
import { tokens } from '../config/tokens';

type SearchFrequency = 'daily' | 'weekly' | 'manual';

type ProfileSchedule = {
  search_frequency: SearchFrequency | null;
  last_scan_at: string | null;
  next_scan_at: string | null;
};

const frequencyOptions: {
  value: SearchFrequency;
  label: string;
  description: string;
}[] = [
  {
    value: 'daily',
    label: 'Naponta',
    description: 'Minden nap új pályázatokat keresünk a cégedhez.',
  },
  {
    value: 'weekly',
    label: 'Hetente',
    description: 'Hetente egyszer frissítjük a személyre szabott találatokat.',
  },
  {
    value: 'manual',
    label: 'Csak kézzel indítom',
    description: 'Automatikus keresés helyett te indítod el az AI keresést.',
  },
];

/** The word the user must type before the account is deleted for good. */
export const DELETE_CONFIRM_WORD = 'TÖRLÉS';
/** In capitals or not: a phone's keyboard decides that, and the button stayed off without a reason. */
const isConfirmWord = (typed: string) => typed.trim().toLocaleUpperCase('hu-HU') === DELETE_CONFIRM_WORD;

/**
 * P-Search kör 12-03 (Marveen 10136): deleting the account does NOT cancel a Google Play subscription, Play keeps
 * charging. A user with a purchase is told so in the delete card, with a way to Play's own subscription page. The
 * product id is the one in Play (measured 2026-12-03 through the Play API: psearch_pro_monthly).
 * Round 12-10 (A1): a user on the 14-day trial has no purchase and gave no card, so they are not told this.
 */
export const PLAY_SUBSCRIPTIONS_URL =
  'https://play.google.com/store/account/subscriptions?sku=psearch_pro_monthly&package=com.pohankaestarsa.psearch';
export const DELETE_PRO_WARNING =
  'Van Pro-előfizetésed. A fiók törlése NEM mondja le a Google Play-előfizetést: előbb mondd le a Play-en, különben a Play tovább terheli a kártyádat.';
export const MANAGE_SUBSCRIPTION_LABEL = 'Előfizetés kezelése a Google Playen';

/** Round 11-21 (Péter GO 17591): the daily scan is Pro. The row's texts for a free account. */
export const DAILY_PRO_LABEL = 'Naponta (Pro)';
export const DAILY_PRO_DESCRIPTION = 'A napi figyelés a Pro-előfizetés része. Ingyenes fióknál hetente keresünk.';

/**
 * The cadence a free account really gets: the server scans a free 'daily' weekly (effectiveScanFrequency in
 * supabase/functions/_shared/entitlement.ts), so the screen shows and saves that.
 */
export const effectiveFrequency = (frequency: SearchFrequency, isPro: boolean): SearchFrequency =>
  frequency === 'daily' && !isPro ? 'weekly' : frequency;

const LOAD_FAILED = 'Nem sikerült betölteni a beállításokat. Kérjük, próbáld újra később.';

const isSearchFrequency = (value: string | null): value is SearchFrequency =>
  value === 'daily' || value === 'weekly' || value === 'manual';

const formatScheduleDate = (value: string | null, fallback: string) => {
  if (!value) return fallback;
  return formatScheduleTime(value);
};

const computeNextScanAt = (frequency: SearchFrequency) => {
  if (frequency === 'manual') return null;

  const now = new Date();
  const daysToAdd = frequency === 'daily' ? 1 : 7;
  now.setDate(now.getDate() + daysToAdd);
  return now.toISOString();
};

/**
 * 0: no limit, so nothing is cut at any letter size. Paper's own limits are 1 and 2 lines, and on a phone the privacy
 * row lost the end of both (owner's phone, 2027-01-01). Any other limit only moves the letter size where it is cut: with
 * three lines the warning of the account's deletion lost its end at 1.5 (Ellenőr 15858).
 */
export const ROW_LINES = { titleNumberOfLines: 0, descriptionNumberOfLines: 0 } as const;
const CARD_LINES = { titleNumberOfLines: 0, subtitleNumberOfLines: 0 } as const;

export function SettingsScreen({ navigation }: SettingsScreenProps) {
  // Android gesture/navigation bar: without the bottom inset the last rows
  // (version footer) slide behind the system bar (Péter's screenshot, 1786).
  const insets = useSafeAreaInsets();
  const besideMenu = useLayoutMode() === 'wide';
  const billing = useBilling();
  // Feature 1 (Péter 20014): while the trial runs (no purchase), the row says how long it lasts.
  const trialLine = billing ? trialSettingsLine(billing.trial, billing.subscribed) : null;
  // The subscription could not be read: the row says neither "active" nor the offer, and has the retry under it (12-31).
  const tierUnknown = billing?.unknown === true;
  // While it is still being read there is nothing to retry.
  const tierFailed = tierUnknown && !billing.reading;
  const proDescription = tierUnknown
    ? undefined
    : trialLine
    ? trialLine
    : billing?.isPro
    ? 'Aktív Pro előfizetés. Csomagok és visszaállítás.'
    : `Akcióterv, ${adsOn() ? 'reklámmentes használat, ' : ''}${PRO_SEARCH_AND_QUESTIONS}.`;
  const [loading, setLoading] = useState(true);
  // Round 6 item 9: the schedule could not be read; the block says so and no choice is saved over it.
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The schedule as it was read. */
  const loaded = useRef<ProfileSchedule | null>(null);
  const [selectedFrequency, setSelectedFrequency] = useState<SearchFrequency>('weekly');
  const [lastScanAt, setLastScanAt] = useState<string | null>(null);
  const [nextScanAt, setNextScanAt] = useState<string | null>(null);
  const [snackbarVisible, setSnackbarVisible] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Sign-out lives here, behind a confirmation (round 2, Lumen P2-8): on Home it was one tap next to the cog.
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [deleteWord, setDeleteWord] = useState('');
  const scrollRef = useRef<ScrollView>(null);
  const deleteFormRef = useRef<View>(null);
  useEffect(() => { if (deleteOpen) bringIntoView(deleteFormRef.current, scrollRef.current); }, [deleteOpen]);
  const [deleting, setDeleting] = useState(false);

  const isPro = Boolean(billing?.isPro);
  // Ellenőr #272 H1: the billing starts as "not Pro" and turns Pro only when RevenueCat answers (and stays "not Pro"
  // when it fails). The daily row is locked only once the billing has answered and says free; until then the stored
  // choice shows as it is.
  const dailyLocked = billing?.isLoading === false && !isPro && !tierUnknown;
  const shownFrequency = dailyLocked ? effectiveFrequency(selectedFrequency, false) : selectedFrequency;

  const showSnackbar = (message: string) => {
    setSnackbarMessage(message);
    setSnackbarVisible(true);
  };

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user?.id) {
        throw new Error('Nincs aktív felhasználói munkamenet.');
      }

      const { data, error } = await supabase
        .from('profiles')
        .select('search_frequency, last_scan_at, next_scan_at')
        .eq('id', session.user.id)
        .single();

      if (error) throw error;

      const profileSchedule = data as ProfileSchedule | null;
      loaded.current = profileSchedule;
      const fetchedFrequency = profileSchedule?.search_frequency ?? null;
      setSelectedFrequency(isSearchFrequency(fetchedFrequency) ? fetchedFrequency : 'weekly');
      setLastScanAt(profileSchedule?.last_scan_at ?? null);
      setNextScanAt(profileSchedule?.next_scan_at ?? null);
      setLoadFailed(false);
    } catch (err: unknown) {
      logger.error('SettingsScreen betöltési hiba:', getErrorMessage(err));
      setLoadFailed(true);
      showSnackbar(LOAD_FAILED);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // Round 12-18 (Lumen): the choice was lost without a word when the user left without pressing Mentés, while the
  // digest switch below saves at once. Now the choice saves itself, and a failed save puts the former one back.
  const chooseFrequency = async (next: SearchFrequency) => {
    if (loadFailed) {
      showSnackbar(LOAD_FAILED);
      return;
    }
    // The stored choice, not the one shown: only a tap on the weekly row turns a stored 'daily' into 'weekly', never
    // the screen by itself (Ellenőr #272 H1).
    if (saving || next === selectedFrequency) return;
    const before = selectedFrequency;
    setSaving(true);
    setSelectedFrequency(next);
    // Back to the loaded choice after a wrong tap: its coming scan stays where it was, not a week from now.
    const { search_frequency, next_scan_at } = loaded.current ?? {};
    const keepsScan = next === search_frequency && next_scan_at && new Date(next_scan_at) > new Date();
    const nextScan = keepsScan ? next_scan_at : computeNextScanAt(next);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user?.id) {
        throw new Error('Nincs aktív felhasználói munkamenet.');
      }

      const { error } = await supabase
        .from('profiles')
        .update({ search_frequency: next, next_scan_at: nextScan })
        .eq('id', session.user.id);

      if (error) throw error;

      setNextScanAt(nextScan);
      showSnackbar('Keresési ütemezés sikeresen mentve.');
    } catch (err: unknown) {
      logger.error('SettingsScreen mentési hiba:', getErrorMessage(err));
      setSelectedFrequency(before);
      showSnackbar('Nem sikerült menteni a beállításokat. Kérjük, próbáld újra később.');
    } finally {
      setSaving(false);
    }
  };

  // Google Play: in-app account deletion. The server removes only the JWT
  // user's own rows (delete-account Edge Function); the client just confirms,
  // calls it, and signs out. Nothing here takes a user id from the UI.
  const handleDeleteAccount = async () => {
    if (!isConfirmWord(deleteWord)) return;
    setDeleting(true);
    try {
      const { data, error } = await supabase.functions.invoke('delete-account', {
        body: { confirm: true },
      });
      if (error) throw error;
      if (!data?.deleted) throw new Error('A fiók törlése nem erősítődött meg.');
      // The Copilot history lives on the device only (AsyncStorage): it goes with the account, like at sign-out.
      try {
        await clearStoredChatHistory();
      } catch (e: unknown) {
        logger.error('SettingsScreen: a chat-előzmény törlése fióktörléskor nem sikerült:', getErrorMessage(e));
      }
      markAccountDeleted();
      await supabase.auth.signOut();
    } catch (err: unknown) {
      logger.error('SettingsScreen fióktörlési hiba:', getErrorMessage(err));
      showSnackbar('Nem sikerült törölni a fiókot. Kérjük, próbáld újra később.');
      setDeleting(false);
    }
  };

  const handleSignOut = async () => {
    setLoggingOut(true);
    // The local chat history first, so a failed network sign-out does not leave the old chat on the device.
    try {
      await clearStoredChatHistory();
    } catch (err: unknown) {
      logger.error('SettingsScreen: a chat-előzmény törlése kijelentkezéskor nem sikerült:', getErrorMessage(err));
    }
    await supabase.auth.signOut();
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={tokens.accentInk} />
        <Text style={styles.loadingText}>Beállítások betöltése...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, besideMenu && MENU_PAGE_HEADER]}>
        {besideMenu ? null : (
        <IconButton
          icon="arrow-left"
          size={24}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
          testID="settings-back-button"
          style={styles.iconTarget44}
          accessibilityLabel="Vissza a főoldalra"
        />
        )}
        <Text role="heading" aria-level={1} variant="titleLarge" style={styles.headerTitle}>
          {TAB_PAGE_HEADINGS.Settings}
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 32 + insets.bottom }]}
        testID="settings-scroll"
        ref={scrollRef}
      >
        <Card style={styles.card} mode="elevated">
          {/* Entry point to the paywall: until now it was reachable only through the
              Pro-gated action plan error (owner test 2026-09-25). */}
          <List.Item
            title="P-Search Pro"
            description={proDescription}
            {...ROW_LINES}
            left={(props) => <List.Icon {...props} icon="star" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => navigation.navigate('Paywall', { source: 'settings' })}
            accessibilityRole="button"
            accessibilityLabel={proDescription ? `P-Search Pro: ${proDescription}` : 'P-Search Pro'}
            testID="settings-pro-entry"
          />
          {tierFailed ? <Card.Content><RetryButton onRetry={billing.reload} testID="settings-tier-retry" /></Card.Content> : null}
        </Card>

        <Card style={styles.card} mode="elevated">
          {/* Card fa68ea84: the profile could be filled once and never corrected. */}
          <List.Item
            title="Cégprofil szerkesztése"
            description="Cégnév, adószám, TEÁOR, létszám, árbevétel, célok."
            {...ROW_LINES}
            left={(props) => <List.Icon {...props} icon="office-building-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => navigation.navigate('Onboarding', { edit: true })}
            accessibilityRole="button"
            accessibilityLabel="Cégprofil szerkesztése: Cégnév, adószám, TEÁOR, létszám, árbevétel, célok."
            testID="settings-profile-edit"
          />
        </Card>

        <Card style={styles.card} mode="elevated">
          <Card.Title
            title="Automatikus AI keresés"
            subtitle="Állítsd be, milyen gyakran keressünk új pályázatokat."
            {...CARD_LINES}
            // Card [J]: a 2-line subtitle no longer fits Card.Title's fixed 72 px row without padding.
            style={styles.cardTitle}
          />
          <Card.Content>
            {/* Round 2, Lumen P2-2: the row itself is the radio (role + checked state), the circle is only an icon.
                With a separate RadioButton inside, screen readers met an unnamed radio without its state. */}
            <View accessibilityRole="radiogroup" accessibilityLabel="Automatikus AI keresés gyakorisága">
              {frequencyOptions.map((option) => {
                const checked = shownFrequency === option.value;
                // Round 11-21: for a free account the daily row names the Pro and opens the paywall, it does not select.
                const proLocked = option.value === 'daily' && dailyLocked;
                const title = proLocked ? DAILY_PRO_LABEL : option.label;
                const description = proLocked ? DAILY_PRO_DESCRIPTION : option.description;
                return (
                  <List.Item
                    key={option.value}
                    title={title}
                    description={description}
                    {...ROW_LINES}
                    onPress={() => (proLocked ? navigation.navigate('Paywall') : void chooseFrequency(option.value))}
                    accessibilityRole="radio"
                    accessibilityState={{ checked }}
                    aria-checked={checked}
                    accessibilityLabel={`${title} ${description}`}
                    accessibilityHint={proLocked ? 'Megnyitja a Pro-előfizetés oldalát' : undefined}
                    testID={`frequency-${option.value}`}
                    left={(props) => (
                      <View aria-hidden importantForAccessibility="no-hide-descendants">
                        <List.Icon {...props} icon={checked ? 'radiobox-marked' : 'radiobox-blank'} color={checked ? tokens.accentInk : tokens.ink3} />
                      </View>
                    )}
                  />
                );
              })}
            </View>
          </Card.Content>
        </Card>

        <Surface style={styles.infoSurface} elevation={1}>
          <Text variant="titleMedium" style={styles.infoTitle}>
            Keresési állapot
          </Text>
          {loadFailed ? (
            <>
              <Text variant="bodyMedium" style={styles.infoValue}>
                Nem sikerült betölteni a keresési beállításokat.
              </Text>
              <Button mode="outlined" onPress={() => void loadSettings()} testID="settings-schedule-retry">
                Újra
              </Button>
            </>
          ) : (
            <>
              <View style={styles.infoRow}>
                <Text variant="bodyMedium" style={styles.infoLabel}>
                  Utolsó keresés
                </Text>
                <Text variant="bodyMedium" style={styles.infoValue}>
                  {formatScheduleDate(lastScanAt, 'Még nem futott')}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text variant="bodyMedium" style={styles.infoLabel}>
                  Következő keresés
                </Text>
                <Text variant="bodyMedium" style={styles.infoValue}>
                  {formatNextScan(nextScanAt)}
                </Text>
              </View>
            </>
          )}
        </Surface>

        {/* Round 6, item A: the weekly e-mail digest, opt-in (off by default). */}
        <DigestSwitch cardStyle={styles.card} />

        <Card style={styles.card} mode="elevated">
          <List.Item
            title="Adatvédelmi tájékoztató"
            description="Milyen adatot kezelünk, miért, és milyen jogaid vannak."
            {...ROW_LINES}
            left={(props) => <List.Icon {...props} icon="shield-account" />}
            right={(props) => <List.Icon {...props} icon="open-in-new" />}
            onPress={() => {
              Linking.openURL(PRIVACY_POLICY_URL).catch((err) => logger.error('Az adatvédelmi tájékoztató nem nyílt meg:', err));
            }}
            accessibilityRole="button"
            accessibilityLabel="Adatvédelmi tájékoztató: Milyen adatot kezelünk, miért, és milyen jogaid vannak. Megnyitás a böngészőben."
            testID="settings-privacy-entry"
          />
        </Card>

        <Card style={styles.card} mode="elevated" testID="logout-card">
          {!logoutOpen ? (
            <List.Item
              title="Kijelentkezés"
              description="Kilépés ebből a fiókból ezen az eszközön."
              {...ROW_LINES}
              left={(props) => (
                <View aria-hidden importantForAccessibility="no-hide-descendants">
                  <List.Icon {...props} icon="logout" />
                </View>
              )}
              onPress={() => setLogoutOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Kijelentkezés: Kilépés ebből a fiókból ezen az eszközön."
              testID="logout-open"
            />
          ) : (
            <Card.Content style={styles.logoutContent}>
              <Text variant="bodyMedium">Biztosan kijelentkezel?</Text>
              <View style={styles.dangerRow}>
                <Button mode="text" onPress={() => setLogoutOpen(false)} disabled={loggingOut} contentStyle={styles.target44} testID="logout-cancel">
                  Mégse
                </Button>
                <Button mode="contained" onPress={handleSignOut} loading={loggingOut} disabled={loggingOut} contentStyle={styles.target44} testID="logout-confirm">
                  Kijelentkezés
                </Button>
              </View>
            </Card.Content>
          )}
        </Card>

        <Card style={styles.dangerCard} mode="outlined" testID="delete-account-card">
          <Card.Title
            title="Fiók törlése"
            subtitle="Végleges: a cégprofil, a találatok, a tervek és a feltöltött dokumentumok adatai törlődnek."
            {...CARD_LINES}
            style={styles.dangerTitle}
          />
          <Card.Content>
            {/* Not known whether there is a purchase: the way to Play's own page stays, without saying that there is one. */}
            {(billing.purchaseOnRecord || tierUnknown) && (
              <View style={styles.proWarning} testID="delete-account-pro-warning">
                {billing.purchaseOnRecord ? (
                  <Text variant="bodyMedium" role="alert" style={styles.proWarningText}>
                    {DELETE_PRO_WARNING}
                  </Text>
                ) : tierFailed ? <RetryButton onRetry={billing.reload} testID="delete-account-tier-retry" /> : null}
                <Button
                  contentStyle={styles.target44}
                  mode="outlined"
                  icon="open-in-new"
                  onPress={() => { void Linking.openURL(PLAY_SUBSCRIPTIONS_URL); }}
                  accessibilityLabel={MANAGE_SUBSCRIPTION_LABEL}
                  style={styles.proWarningButton}
                  testID="delete-account-manage-subscription"
                >
                  {MANAGE_SUBSCRIPTION_LABEL}
                </Button>
              </View>
            )}
            {!deleteOpen ? (
              <Button
                contentStyle={styles.target44}
                mode="outlined"
                textColor={tokens.bad}
                onPress={() => setDeleteOpen(true)}
                accessibilityLabel="Fiók törlésének indítása"
                testID="delete-account-open"
              >
                Fiók törlése
              </Button>
            ) : (
              <View ref={deleteFormRef} testID="delete-account-form">
                <Text variant="bodyMedium" style={styles.dangerText}>
                  A megerősítéshez írd be: {DELETE_CONFIRM_WORD}
                </Text>
                <TextInput
                  mode="outlined"
                  value={deleteWord}
                  onChangeText={setDeleteWord}
                  autoCapitalize="characters"
                  placeholder={DELETE_CONFIRM_WORD}
                  accessibilityLabel="Törlés megerősítő szó"
                  testID="delete-account-word"
                  style={styles.dangerInput}
                />
                <View style={styles.dangerRow}>
                  <Button
                    contentStyle={styles.target44}
                    mode="text"
                    onPress={() => {
                      setDeleteOpen(false);
                      setDeleteWord('');
                    }}
                    disabled={deleting}
                    accessibilityLabel="Fiók törlésének elvetése"
                  >
                    Mégse
                  </Button>
                  <Button
                    contentStyle={styles.target44}
                    mode="contained"
                    buttonColor={tokens.bad}
                    onPress={handleDeleteAccount}
                    loading={deleting}
                    disabled={deleting || !isConfirmWord(deleteWord)}
                    accessibilityLabel="Fiók végleges törlése"
                    testID="delete-account-confirm"
                  >
                    Végleges törlés
                  </Button>
                </View>
              </View>
            )}
          </Card.Content>
        </Card>

        <Text variant="bodySmall" style={styles.versionText} testID="app-version" accessibilityLabel="Alkalmazás verziója">
          {`P-Search ${getAppVersionLabel()}`}
        </Text>
      </ScrollView>

      <Snackbar
        visible={snackbarVisible}
        onDismiss={() => setSnackbarVisible(false)}
        duration={3000}
      >
        {snackbarMessage}
      </Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  // Paper's Button is 40 px tall; 44 px is the smallest comfortable touch target (visual review 12-05).
  target44: {
    minHeight: 44,
  },
  // Paper's IconButton box is 40 px; 44 px is the smallest comfortable touch target (visual review 12-05).
  iconTarget44: {
    width: 44,
    height: 44,
  },
  cardTitle: {
    paddingVertical: 8,
  },
  container: {
    flex: 1,
    backgroundColor: tokens.bg,
  },
  centerContainer: {
    flex: 1,
    padding: 20,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: tokens.bg,
  },
  loadingText: {
    marginTop: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    ...PAGE_HEADER,
    marginBottom: 8,
  },
  headerTitle: {
    flex: 1,
    color: tokens.heading,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  card: {
    marginBottom: 16,
  },
  infoSurface: {
    padding: 16,
    borderRadius: 12,
    backgroundColor: tokens.surface,
    marginBottom: 24,
  },
  infoTitle: {
    fontWeight: 'bold',
    color: tokens.heading,
    marginBottom: 12,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  infoLabel: {
    color: tokens.ink2,
  },
  infoValue: {
    flex: 1,
    textAlign: 'right',
    fontWeight: '600',
    color: tokens.ink,
    marginLeft: 16,
  },
  // the "Pro is still billed" note in the delete card: amber of a warning, AA (#5D4037 on #FFF8E1)
  proWarning: {
    backgroundColor: tokens.warnSoft,
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  proWarningText: {
    color: tokens.warn,
  },
  proWarningButton: {
    marginTop: 8,
    alignSelf: 'flex-start',
  },
  dangerCard: {
    marginTop: 24,
    borderColor: tokens.bad,
  },
  // Paper gives the title no space of its own: with the text on three lines (a phone) the title stood on the card's
  // border and the text on the button (0 and 1 px at 360 px; round 12-31).
  dangerTitle: {
    paddingVertical: 12,
  },
  dangerText: {
    color: tokens.bad,
    marginBottom: 8,
  },
  dangerInput: {
    marginBottom: 12,
  },
  logoutContent: {
    paddingTop: 16,
    gap: 8,
  },
  dangerRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  versionText: {
    textAlign: 'center',
    // Round 2 (Lumen P2-7): #888888 was 3.25:1 on the #F5F5F5 page.
    color: tokens.ink3,
    marginTop: 24,
  },
});
