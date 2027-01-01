import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { HomeScreen } from '../HomeScreen';
import { useHomeData } from '../../hooks/useHomeData';
import { setStoredMatchFeedback, resetMatchFeedbackStoreForTest } from '../../lib/matchFeedbackStore';
import { useActionPlan } from '../../hooks/useActionPlan';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SideMenu, SideMenuLayout } from '../../components/SideMenu';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// We need to properly mock react-native using a full mock, not requireActual, to avoid TurboModule errors in React 19 testing
jest.mock('react-native', () => {
  return {
    View: 'View',
    Pressable: 'Pressable',
    ActivityIndicator: 'ActivityIndicator',
    FlatList: 'FlatList',
    ScrollView: 'ScrollView',
    useWindowDimensions: () => ({ width: 1280, height: 800, scale: 1, fontScale: 1 }),
    StyleSheet: {
      create: (styles: any) => styles,
      hairlineWidth: 1,
      flatten: jest.fn(),
    },
    Platform: {
        OS: 'ios',
        select: jest.fn((objs) => objs.ios || objs.default),
        isTesting: true,
    },
    NativeModules: {
        PlatformConstants: {
            forceTouchAvailable: false,
        },
        DevMenu: {}
    },
    TurboModuleRegistry: {
        get: jest.fn(),
        getEnforcing: jest.fn(),
    },
    Animated: {
        timing: jest.fn(() => ({ start: jest.fn() })),
        Value: jest.fn(() => ({ interpolate: jest.fn() })),
        createAnimatedComponent: jest.fn((c) => c)
    },
    Easing: {
        bezier: jest.fn(),
        out: jest.fn(),
        ease: jest.fn(),
        in: jest.fn(),
    },
    Dimensions: {
        get: jest.fn().mockReturnValue({ width: 0, height: 0 }),
    },
    InteractionManager: {
        runAfterInteractions: jest.fn((cb) => cb()),
    },
    Keyboard: {
        dismiss: jest.fn(),
    },
    UIManager: {
        getViewManagerConfig: jest.fn(),
    }
  };
});

jest.mock('react-native-paper', () => {
    return {
        Text: 'Text',
        Button: 'Button',
        FAB: 'FAB',
        AnimatedFAB: 'AnimatedFAB',
        IconButton: 'IconButton',
        MD3Colors: { primary50: '#000000' },
        // config/fonts.ts (through the side menu) reads the type scale at import.
        MD3LightTheme: { fonts: {} },
    }
});

jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'MaterialCommunityIcons' }));

jest.mock('react-native-purchases', () => {
    return {
        default: {
            configure: jest.fn(),
            getCustomerInfo: jest.fn(),
            getOfferings: jest.fn(),
            purchasePackage: jest.fn(),
            restorePurchases: jest.fn(),
        },
        PURCHASES_ERROR_CODE: {
            PURCHASE_CANCELLED_ERROR: 'PURCHASE_CANCELLED_ERROR'
        }
    };
});

// mockInsets.bottom is set per test to measure the edge-to-edge layout (card bc8e4135).
const mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: jest.fn().mockImplementation(({ children }) => children),
  SafeAreaConsumer: jest.fn().mockImplementation(({ children }) => children(mockInsets)),
  useSafeAreaInsets: jest.fn(() => mockInsets),
}));

// Features 5/6 (12-05): the layout mode. 'compact' (a phone) by default; the side menu's tests switch to 'wide'.
let mockLayoutMode: 'compact' | 'wide' = 'compact';
jest.mock('../../lib/layoutMode', () => ({
  ...jest.requireActual('../../lib/layoutMode'),
  useLayoutMode: () => mockLayoutMode,
}));
jest.mock('../../hooks/useHomeData');
jest.mock('../../components/AdBanner', () => ({
  AdBanner: 'AdBanner',
}));
// The tester days have their own tests (useTesterDays.test).
let mockTesterDays: number | null = null;
jest.mock('../../hooks/useTesterDays', () => ({ useTesterDays: jest.fn(() => mockTesterDays) }));
jest.mock('react-native-google-mobile-ads', () => ({
  BannerAd: 'BannerAd',
  BannerAdSize: { BANNER: 'BANNER' },
  TestIds: { BANNER: 'test-banner' },
}));
jest.mock('../../components/HomeEmptyState', () => ({
  HomeEmptyState: 'HomeEmptyState',
}));
jest.mock('../../components/HomeLoadError', () => ({
  HomeLoadError: 'HomeLoadError',
}));
jest.mock('../../components/MatchCard', () => ({
  MatchCard: 'MatchCard',
}));
// Feature 6: the side pane's content has its own tests (GrantDetailScreen); here only what Home hands it.
jest.mock('../GrantDetailScreen', () => ({
  GrantDetailView: 'GrantDetailView',
}));
// "B) Idővonal": the top bar, the status line and the summary have their own tests (components/home); here only
// what Home hands them.
jest.mock('../../components/home/HomeTopBar', () => ({ HomeTopBar: 'HomeTopBar' }));
jest.mock('../../components/home/HomeStatusLine', () => ({ HomeStatusLine: 'HomeStatusLine' }));
jest.mock('../../components/home/SearchFunnel', () => ({ SearchFunnel: 'SearchFunnel' }));
// Round 11-21 (#2, #4): set per test; by default a first visit and no freshness line.
const mockHomeStatus: { previousVisit: string | null | undefined; freshness: unknown } = { previousVisit: null, freshness: null };
jest.mock('../../hooks/useHomeStatus', () => ({
  useHomeStatus: jest.fn(() => mockHomeStatus),
}));
jest.mock('../../utils/logger', () => ({
  logger: {
    warn: jest.fn(),
  },
}));
// The billing state as the app's own default gives it, with what a test puts over it (a trial's end).
let mockBillingOver: object = {};
jest.mock('../../context/BillingContext', () => {
  const actual = jest.requireActual('../../context/BillingContext');
  return { ...actual, useBilling: () => ({ ...actual.useBilling(), ...mockBillingOver }) };
});

// Round 2026-12-29 (P3): the plans as the plan hook hands them; none by default. The card has its own test.
let mockPlanData: { plans: any[]; tasks: Record<string, any[]>; refreshQuietly: jest.Mock } = { plans: [], tasks: {}, refreshQuietly: jest.fn() };
jest.mock('../../hooks/useActionPlan', () => ({ useActionPlan: jest.fn(() => mockPlanData) }));
jest.mock('../../components/home/NextStepCard', () => ({ NextStepCard: 'NextStepCard' }));
jest.mock('../../lib/supabase', () => ({
    supabase: {}
}));

/**
 * Every element in a tree handed to the (host-mocked) FlatList that matches. renderItem wraps a card in its entrance
 * animation and, on the timeline ("B) Idővonal"), in a fragment with the group header and the line's View.
 */
function findEls(el: any, pred: (e: any) => boolean, out: any[] = []): any[] {
  if (!el || typeof el !== 'object') return out;
  if (Array.isArray(el)) { for (const x of el) findEls(x, pred, out); return out; }
  if (el.props && pred(el)) out.push(el);
  if (el.props) findEls(el.props.children, pred, out);
  return out;
}
/** The MatchCard element of one rendered list row. */
const cardIn = (el: any) => findEls(el, (e) => e.props.item !== undefined && typeof e.props.onPress === 'function')[0];

