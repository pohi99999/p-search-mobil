import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Icon, IconButton, Text, TouchableRipple } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBilling } from '../context/BillingContext';
import { useProfile } from '../context/ProfileContext';
import { useFollowed } from '../hooks/useFollowed';
import type { MatchWithGrant } from '../hooks/useHomeData';
import { FREE_FOLLOW_LIMIT, sortByDeadline, unfollowGrant, type FollowedGrant } from '../lib/followedGrants';
import { deadlineChangeLine, grantDeadline } from '../lib/grantSchedule';
import { fetchGrantWindows, type GrantWindow } from '../lib/grantWindows';
import { isListedOnly } from '../lib/listedGrant';
import { LOAD_RETRY_LABEL } from '../lib/loadRetry';
import { supabase } from '../lib/supabase';
import { withWindows } from '../lib/withWindows';
import { logger } from '../utils/logger';
import type { FollowedGrantsScreenProps } from '../types/navigation';
import { BRAND_BLUE } from '../config/brand';
import { TAB_PAGE_HEADINGS } from '../config/screenTitles';
import { tokens } from '../config/tokens';
import { MENU_PAGE_HEADER } from '../components/SideMenu';
import { useLayoutMode } from '../lib/layoutMode';

export const FOLLOWED_TITLE = TAB_PAGE_HEADINGS.FollowedGrants;
export const FOLLOWED_EMPTY =
  'Még nem követsz pályázatot. Egy pályázat részleteinél a „Követem” gombbal veheted fel, és itt látod, mennyi idő van a beadásig.';
/** Round 6 (P2-4): the way on from the empty list. */
export const FOLLOWED_EMPTY_ACTION = 'Vissza a találatokhoz';
export const followedCountLine = (n: number, isPro: boolean) =>
  isPro ? `${n} követett pályázat` : `${n} / ${FREE_FOLLOW_LIMIT} követett pályázat (ingyenes fiók)`;
export const CLOSED_AT_SOURCE = 'A kiírás lezárult a forrásnál';

type GrantRow = MatchWithGrant['grants'] & { source_closed_at?: string | null };

/**
 * Round 11-21 (#5): the grants the user follows, the nearest deadline first. The stored matches open the detail view;
 * each grant's deadline and closed state are read again from the grants table, so the countdown is today's.
 */
