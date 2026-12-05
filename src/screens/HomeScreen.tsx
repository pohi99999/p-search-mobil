import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ActivityIndicator, FlatList, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Text, AnimatedFAB, Button } from 'react-native-paper';
import { BRAND_BLUE } from '../config/brand';

import { AdBanner } from '../components/AdBanner';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TesterProgress } from '../components/TesterProgress';
import { HomeListHeader } from '../components/HomeListHeader';
import { SearchAnnouncer } from '../components/SearchSummary';
import { AppearIn, APPEAR_MAX_STEPS } from '../components/AppearIn';
import { showTesterProgress } from '../config/env';

import { RootStackNavigationProp } from '../types/navigation';
import { useHomeData, MatchWithGrant } from '../hooks/useHomeData';
import { HomeEmptyState, type HomeEmptyStateKind } from '../components/HomeEmptyState';
import { HomeLoadError } from '../components/HomeLoadError';
import { missingProfileFields } from '../lib/profileCompleteness';
import { MatchCard } from '../components/MatchCard';
import { splitFreshAndStale } from '../lib/matchStatus';
import { HomeStatusHeader } from '../components/HomeStatusHeader';
import { HomeHeaderActions } from '../components/HomeHeaderActions';
import { useHomeStatus } from '../hooks/useHomeStatus';
import { isNewMatch } from '../lib/seenMatches';
import { MatchListControls } from '../components/home/MatchListControls';
import { sortMatches, kindOptions, filterByKind, type MatchSort } from '../lib/matchSort';
import type { GrantKind } from '../lib/grantKind';
import { useLayoutMode } from '../lib/layoutMode';
import { tokens } from '../config/tokens';
import { GrantDetailView } from './GrantDetailScreen';
import { useBilling } from '../context/BillingContext';
import { trialCountdown } from '../lib/trialCountdown';
import { TrialCountdownCard } from '../components/TrialCountdownCard';

/** FAB labels; the searching one must not be wider than the idle one (see the FAB below). */
export const FAB_IDLE_LABEL = 'Új AI-keresés';
export const FAB_SEARCHING_LABEL = 'Keresés…';
/** Card 4762e3d7: the collapsed section of the matches an earlier search found. */
export const staleSectionLabel = (n: number) => `Korábbi találatok (${n})`;
/** Ellenőr J3: the round search button's column, 56 px wide plus its 16 px margin. */
export const STALE_TOGGLE_GUTTER = 72;