describe('HomeScreen', () => {
  const mockNavigation = {
    navigate: jest.fn(),
    replace: jest.fn(),
  } as any;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockTesterDays = null;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const homeBase = {
    loading: false, profile: { company_name: 'Test' }, isPro: false, fetchData: jest.fn(), signOut: jest.fn(), handleNewSearch: jest.fn(),
  };

  const renderScreen = () => {
    let root: any;
    act(() => {
        root = renderer.create(
            <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
                <HomeScreen navigation={mockNavigation} />
            </SafeAreaProvider>
        );
    });
    return root;
  }

  // Round 12-10 (B2): the search another screen asks for travels as a route parameter.
  it('hands the route\'s search request to the data hook, and only a real one', () => {
    (useHomeData as jest.Mock).mockReturnValue({ loading: true, profile: null, matches: [], isPro: false });
    const asked = (route?: { params?: { search?: boolean | 'idle' } }) => {
      (useHomeData as jest.Mock).mockClear();
      act(() => { renderer.create(<HomeScreen navigation={mockNavigation} route={route} />); });
      return (useHomeData as jest.Mock).mock.calls[0];
    };
    expect(asked({ params: { search: true } })).toEqual([mockNavigation, true]);
    expect(asked({ params: { search: 'idle' } })).toEqual([mockNavigation, true]);
    expect(asked({ params: { search: undefined } })).toEqual([mockNavigation, false]);
    expect(asked({ params: { search: false } })).toEqual([mockNavigation, false]);
    expect(asked({})).toEqual([mockNavigation, false]);
    expect(asked()).toEqual([mockNavigation, false]);
  });

  it('renders loading state correctly', () => {
    (useHomeData as jest.Mock).mockReturnValue({
      loading: true,
      profile: null,
      matches: [],
      isPro: false,
      fetchData: jest.fn(),
      signOut: jest.fn(),
      handleNewSearch: jest.fn(),
    });

    const root = renderScreen();
    expect(root.root.findByType('ActivityIndicator')).toBeTruthy();
  });

  it('renders empty state when there are no matches', () => {
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false,
      profile: { company_name: 'Test Company', industry_code: '123' },
      matches: [],
      isPro: false,
      fetchData: jest.fn(),
      signOut: jest.fn(),
      handleNewSearch: jest.fn(),
    });

    const root = renderScreen();
    expect(root.root.findByType('HomeEmptyState')).toBeTruthy();
  });

  // Round 4 P1-1, P1-2: the failure is named, Újra only reads again, and no search can start from this state.
  describe('load errors', () => {
    const failed = (loadError: 'profile' | 'matches', matches: any[] = []) => {
      const hook = {
        loading: false,
        loadError,
        profile: loadError === 'profile' ? null : { company_name: 'Test Company' },
        matches,
        isPro: false,
        fetchData: jest.fn(),
        retryLoad: jest.fn().mockResolvedValue(undefined),
        signOut: jest.fn(),
        handleNewSearch: jest.fn(),
      };
      (useHomeData as jest.Mock).mockReturnValue(hook);
      return { hook, root: renderScreen() };
    };
    // "B) Idővonal": the search is the top bar's button; without it the bar gets no onSearch.
    const canSearch = (root: any) => typeof root.root.findByType('HomeTopBar').props.onSearch === 'function';

    it.each(['profile', 'matches'] as const)('%s: the error state, without the empty state and the search button', (kind) => {
      const { root } = failed(kind);
      expect(root.root.findByType('HomeLoadError').props.kind).toBe(kind);
      expect(root.root.findAllByType('HomeEmptyState')).toHaveLength(0);
      expect(canSearch(root)).toBe(false);
    });

    it('Újra calls retryLoad, not the search', () => {
      const { root, hook } = failed('matches');
      act(() => { root.root.findByType('HomeLoadError').props.onRetry(); });
      expect(hook.retryLoad).toHaveBeenCalledTimes(1);
      expect(hook.handleNewSearch).not.toHaveBeenCalled();
    });

    it('a failed reload with a list on the screen keeps the list and the search button', () => {
      const { root } = failed('matches', [{ id: 'm1', status: 'new', match_score: 90 }]);
      expect(root.root.findAllByType('HomeLoadError')).toHaveLength(0);
      expect(root.root.findAllByType('FlatList').length).toBeGreaterThan(0);
      expect(canSearch(root)).toBe(true);
    });

    it('no load error: the empty state and the search button, as before', () => {
      (useHomeData as jest.Mock).mockReturnValue({
        loading: false, loadError: null, profile: {}, matches: [], isPro: false,
        fetchData: jest.fn(), retryLoad: jest.fn(), signOut: jest.fn(), handleNewSearch: jest.fn(),
      });
      const root = renderScreen();
      expect(root.root.findAllByType('HomeLoadError')).toHaveLength(0);
      expect(root.root.findByType('HomeEmptyState')).toBeTruthy();
      expect(canSearch(root)).toBe(true);
    });
  });

  // Card [D]: the empty home picks one of two states; while a search runs the funnel is there instead (A4).
  it.each([
    [{ searching: false, hasSearched: false }, 'never'],
    [{ searching: false, hasSearched: true }, 'none'],
  ])('empty state for %j is %s', (flags, kind) => {
    const handleNewSearch = jest.fn();
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false,
      ...flags,
      profile: { company_name: 'Test Company', industry_code: null },
      matches: [],
      isPro: false,
      fetchData: jest.fn(),
      signOut: jest.fn(),
      handleNewSearch,
    });

    const root = renderScreen();
    const empty = root.root.findByType('HomeEmptyState');
    expect(empty.props.kind).toBe(kind);
    expect(empty.props.profileIncomplete).toBe(true);
    empty.props.onSearch();
    expect(handleNewSearch).toHaveBeenCalled();
    empty.props.onEditProfile();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Onboarding', { edit: true });
  });

  // Card [B]: "Részletek" opens the grant's detail view, not the action plan.
  it('the card opens the grant detail view with the match', () => {
    const match = { id: '1', match_score: 80, grants: { title: 'Pályázat' } };
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false,
      profile: { company_name: 'Test Company' },
      matches: [match],
      isPro: false,
      fetchData: jest.fn(),
      signOut: jest.fn(),
      handleNewSearch: jest.fn(),
    });

    const root = renderScreen();
    const list = root.root.findByType('FlatList');
    // vc23 (Lumen L3): the first cards come wrapped in their entrance animation.
    const rendered = list.props.renderItem({ item: match, index: 0 });
    const card = cardIn(rendered);
    act(() => { card.props.onPress(); });
    expect(mockNavigation.navigate).toHaveBeenCalledWith('GrantDetail', { match, rank: 1 });
    expect(mockNavigation.navigate).not.toHaveBeenCalledWith('ActionPlan', expect.anything());
  });

  // "B) Idővonal" (Péter 20098): the new search is the top bar's button; it searches only when idle (Péter 10518: a press
  // while searching started nothing, and must keep doing so). The button's own look: HomeTopBar.test.
  it.each([true, false])('the top bar carries the search, busy while searching (searching=%s)', (searching) => {
    const handleNewSearch = jest.fn();
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false,
      searching,
      hasSearched: true,
      profile: { company_name: 'Test Company' },
      matches: [{ id: '1', grants: {} }],
      isPro: true,
      fetchData: jest.fn(),
      signOut: jest.fn(),
      handleNewSearch,
    });
    const root = renderScreen();
    const bar = root.root.findByType('HomeTopBar');
    expect(bar.props.searching).toBe(searching);
    expect(bar.props.isPro).toBe(true);
    act(() => { bar.props.onSearch(); });
    expect(handleNewSearch).toHaveBeenCalledTimes(searching ? 0 : 1);
  });

  // Owner decision 2026-10-04 (card bc8e4135): no ad inside the list, only the bottom banner.
  it.each([false, true])('never inserts an ad into the list (isPro=%s)', (isPro) => {
    const mockMatches = [
      { id: '1', title: 'Match 1', grants: {} },
      { id: '2', title: 'Match 2', grants: {} },
    ];
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false,
      profile: { company_name: 'Test Company' },
      matches: mockMatches,
      isPro,
      fetchData: jest.fn(),
      signOut: jest.fn(),
      handleNewSearch: jest.fn(),
    });

    const root = renderScreen();
    const data = root.root.findByType('FlatList').props.data;
    expect(data).toEqual(mockMatches);
    expect(root.root.findAll((n) => (n.type as unknown) === 'BannerAd')).toHaveLength(0);
  });

  // Feature 5 (12-05): on a phone the tab bar under the screen takes the inset; on a wide screen the banner does.
  it.each([['compact', false], ['wide', true]] as const)('%s: the banner adds the bottom inset: %s', (mode, inset) => {
    mockLayoutMode = mode;
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false,
      profile: { company_name: 'Test' },
      matches: [{ id: '1', title: 'Match 1', grants: {} }],
      isPro: false,
      fetchData: jest.fn(),
      signOut: jest.fn(),
      handleNewSearch: jest.fn(),
    });
    const root = renderScreen();
    expect(root.root.find((n) => (n.type as unknown) === 'AdBanner').props.bottomInset).toBe(inset);
    mockLayoutMode = 'compact';
  });

  it('compact: no icon row in the header (the bottom tab bar has those screens)', () => {
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false, profile: { company_name: 'T' }, matches: [], isPro: false,
      fetchData: jest.fn(), retryLoad: jest.fn(), signOut: jest.fn(), handleNewSearch: jest.fn(),
    });
    const root = renderScreen();
    expect(root.root.findAll((n) => n.props.testID === 'home-header-actions')).toHaveLength(0);
  });

  // Péter's test 2026-11-07 (P2-3) and UX round 12-03 (#5): the round floating button stood on the cards' buttons.
  // "B) Idővonal": there is none on any home state; the top bar searches.
  it.each([
    ['a list', [{ id: '1', grants: {} }], false],
    ['a list while searching', [{ id: '1', grants: {} }], true],
    ['the empty screen', [], false],
  ])('on %s there is no floating search button', (_name, matches, searching) => {
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false,
      searching,
      profile: { company_name: 'Test' },
      matches,
      isPro: false,
      fetchData: jest.fn(),
      signOut: jest.fn(),
      handleNewSearch: jest.fn(),
    });
    const root = renderScreen();
    expect(root.root.findAll((n) => n.type === 'AnimatedFAB' || n.type === 'FAB')).toHaveLength(0);
    expect(root.root.findByType('HomeTopBar').props.onSearch).toEqual(expect.any(Function));
  });

  // Round 2026-12-29 (P3): the step to do next stands above everything else on the list; one press opens its plan.
  describe('the next step of a plan', () => {
    const far = '2099-03-01T10:00:00Z';
    const withPlan = (over: object = {}, steps = [{ id: 'a', status: 'done', order_index: 0, title: 'Első' }, { id: 'b', status: 'todo', order_index: 1, title: 'Kérj be három árajánlatot', due_date: '2099-01-04' }]) => {
      mockPlanData = { plans: [{ id: 'p1', match_id: '1' }], tasks: { p1: steps }, refreshQuietly: jest.fn() };
      (useHomeData as jest.Mock).mockReturnValue({ ...homeBase, profile: { id: 'bp-1', company_name: 'Test' }, matches: [{ id: '1', status: 'new', grants: { title: 'Eszközbeszerzés', deadline: far } }], ...over });
      const root = renderScreen();
      const list = root.root.findAllByType('FlatList')[0];
      const parts = list ? ([] as any[]).concat(list.props.ListHeaderComponent.props.children).filter(Boolean) : [];
      return { root, parts, card: parts.find((p: any) => p.type === 'NextStepCard') };
    };
    afterEach(() => { mockPlanData = { plans: [], tasks: {}, refreshQuietly: jest.fn() }; });

    it('hands the status line whether the matches are from older company data (12-31)', () => {
      const line = (over: object) => withPlan(over).parts.find((x: any) => x.type === 'HomeStatusLine').props.outdated;
      expect([line({ resultsOutdated: true }), line({ resultsOutdated: false })]).toEqual([true, false]);
    });

    it('is the first thing in the list header, above the search\'s numbers, and reads the plans of this company', () => {
      mockHomeStatus.freshness = { updatedAt: '2026-12-10T09:00:00Z', openCount: 63 };
      const { parts, card } = withPlan();
      mockHomeStatus.freshness = null;
      expect(parts.slice(0, 3).map((x: any) => x.type)).toEqual(['NextStepCard', 'SearchFunnel', 'HomeStatusLine']);
      expect(card.props.next).toMatchObject({ matchId: '1', step: 'Kérj be három árajánlatot', grantTitle: 'Eszközbeszerzés', left: 1, total: 2 });
      expect(card.props.next.due.label).toMatch(/^Határidő: 2099\. 01\. 04\./);
      expect(card.props.between).toBe(false);
      expect((useActionPlan as jest.Mock).mock.calls.at(-1)).toEqual(['bp-1']);
    });

    it('one press opens the plan of that grant, with the grant\'s deadline, and asks for no new plan', () => {
      const { card } = withPlan();
      act(() => { card.props.onOpen(); });
      expect(mockNavigation.navigate).toHaveBeenCalledWith('ActionPlan', { matchId: '1', deadline: far });
    });

    it('no card without a plan, with every step done, for a hidden grant, or while a search runs', () => {
      mockPlanData = { plans: [], tasks: {}, refreshQuietly: jest.fn() };
      (useHomeData as jest.Mock).mockReturnValue({ ...homeBase, matches: [{ id: '1', status: 'new', grants: { title: 'K', deadline: far } }] });
      const none = ([] as any[]).concat(renderScreen().root.findByType('FlatList').props.ListHeaderComponent.props.children).filter(Boolean);
      expect(none.map((p: any) => p.type)).not.toContain('NextStepCard');
      expect(withPlan({}, [{ id: 'a', status: 'done', order_index: 0, title: 'Első' }]).card).toBeUndefined();
      expect(withPlan({ matches: [{ id: '1', status: 'new', feedback: 'not_relevant', grants: { title: 'K', deadline: far } }] }).card).toBeUndefined();
      expect(withPlan({ searching: true }).card).toBeUndefined();
      expect(withPlan().card).toBeDefined();
    });

    // Marveen 15139 (the Ellenőr saw it in the code): a grant the company is surely excluded from stays on the list, at
    // its end, but its plan is no next step.
    it('no card for the plan of an excluded grant; the plan of a match from an earlier search keeps it', () => {
      expect(withPlan({ matches: [{ id: '1', status: 'new', exclusion_reason: 'Kizáró ok: cégméret', grants: { title: 'K', deadline: far } }] }).card).toBeUndefined();
      expect(withPlan({ matches: [{ id: '1', status: 'stale', grants: { title: 'K', deadline: far } }] }).card).toBeDefined();
    });

    // Ellenőr 15137, Marveen 15139: with the trial's countdown card above it, the plan's card pushed the first match's
    // title under the tab bar on a phone. Beside the countdown card it stands under the first match instead, so the
    // first match is where it is without a plan.
    describe('beside the trial\'s countdown card', () => {
      const DAY = 24 * 60 * 60 * 1000;
      const two = [
        { id: '1', status: 'new', grants: { title: 'Eszközbeszerzés', deadline: far } },
        { id: '2', status: 'new', grants: { title: 'Második', deadline: far } },
      ];
      const typeOf = (x: any) => (typeof x.type === 'string' ? x.type : x.type.name);
      /** Where the two cards are: the header's parts, and for each list row whether the plan's card is in it. */
      const placed = (endsIn: number | null, over: object = {}, subscribed = false) => {
        mockBillingOver = endsIn === null ? {} : { trial: { endsAt: new Date(Date.now() + endsIn) }, subscribed };
        const { root, parts } = withPlan({ matches: two, ...over });
        const list = root.root.findAllByType('FlatList')[0];
        const rows = list.props.data.map((item: any, index: number) => {
          const row = list.props.renderItem({ item, index });
          const cards = findEls(row, (e) => e.type === 'NextStepCard');
          // the plan's card comes after the match's own card in the row, never before it
          const order = findEls(row, (e) => e.type === 'NextStepCard' || (e.props.item !== undefined && typeof e.props.onPress === 'function')).map((e) => (e.type === 'NextStepCard' ? 'step' : 'match'));
          return { id: item.id, steps: cards.length, order, card: cards[0] };
        });
        let footer: any = null;
        if (list.props.ListFooterComponent) act(() => { footer = renderer.create(list.props.ListFooterComponent); });
        return { header: parts.map(typeOf), rows, footer, list };
      };
      afterEach(() => { mockBillingOver = {}; });

      it('two days left, and two days after the end: the countdown card leads the header, the plan\'s card is under the first match', () => {
        for (const endsIn of [2 * DAY, -2 * DAY]) {
          const { header, rows } = placed(endsIn);
          expect(header[0]).toBe('TrialCountdownCard');
          expect(header).not.toContain('NextStepCard');
          expect(rows.map((r: any) => [r.id, r.steps])).toEqual([['1', 1], ['2', 0]]);
          expect(rows[0].order).toEqual(['match', 'step']);
        }
      });

      it('under the first match it is the same card: the same step, and one press opens the same plan', () => {
        const { rows } = placed(2 * DAY);
        expect(rows[0].card.props.next).toMatchObject({ matchId: '1', step: 'Kérj be három árajánlatot' });
        // among the match cards it takes their distance; at the list's top it does not (the card's own test has the numbers)
        expect(rows[0].card.props.between).toBe(true);
        act(() => { rows[0].card.props.onOpen(); });
        expect(mockNavigation.navigate).toHaveBeenCalledWith('ActionPlan', { matchId: '1', deadline: far });
      });

      it('the calm days, a month after the end, a subscriber and no trial: the plan\'s card leads the header, no row has it', () => {
        for (const { header, rows } of [placed(10 * DAY), placed(-30 * DAY), placed(2 * DAY, {}, true), placed(null)]) {
          expect(header[0]).toBe('NextStepCard');
          expect(header).not.toContain('TrialCountdownCard');
          expect(rows.map((r: any) => r.steps)).toEqual([0, 0]);
        }
      });

      it('in the deadline order too: under the first card of the timeline, whichever match that is', () => {
        const later = [
          { id: '1', status: 'new', grants: { title: 'Eszközbeszerzés', deadline: '2099-06-01T10:00:00Z' } },
          { id: '2', status: 'new', grants: { title: 'Második', deadline: far } },
        ];
        mockBillingOver = { trial: { endsAt: new Date(Date.now() + 2 * DAY) }, subscribed: false };
        const { root } = withPlan({ matches: later });
        const controls = findEls(root.root.findAllByType('FlatList')[0].props.ListHeaderComponent, (e) => typeof e.props.onSort === 'function')[0];
        act(() => { controls.props.onSort('deadline'); });
        const list = root.root.findAllByType('FlatList')[0];
        const ids = list.props.data.map((m: any) => m.id);
        expect(ids).toEqual(['2', '1']);
        const steps = ids.map((_: string, index: number) => findEls(list.props.renderItem({ item: list.props.data[index], index }), (e) => e.type === 'NextStepCard').length);
        expect(steps).toEqual([1, 0]);
      });

      // Ellenőr (3861): a match hidden just now keeps its place as a short undo row; the card is not hung on that row.
      it('the first row is a match hidden just now: the card stands under the first match that is still a card', () => {
        const three = [...two, { id: '3', status: 'new', grants: { title: 'Harmadik', deadline: far } }];
        mockBillingOver = { trial: { endsAt: new Date(Date.now() + 2 * DAY) }, subscribed: false };
        // the plan is of the second match, so hiding the first one does not take the card away
        mockPlanData = { plans: [{ id: 'p2', match_id: '2' }], tasks: { p2: [{ id: 'b', status: 'todo', order_index: 0, title: 'Kérj be három árajánlatot', due_date: '2099-01-04' }] }, refreshQuietly: jest.fn() };
        (useHomeData as jest.Mock).mockReturnValue({ ...homeBase, profile: { id: 'bp-1', company_name: 'Test' }, matches: three });
        const root = renderScreen();
        const where = () => {
          const list = root.root.findAllByType('FlatList')[0];
          return list.props.data.map((item: any, index: number) => [item.id, findEls(list.props.renderItem({ item, index }), (e) => e.type === 'NextStepCard').length]);
        };
        try {
          expect(where()).toEqual([['1', 1], ['2', 0], ['3', 0]]);
          act(() => { setStoredMatchFeedback('1', 'not_relevant'); });
          // the hidden one is still the first row, as an undo row
          expect(where()).toEqual([['1', 0], ['2', 1], ['3', 0]]);
        } finally {
          act(() => { resetMatchFeedbackStoreForTest(); });
        }
      });

      it('only matches of an earlier search: under the first of them, in their open section', () => {
        const stale = [
          { id: '1', status: 'stale', grants: { title: 'Eszközbeszerzés', deadline: far } },
          { id: '2', status: 'stale', grants: { title: 'Második', deadline: far } },
        ];
        const { header, rows, footer } = placed(2 * DAY, { matches: stale });
        expect(header).not.toContain('NextStepCard');
        expect(rows).toEqual([]);
        const inFooter = footer.root.findAll((n: any) => n.type === 'NextStepCard' || n.type === 'MatchCard').map((n: any) => (n.type === 'NextStepCard' ? 'step' : n.props.item.id));
        expect(inFooter).toEqual(['1', 'step', '2']);
      });

      it('no match drawn to stand under (the earlier ones closed): it stays where it was, at the top of the header', () => {
        const stale = [{ id: '1', status: 'stale', grants: { title: 'Eszközbeszerzés', deadline: far } }];
        mockBillingOver = { trial: { endsAt: new Date(Date.now() + 2 * DAY) }, subscribed: false };
        const { root } = withPlan({ matches: stale });
        const list = () => root.root.findAllByType('FlatList')[0];
        let footer: any;
        act(() => { footer = renderer.create(list().props.ListFooterComponent); });
        act(() => { footer.root.findByProps({ testID: 'home-stale-toggle' }).props.onPress(); });
        const header = ([] as any[]).concat(list().props.ListHeaderComponent.props.children).filter(Boolean).map(typeOf);
        expect(header.slice(0, 2)).toEqual(['NextStepCard', 'TrialCountdownCard']);
        act(() => { footer = renderer.create(list().props.ListFooterComponent); });
        expect(footer.root.findAll((n: any) => n.type === 'NextStepCard')).toEqual([]);
      });
    });

    it('the plans are read again when the screen comes back to the front, and the listener is taken off with the screen', () => {
      const off = jest.fn();
      const addListener = jest.fn((_event: string, _cb: () => void) => off);
      mockPlanData = { plans: [], tasks: {}, refreshQuietly: jest.fn() };
      (useHomeData as jest.Mock).mockReturnValue({ ...homeBase, matches: [{ id: '1', grants: {} }] });
      let root: any;
      act(() => { root = renderer.create(<HomeScreen navigation={{ ...mockNavigation, addListener }} />); });
      expect(addListener.mock.calls.map((c) => c[0])).toEqual(['focus']);
      expect(mockPlanData.refreshQuietly).not.toHaveBeenCalled();
      act(() => { addListener.mock.calls[0][1](); });
      expect(mockPlanData.refreshQuietly).toHaveBeenCalledTimes(1);
      act(() => { root.unmount(); });
      expect(off).toHaveBeenCalledTimes(1);
    });
  });

  // Round 12-10 (A4): everything above the cards scrolls with the list (Péter's test 2026-11-07), the funnel first.
  it('the list header is the funnel, then the status line with the tester days', () => {
    mockTesterDays = 3;
    (useHomeData as jest.Mock).mockReturnValue({ ...homeBase, matches: [{ id: '1', grants: {} }] });
    const root = renderScreen();
    const parts = [].concat(root.root.findByType('FlatList').props.ListHeaderComponent.props.children).filter(Boolean) as any[];
    expect(parts.slice(0, 2).map((p) => p.type)).toEqual(['SearchFunnel', 'HomeStatusLine']);
    expect(parts[1].props.testerDays).toBe(3);
    expect(root.root.findAll((n: any) => n.type === 'HomeStatusLine')).toHaveLength(0);
  });

  it('the searches left today are said only to an account known to be free (2027-01-01)', () => {
    (useHomeData as jest.Mock).mockReturnValue({ ...homeBase, userProfile: { daily_search_count: 0, daily_search_date: null }, matches: [{ id: '1', grants: {} }] });
    const left = (over: object) => {
      mockBillingOver = { isLoading: false, unknown: false, ...over };
      const header = renderScreen().root.findByType('FlatList').props.ListHeaderComponent;
      mockBillingOver = {};
      return findEls(header, (e) => e.type === 'HomeStatusLine')[0].props.searchesLeft;
    };
    expect(left({})).toBe(3);
    expect([left({ unknown: true }), left({ isLoading: true })]).toEqual([null, null]);
  });

  it('the funnel gets the search, the open count and the list: searching, done, later, nothing', () => {
    mockHomeStatus.freshness = { updatedAt: '2026-12-10T09:00:00Z', openCount: 63 };
    const funnelOf = (over: object) => {
      (useHomeData as jest.Mock).mockReturnValue({ ...homeBase, matches: [{ id: '1', status: 'new', grants: {} }], ...over });
      const header = renderScreen().root.findByType('FlatList').props.ListHeaderComponent;
      const f = findEls(header, (e) => e.type === 'SearchFunnel')[0]?.props.funnel;
      return f && [f.state, ...f.steps.map((s: any) => s.value)];
    };
    expect(funnelOf({ searching: true })).toEqual(['searching', 63, 'running', 'unknown']);
    expect(funnelOf({ lastSearch: { matchesFound: 1, candidatesConsidered: 12 } })).toEqual(['done', 63, 12, 1]);
    expect(funnelOf({})).toEqual(['later', 63, 1]);
    // only stale matches: no number of its own until a search ran; then the answer is there (Ellenőr #268)
    const stale = [{ id: 's', status: 'stale', grants: {} }];
    expect(funnelOf({ matches: stale })).toBeUndefined();
    expect(funnelOf({ matches: stale, lastSearch: { matchesFound: 0, candidatesConsidered: 12 } })).toEqual(['done', 63, 12, 0]);
    mockHomeStatus.freshness = null;
  });

  // Round 12-10 (C3): the AI did not say of either that it fits; the one without a score is still a result to count.
  it('the numbers: an excluded grant is in none of them, one waiting for its score only in the result count', () => {
    mockHomeStatus.freshness = { updatedAt: '2026-12-10T09:00:00Z', openCount: 63 };
    const matches = [
      { id: '1', status: 'new', grants: {} },
      { id: '2', status: 'new', grants: {}, awaits_score: true },
      { id: '3', status: 'new', grants: {}, exclusion_reason: 'Kizáró ok: cégméret' },
    ];
    (useHomeData as jest.Mock).mockReturnValue({ ...homeBase, matches });
    const list = renderScreen().root.findByType('FlatList').props;
    expect(list.data.map((m: any) => m.id)).toEqual(['1', '2', '3']);
    const header = list.ListHeaderComponent;
    expect(findEls(header, (e) => e.type === 'SearchFunnel')[0].props.funnel.steps.map((s: any) => s.value)).toEqual([63, 1]);
    expect(findEls(header, (e) => e.props?.onSort)[0].props).toMatchObject({ shown: 2, total: 2 });
    mockHomeStatus.freshness = null;
  });

  it('a search on an empty home shows the funnel, not a card and not a list', () => {
    (useHomeData as jest.Mock).mockReturnValue({ ...homeBase, matches: [], searching: true });
    const root = renderScreen();
    expect(root.root.findByType('SearchFunnel').props.funnel.state).toBe('searching');
    expect(root.root.findAllByType('HomeEmptyState')).toHaveLength(0);
    expect(root.root.findAllByType('FlatList')).toHaveLength(0);
    expect(root.root.findAllByType('HomeStatusLine')).toHaveLength(1);
  });

  // The reload at the end of a search put the full-screen spinner between the running funnel and its numbers.
  it('the reload at the end of a search keeps the screen; a load without a search shows the spinner', () => {
    (useHomeData as jest.Mock).mockReturnValue({ ...homeBase, matches: [{ id: '1', grants: {} }], searching: true, loading: true });
    let root = renderScreen();
    expect(root.root.findAllByType('ActivityIndicator')).toHaveLength(0);
    expect(root.root.findByType('FlatList').props.refreshing).toBe(false);
    (useHomeData as jest.Mock).mockReturnValue({ ...homeBase, matches: [{ id: '1', grants: {} }], searching: false, loading: true });
    root = renderScreen();
    expect(root.root.findAllByType('ActivityIndicator')).toHaveLength(1);
    expect(root.root.findAllByType('FlatList')).toHaveLength(0);
  });

  // Ellenőr #268 (K3): exactly the first seven cards come in with the entrance; the eighth is plain.
  it('the first seven cards are wrapped in the entrance, the rest are not', () => {
    const { AppearIn } = require('../../components/AppearIn');
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false, profile: { company_name: 'Test' }, matches: [{ id: '1', grants: {} }], isPro: false,
      fetchData: jest.fn(), signOut: jest.fn(), handleNewSearch: jest.fn(),
    });
    const list = renderScreen().root.findByType('FlatList');
    const item = { id: 'x', grants: {} };
    expect(list.props.renderItem({ item, index: 6 }).type).toBe(AppearIn);
    expect(list.props.renderItem({ item, index: 7 }).type).not.toBe(AppearIn);
  });

  // Ellenőr #268 (K11): with no list the empty state gets the search result to name the count.
  it('the empty state gets the last search result', () => {
    const lastSearch = { matchesFound: 0, candidatesConsidered: 54 };
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false, profile: { company_name: 'Test' }, matches: [], isPro: false, hasSearched: true, lastSearch,
      fetchData: jest.fn(), signOut: jest.fn(), handleNewSearch: jest.fn(),
    });
    const empty = renderScreen().root.findAll((n: any) => n.type === 'HomeEmptyState')[0];
    expect(empty.props.lastSearch).toEqual(lastSearch);
  });

  // Ellenőr #268: the reload after a search shows the spinner for a moment. The web live region must stay the same
  // node across it, or the browser treats the result as text that was there from the start and says nothing.
  it('the search announcer is not re-created when the screen passes through loading', () => {
    const summary = require('../../components/SearchSummary');
    let mounts = 0;
    const Counting = () => {
      React.useEffect(() => { mounts += 1; }, []);
      return null;
    };
    const spy = jest.spyOn(summary, 'SearchAnnouncer').mockImplementation(Counting as any);
    const base = { profile: { company_name: 'Test' }, matches: [{ id: '1', grants: {} }], isPro: false,
      fetchData: jest.fn(), signOut: jest.fn(), handleNewSearch: jest.fn(), lastSearch: null };
    (useHomeData as jest.Mock).mockReturnValue({ ...base, loading: false });
    const tree = () => (
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <HomeScreen navigation={mockNavigation} />
      </SafeAreaProvider>
    );
    let root: any;
    act(() => { root = renderer.create(tree()); });
    (useHomeData as jest.Mock).mockReturnValue({ ...base, loading: true });
    act(() => { root.update(tree()); });
    (useHomeData as jest.Mock).mockReturnValue({ ...base, loading: false, lastSearch: { matchesFound: 1, candidatesConsidered: 9 } });
    act(() => { root.update(tree()); });
    expect(mounts).toBe(1);
    spy.mockRestore();
  });

  // Ellenőr #268 (K6): a finished search scrolls the list back to the top, where its line is.
  it('a new search result scrolls the list to the top', () => {
    const scrollToOffset = jest.fn();
    const base = { loading: false, profile: { company_name: 'Test' }, matches: [{ id: '1', grants: {} }], isPro: false,
      fetchData: jest.fn(), signOut: jest.fn(), handleNewSearch: jest.fn() };
    (useHomeData as jest.Mock).mockReturnValue({ ...base, lastSearch: null });
    let root: any;
    const tree = () => (
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <HomeScreen navigation={mockNavigation} />
      </SafeAreaProvider>
    );
    act(() => { root = renderer.create(tree(), { createNodeMock: () => ({ scrollToOffset }) }); });
    expect(scrollToOffset).not.toHaveBeenCalled();
    (useHomeData as jest.Mock).mockReturnValue({ ...base, lastSearch: { matchesFound: 2, candidatesConsidered: 30 } });
    act(() => { root.update(tree()); });
    expect(scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: true });
    // Round 12-10 (A4): a starting search scrolls there too, where the running funnel is.
    scrollToOffset.mockClear();
    (useHomeData as jest.Mock).mockReturnValue({ ...base, lastSearch: null, searching: true });
    act(() => { root.update(tree()); });
    expect(scrollToOffset).toHaveBeenCalledTimes(1);
  });

  it('calls handleNewSearch from the top bar', () => {
    const mockHandleNewSearch = jest.fn();
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false,
      profile: { company_name: 'Test' },
      matches: [{ id: '1' }],
      isPro: false,
      fetchData: jest.fn(),
      signOut: jest.fn(),
      handleNewSearch: mockHandleNewSearch,
    });

    const root = renderScreen();
    act(() => {
      root.root.findByType('HomeTopBar').props.onSearch();
    });

    expect(mockHandleNewSearch).toHaveBeenCalled();
  });

  // Round 2 (Lumen P2-8): sign-out moved to Settings behind a confirmation; one tap next to the cog logged
  // the user out, and the text button squeezed the company name onto three lines.
  it('the menu has no one-tap sign-out (wide)', () => {
    mockLayoutMode = 'wide';
    const mockSignOut = jest.fn();
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false,
      profile: { company_name: 'Test' },
      matches: [{ id: '1' }],
      isPro: false,
      fetchData: jest.fn(),
      signOut: mockSignOut,
      handleNewSearch: jest.fn(),
    });

    const root = renderScreen();
    const labels = root.root
      .findAll((n) => typeof n.props.accessibilityLabel === 'string')
      .map((n) => n.props.accessibilityLabel as string);
    expect(labels).toContain('Beállítások');
    expect(labels.some((l) => /kijelentkez/i.test(l))).toBe(false);
    expect(mockSignOut).not.toHaveBeenCalled();
    mockLayoutMode = 'compact';
  });

  // Round 12-10 (Péter 20778): on a wide window the side menu replaces the top bar and its row of three buttons.
  describe('beside the side menu (wide)', () => {
    beforeEach(() => { mockLayoutMode = 'wide'; });
    afterEach(() => { mockLayoutMode = 'compact'; });
    const base = {
      loading: false, loadError: null, searching: false, profile: { company_name: 'T', user_id: 'u1' }, matches: [{ id: '1', grants: {} }], isPro: true,
      fetchData: jest.fn(), retryLoad: jest.fn(), handleNewSearch: jest.fn(),
    };
    const mount = (over: object = {}, params?: { search?: boolean | 'idle' }) => {
      const handleNewSearch = jest.fn();
      (useHomeData as jest.Mock).mockReturnValue({ ...base, handleNewSearch, ...over });
      const navigation = { navigate: jest.fn(), popTo: jest.fn(), replace: jest.fn(), setParams: jest.fn() } as any;
      let root: any;
      act(() => { root = renderer.create(<HomeScreen navigation={navigation} route={{ params }} />); });
      const menu = () => root.root.findAllByType(SideMenu)[0];
      const update = (next: object) => {
        (useHomeData as jest.Mock).mockReturnValue({ ...base, handleNewSearch, ...next });
        act(() => { root.update(<HomeScreen navigation={navigation} route={{ params }} />); });
      };
      return { root, navigation, handleNewSearch, menu, update };
    };

    it('the menu stands there instead of the top bar, and starts the search; a phone has the bar and no menu', () => {
      const wide = mount();
      expect(wide.root.root.findAllByType('HomeTopBar')).toHaveLength(0);
      expect(wide.menu().props).toMatchObject({ current: 'Home', isPro: true, searching: false, navigation: wide.navigation });
      act(() => { wide.menu().props.onSearch(); });
      expect(wide.handleNewSearch).toHaveBeenCalledTimes(1);
      mockLayoutMode = 'compact';
      const phone = mount();
      expect(phone.root.root.findAllByType('HomeTopBar')).toHaveLength(1);
      expect(phone.menu()).toBeUndefined();
    });

    it('the menu stays while the list loads and when it could not be read, without a search button then', () => {
      const { menu, update } = mount({ loading: true });
      const first = menu();
      expect(menu().props.onSearch).toBeUndefined();
      update({});
      expect(menu().props.onSearch).toBeDefined();
      expect(menu()).toBe(first);
      update({ loadError: 'matches', matches: [] });
      expect(menu().props.onSearch).toBeUndefined();
      // the reload at the end of a search keeps the button, which shows it
      update({ loading: true, searching: true });
      expect(menu().props).toMatchObject({ searching: true, onSearch: expect.any(Function) });
    });

    // Ellenőr, 12-24: the list was made again there, back at its top.
    it('a browser window that crosses the limit, both ways, keeps the list; a phone app has nothing around the page', () => {
      const os = Platform.OS;
      try {
        Platform.OS = 'web';
        const { root, menu, update } = mount();
        const list = () => root.root.findByType('FlatList');
        const first = list();
        for (const mode of ['compact', 'wide'] as const) {
          mockLayoutMode = mode;
          update({});
          expect(Boolean(menu())).toBe(mode === 'wide');
          expect(list()).toBe(first);
          // a width on the list itself would make another of its boxes scroll
          expect(list().props.style).toBeUndefined();
        }
      } finally {
        Platform.OS = os;
      }
      mockLayoutMode = 'compact';
      expect(mount().root.root.findAllByType(SideMenuLayout)).toHaveLength(0);
    });

    it('a search asked for in the menu while one runs is dropped; any other request waits', () => {
      const dropped = mount({ searching: true }, { search: 'idle' });
      expect(dropped.navigation.setParams).toHaveBeenCalledWith({ search: undefined });
      expect(mount({ searching: false }, { search: 'idle' }).navigation.setParams).not.toHaveBeenCalled();
      expect(mount({ searching: true }, { search: true }).navigation.setParams).not.toHaveBeenCalled();
    });
  });

  // Owner decision 2026-10-04 (Telegram 6053): no test ad unit may ship from the Home screen.
  // Card 4762e3d7: fresh matches first, the stale ones in a collapsed "Korábbi találatok (N)" section below.
  describe('stale matches section', () => {
    const fresh1 = { id: 'f1', status: 'new', match_score: 90, grants: { title: 'Friss 1' } };
    const fresh2 = { id: 'f2', status: 'viewed', match_score: 70, grants: { title: 'Friss 2' } };
    const stale1 = { id: 's1', status: 'stale', match_score: 85, grants: { title: 'Régi 1' } };
    const stale2 = { id: 's2', status: 'stale', match_score: 60, grants: { title: 'Régi 2' } };
    const withMatches = (matches: any[]) =>
      (useHomeData as jest.Mock).mockReturnValue({
        loading: false, profile: { company_name: 'Test Company' }, matches, isPro: false,
        fetchData: jest.fn(), signOut: jest.fn(), handleNewSearch: jest.fn(),
      });
    const footerOf = (root: any) => {
      let footer: any;
      act(() => { footer = renderer.create(root.root.findByType('FlatList').props.ListFooterComponent); });
      return footer;
    };

    it('lists only the fresh matches; the stale ones sit behind a collapsed toggle with their count', () => {
      withMatches([fresh1, fresh2, stale1, stale2]);
      const root = renderScreen();
      expect(root.root.findByType('FlatList').props.data.map((m: any) => m.id)).toEqual(['f1', 'f2']);
      const footer = footerOf(root);
      const toggle = footer.root.findByProps({ testID: 'home-stale-toggle' });
      expect(toggle.props.children).toBe('Korábbi találatok (2)');
      expect(toggle.props.accessibilityState).toEqual({ expanded: false });
      expect(footer.root.findAllByType('MatchCard')).toHaveLength(0);
    });

    it('opens on press, shows the stale cards with their rank continuing the list, and closes again', () => {
      withMatches([fresh1, fresh2, stale1, stale2]);
      const root = renderScreen();
      const closedToggle = footerOf(root).root.findByProps({ testID: 'home-stale-toggle' });
      act(() => { closedToggle.props.onPress(); });
      const open = footerOf(root);
      const cards = open.root.findAllByType('MatchCard');
      expect(cards.map((c: any) => [c.props.item.id, c.props.rank])).toEqual([['s1', 3], ['s2', 4]]);
      act(() => { cards[0].props.onPress(); });
      expect(mockNavigation.navigate).toHaveBeenCalledWith('GrantDetail', { match: stale1, rank: 3 });
      const openToggle = open.root.findByProps({ testID: 'home-stale-toggle' });
      expect(openToggle.props.accessibilityState).toEqual({ expanded: true });
      act(() => { openToggle.props.onPress(); });
      expect(footerOf(root).root.findAllByType('MatchCard')).toHaveLength(0);
    });

    it('no stale match: no section at all', () => {
      withMatches([fresh1, fresh2]);
      const root = renderScreen();
      expect(root.root.findByType('FlatList').props.ListFooterComponent).toBeNull();
    });

    it('only stale matches: the section starts open, so the list is never just a header', () => {
      withMatches([stale1, stale2]);
      const root = renderScreen();
      expect(root.root.findByType('FlatList').props.data).toEqual([]);
      const footer = footerOf(root);
      expect(footer.root.findByProps({ testID: 'home-stale-toggle' }).props.accessibilityState).toEqual({ expanded: true });
      expect(footer.root.findAllByType('MatchCard').map((c: any) => c.props.rank)).toEqual([1, 2]);
    });
  });

  it('the Home screen source uses no AdMob test unit', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'HomeScreen.tsx'), 'utf8');
    expect(src).not.toMatch(/TestIds/);
  });
  // Review 2026-11-03: the closed-test progress card is behind EXPO_PUBLIC_SHOW_TESTER_PROGRESS, on unless exactly "false".
  // Round 11-21 (Ellenőr J1-J3 after #263, card dc1b408e): the tests the #263 review found missing, and J3.
  describe('round 11-21: J3 and the missing tests', () => {
    const base = { isPro: false, fetchData: jest.fn(), retryLoad: jest.fn(), signOut: jest.fn(), handleNewSearch: jest.fn() };

    // H9: the page has one level-1 heading (#264). "B) Idővonal": it is the top bar's "P-Search" (HomeTopBar.test),
    // and the screen renders no other heading of its own.
    it('one top bar, and no other level-1 heading on the screen', () => {
      (useHomeData as jest.Mock).mockReturnValue({ ...base, loading: false, profile: { company_name: 'Teszt Kft.' }, matches: [] });
      let root: any;
      act(() => { root = renderer.create(<HomeScreen navigation={{ navigate: jest.fn(), replace: jest.fn() } as any} />); });
      expect(root.root.findAllByType('HomeTopBar')).toHaveLength(1);
      expect(root.root.findAll((n: any) => n.type === 'Text' && n.props.role === 'heading')).toHaveLength(0);
    });

    // H10: the tester days stay in the error state too.
    it.each(['profile', 'matches'] as const)('%s error: the status line with the tester days is still shown once', (loadError) => {
      mockTesterDays = 2;
      (useHomeData as jest.Mock).mockReturnValue({ ...base, loading: false, loadError, profile: loadError === 'profile' ? null : { company_name: 'T' }, matches: [] });
      let root: any;
      act(() => { root = renderer.create(<HomeScreen navigation={{ navigate: jest.fn(), replace: jest.fn() } as any} />); });
      expect(root.root.findAllByType('HomeStatusLine').map((n: any) => n.props.testerDays)).toEqual([2]);
    });

    // J3: the "Korábbi találatok" toggle kept out of the round search button's column. "B) Idővonal": that button is
    // gone, so the toggle has no right gutter any more.
    it('the stale toggle has no gutter for a floating button', () => {
      const fresh = { id: 'f1', status: 'new', match_score: 90, created_at: '', grants: {} };
      const stale = { id: 's1', status: 'stale', match_score: 50, created_at: '', grants: {} };
      (useHomeData as jest.Mock).mockReturnValue({ ...base, loading: false, profile: { company_name: 'T' }, matches: [fresh, stale] });
      let root: any;
      act(() => { root = renderer.create(<HomeScreen navigation={{ navigate: jest.fn(), replace: jest.fn() } as any} />); });
      let footer: any;
      act(() => { footer = renderer.create(root.root.findByType('FlatList').props.ListFooterComponent); });
      const toggle = footer.root.findByProps({ testID: 'home-stale-toggle' });
      expect(toggle.props.style.marginRight).toBeUndefined();
    });
  });

  describe('tester progress flag', () => {
    const saved = process.env.EXPO_PUBLIC_SHOW_TESTER_PROGRESS;
    afterEach(() => {
      if (saved === undefined) delete process.env.EXPO_PUBLIC_SHOW_TESTER_PROGRESS;
      else process.env.EXPO_PUBLIC_SHOW_TESTER_PROGRESS = saved;
    });

    it.each([
      [undefined, true],
      ['true', true],
      ['', true],
      ['FALSE', true],
      ['0', true],
      ['false', false],
    ])('EXPO_PUBLIC_SHOW_TESTER_PROGRESS=%p counts the tester days: %s', (value, on) => {
      if (value === undefined) delete process.env.EXPO_PUBLIC_SHOW_TESTER_PROGRESS;
      else process.env.EXPO_PUBLIC_SHOW_TESTER_PROGRESS = value;
      (useHomeData as jest.Mock).mockReturnValue({
        loading: false,
        profile: { company_name: 'Test Company' },
        matches: [],
        isPro: false,
        fetchData: jest.fn(),
        signOut: jest.fn(),
        handleNewSearch: jest.fn(),
      });
      renderScreen();
      expect(require('../../hooks/useTesterDays').useTesterDays).toHaveBeenLastCalledWith(on);
    });
  });
});