export function FollowedGrantsScreen({ navigation }: FollowedGrantsScreenProps) {
  const insets = useSafeAreaInsets();
  const besideMenu = useLayoutMode() === 'wide';
  const { profile, loading: profileLoading, failed: profileFailed, refreshProfile } = useProfile();
  const { isPro } = useBilling();
  const userId = profile?.user_id;
  const { followed, loaded, failed, retrying, retry } = useFollowed(userId);
  const [fresh, setFresh] = useState<Record<string, GrantRow>>({});
  const [windows, setWindows] = useState<GrantWindow[]>([]);

  const ids = useMemo(() => followed.map((f) => f.grantId).sort().join(','), [followed]);
  useEffect(() => {
    if (!ids) return;
    let alive = true;
    void (async () => {
      try {
        const [{ data, error }, read] = await Promise.all([
          supabase.from('grants').select('*').in('id', ids.split(',')),
          fetchGrantWindows(),
        ]);
        if (error) throw error;
        if (!alive) return;
        setWindows(read);
        const byId: Record<string, GrantRow> = {};
        for (const g of (data ?? []) as GrantRow[]) byId[g.id] = g;
        setFresh(byId);
      } catch (err) {
        // The stored copy stays on screen; the countdown is then as of the day it was followed.
        logger.warn('A követett pályázatok frissítése nem sikerült:', err);
      }
    })();
    return () => {
      alive = false;
    };
  }, [ids]);

  const items: FollowedGrant[] = useMemo(
    () =>
      sortByDeadline(
        followed.map((f) => {
          const row = fresh[f.grantId];
          // The stored copy already carries the windows of the day it was followed; a fresh row gets today's.
          return row ? { ...f, match: { ...f.match, grants: withWindows({ ...f.match.grants, ...row }, windows) } } : f;
        }),
      ),
    [followed, fresh, windows],
  );

  // "Még nem követsz pályázatot" is said only of a list that was read (the read-error list of 2026-12-30, items 2 and 3). The list
  // belongs to the company's user, so with the company's own read failed it is that one that is asked for again. An account
  // without a company follows nothing.
  const none: 'reading' | 'failed' | 'empty' =
    userId
      ? !loaded || retrying ? 'reading' : failed ? 'failed' : 'empty'
      : profileLoading ? 'reading' : profileFailed ? 'failed' : 'empty';
  const retryButton = (
    <Button
      mode="contained"
      onPress={() => { if (userId) retry(); else void refreshProfile(); }}
      loading={retrying}
      disabled={retrying}
      style={styles.retry}
      contentStyle={styles.emptyButtonContent}
      testID="followed-retry"
    >
      {LOAD_RETRY_LABEL}
    </Button>
  );

  const renderItem = ({ item }: { item: FollowedGrant }) => {
    const grant = item.match.grants as GrantRow | undefined;
    const title = grant?.title || 'Ismeretlen pályázat';
    const deadline = grantDeadline(grant);
    const closed = !!grant?.source_closed_at;
    const changed = closed || deadline.tone === 'expired' ? null : deadlineChangeLine(grant, item.followedAt);
    return (
      <Card style={styles.card} mode="elevated">
        <View style={styles.row}>
          <TouchableRipple
            // Followed from the full list: a search may have found it since, so the details look for its match first.
            onPress={() => navigation.navigate('GrantDetail', { match: isListedOnly(item.match) ? item.match.id : item.match })}
            style={styles.open}
            accessibilityRole="button"
            accessibilityHint="Megnyitja a részleteket"
            testID="followed-open"
          >
            <View>
              <Text variant="titleMedium" numberOfLines={3} style={styles.title}>
                {title}
              </Text>
              <Text variant="labelLarge" style={[styles.deadline, deadlineStyles[closed ? 'expired' : deadline.tone]]} testID="followed-deadline">
                {closed ? CLOSED_AT_SOURCE : deadline.label}
              </Text>
              {changed ? (
                <Text variant="bodyMedium" style={styles.changed} testID="followed-changed">
                  {changed}
                </Text>
              ) : null}
            </View>
          </TouchableRipple>
          <IconButton
            icon="bookmark-remove"
            size={24}
            onPress={() => {
              if (userId) void unfollowGrant(userId, item.grantId);
            }}
            accessibilityLabel={`Követés leállítása: ${title}`}
            testID="followed-remove"
            style={styles.iconTarget44}
          />
        </View>
      </Card>
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, besideMenu && MENU_PAGE_HEADER]}>
        {besideMenu ? null : (
        <IconButton
          icon="arrow-left"
          size={24}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
          accessibilityLabel="Vissza"
          testID="followed-back-button"
          style={styles.iconTarget44}
        />
        )}
        <Text role="heading" aria-level={1} variant="titleLarge" style={styles.headerTitle}>
          {FOLLOWED_TITLE}
        </Text>
      </View>
      {items.length === 0 && none !== 'empty' ? (
        <View style={styles.empty}>
          {none === 'failed' ? retryButton : <ActivityIndicator size="large" color={tokens.accentInk} testID="followed-reading" />}
        </View>
      ) : items.length === 0 ? (
        // Round 6 (Lumen P2-4): the empty list had only a line of text, and no way on but the back arrow.
        <View style={styles.empty}>
          <View style={styles.emptyIcon}>
            <Icon source="bookmark-outline" size={40} color={tokens.heading} />
          </View>
          <Text variant="bodyLarge" style={styles.emptyText} testID="followed-empty">
            {FOLLOWED_EMPTY}
          </Text>
          <Button
            mode="outlined"
            icon="magnify"
            // BRAND_BLUE: 5.27:1 on this #f5f5f5 page (the old #1976D2 was 4.22:1 here).
            textColor={BRAND_BLUE}
            onPress={() => navigation.navigate('Home')}
            style={styles.emptyButton}
            contentStyle={styles.emptyButtonContent}
            testID="followed-empty-home"
          >
            {FOLLOWED_EMPTY_ACTION}
          </Button>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(f) => f.grantId}
          renderItem={renderItem}
          ListHeaderComponent={
            // What the device kept may not be all of them, so it is not counted.
            failed ? retryButton : (
              <Text variant="bodySmall" style={styles.count} testID="followed-count">
                {followedCountLine(items.length, isPro)}
              </Text>
            )
          }
          contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Paper's IconButton box is 40 px; 44 px is the smallest comfortable touch target (visual review 12-05).
  iconTarget44: {
    width: 44,
    height: 44,
  },
  container: { flex: 1, backgroundColor: tokens.bg },
  header: { flexDirection: 'row', alignItems: 'center', padding: 8, backgroundColor: tokens.surface, elevation: 2, marginBottom: 8 },
  // Round 6 (Lumen P2-4): the same heading as the detail and the settings screens (navy, bold; #1A237E is 13.24:1 on white).
  headerTitle: { flex: 1, fontWeight: 'bold', color: tokens.heading },
  card: { marginHorizontal: 16, marginVertical: 6, backgroundColor: tokens.surface },
  row: { flexDirection: 'row', alignItems: 'center' },
  open: { flex: 1, padding: 16, borderTopLeftRadius: 12, borderBottomLeftRadius: 12 },
  title: { marginBottom: 6 },
  deadline: { fontWeight: 'bold' },
  changed: { marginTop: 4, color: tokens.accentInk },
  // #555555 on #f5f5f5: 6.8:1.
  count: { color: tokens.ink2, marginHorizontal: 16, marginBottom: 4 },
  empty: { flex: 1, padding: 24, justifyContent: 'center', alignItems: 'center' },
  emptyIcon: { marginBottom: 12 },
  emptyText: { textAlign: 'center', color: tokens.ink2, maxWidth: 420 },
  emptyButton: { marginTop: 20 },
  emptyButtonContent: { minHeight: 44 },
  retry: { alignSelf: 'center', backgroundColor: tokens.fill, borderRadius: 8, marginHorizontal: 16, marginVertical: 8 },
});

// The deadline colours of MatchCard ([A]).
const deadlineStyles = StyleSheet.create({
  expired: { color: tokens.bad },
  soon: { color: tokens.warn },
  normal: { color: tokens.ink2 },
  unknown: { color: tokens.ink3, fontWeight: 'normal' },
});
