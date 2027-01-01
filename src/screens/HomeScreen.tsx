import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ActivityIndicator, FlatList, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { BRAND_BLUE } from '../config/brand';

import { AdBanner } from '../components/AdBanner';
import { SearchAnnouncer } from '../components/SearchSummary';
import { AppearIn, APPEAR_MAX_STEPS } from '../components/AppearIn';
import { showTesterProgress } from '../config/env';

import { RootStackNavigationProp, type RootStackParamList } from '../types/navigation';
import { useHomeData, MatchWithGrant } from '../hooks/useHomeData';
import { HomeEmptyState, type HomeEmptyStateKind } from '../components/HomeEmptyState';
import { HomeLoadError } from '../components/HomeLoadError';
import { missingProfileFields } from '../lib/profileCompleteness';
import { MatchCard } from '../components/MatchCard';
import { splitFreshAndStale } from '../lib/matchStatus';
import { useHiddenMatches } from '../hooks/useHiddenMatches';
import { HiddenMatchRow } from '../components/home/HiddenMatchRow';
import { CollapsedSection } from '../components/home/CollapsedSection';
import { HomeTopBar } from '../components/home/HomeTopBar';
import { AllGrantsLink } from '../components/AllGrantsLink';
import { HomeStatusLine } from '../components/home/HomeStatusLine';
import { SearchFunnel } from '../components/home/SearchFunnel';
import { nearestDeadlineDays } from '../lib/homeSummary';
import { searchFunnel } from '../lib/searchFunnel';
import { searchesLeft } from '../lib/planLimits';
import { groupHeaderFor } from '../lib/timeline';
import { TimelineGroupHeader, TIMELINE_LINE_X } from '../components/home/TimelineGroupHeader';
import { SideMenuLayout } from '../components/SideMenu';
import { useHomeStatus } from '../hooks/useHomeStatus';
import { useTesterDays } from '../hooks/useTesterDays';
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
import { useActionPlan } from '../hooks/useActionPlan';
import { nextPlanStep } from '../lib/nextPlanStep';
import { NextStepCard } from '../components/home/NextStepCard';

/** Card 4762e3d7: the collapsed section of the matches an earlier search found. */
export const staleSectionLabel = (n: number) => `Korábbi találatok (${n})`;
/** Round 12-10: the collapsed section of the matches marked "Nem releváns". */
export const hiddenSectionLabel = (n: number) => `Elrejtettek (${n})`;