// Round 11-21 (#2, #4): the matches since the previous visit are marked, and the header gets the count and freshness.
describe('round 11-21: new since the previous visit', () => {
  const { useHomeStatus } = require('../../hooks/useHomeStatus');
  const match = (id: string, created_at: string, status = 'new') => ({
    id, business_id: 'b', grant_id: `g${id}`, match_score: 80, match_reasoning: '', status, created_at,
    grants: { id: `g${id}`, title: `Pályázat ${id}`, deadline: null },
  });
  const matches = [
    match('1', '2026-11-21T09:00:00Z'),
    match('2', '2026-11-10T09:00:00Z'),
    match('3', '2026-11-20T09:00:00Z', 'stale'),
  ];
  const render = (rows: object[] = matches) => {
    (useHomeData as jest.Mock).mockReturnValue({
      loading: false, loadError: null, profile: { company_name: 'Teszt Kft.', user_id: 'u1' }, matches: rows, isPro: false,
      fetchData: jest.fn(), retryLoad: jest.fn(), handleNewSearch: jest.fn(), hasSearched: true, searching: false,
    });
    let root: any;
    act(() => {
      root = renderer.create(<HomeScreen navigation={{ navigate: jest.fn(), replace: jest.fn() } as any} />);
    });
    return root;
  };
  const header = (root: any) => {
    const list = root.root.findByType('FlatList');
    const children = [].concat(list.props.ListHeaderComponent.props.children);
    return children.find((c: any) => c && c.type === 'HomeStatusLine') as any;
  };
  const isNewOf = (root: any, id: string) => {
    const list = root.root.findByType('FlatList');
    const item = matches.find((m) => m.id === id)!;
    if (list.props.data.includes(item)) {
      // vc23 (Lumen L3): the first cards come wrapped in their entrance animation.
      const rendered = list.props.renderItem({ item, index: 0 });
      return cardIn(rendered).props.isNew;
    }
    return root.root.findAllByType('MatchCard').find((c: any) => c.props.item.id === id)?.props.isNew;
  };

  afterEach(() => {
    mockHomeStatus.previousVisit = null;
    mockHomeStatus.freshness = null;
  });

  it('marks only the current matches created after the previous visit, and counts them', () => {
    mockHomeStatus.previousVisit = '2026-11-15T00:00:00Z';
    mockHomeStatus.freshness = { updatedAt: '2026-11-21T09:07:00Z', openCount: 52 };
    const root = render();
    expect(isNewOf(root, '1')).toBe(true);
    expect(isNewOf(root, '2')).toBe(false);
    const h = header(root);
    expect(h.props.newCount).toBe(1);
    expect(h.props.freshness).toEqual({ updatedAt: '2026-11-21T09:07:00Z', openCount: 52 });
    expect(useHomeStatus).toHaveBeenCalledWith('u1', matches);
  });

  // Ellenőr 11489 (D3): an excluded grant is on the list, but it is not a new match to look at.
  it('a match created since then whose call rules the company out is not counted as new', () => {
    mockHomeStatus.previousVisit = '2026-11-15T00:00:00Z';
    const excluded = { ...match('4', '2026-11-21T09:00:00Z'), exclusion_reason: 'Kizáró ok: cégméret' };
    const root = render([...matches, excluded]);
    expect(root.root.findByType('FlatList').props.data).toContain(excluded);
    expect(header(root).props.newCount).toBe(1);
  });

  // Ellenőr #267 (2): the stale section is collapsed while fresh matches exist; a new stale match was counted in the
  // header but its label was not on screen. A stale match is never "Új" now, so the count equals the visible labels.
  it('the header count equals the "Új" labels on screen, the stale section collapsed and opened', () => {
    mockHomeStatus.previousVisit = '2026-11-15T00:00:00Z';
    const root = render();
    const list = root.root.findByType('FlatList');
    const visibleLabels = () => {
      // vc23 (Lumen L3): the first cards come wrapped in their entrance animation.
      const cardOf = cardIn;
      const fresh = list.props.data.filter((item: any) => cardOf(list.props.renderItem({ item, index: 0 })).props.isNew).length;
      let footer: any;
      act(() => { footer = renderer.create(root.root.findByType('FlatList').props.ListFooterComponent); });
      const staleCards = footer.root.findAllByType('MatchCard').filter((c: any) => c.props.isNew).length;
      return { fresh, staleCards, footer };
    };
    const collapsed = visibleLabels();
    expect(header(root).props.newCount).toBe(collapsed.fresh + collapsed.staleCards);
    act(() => { collapsed.footer.root.findByProps({ testID: 'home-stale-toggle' }).props.onPress(); });
    const opened = visibleLabels();
    const staleCard = opened.footer.root.findAllByType('MatchCard');
    expect(staleCard.map((c: any) => [c.props.item.id, c.props.isNew])).toEqual([['3', false]]);
    expect(header(root).props.newCount).toBe(opened.fresh + opened.staleCards);
  });

  it('a first visit marks nothing', () => {
    mockHomeStatus.previousVisit = null;
    const root = render();
    expect(isNewOf(root, '1')).toBe(false);
    expect(header(root).props.newCount).toBe(0);
  });

  it('while the previous visit is read nothing is marked', () => {
    mockHomeStatus.previousVisit = undefined;
    const root = render();
    expect(isNewOf(root, '1')).toBe(false);
    expect(header(root).props.newCount).toBe(0);
  });
});