export function HomeScreen({ navigation }: { navigation: RootStackNavigationProp }) {
  const billing = useBilling();
  const {
    loading,
    loadError,
    searching,
    lastSearch,
    hasSearched,
    profile,
    matches,
    isPro,
    fetchData,
    retryLoad,
    handleNewSearch
  } = useHomeData(navigation);

  // Card bc8e4135 (owner decision 2026-10-04): no ad inside the list, only the bottom banner.
  const insets = useSafeAreaInsets();
  const [bannerHeight, setBannerHeight] = useState(0);
  // The FAB sits above the bottom banner when it is shown, else above the navigation-bar inset.
  // Feature 5: in the compact layout the tab bar sits under this screen and takes the inset (withTabBar).
  const mode = useLayoutMode();
  const compact = mode === 'compact';
  const fabBottom = (bannerHeight > 0 ? bannerHeight : compact ? 0 : insets.bottom) + 4;

  // vc23 (Lumen L3): a finished search scrolls the list to the top, where its summary line is.
  const listRef = useRef<FlatList<MatchWithGrant>>(null);
  useEffect(() => {
    if (lastSearch) listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [lastSearch]);

  // Card 4762e3d7: collapsed by default; open when there is nothing fresh, so the list is never just a header.
  const [staleOpen, setStaleOpen] = useState<boolean | null>(null);

  // UX round 2026-12-03 (Lumen #3): the order and the kind filter of the fresh matches, on the device.
  const [sort, setSort] = useState<MatchSort>('recommended');
  const [kind, setKind] = useState<GrantKind | null>(null);
  // Feature 6 (12-05): on a wide web window the details of the picked card show beside the list.
  const [picked, setPicked] = useState<{ id: string; rank: number } | null>(null);

  // UX round 2026-12-03 (Lumen #5): the round search button stood on the card text (measured: 2-6 text lines under it at
  // 360-412 px). With a list, the search is a button in the list header now; the round button shows only while the
  // user scrolls back up in a long list (the header is out of reach then), and never at rest at the top.
  const [fabShown, setFabShown] = useState(false);
  const lastOffset = useRef(0);
  const onListScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const dy = y - lastOffset.current;
    if (y < 120 || dy > 8) setFabShown(false);
    else if (dy < -8) setFabShown(true);
    lastOffset.current = y;
  };

  // Round 11-21 (#2, #4): the matches since the previous visit, and how fresh the grant list is. The freshness is read
  // again whenever the match list changes (a reload or a finished search).
  const { previousVisit, freshness } = useHomeStatus(profile?.user_id, matches);

  // Card [D]: which empty state; a search running wins over the other two.
  // UX round 2026-12-03 (Lumen #5): a search that just finished counts too. The profile's last_scan_at (hasSearched) can
  // come later than the search's own result; the screen reader heard "Lefuttattuk a keresést" while the card said
  // "Még nem kerestünk a cégednek" (measured in the mock mode).
  const emptyKind: HomeEmptyStateKind = searching ? 'searching' : hasSearched || Boolean(lastSearch) ? 'none' : 'never';
  // A failed reload keeps a list already on the screen. With nothing to show, the failure is named, and the search
  // button goes: it would start an AI search, or send a user whose profile was not read to the Onboarding.
  const failedKind = matches.length === 0 ? loadError : null;

  // vc23 (Lumen L3): the web screen reader hears the search result through this live region. It is the first child of
  // the same fragment in both returns, so React keeps the one DOM node: the reload after a search shows the spinner
  // branch for a moment, and a region re-created with its text already in it is not announced (measured on web).
  const announcer = <SearchAnnouncer result={lastSearch} />;

  if (loading) {
    return (
      <>
        {announcer}
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={BRAND_BLUE} />
          <Text style={styles.loadingText}>Adataid betöltése...</Text>
        </View>
      </>
    );
  }

  const renderCard = (item: MatchWithGrant, index: number) => (
    <MatchCard
      item={item}
      rank={index + 1}
      isNew={isNewMatch(item, previousVisit)}
      onPress={() => (split ? setPicked({ id: item.id, rank: index + 1 }) : navigation.navigate('GrantDetail', { match: item, rank: index + 1 }))}
      selected={split && item.id === shownItem?.id}
    />
  );
  // vc23 (Lumen L3): the first cards come in one after the other; the rest (and the stale ones) appear as they are,
  // so scrolling a long list never waits for an entrance.
  const renderItem = ({ item, index }: { item: MatchWithGrant; index: number }) =>
    index <= APPEAR_MAX_STEPS ? <AppearIn index={index}>{renderCard(item, index)}</AppearIn> : renderCard(item, index);

  // Card 4762e3d7: the stale matches go under one collapsed header below the fresh ones; their rank continues the list.
  const { fresh: freshAll, stale } = splitFreshAndStale(matches);
  const kinds = kindOptions(freshAll);
  // A filter for a kind no longer on the list (after a new search) is dropped, so the list is never empty by a filter.
  const activeKind = kind !== null && kinds.some((k) => k.kind === kind) ? kind : null;
  const fresh = sortMatches(filterByKind(freshAll, activeKind), sort);
  const staleExpanded = staleOpen ?? fresh.length === 0;
  // Feature 6: list and details side by side from 1024 px (web). Until a card is picked the first one shows; a pick
  // that left the list (a new search, a filter) falls back to the first one too.
  const split = mode === 'wide' && !failedKind && matches.length > 0;
  const pickedItem = picked ? [...fresh, ...stale].find((m) => m.id === picked.id) : undefined;
  const shownItem = pickedItem ?? fresh[0] ?? stale[0];
  const detailPane = split && shownItem ? (
    <View style={styles.detailPane} testID="home-detail-pane">
      <GrantDetailView
        key={shownItem.id}
        match={shownItem}
        rank={pickedItem && picked ? picked.rank : 1}
        navigation={navigation}
        embedded
        trackOpen={Boolean(pickedItem)}
      />
    </View>
  ) : null;
  // Péter's test 2026-11-07: pinned above the list, the card took the phone's height from the matches. It scrolls away now.
  const testerProgress = showTesterProgress() ? <TesterProgress /> : null;
  const newCount = matches.filter((m) => isNewMatch(m, previousVisit)).length;
  // Feature 1 (Péter 20014): how many days of the Pro trial are left; from 3 days and after the end, a button to Pro.
  const countdown = trialCountdown(billing.trial, billing.subscribed);
  // vc23: one header component (Lumen L3 + Kenshin #2/#4): tester card, the last search's summary, the status lines.
  const listHeader = (
    <HomeListHeader showTester={showTesterProgress()} lastSearch={lastSearch}>
      {countdown ? (
        <TrialCountdownCard countdown={countdown} onPro={() => navigation.navigate('Paywall', { source: 'trial_countdown' })} />
      ) : null}
      <HomeStatusHeader newCount={newCount} freshness={freshness} />
      {freshAll.length > 0 ? (
        <MatchListControls
          shown={fresh.length}
          total={freshAll.length}
          sort={sort}
          onSort={setSort}
          kinds={kinds}
          kind={activeKind}
          onKind={setKind}
          onSearch={() => void handleNewSearch()}
          searching={Boolean(searching)}
        />
      ) : null}
    </HomeListHeader>
  );
  const staleSection = stale.length === 0 ? null : (
    <View style={styles.staleSection} testID="home-stale-section">
      <Button
        mode="text"
        icon={staleExpanded ? 'chevron-up' : 'chevron-down'}
        contentStyle={styles.staleToggleContent}
        style={styles.staleToggle}
        onPress={() => setStaleOpen(!staleExpanded)}
        accessibilityRole="button"
        accessibilityState={{ expanded: staleExpanded }}
        accessibilityLabel={`${staleSectionLabel(stale.length)}, ${staleExpanded ? 'összecsukás' : 'kibontás'}`}
        testID="home-stale-toggle"
      >
        {staleSectionLabel(stale.length)}
      </Button>
      {staleExpanded &&
        stale.map((item, i) => (
          <React.Fragment key={item.id}>{renderCard(item, fresh.length + i)}</React.Fragment>
        ))}
    </View>
  );

  return (
    <>
    {announcer}
    <View style={styles.container}>
      <View style={styles.header}>
        <Text role="heading" aria-level={1} variant="titleMedium" style={styles.headerTitle}>
          Üdv, {profile?.company_name || 'Partnerünk'}! {isPro && '⭐ PRO'}
        </Text>
        {/* Round 6 (P1-3): labelled, 48 px tall, under the greeting. Round 11-21 (#5): the followed grants.
            Feature 5 (12-05): on a phone the bottom tab bar has these, so the row shows on a wide screen only. */}
        {compact ? null : (
        <HomeHeaderActions
          actions={[
            { icon: 'bookmark-multiple', label: 'Saját pályázataim', accessibilityLabel: 'Saját pályázataim', onPress: () => navigation.navigate('FollowedGrants'), testID: 'home-followed-button' },
            { icon: 'file-document-plus', label: 'Dokumentumok', accessibilityLabel: 'Pénzügyi dokumentumok feltöltése', onPress: () => navigation.navigate('DocumentUpload'), testID: 'home-document-upload-button' },
            { icon: 'cog', label: 'Beállítások', accessibilityLabel: 'Beállítások megnyitása', onPress: () => navigation.navigate('Settings'), testID: 'home-settings-button' },
          ]}
        />
        )}
      </View>
      
      {failedKind ? (
        <>
          {testerProgress}
          <View style={styles.emptyContainer}>
            <HomeLoadError kind={failedKind} onRetry={() => void retryLoad()} />
          </View>
        </>
      ) : matches.length === 0 ? (
        <>
          {testerProgress}
          <View style={styles.emptyContainer}>
            <HomeEmptyState
              kind={emptyKind}
              profileIncomplete={missingProfileFields(profile).length > 0}
              onSearch={handleNewSearch}
              onEditProfile={() => navigation.navigate('Onboarding', { edit: true })}
              lastSearch={lastSearch}
            />
          </View>
        </>
      ) : (
        <View style={split ? styles.split : styles.single}>
        <FlatList<MatchWithGrant>
          style={split ? styles.listPane : undefined}
          data={fresh}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          ref={listRef}
          ListHeaderComponent={listHeader}
          ListFooterComponent={staleSection}
          contentContainerStyle={[styles.listContent, { paddingBottom: 80 + fabBottom }]}
          refreshing={loading}
          onRefresh={fetchData}
          onScroll={onListScroll}
          scrollEventThrottle={32}
        />
        {detailPane}
        </View>
      )}

      {failedKind ? null : (
        // On a list always the round icon (Péter's test 2026-11-07, P2-3: the wide label sat on "Részletek"); MatchCard
        // keeps its buttons out of this column. The label comes back while a search runs and on the empty screen.
        <AnimatedFAB
          // While searching (Péter 10518): Paper's disabled FAB ignores `color` and greys the label out
          // (onSurfaceDisabled on surfaceDisabled), so the button stays enabled-looking and ignores presses instead.
          // The label must stay short: with iconMode="static" Paper places it at right = textWidth - 56 + 16, so a
          // label wider than ~112 px starts left of the button (measured on web: "Keresés folyamatban..." is 148 px
          // and ran 38 px out). The full sentence is in the accessibility label.
          icon={searching ? 'progress-clock' : 'magnify'}
          // Card [I]: the MD3 default label colour (onPrimaryContainer #21005D) on our blue was 3.73:1; white is 4.60:1.
          color={tokens.onFill}
          style={[styles.fab, { bottom: fabBottom }, split && styles.fabInList]}
          testID="new-search-fab"
          label={searching ? FAB_SEARCHING_LABEL : FAB_IDLE_LABEL}
          extended={matches.length === 0 || Boolean(searching)}
          visible={matches.length === 0 || Boolean(searching) || fabShown}
          animateFrom="right"
          iconMode="static"
          onPress={() => { if (!searching) void handleNewSearch(); }}
          accessibilityLabel={searching ? 'Keresés folyamatban' : 'Új AI keresés indítása'}
          accessibilityState={{ busy: Boolean(searching), disabled: Boolean(searching) }}
        />
      )}
      
      <AdBanner onHeightChange={setBannerHeight} bottomInset={!compact} />
    </View>
    </>
  );
}