export function HomeScreen({ navigation, route }: { navigation: RootStackNavigationProp; route?: { params?: RootStackParamList['Home'] } }) {
  const billing = useBilling();
  const {
    loading,
    loadError,
    searching,
    lastSearch,
    hasSearched,
    resultsOutdated,
    profile,
    userProfile,
    matches,
    isPro,
    fetchData,
    retryLoad,
    handleNewSearch
  } = useHomeData(navigation, Boolean(route?.params?.search));

  // The side menu's search, asked for while one is running: that one is enough, so none is queued after it.
  const droppedSearch = route?.params?.search === 'idle' && Boolean(searching);
  useEffect(() => {
    if (droppedSearch) navigation.setParams({ search: undefined });
  }, [droppedSearch, navigation]);

  // Card bc8e4135 (owner decision 2026-10-04): no ad inside the list, only the bottom banner.
  // Feature 5: in the compact layout the tab bar sits under this screen and takes the inset (withTabBar).
  const mode = useLayoutMode();
  const compact = mode === 'compact';

  // vc23 (Lumen L3): a finished search scrolls the list to the top, where its numbers are; a starting one too (A4).
  const listRef = useRef<FlatList<MatchWithGrant>>(null);
  useEffect(() => {
    if (lastSearch) listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [lastSearch]);
  useEffect(() => {
    if (searching) listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [searching]);

  // Card 4762e3d7: collapsed by default; open when there is nothing fresh, so the list is never just a header.
  const [staleOpen, setStaleOpen] = useState<boolean | null>(null);

  // Round 12-10 (Péter): a match marked "Nem releváns" is not on the list, and no number counts it.
  const { listed, visible, hidden, isHidden } = useHiddenMatches(matches);
  const [hiddenOpen, setHiddenOpen] = useState(false);

  // UX round 2026-12-03 (Lumen #3): the order and the kind filter of the fresh matches, on the device.
  // "B) Idővonal" (Péter 20098): the deadline order is the timeline, so it is the default now.
  const [sort, setSort] = useState<MatchSort>('deadline');
  const [kind, setKind] = useState<GrantKind | null>(null);
  // Feature 6 (12-05): on a wide web window the details of the picked card show beside the list.
  const [picked, setPicked] = useState<{ id: string; rank: number } | null>(null);

  // "B) Idővonal" (Péter 20098, 12-05): the new search is the top bar's button. The round floating button is gone: it
  // stood on the cards' buttons (UX round 2026-12-03, Lumen #5) and, on a wide screen, came last in the Tab order (#333).
  const startSearch = () => { if (!searching) void handleNewSearch(); };

  // Round 11-21 (#2, #4): the matches since the previous visit, and how fresh the grant list is. The freshness is read
  // again whenever the match list changes (a reload or a finished search).
  const { previousVisit, freshness } = useHomeStatus(profile?.user_id, matches);

  // Round 2026-12-29 (P3): the plans and their steps, as the plan screen reads them, for the step to do next. Read
  // again quietly when the screen comes back to the front: a step ticked on the plan screen changes which one is next.
  const { plans, tasks: planTasks, refreshQuietly: rereadPlans } = useActionPlan(profile?.id);
  useEffect(() => navigation.addListener?.('focus', () => { void rereadPlans(); }), [navigation, rereadPlans]);
  const testerDays = useTesterDays(showTesterProgress());

  // Card [D]: which empty state; while a search runs the funnel stands in its place (A4).
  // UX round 2026-12-03 (Lumen #5): a search that just finished counts too. The profile's last_scan_at (hasSearched) can
  // come later than the search's own result; the screen reader heard "Lefuttattuk a keresést" while the card said
  // "Még nem kerestünk a cégednek" (measured in the mock mode).
  const emptyKind: HomeEmptyStateKind = hasSearched || Boolean(lastSearch) ? 'none' : 'never';
  // A failed reload keeps a list already on the screen. With nothing to show, the failure is named, and the search
  // button goes: it would start an AI search, or send a user whose profile was not read to the Onboarding.
  const failedKind = matches.length === 0 ? loadError : null;

  // vc23 (Lumen L3): the web screen reader hears the search result through this live region. It is the first child of
  // the same fragment in both returns, so React keeps the one DOM node: the reload after a search shows the spinner
  // branch for a moment, and a region re-created with its text already in it is not announced (measured on web).
  const announcer = <SearchAnnouncer result={lastSearch} />;

  // The reload at the end of a search keeps the screen: the funnel goes from "running" to the numbers without the
  // full-screen spinner between them.
  // On a wide window the side menu has the name, the search and the ways to the other screens (round 12-10), in both
  // returns at the same place, so it stays while the list loads. In a browser the list keeps its place in the tree when
  // the window crosses the limit, so it stays where it was scrolled to.
  const beside = (page: React.ReactElement) => compact && Platform.OS !== 'web' ? page : (
    <SideMenuLayout current="Home" shown={!compact} twoColumns navigation={navigation} isPro={isPro} searching={Boolean(searching)} onSearch={failedKind || (loading && !searching) ? undefined : startSearch}>
      {page}
    </SideMenuLayout>
  );
  if (loading && !searching) {
    return (
      <>
        {announcer}
        {beside(
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={BRAND_BLUE} />
            <Text style={styles.loadingText}>Adataid betöltése...</Text>
          </View>
        )}
      </>
    );
  }

  const openMatch = (item: MatchWithGrant, rank: number) =>
    split ? setPicked({ id: item.id, rank }) : navigation.navigate('GrantDetail', { match: item, rank });
  const renderCard = (item: MatchWithGrant, index: number, onTimeline = false) => isHidden(item) ? (
    <HiddenMatchRow item={item} rank={index + 1} onPress={() => openMatch(item, index + 1)} where="inPlace" style={onTimeline ? styles.timelineCard : undefined} />
  ) : (
    <MatchCard
      item={item}
      rank={index + 1}
      isNew={isNewMatch(item, previousVisit)}
      onPress={() => openMatch(item, index + 1)}
      selected={split && item.id === shownItem?.id}
      style={onTimeline ? styles.timelineCard : undefined}
    />
  );
  // "B) Idővonal": in the deadline order the fresh matches stand on a timeline, with a header where a group starts
  // (urgent within 30 days, 1-3 months, later). The list's data stays the matches; the header belongs to its first card.
  const timeline = sort === 'deadline';
  const renderTimelineItem = (item: MatchWithGrant, index: number) => {
    if (!timeline) return renderCard(item, index);
    const group = groupHeaderFor(item, index > 0 ? fresh[index - 1] : undefined);
    return (
      <>
        {group ? <TimelineGroupHeader group={group} first={index === 0} /> : null}
        <View style={styles.timelineItem}>{renderCard(item, index, true)}</View>
      </>
    );
  };
  // vc23 (Lumen L3): the first cards come in one after the other; the rest (and the stale ones) appear as they are,
  // so scrolling a long list never waits for an entrance.
  const renderItem = ({ item, index }: { item: MatchWithGrant; index: number }) => {
    const row = index <= APPEAR_MAX_STEPS ? <AppearIn index={index}>{renderTimelineItem(item, index)}</AppearIn> : renderTimelineItem(item, index);
    return item.id === stepUnderId ? <>{row}{stepCard}</> : row;
  };

  // Card 4762e3d7: the stale matches go under one collapsed header below the fresh ones; their rank continues the list.
  // `fresh` and `stale` are what is drawn (with the undo rows); the numbers come from `counted` and `freshShown`.
  const { fresh: freshAll } = splitFreshAndStale(visible);
  const { fresh: freshListed, stale } = splitFreshAndStale(listed);
  // Round 12-10 (C3): a surely excluded grant stays on the list, at its end, but it is not a match any number counts.
  const counted = freshAll.filter((m) => !m.exclusion_reason);
  // One that waits for its first score is on the list, but the AI has not said yet that it fits.
  const fitting = counted.filter((m) => !m.awaits_score);
  const kinds = kindOptions(counted);
  // A filter for a kind no longer on the list (after a new search) is dropped, so the list is never empty by a filter.
  const activeKind = kind !== null && kinds.some((k) => k.kind === kind) ? kind : null;
  const fresh = sortMatches(filterByKind(freshListed, activeKind), sort);
  const freshShown = filterByKind(counted, activeKind);
  const staleExpanded = staleOpen ?? fresh.length === 0;
  // Feature 6: list and details side by side from 1024 px (web). Until a card is picked the first one shows; a pick
  // that left the list (a new search, a filter) falls back to the first one too.
  const split = mode === 'wide' && !failedKind && matches.length > 0;
  const pickedItem = picked ? [...fresh, ...stale, ...hidden].find((m) => m.id === picked.id) : undefined;
  const shownItem = pickedItem ?? [...fresh, ...stale].find((m) => !isHidden(m));
  const detailPane = split && shownItem ? (
    <View style={styles.detailPane} testID="home-detail-pane">
      <GrantDetailView
        key={shownItem.id}
        match={shownItem}
        rank={pickedItem && picked ? picked.rank : 1}
        navigation={navigation}
        embedded
        trackOpen={Boolean(pickedItem)}
        // The grant being answered stays beside the list, even when the answer sends it to the list's end.
        onAnswered={() => setPicked({ id: shownItem.id, rank: pickedItem && picked ? picked.rank : 1 })}
      />
    </View>
  ) : null;
  const newCount = visible.filter((m) => !m.exclusion_reason && isNewMatch(m, previousVisit)).length;
  // Feature 1 (Péter 20014): how many days of the Pro trial are left; from 3 days and after the end, a button to Pro.
  // "B) Idővonal": the calm days are a part of the status line; the card (with its button) only for the last days.
  const countdown = trialCountdown(billing.trial, billing.subscribed);
  const countdownCard = countdown && (countdown.state === 'ended' || countdown.soon) ? countdown : null;
  // Not during a search, which is just using one up, nor before it is known whether the account has a limit at all.
  const left = searching || isPro || billing.isLoading || billing.unknown ? null : searchesLeft(userProfile);
  const statusLine = (
    <HomeStatusLine searchesLeft={left} countdown={countdownCard ? null : countdown} freshness={freshness} newCount={newCount} testerDays={testerDays} outdated={resultsOutdated} />
  );
  // Round 12-24 (D2): with no match, during a search and after a failed load too; the list needs none of them.
  const allGrants = <AllGrantsLink count={freshness?.openCount ?? null} onPress={() => navigation.navigate('AllGrants')} />;
  // Round 12-10 (A4): the running search, its result and the later visits are one funnel; the status line is under it.
  const funnel = searchFunnel({
    searching: Boolean(searching),
    openCount: freshness?.openCount ?? null,
    // With every match rejected, "egyik sem illik" would be the user's own doing, not the search's result.
    lastSearch: visible.length === 0 && matches.length > 0 ? null : (lastSearch ?? null),
    matchCount: fitting.length,
    nearestDays: nearestDeadlineDays(fitting),
  });
  // P3: only a plan of a grant that is on the list now (not a hidden one's, nor of one the company is surely excluded
  // from: that one stays at the list's end, but it is nothing to go on with), and nothing while a search runs: its
  // funnel is the top of the screen then.
  const nextStep = searching ? null : nextPlanStep(plans, planTasks, visible.filter((m) => !m.exclusion_reason));
  // Beside the trial's countdown card the step's card stands under the first match drawn, not above the list: the two
  // cards together pushed the first match's title under the tab bar on a phone (Ellenőr 15137: by 73 to 131 px at
  // 360x588, 360x640 and 390x664). So the first match is where it is without a plan. With no match drawn (the earlier
  // ones closed) there is no title to push, and it stays in the header.
  const stepUnderId = nextStep && countdownCard
    ? (fresh.find((m) => !isHidden(m)) ?? (staleExpanded ? stale.find((m) => !isHidden(m)) : undefined))?.id
    : undefined;
  const stepCard = nextStep ? (
    <NextStepCard
      next={nextStep}
      between={stepUnderId !== undefined}
      onOpen={() => navigation.navigate('ActionPlan', { matchId: nextStep.matchId, deadline: nextStep.deadline })}
    />
  ) : null;
  const listHeader = (
    <View testID="home-list-header">
      {stepUnderId ? null : stepCard}
      {countdownCard ? (
        <TrialCountdownCard countdown={countdownCard} onPro={() => navigation.navigate('Paywall', { source: 'trial_countdown' })} />
      ) : null}
      {funnel ? <SearchFunnel funnel={funnel} /> : null}
      {statusLine}
      {allGrants}
      {counted.length > 0 ? (
        <MatchListControls
          shown={freshShown.length}
          total={counted.length}
          sort={sort}
          onSort={setSort}
          kinds={kinds}
          kind={activeKind}
          onKind={setKind}
        />
      ) : null}
    </View>
  );
  const allHidden = hidden.length > 0 && listed.length === 0 && !searching;
  const footer = stale.length + hidden.length === 0 ? null : (
    <>
      {stale.length === 0 ? null : (
        <CollapsedSection label={staleSectionLabel(stale.length)} expanded={staleExpanded} onToggle={() => setStaleOpen(!staleExpanded)} testID="home-stale">
          {stale.map((item, i) => (
            <React.Fragment key={item.id}>
              {renderCard(item, fresh.length + i)}
              {item.id === stepUnderId ? stepCard : null}
            </React.Fragment>
          ))}
        </CollapsedSection>
      )}
      {hidden.length === 0 ? null : (
        <CollapsedSection label={hiddenSectionLabel(hidden.length)} expanded={hiddenOpen} onToggle={() => setHiddenOpen(!hiddenOpen)} testID="home-hidden">
          {hidden.map((item, i) => {
            const rank = fresh.length + stale.length + i + 1;
            return <HiddenMatchRow key={item.id} item={item} rank={rank} onPress={() => openMatch(item, rank)} where="section" />;
          })}
        </CollapsedSection>
      )}
    </>
  );

  return (
    <>
    {announcer}
    {beside(
    <View style={styles.container}>
      {compact ? (
      <View style={styles.header}>
        {/* A failed load shows no search: it would start an AI search, or send a user whose profile was not read to the
            Onboarding (the same rule the round button had). */}
        <HomeTopBar isPro={isPro} searching={Boolean(searching)} onSearch={failedKind ? undefined : startSearch} />
      </View>
      ) : <View style={styles.menuTop} />}
      
      {failedKind ? (
        <>
          {statusLine}
          {allGrants}
          <View style={styles.emptyContainer}>
            <HomeLoadError kind={failedKind} onRetry={() => void retryLoad()} />
          </View>
        </>
      ) : matches.length === 0 && searching ? (
        listHeader
      ) : matches.length === 0 ? (
        <>
          {statusLine}
          {allGrants}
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
        {/* The width is on a box around the list, not on the list: on web that made its outer box scroll on a wide window
            and its inner one on a narrow one, so the place was lost when the window crossed the limit. */}
        <View style={split ? styles.listPane : styles.single}>
        <FlatList<MatchWithGrant>
          data={fresh}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          ref={listRef}
          testID="home-list"
          ListHeaderComponent={listHeader}
          ListEmptyComponent={allHidden ? (
            <View style={styles.allHidden}>
              <HomeEmptyState kind="hidden" onSearch={handleNewSearch} onEditProfile={() => navigation.navigate('Onboarding', { edit: true })} lastSearch={lastSearch} />
            </View>
          ) : null}
          ListFooterComponent={footer}
          contentContainerStyle={styles.listContent}
          refreshing={loading && !searching}
          onRefresh={fetchData}
        />
        </View>
        {detailPane}
        </View>
      )}

      <AdBanner bottomInset={!compact} />
    </View>
    )}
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
  // "B) Idővonal": the top bar on the page colour.
  header: {
    paddingHorizontal: 16,
    // 4, not 12: ScreenFrame keeps the bar below the phone's status bar, and the first card needs the height.
    paddingTop: 4,
    paddingBottom: 4,
    backgroundColor: tokens.bg,
  },
  // Beside the side menu there is no top bar; the columns start a little under the window's edge.
  menuTop: { height: 12 },
  listContent: {
    paddingBottom: 24,
  },
  allHidden: {
    padding: 16,
  },
  // The timeline's line left of the cards (TIMELINE_LINE_X), the card 14 px right of it.
  timelineItem: {
    marginLeft: TIMELINE_LINE_X,
    borderLeftWidth: 2,
    borderLeftColor: tokens.line,
  },
  timelineCard: {
    marginLeft: 14,
  },
});