// UX round 2026-12-03 (Lumen #3, #5): sort and kind filter on the device, the search button stepping aside while
// reading, and a just-finished search counting as "searched" on the empty screen.
describe('UX round 2026-12-03', () => {
  const nav: any = { navigate: jest.fn(), setOptions: jest.fn(), addListener: jest.fn(() => jest.fn()) };
  const render = () => {
    let root: any;
    act(() => {
      root = renderer.create(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <HomeScreen navigation={nav} />
        </SafeAreaProvider>
      );
    });
    return root;
  };
  // calendar days: n times 24 hours is an hour off after a clock change, and late in the evening that is another day
  const day = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d.toISOString();
  };
  const rows = [
    { id: 'a', status: 'new', match_score: 95, grants: { title: 'A', deadline: day(40), amount_max: 5_000_000, grant_type: 'Vissza nem térítendő támogatás (VNT)' } },
    { id: 'b', status: 'new', match_score: 90, grants: { title: 'B', deadline: day(5), amount_max: 50_000_000, grant_type: 'Pénzügyi eszköz– hitel' } },
    { id: 'c', status: 'new', match_score: 85, grants: { title: 'C', deadline: day(20), amount_max: 1_000_000, grant_type: 'Vissza nem térítendő támogatás (VNT)' } },
  ];
  const base = { loading: false, profile: { company_name: 'Teszt' }, matches: rows, isPro: false, fetchData: jest.fn(), signOut: jest.fn(), handleNewSearch: jest.fn(), lastSearch: null, hasSearched: true, searching: false };
  // The header is an element tree handed to the FlatList (a host mock here): find the controls element in it.
  const findEl = (el: any): any => {
    if (!el || typeof el !== 'object') return null;
    if (Array.isArray(el)) { for (const x of el) { const f = findEl(x); if (f) return f; } return null; }
    if (el.props && typeof el.props.onSort === 'function') return el;
    return findEl(el.props?.children);
  };
  const controls = (root: any) => findEl(root.root.findByType('FlatList').props.ListHeaderComponent);
  const ids = (root: any) => root.root.findByType('FlatList').props.data.map((m: any) => m.id);

  it('a just-finished search makes the empty screen "none", even before the profile says so', () => {
    (useHomeData as jest.Mock).mockReturnValue({ ...base, matches: [], hasSearched: false, lastSearch: { matchesFound: 0, candidatesConsidered: 12 } });
    const root = render();
    expect(root.root.findByType('HomeEmptyState').props.kind).toBe('none');
  });

  it('the list header carries the count, the order and the kind filter; the order changes the list', () => {
    (useHomeData as jest.Mock).mockReturnValue(base);
    const root = render();
    // "B) Idővonal": the deadline order is the default (the timeline)
    expect(ids(root)).toEqual(['b', 'c', 'a']);
    const c = controls(root);
    expect(c.props.sort).toBe('deadline');
    expect(c.props.total).toBe(3);
    expect(c.props.kinds.map((k: any) => k.kind)).toEqual(['grant', 'loan']);
    act(() => c.props.onSort('recommended'));
    expect(ids(root)).toEqual(['a', 'b', 'c']);
    act(() => controls(root).props.onSort('amount'));
    expect(ids(root)).toEqual(['b', 'a', 'c']);
    act(() => controls(root).props.onKind('grant'));
    expect(ids(root)).toEqual(['a', 'c']);
    expect(controls(root).props.shown).toBe(2);
    // Ellenőr 10677 (M19): the funnel counts every fresh match, not the filtered list (3, not 2).
    const funnels = findEls(root.root.findByType('FlatList').props.ListHeaderComponent, (e) => e.type === 'SearchFunnel');
    expect(funnels.map((e: any) => e.props.funnel.steps.find((s: any) => s.key === 'fits').value)).toEqual([3]);
    // ... and names the nearest deadline of them all (the loan's, 5 days), not of the filtered grants (20).
    expect(funnels[0].props.funnel.note).toBe('Legközelebbi határidő: 5 nap');
  });

  // "B) Idővonal": a group header where a group starts (5 and 20 days urgent, 40 days "1-3 hónap"), only on the timeline.
  it('the timeline: a group header where a group starts, the card beside the line; no headers in another order', () => {
    (useHomeData as jest.Mock).mockReturnValue(base);
    const root = render();
    const row = (index: number) => {
      const list = root.root.findByType('FlatList');
      return list.props.renderItem({ item: list.props.data[index], index });
    };
    const groups = (el: any) => findEls(el, (e) => typeof e.props.group === 'string').map((e) => e.props.group);
    expect([0, 1, 2].map((i) => groups(row(i)))).toEqual([['urgent'], [], ['months']]);
    expect(cardIn(row(0)).props.style).toBeTruthy();
    act(() => controls(root).props.onSort('recommended'));
    expect([0, 1, 2].map((i) => groups(row(i)))).toEqual([[], [], []]);
    expect(cardIn(row(0)).props.style).toBeUndefined();
  });

  it('the list header has no search button of its own (the top bar has it)', () => {
    (useHomeData as jest.Mock).mockReturnValue(base);
    const root = render();
    expect(controls(root).props.onSearch).toBeUndefined();
  });

  // Feature 6 (Péter 20014, 12-05): from 1024 px on the web the details sit beside the list.
  describe('list and details side by side', () => {
    const withMatches = () =>
      (useHomeData as jest.Mock).mockReturnValue({
        loading: false,
        profile: { company_name: 'Test' },
        matches: [{ id: '1', grants: {} }, { id: '2', grants: {} }],
        isPro: false,
        fetchData: jest.fn(),
        signOut: jest.fn(),
        handleNewSearch: jest.fn(),
      });
    const pane = (root: renderer.ReactTestRenderer) => root.root.findAll((n) => (n.type as unknown) === 'GrantDetailView');
    // The test FlatList renders no rows: each card comes from renderItem (unwrapping the entrance animation).
    const cards = (root: renderer.ReactTestRenderer) => {
      const list = root.root.findByType('FlatList' as any);
      return list.props.data.map((item: any, index: number) => {
        return cardIn(list.props.renderItem({ item, index }));
      });
    };
    const selected = (root: renderer.ReactTestRenderer) => cards(root).map((c: any) => c.props.selected);

    const sideNavigation = { navigate: jest.fn(), replace: jest.fn() } as any;
    const renderSide = () => {
      let root!: renderer.ReactTestRenderer;
      act(() => { root = renderer.create(<HomeScreen navigation={sideNavigation} />); });
      return root;
    };

    afterEach(() => { mockLayoutMode = 'compact'; sideNavigation.navigate.mockClear(); });

    it('wide: the first match shows beside the list (not counted as an opening); a picked card replaces it in place', () => {
      mockLayoutMode = 'wide';
      withMatches();
      const root = renderSide();
      expect(pane(root)).toHaveLength(1);
      expect(pane(root)[0].props).toMatchObject({ embedded: true, trackOpen: false, rank: 1 });
      expect(pane(root)[0].props.match.id).toBe('1');
      expect(selected(root)).toEqual([true, false]);

      const second = cards(root)[1];
      act(() => { second.props.onPress(); });
      expect(sideNavigation.navigate).not.toHaveBeenCalled();
      expect(pane(root)[0].props.match.id).toBe('2');
      expect(pane(root)[0].props).toMatchObject({ trackOpen: true, rank: 2 });
      expect(selected(root)).toEqual([false, true]);
    });

    // Round 12-10 (C3): an answer may send the grant to the end of the list; the one being answered stays in the pane.
    it('wide: the grant answered in the pane stays there when the list is ordered anew', () => {
      mockLayoutMode = 'wide';
      withMatches();
      const root = renderSide();
      act(() => { pane(root)[0].props.onAnswered(); });
      (useHomeData as jest.Mock).mockReturnValue({
        ...(useHomeData as jest.Mock)(),
        matches: [{ id: '2', grants: {} }, { id: '1', grants: {}, exclusion_reason: 'Kizáró ok: cégméret' }],
      });
      act(() => { root.update(<HomeScreen navigation={sideNavigation} />); });
      expect(pane(root)[0].props.match).toMatchObject({ id: '1', exclusion_reason: 'Kizáró ok: cégméret' });
    });

    it('compact: no side pane, and a card opens the details screen', () => {
      withMatches();
      const root = renderSide();
      expect(pane(root)).toHaveLength(0);
      expect(selected(root)).toEqual([false, false]);
      const first = cards(root)[0];
      act(() => { first.props.onPress(); });
      expect(sideNavigation.navigate).toHaveBeenCalledWith('GrantDetail', { match: expect.objectContaining({ id: '1' }), rank: 1 });
    });
  });
});