/** Feature 6: the list column's width on a wide window; the details take the rest (up to WIDE_MAX_WIDTH in all). */
export const LIST_PANE_WIDTH = 480;

const styles = StyleSheet.create({
  single: {
    flex: 1,
  },
  split: {
    flex: 1,
    flexDirection: 'row',
  },
  listPane: {
    width: LIST_PANE_WIDTH,
    flexGrow: 0,
    flexShrink: 0,
  },
  detailPane: {
    flex: 1,
    borderLeftWidth: 1,
    borderLeftColor: tokens.line,
  },
  // The round search button stays in the list column, so it never covers the details.
  fabInList: {
    right: undefined,
    left: LIST_PANE_WIDTH - 56 - 32, // the FAB's own 16 px margin on both sides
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
  emptyContainer: {
    flex: 1,
    padding: 20,
    justifyContent: 'center',
  },
  // Round 6 (P1-3): the greeting on its own line, the labelled actions under it.
  header: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    backgroundColor: tokens.surface,
    elevation: 2,
    marginBottom: 8,
  },
  headerTitle: {},
  listContent: {
    paddingBottom: 80,
  },
  staleSection: {
    marginTop: 8,
  },
  // Ellenőr J3 (after #263): the full-width toggle slid under the round search button while scrolling. It keeps out of
  // the button's column (56 px + 16 px margin), like MatchCard's actions (SEARCH_BUTTON_GUTTER).
  staleToggle: {
    marginRight: STALE_TOGGLE_GUTTER,
  },
  staleToggleContent: {
    // the chevron after the label, the whole row a 48 dp touch target
    flexDirection: 'row-reverse',
    minHeight: 48,
  },
  fab: {
    position: 'absolute',
    margin: 16,
    right: 0,
    backgroundColor: tokens.fill,
  },
});
