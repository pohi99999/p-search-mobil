import AsyncStorage from '@react-native-async-storage/async-storage';
import { useState } from 'react';
import { Alert, AppState } from 'react-native';
import { waitFor } from '@testing-library/react-native';
import { renderHook, act } from '../../test-utils/renderHook';
import { readFileSync } from 'fs';
import { join } from 'path';
import { resetCallTextsForTest } from '../../lib/callTexts';
import { useHomeData, resetSessionEventsForTest } from '../useHomeData';
import { track } from '../../services/events';
import { sanitizeMeta } from '../../services/eventMeta';
import { supabase } from '../../lib/supabase';
import { useBilling } from '../../context/BillingContext';
import { useProfile } from '../../context/ProfileContext';
import { logger } from '../../utils/logger';

jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn(),
      signOut: jest.fn(),
    },
    from: jest.fn(),
    functions: {
      invoke: jest.fn(),
    }
  },
}));

jest.mock('../../context/BillingContext', () => ({
  useBilling: jest.fn(),
}));

jest.mock('../../context/ProfileContext', () => ({
  useProfile: jest.fn(),
}));

jest.mock('../../utils/logger', () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
  },
}));

describe('useHomeData', () => {
  const mockNavigation: any = {
    replace: jest.fn(),
    navigate: jest.fn(),
  };

  const mockSession = { user: { id: 'test-user-id' } };
  const mockBusinessProfile = { id: 'test-business-id', user_id: 'test-user-id' };
  const mockUserProfile = { id: 'test-user-id', search_count: 0 };
  const mockMatches = [{ id: 'match-1', match_score: 95 }];

  beforeEach(() => {
    jest.clearAllMocks();
    (useBilling as jest.Mock).mockReturnValue({ isPro: false });
    (useProfile as jest.Mock).mockReturnValue({ refreshProfile: jest.fn().mockResolvedValue(undefined), setProfile: jest.fn() });

    Alert.alert = jest.fn();
    supabase.functions.invoke = jest.fn().mockResolvedValue({ data: { success: true }, error: null });

    (supabase.auth.getSession as jest.Mock).mockResolvedValue({
      data: { session: mockSession },
    });
  });

  const setupSupabaseMocks = (
    profileError = null,
    profileData: any = mockBusinessProfile,
    userData: any = mockUserProfile,
    matchesError = null,
    matchesData: any = mockMatches,
    updateError = null,
    plans: { data: any; error: any } = { data: [], error: null },
    userError: any = null
  ) => {
    const mockFrom = jest.fn((table: string) => {
      if (table === 'business_profiles') {
        return {
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          limit: jest.fn().mockReturnThis(),
          maybeSingle: jest.fn().mockResolvedValue({ data: profileData, error: profileError }),
        };
      }
      if (table === 'profiles') {
        const chain: any = {
          select: jest.fn().mockReturnThis(),
          update: jest.fn().mockReturnThis(),
          eq: jest.fn().mockImplementation(() => {
              if (chain.update.mock.calls.length > 0) {
                  return Promise.resolve({ error: updateError });
              }
              return chain;
          }),
          single: jest.fn().mockResolvedValue({ data: userData, error: userError }),
        };
        return chain;
      }
      if (table === 'action_plans') {
        return {
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockResolvedValue(plans),
        };
      }
      if (table === 'grant_matches') {
        return {
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          order: jest.fn().mockResolvedValue({ data: matchesData, error: matchesError }),
        };
      }
      return {};
    });

    (supabase.from as jest.Mock).mockImplementation(mockFrom);
  };

  // Round 12-31 (Stratéga 2): the company was edited, and the list is still the search before that.
  describe('matches scored from older company data', () => {
    const SCAN = '2026-12-20T10:00:00Z';
    const NOW = '2026-12-31T10:00:00Z';
    const row = (over: object = {}) => ({ ...mockBusinessProfile, company_name: 'Példa Kft.', goals: 'CNC gép', updated_at: SCAN, ...over });
    // The stored company and user, as the database has them at each read.
    let company: any;
    let user: any;
    const mount = async (matches: object[] = mockMatches) => {
      setupSupabaseMocks(null, mockBusinessProfile, mockUserProfile, null, matches);
      const tables = (supabase.from as jest.Mock).getMockImplementation()!;
      (supabase.from as jest.Mock).mockImplementation((t: string) => {
        if (t === 'business_profiles') { const q: any = { select: () => q, eq: () => q, limit: () => q, maybeSingle: async () => ({ data: company, error: null }) }; return q; }
        if (t === 'profiles') { const q: any = { select: () => q, eq: () => q, single: async () => ({ data: user, error: null }) }; return q; }
        return tables(t);
      });
      const view = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(view.result.current.loading).toBe(false));
      await act(async () => {});
      return view;
    };
    beforeEach(async () => {
      await AsyncStorage.clear();
      company = row();
      user = { id: 'test-user-id', last_scan_at: SCAN };
    });

    it('is said after an edit, and not before', async () => {
      const { result } = await mount();
      expect(result.current.resultsOutdated).toBe(false);
      company = row({ goals: 'Elektromos kisteherautó', updated_at: NOW });
      await act(async () => { await result.current.fetchData(); });
      expect(result.current.resultsOutdated).toBe(true);
    });

    it('an answer of the quick check does not say it, nor after a restart', async () => {
      const first = await mount();
      company = row({ project_county: 'Zala', updated_at: NOW });
      await act(async () => { await first.result.current.fetchData(); });
      expect(first.result.current.resultsOutdated).toBe(false);
      expect((await mount()).result.current.resultsOutdated).toBe(false);
    });

    it('a search ends it, and hides it while it runs', async () => {
      company = row({ goals: 'más', updated_at: NOW });
      const { result } = await mount();
      expect(result.current.resultsOutdated).toBe(true);
      let give!: (v: unknown) => void;
      supabase.functions.invoke = jest.fn().mockImplementation((fn: string) => (fn === 'match-grants' ? new Promise((r) => { give = r; }) : Promise.resolve({ data: {}, error: null })));
      let run!: Promise<void>;
      await act(async () => { run = result.current.handleNewSearch(); });
      expect(result.current.resultsOutdated).toBe(false);
      user = { ...user, last_scan_at: '2026-12-31T10:01:00Z' };
      await act(async () => { give({ data: { matches_found: 1, candidates_considered: 12 }, error: null }); await run; });
      expect(result.current.searching).toBe(false);
      expect(result.current.resultsOutdated).toBe(false);
    });

    it.each([['the goals: said, the search read the old ones', { goals: 'más' }, true], ['an answer of the quick check: not said', { project_county: 'Zala' }, false]])(
      'the company is written while the search runs, %s', async (_name, over, said) => {
        const { result } = await mount();
        supabase.functions.invoke = jest.fn().mockImplementation(async (fn: string) => {
          if (fn !== 'match-grants') return { data: {}, error: null };
          await new Promise((r) => setTimeout(r, 5));
          company = row({ ...(over as object), updated_at: '2026-12-31T10:00:30Z' });
          user = { ...user, last_scan_at: '2026-12-31T10:01:00Z' };
          return { data: { matches_found: 1, candidates_considered: 12 }, error: null };
        });
        await act(async () => { await result.current.handleNewSearch(); });
        await act(async () => {});
        expect(result.current.resultsOutdated).toBe(said);
      });

    it('is not said of an empty list', async () => {
      company = row({ goals: 'más', updated_at: NOW });
      const { result } = await mount([]);
      expect(result.current.hasSearched).toBe(true);
      expect(result.current.resultsOutdated).toBe(false);
    });

    it('a failed search leaves it', async () => {
      company = row({ goals: 'más', updated_at: NOW });
      const { result } = await mount();
      supabase.functions.invoke = jest.fn().mockResolvedValue({ data: null, error: { context: { status: 500 } } });
      await act(async () => { await result.current.handleNewSearch(); });
      expect(result.current.resultsOutdated).toBe(true);
    });
  });

  // Round 12-10 (B2): the documents' "search with the new data" button opens the home with { search: true }.
  describe('a search asked for by another screen', () => {
    const searches = () => (supabase.functions.invoke as jest.Mock).mock.calls.filter(([fn]: [string]) => fn === 'match-grants');
    const answer = () => Promise.resolve({ data: { matches_found: 1, candidates_considered: 12 }, error: null });
    const searchedUser = { id: 'test-user-id', last_scan_at: '2026-12-01T00:00:00Z' };
    // The route of a mounted home: setParams clears the request and renders again, as the navigator does.
    const mountHome = (requested: boolean) => {
      let set: (v: boolean) => void = () => {};
      const navigation: any = {
        replace: jest.fn(),
        navigate: jest.fn(),
        setParams: jest.fn((p: { search?: boolean }) => set(p.search === true)),
      };
      const { result } = renderHook(() => {
        const [search, setSearch] = useState(requested);
        set = setSearch;
        return useHomeData(navigation, search);
      });
      return { navigation, result, ask: () => set(true) };
    };
    const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); }); };

    it('starts one manual search once the data is loaded, clears the request, and a reload does not repeat it', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, searchedUser);
      (supabase.functions.invoke as jest.Mock).mockImplementation(answer);
      const { navigation, result } = mountHome(true);
      expect(searches()).toHaveLength(0);
      await waitFor(() => expect(result.current.lastSearch).not.toBeNull());
      expect(searches()).toEqual([['match-grants', { body: { business_profile_id: 'test-business-id' } }]]);
      expect((track as jest.Mock).mock.calls.filter(([e]: [string]) => e === 'search_start')).toEqual([['search_start', { trigger: 'manual' }]]);
      expect(navigation.setParams).toHaveBeenCalledTimes(1);
      expect(navigation.setParams).toHaveBeenCalledWith({ search: undefined });
      await act(async () => { await result.current.fetchData(); });
      await settle();
      expect(searches()).toHaveLength(1);
    });

    it('without a request a company already searched gets no search', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, searchedUser);
      const { navigation, result } = mountHome(false);
      await waitFor(() => expect(result.current.loading).toBe(false));
      await settle();
      expect(searches()).toHaveLength(0);
      expect(navigation.setParams).not.toHaveBeenCalled();
    });

    it('a company never searched gets one search, not the first one and the asked one', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, { id: 'test-user-id', last_scan_at: null }, null, []);
      (supabase.functions.invoke as jest.Mock).mockImplementation(answer);
      const { result } = mountHome(true);
      await waitFor(() => expect(result.current.lastSearch).not.toBeNull());
      await settle();
      expect(searches()).toHaveLength(1);
    });

    // The usual way: the tab bar keeps the home under the documents, so it is mounted and idle when the request comes.
    it('asked on a home already open: one search starts, and a second request starts another', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, searchedUser);
      (supabase.functions.invoke as jest.Mock).mockImplementation(answer);
      const { result, ask } = mountHome(false);
      await waitFor(() => expect(result.current.loading).toBe(false));
      await settle();
      expect(searches()).toHaveLength(0);
      await act(async () => { ask(); });
      await waitFor(() => expect(result.current.lastSearch).not.toBeNull());
      await settle();
      expect(searches()).toHaveLength(1);
      await act(async () => { ask(); });
      await settle();
      expect(searches()).toHaveLength(2);
    });

    it('asked during a running search: the second starts when the first has ended', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, searchedUser);
      const release: ((v: unknown) => void)[] = [];
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) =>
        fn === 'match-grants' ? new Promise((resolve) => { release.push(resolve); }) : Promise.resolve({ data: {}, error: null }));
      const { result, ask } = mountHome(false);
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => { void result.current.handleNewSearch(); });
      await act(async () => { ask(); });
      await settle();
      expect(searches()).toHaveLength(1);
      await act(async () => { release[0]({ data: { matches_found: 1, candidates_considered: 12 }, error: null }); });
      await waitFor(() => expect(searches()).toHaveLength(2));
      await act(async () => { release[1]({ data: { matches_found: 2, candidates_considered: 12 }, error: null }); });
      await settle();
      expect(searches()).toHaveLength(2);
    });

    it('a list that failed to load starts no search; after the retry it does', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, searchedUser, { message: 'offline' } as any, null);
      (supabase.functions.invoke as jest.Mock).mockImplementation(answer);
      const { navigation, result } = mountHome(true);
      await waitFor(() => expect(result.current.loadError).toBe('matches'));
      await settle();
      expect(searches()).toHaveLength(0);
      expect(navigation.setParams).not.toHaveBeenCalled();
      setupSupabaseMocks(null, mockBusinessProfile, searchedUser);
      await act(async () => { await result.current.retryLoad(); });
      await waitFor(() => expect(searches()).toHaveLength(1));
    });
  });

  describe('usage events (card [G2])', () => {
    const calls = (name: string) => (track as jest.Mock).mock.calls.filter(([e]: [string]) => e === name);
    // Every recorded meta passes the whitelist unchanged: no key would be dropped on the way to app_events.
    const expectWhitelisted = () => {
      for (const [, meta] of (track as jest.Mock).mock.calls) {
        if (meta !== undefined) expect(sanitizeMeta(meta)).toEqual(meta);
      }
    };
    beforeEach(() => resetSessionEventsForTest());

    it('app_open once per session, match_list_view once with stale and expired counts', async () => {
      const rows = [
        { id: 'a', status: 'new', match_score: 90, grants: { deadline: '2999-01-01T00:00:00Z' } },
        { id: 'b', status: 'stale', match_score: 60, grants: { deadline: null } },
      ];
      setupSupabaseMocks(null, mockBusinessProfile, mockUserProfile, null, rows);
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(calls('match_list_view')).toHaveLength(1));
      expect(calls('app_open')).toHaveLength(1);
      expect(calls('match_list_view')[0][1]).toEqual({ n_total: 2, n_stale: 1, n_expired: 0 });
      await act(async () => { await result.current.fetchData(); });
      expect(calls('app_open')).toHaveLength(1);
      expect(calls('match_list_view')).toHaveLength(1);
      expectWhitelisted();
    });

    it('a manual search: search_start manual, then search_result ok with the counts and a duration', async () => {
      setupSupabaseMocks();
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) =>
        Promise.resolve(fn === 'match-grants' ? { data: { matches_found: 3, candidates_considered: 12 }, error: null } : { data: {}, error: null }),
      );
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => { await result.current.handleNewSearch(); });
      expect(calls('search_start')[0][1]).toEqual({ trigger: 'manual' });
      const meta = calls('search_result')[0][1];
      expect(meta).toMatchObject({ ok: true, matches_found: 3, candidates_considered: 12 });
      expect(typeof meta.duration_ms).toBe('number');
      expectWhitelisted();
    });

    it('the automatic first search is search_start after_onboarding', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, { id: 'test-user-id', last_scan_at: null }, null, []);
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) =>
        Promise.resolve(fn === 'match-grants' ? { data: { matches_found: 0 }, error: null } : { data: {}, error: null }),
      );
      renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(calls('search_start')).toHaveLength(1));
      expect(calls('search_start')[0][1]).toEqual({ trigger: 'after_onboarding' });
    });

    it('the daily cap: daily_limit_hit, search_result ok:false daily_limit, and the paywall opens as home_limit', async () => {
      setupSupabaseMocks();
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) =>
        fn === 'match-grants'
          ? Promise.resolve({ data: null, error: { context: { status: 403, json: () => Promise.resolve({ code: 'daily_limit', error: 'Elérted a napi keretet.' }) } } })
          : Promise.resolve({ data: {}, error: null }),
      );
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => { await result.current.handleNewSearch(); });
      expect(calls('daily_limit_hit')).toHaveLength(1);
      expect(calls('search_result')[0][1]).toMatchObject({ ok: false, error_code: 'daily_limit' });
      const buttons = (Alert.alert as jest.Mock).mock.calls.find(([t]: [string]) => t === 'Napi keresési limit')[2];
      buttons[1].onPress();
      expect(mockNavigation.navigate).toHaveBeenCalledWith('Paywall', { source: 'home_limit' });
      expectWhitelisted();
    });

    it('a failed search reads the search count again, and a failure of that is only logged', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, { ...mockUserProfile, daily_search_count: 1 });
      (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: { context: { status: 503, json: () => Promise.resolve({}) } } });
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.userProfile?.daily_search_count).toBe(1);
      setupSupabaseMocks(null, mockBusinessProfile, { ...mockUserProfile, daily_search_count: 2 });
      await act(async () => { await result.current.handleNewSearch(); });
      expect(result.current.userProfile?.daily_search_count).toBe(2);
      (supabase.from as jest.Mock).mockImplementation(() => { throw new Error('offline'); });
      await act(async () => { await result.current.handleNewSearch(); });
      expect(result.current.userProfile?.daily_search_count).toBe(2);
      expect(result.current.searching).toBe(false);
    });

    it('the AI quota: search_result with gemini_quota and whether the search was given back, no text', async () => {
      setupSupabaseMocks();
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) =>
        fn === 'match-grants'
          ? Promise.resolve({ data: null, error: { context: { status: 429, json: () => Promise.resolve({ code: 'gemini_quota', error: 'A napi AI-keret elfogyott.', search_refunded: true }) } } })
          : Promise.resolve({ data: {}, error: null }),
      );
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => { await result.current.handleNewSearch(); });
      const meta = calls('search_result')[0][1];
      expect(meta).toMatchObject({ ok: false, error_code: 'gemini_quota', search_refunded: true });
      expect(JSON.stringify(meta)).not.toMatch(/AI-keret/);
      expect(calls('daily_limit_hit')).toHaveLength(0);
      expectWhitelisted();
    });

    it('app_open again after more than 30 minutes in the background, not after a short one', async () => {
      let onChange: (state: string) => void = () => {};
      jest.spyOn(AppState, 'addEventListener').mockImplementation(((_t: string, h: (state: string) => void) => {
        onChange = h;
        return { remove: jest.fn() };
      }) as never);
      const clock = jest.spyOn(Date, 'now');
      setupSupabaseMocks();
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(calls('app_open')).toHaveLength(1);
      clock.mockReturnValue(1_000_000);
      act(() => onChange('background'));
      clock.mockReturnValue(1_000_000 + 5 * 60 * 1000);
      act(() => onChange('active'));
      expect(calls('app_open')).toHaveLength(1);
      act(() => onChange('background'));
      clock.mockReturnValue(1_000_000 + 5 * 60 * 1000 + 31 * 60 * 1000);
      act(() => onChange('active'));
      expect(calls('app_open')).toHaveLength(2);
      clock.mockRestore();
    });

    it('a network failure is search_result ok:false network', async () => {
      setupSupabaseMocks();
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) =>
        fn === 'match-grants' ? Promise.reject(new Error('Network request failed')) : Promise.resolve({ data: {}, error: null }),
      );
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => { await result.current.handleNewSearch(); });
      expect(calls('search_result')[0][1]).toMatchObject({ ok: false, error_code: 'network' });
    });
  });

  describe('empty home and the first search (card [D])', () => {
    const matchGrantsCalls = () =>
      (supabase.functions.invoke as jest.Mock).mock.calls.filter(([fn]: [string]) => fn === 'match-grants').length;

    it('a company never scanned gets its first search started once, by itself', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, { id: 'test-user-id', last_scan_at: null }, null, []);
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) =>
        Promise.resolve(fn === 'match-grants' ? { data: { matches_found: 0 }, error: null } : { data: {}, error: null }),
      );
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(matchGrantsCalls()).toBe(1));
      expect(result.current.hasSearched).toBe(false);
      // vc23 (Lumen L3): no "AI keresés kész" modal; the result is state the home screen shows.
      await waitFor(() => expect(result.current.lastSearch).toEqual({ matchesFound: 0, candidatesConsidered: 0 }));
      expect(Alert.alert).not.toHaveBeenCalledWith('AI keresés kész', expect.anything());
      await act(async () => { await result.current.fetchData(); });
      expect(matchGrantsCalls()).toBe(1);
    });

    it('a failed first search is not retried in a loop', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, { id: 'test-user-id', last_scan_at: null }, null, []);
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) =>
        Promise.resolve(fn === 'match-grants' ? { data: null, error: { message: 'boom' } } : { data: {}, error: null }),
      );
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(matchGrantsCalls()).toBe(1));
      await waitFor(() => expect(result.current.searching).toBe(false));
      await act(async () => { await result.current.fetchData(); });
      expect(matchGrantsCalls()).toBe(1);
    });

    it('a company already scanned starts nothing and counts as searched', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, { id: 'test-user-id', last_scan_at: '2026-10-20T08:00:00Z' }, null, []);
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.hasSearched).toBe(true);
      expect(matchGrantsCalls()).toBe(0);
    });
  });

  describe('expired grants (card [C])', () => {
    const past = { deadline: '2020-01-01T00:00:00Z' };
    const future = { deadline: '2999-01-01T00:00:00Z' };
    const rows = [
      { id: 'open', status: 'new', match_score: 90, grants: future },
      { id: 'expired', status: 'new', match_score: 80, grants: past },
      { id: 'expired-with-plan', status: 'new', match_score: 70, grants: past },
    ];

    it('hides an expired match nobody acted on, keeps the one with an action plan', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, mockUserProfile, null, rows, null, {
        data: [{ match_id: 'expired-with-plan' }, { match_id: null }],
        error: null,
      });
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.matches.map((m: any) => m.id)).toEqual(['open', 'expired-with-plan']);
    });

    it('a failed action plan lookup hides nothing', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, mockUserProfile, null, rows, null, {
        data: null,
        error: { message: 'boom' },
      });
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.matches.map((m: any) => m.id)).toEqual(['open', 'expired', 'expired-with-plan']);
      expect(logger.warn).toHaveBeenCalled();
    });
  });

  // Round 6 (Péter 18328, Marveen 9167): weak (< 50) and non-financial stored matches are hidden until the next search.
  describe('weak and non-financial matches (round 6)', () => {
    const future = { deadline: '2999-01-01T00:00:00Z', amount_min: 1_000_000, amount_max: null };
    const rows = [
      { id: 'strong', status: 'new', match_score: 70, grants: { ...future, title: 'Eszközbeszerzés' } },
      { id: 'weak', status: 'new', match_score: 45, grants: { ...future, title: 'Hitelprogram' } },
      { id: 'weak-with-plan', status: 'new', match_score: 42, grants: { ...future, title: 'Digitalizáció' } },
      {
        id: 'membership',
        status: 'new',
        match_score: 80,
        grants: { deadline: '2999-01-01T00:00:00Z', title: 'Klaszter minősítés', amount_min: null, amount_max: null },
      },
    ];

    it('hides a weak and a non-financial match, keeps the weak one with an action plan', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, mockUserProfile, null, rows, null, {
        data: [{ match_id: 'weak-with-plan' }],
        error: null,
      });
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.matches.map((m: any) => m.id).sort()).toEqual(['strong', 'weak-with-plan']);
    });

    it('a failed action plan lookup hides nothing here either', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, mockUserProfile, null, rows, null, { data: null, error: { message: 'boom' } });
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.matches).toHaveLength(4);
    });
  });

  describe('fetchData', () => {
    it('handles missing session', async () => {
      (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: null } });
      const { result } = renderHook(() => useHomeData(mockNavigation));

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(supabase.from).not.toHaveBeenCalled();
    });

    it('fetches data successfully', async () => {
      setupSupabaseMocks();

      const { result } = renderHook(() => useHomeData(mockNavigation));

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.profile).toEqual(mockBusinessProfile);
      expect(result.current.matches).toMatchObject(mockMatches);
      expect(mockNavigation.replace).not.toHaveBeenCalled();
    });

    it('redirects to Onboarding if profile is missing', async () => {
      setupSupabaseMocks(null, null);

      const { result } = renderHook(() => useHomeData(mockNavigation));

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(mockNavigation.replace).toHaveBeenCalledWith('Onboarding');
    });

    // Round 4 P1-1, measured on the phone in flight mode: a failed read sent an existing user to the empty form.
    it.each([
      ['a network failure', { message: 'TypeError: Network request failed' }],
      ['a server error', { code: '500', message: 'Test error' }],
      ['PGRST116, which the limit(1).maybeSingle() read never gets for "no row"', { code: 'PGRST116', message: 'x' }],
    ])('%s on the profile read: an error state, not the Onboarding', async (_name, error) => {
      setupSupabaseMocks(error as any, null);

      const { result } = renderHook(() => useHomeData(mockNavigation));

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(logger.error).toHaveBeenCalledWith(error);
      expect(result.current.loadError).toBe('profile');
      expect(mockNavigation.replace).not.toHaveBeenCalled();
    });

    it('a failed read of the profiles row is a load error too, and the company is not treated as never searched', async () => {
      const error = { message: 'TypeError: Network request failed' };
      setupSupabaseMocks(null, mockBusinessProfile, null, null, [], null, { data: [], error: null }, error);

      const { result } = renderHook(() => useHomeData(mockNavigation));

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.loadError).toBe('profile');
      expect(mockNavigation.replace).not.toHaveBeenCalled();
      expect(supabase.functions.invoke).not.toHaveBeenCalled();
    });

    it('no profiles row (PGRST116 on .single()) is no load error', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, null, null, mockMatches, null, { data: [], error: null }, { code: 'PGRST116' });

      const { result } = renderHook(() => useHomeData(mockNavigation));

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.loadError).toBeNull();
    });

    it('a read that finds no row, and only that, goes to the Onboarding, with no load error', async () => {
      setupSupabaseMocks(null, null);

      const { result } = renderHook(() => useHomeData(mockNavigation));

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.loadError).toBeNull();
      expect(mockNavigation.replace).toHaveBeenCalledWith('Onboarding');
    });

    // Round 4 P1-2: a failed list read looked like "no grant fits you".
    it('a failed matches read is its own state, and starts no AI search for a company never scanned', async () => {
      const matchesErr = new Error('Matches error');
      setupSupabaseMocks(null, mockBusinessProfile, { id: 'test-user-id', last_scan_at: null }, matchesErr as any);

      const { result } = renderHook(() => useHomeData(mockNavigation));

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(logger.error).toHaveBeenCalledWith(matchesErr);
      expect(result.current.loadError).toBe('matches');
      expect(result.current.profile).toEqual(mockBusinessProfile);
      expect(supabase.functions.invoke).not.toHaveBeenCalled();
    });

    it('retryLoad reads again, the context profile too, clears the error, and searches nothing', async () => {
      const refreshProfile = jest.fn().mockResolvedValue(undefined);
      (useProfile as jest.Mock).mockReturnValue({ refreshProfile, setProfile: jest.fn() });
      setupSupabaseMocks(null, mockBusinessProfile, mockUserProfile, new Error('Matches error') as any);
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loadError).toBe('matches'));

      setupSupabaseMocks();
      await act(async () => { await result.current.retryLoad(); });

      expect(refreshProfile).toHaveBeenCalledTimes(1);
      expect(result.current.loadError).toBeNull();
      expect(result.current.matches).toMatchObject(mockMatches);
      expect(supabase.functions.invoke).not.toHaveBeenCalled();
    });

    it('a failed reload keeps the list on the screen', async () => {
      setupSupabaseMocks();
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.matches).toMatchObject(mockMatches));

      setupSupabaseMocks(null, mockBusinessProfile, mockUserProfile, new Error('Matches error') as any);
      await act(async () => { await result.current.fetchData(); });

      expect(result.current.loadError).toBe('matches');
      expect(result.current.matches).toMatchObject(mockMatches);
    });

    it('handles catch block in fetchData', async () => {
       const unexpectedErr = new Error('Session error');
       (supabase.auth.getSession as jest.Mock).mockRejectedValue(unexpectedErr);

       const { result } = renderHook(() => useHomeData(mockNavigation));

       await waitFor(() => expect(result.current.loading).toBe(false));

       expect(logger.error).toHaveBeenCalledWith(unexpectedErr);
       expect(result.current.loading).toBe(false);
       expect(result.current.loadError).toBe('profile');
    });
  });

  describe('signOut', () => {
    it('calls supabase.auth.signOut', async () => {
      setupSupabaseMocks();
      const { result } = renderHook(() => useHomeData(mockNavigation));

      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        await result.current.signOut();
      });

      expect(supabase.auth.signOut).toHaveBeenCalled();
    });
  });

  describe('handleNewSearch', () => {
    it('alerts if user profile is missing', async () => {
      setupSupabaseMocks(null, mockBusinessProfile, null);
      const { result } = renderHook(() => useHomeData(mockNavigation));

      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        await result.current.handleNewSearch();
      });

      expect(Alert.alert).toHaveBeenCalledWith("Felhasználói profil nem található!");
    });

    it('handles Pro user search', async () => {
      (useBilling as jest.Mock).mockReturnValue({ isPro: true });
      setupSupabaseMocks();
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) => {
        if (fn === 'match-grants') {
          return Promise.resolve({ data: { success: true, matches_found: 3 }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { result } = renderHook(() => useHomeData(mockNavigation));

      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        await result.current.handleNewSearch();
      });

      // The search must actually run the matching engine -- this is the only
      // thing that creates grant_matches rows.
      expect(supabase.functions.invoke).toHaveBeenCalledWith('match-grants', {
        body: { business_profile_id: mockBusinessProfile.id },
      });
      expect(supabase.functions.invoke).toHaveBeenCalledWith('trigger-n8n-webhook', expect.any(Object));
      expect(result.current.lastSearch?.matchesFound).toBe(3);
      expect(Alert.alert).not.toHaveBeenCalledWith('AI keresés kész', expect.anything());
    });

    // Card 6303fd73: 429/503 from match-grants carry {code, error}; the Hungarian text must reach the
    // user instead of the generic failure, and only "busy" offers an immediate retry.
    const aiUnavailable = (status: number, code: string, error: string) => ({
      data: null,
      error: { context: { status, json: () => Promise.resolve({ code, error }) } },
    });

    it('429 gemini_quota: shows the server text, no retry button', async () => {
      (useBilling as jest.Mock).mockReturnValue({ isPro: true });
      setupSupabaseMocks();
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) =>
        fn === 'match-grants'
          ? Promise.resolve(aiUnavailable(429, 'gemini_quota', 'A napi AI-keret elfogyott, holnap 09:00 után próbáld újra.'))
          : Promise.resolve({ data: {}, error: null }),
      );
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => {
        await result.current.handleNewSearch();
      });
      expect(Alert.alert).toHaveBeenCalledWith(
        'Napi AI-keret',
        'A napi AI-keret elfogyott, holnap 09:00 után próbáld újra.',
        [{ text: 'Bezár', style: 'cancel' }],
      );
      expect(Alert.alert).not.toHaveBeenCalledWith('Hiba', expect.anything());
    });

    it('503 gemini_busy: shows the server text and "Újra" runs the search again', async () => {
      (useBilling as jest.Mock).mockReturnValue({ isPro: true });
      setupSupabaseMocks();
      let matchCalls = 0;
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) => {
        if (fn !== 'match-grants') return Promise.resolve({ data: {}, error: null });
        matchCalls += 1;
        return Promise.resolve(
          matchCalls === 1
            ? aiUnavailable(503, 'gemini_busy', 'Az AI-szolgáltatás átmenetileg túlterhelt, próbáld újra egy perc múlva.')
            : { data: { success: true, matches_found: 1 }, error: null },
        );
      });
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => {
        await result.current.handleNewSearch();
      });
      const call = (Alert.alert as jest.Mock).mock.calls.find((c) => c[0] === 'Az AI most túlterhelt');
      expect(call).toBeDefined();
      expect(call![1]).toBe('Az AI-szolgáltatás átmenetileg túlterhelt, próbáld újra egy perc múlva.');
      const retry = (call![2] as Array<{ text: string; onPress?: () => void }>).find((b) => b.text === 'Újra');
      expect(retry).toBeDefined();
      await act(async () => {
        retry!.onPress!();
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(matchCalls).toBe(2);
      await waitFor(() => expect(result.current.lastSearch?.matchesFound).toBe(1));
    });

    it('Free user: search runs match-grants directly (no increment-search-count)', async () => {
      (useBilling as jest.Mock).mockReturnValue({ isPro: false });
      setupSupabaseMocks();
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) => {
        if (fn === 'match-grants') {
          return Promise.resolve({ data: { success: true, matches_found: 2 }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => {
        await result.current.handleNewSearch();
      });

      // Search is free now: no pre-check call, straight to the matching engine.
      expect(supabase.functions.invoke).not.toHaveBeenCalledWith('increment-search-count');
      expect(supabase.functions.invoke).toHaveBeenCalledWith('match-grants', {
        body: { business_profile_id: mockBusinessProfile.id },
      });
      expect(result.current.lastSearch).toEqual({ matchesFound: 2, candidatesConsidered: 0 });
      expect(Alert.alert).not.toHaveBeenCalledWith('AI keresés kész', expect.anything());
    });

    it('surfaces an error when the matching engine fails', async () => {
      setupSupabaseMocks();
      (useBilling as jest.Mock).mockReturnValue({ isPro: true });
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) => {
        if (fn === 'match-grants') {
          return Promise.resolve({ data: null, error: new Error('boom') });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => {
        await result.current.handleNewSearch();
      });

      expect(Alert.alert).toHaveBeenCalledWith('Hiba', expect.stringContaining('Nem sikerült lefuttatni a keresést'));
      expect(result.current.searching).toBe(false);
    });

    it('Free user over the daily cap: match-grants 403 -> Paywall (no generic error)', async () => {
      (useBilling as jest.Mock).mockReturnValue({ isPro: false });
      setupSupabaseMocks();
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) => {
        if (fn === 'match-grants') {
          const err = Object.assign(new Error('over cap'), { context: { status: 403 } });
          return Promise.resolve({ data: null, error: err });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => {
        await result.current.handleNewSearch();
      });

      expect(mockNavigation.navigate).toHaveBeenCalledWith('Paywall', { source: 'home_limit' });
      expect(supabase.functions.invoke).not.toHaveBeenCalledWith('increment-search-count');
      expect(supabase.functions.invoke).not.toHaveBeenCalledWith('trigger-n8n-webhook', expect.any(Object));
      expect(Alert.alert).not.toHaveBeenCalledWith('Hiba', expect.stringContaining('Nem sikerült'));
    });

    it('Free user: a non-403 match-grants error shows a generic alert, not the Paywall', async () => {
      (useBilling as jest.Mock).mockReturnValue({ isPro: false });
      setupSupabaseMocks();
      (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) => {
        if (fn === 'match-grants') {
          return Promise.resolve({ data: null, error: new Error('boom') });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => {
        await result.current.handleNewSearch();
      });

      expect(Alert.alert).toHaveBeenCalledWith('Hiba', expect.stringContaining('Nem sikerült lefuttatni a keresést'));
      expect(mockNavigation.navigate).not.toHaveBeenCalledWith('Paywall', expect.anything());
      expect(mockNavigation.navigate).not.toHaveBeenCalledWith('Paywall');
    });
  });

  // vc23 (Lumen L3): the server's two counts reach the screen, and no modal opens.
  it('a finished search keeps both counts for the summary line', async () => {
    (useBilling as jest.Mock).mockReturnValue({ isPro: true });
    setupSupabaseMocks();
    (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) =>
      Promise.resolve(fn === 'match-grants'
        ? { data: { success: true, matches_found: 6, candidates_considered: 60 }, error: null }
        : { data: {}, error: null }),
    );
    const { result } = renderHook(() => useHomeData(mockNavigation));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.lastSearch).toBeNull();
    await act(async () => { await result.current.handleNewSearch(); });
    expect(result.current.lastSearch).toEqual({ matchesFound: 6, candidatesConsidered: 60 });
    expect(Alert.alert).not.toHaveBeenCalledWith('AI keresés kész', expect.anything());
  });

  // Ellenőr #268 (K5): on a phone the screen reader hears the same line the screen shows.
  it('a finished search is announced to the screen reader', async () => {
    const { AccessibilityInfo } = require('react-native');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    (useBilling as jest.Mock).mockReturnValue({ isPro: true });
    setupSupabaseMocks();
    (supabase.functions.invoke as jest.Mock).mockImplementation((fn: string) =>
      Promise.resolve(fn === 'match-grants'
        ? { data: { success: true, matches_found: 0, candidates_considered: 54 }, error: null }
        : { data: {}, error: null }),
    );
    const { result } = renderHook(() => useHomeData(mockNavigation));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.handleNewSearch(); });
    expect(announce).toHaveBeenCalledWith('A cégprofilodhoz legközelebb álló 54 kiírást értékeltük. Ez a keresés nem hozott új találatot.');
    announce.mockRestore();
  });

  // Round 12-10 (C1): the windows are put on before anything decides by the deadline.
  it('a call whose one deadline has passed stays on the list while a window is ahead, and a later failed read of the windows does not take it off', async () => {
    const source_url = 'https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=JTF';
    const rows = [
      { id: 'a', status: 'new', match_score: 90, grants: { deadline: '2020-01-01T00:00:00Z', source_url } },
      { id: 'b', status: 'new', match_score: 80, grants: { deadline: '2999-01-01T00:00:00Z', source_url: null } },
    ];
    setupSupabaseMocks(null, mockBusinessProfile, mockUserProfile, null, rows);
    const tables = (supabase.from as jest.Mock).getMockImplementation()!;
    const answer = { data: [{ call_code: 'JTF', label: '', opens_at: '2998-01-01T00:00:00Z', closes_at: '2998-06-01T00:00:00Z', amount_min: null, amount_max: null, checked_on: '2026-12-10' }], error: null as unknown };
    (supabase.from as jest.Mock).mockImplementation((t: string) => (t === 'grant_windows' ? { select: async () => answer } : tables(t)));
    const first = renderHook(() => useHomeData(mockNavigation));
    await waitFor(() => expect(first.result.current.matches.map((m) => m.id)).toEqual(['a', 'b']));
    expect(first.result.current.matches[0].grants).toMatchObject({ deadline: '2998-06-01T00:00:00Z', opens_at: '2998-01-01T00:00:00Z' });
    answer.error = { message: 'no such table' };
    const second = renderHook(() => useHomeData(mockNavigation));
    await waitFor(() => expect(second.result.current.matches.map((m) => m.id)).toEqual(['a', 'b']));
    expect(second.result.current.loadError).toBeNull();
    // Nothing was ever read on this device: the calls keep their one deadline.
    await AsyncStorage.clear();
    const third = renderHook(() => useHomeData(mockNavigation));
    await waitFor(() => expect(third.result.current.matches.map((m) => m.id)).toEqual(['b']));
    expect(third.result.current.loadError).toBeNull();
  });

  // Round 12-10 (C3): the exclusions are worked out from the profile the screens share, not from the one read at load.
  describe('the quick check moves the grants', () => {
    const CODE = 'KEHOP_PLUSZ-5.1.0-26';
    const calls = JSON.parse(readFileSync(join(__dirname, '../../lib/__tests__/fixtures/callTexts.json'), 'utf8'));
    const source_url = `https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=${CODE}`;
    const rows = [
      { id: 'k510', status: 'new', match_score: 0, match_reasoning: 'Kizáró ok: a megvalósítás helye (…)', grants: { deadline: null, source_url } },
      { id: 'other', status: 'new', match_score: 80, match_reasoning: 'Illik.', grants: { deadline: null, source_url: null } },
    ];
    const company = (project_county: string, id = mockBusinessProfile.id) => ({ ...mockBusinessProfile, id, project_county });
    const load = (answer: object) => {
      setupSupabaseMocks(null, company('Zala'), mockUserProfile, null, rows);
      const tables = (supabase.from as jest.Mock).getMockImplementation()!;
      (supabase.from as jest.Mock).mockImplementation((t: string) => (t === 'grant_call_texts' ? { select: async () => answer } : tables(t)));
    };
    const context = (profile: object | null) => {
      const setProfile = jest.fn();
      (useProfile as jest.Mock).mockReturnValue({ refreshProfile: jest.fn(), setProfile, profile });
      return setProfile;
    };
    const listed = (r: { current: ReturnType<typeof useHomeData> }) => r.current.matches.map((m) => m.id);
    beforeEach(() => resetCallTextsForTest());

    it('excluded: last, with its reason; after the answer it waits for a score, and nothing is read again', async () => {
      load({ data: calls, error: null });
      const setProfile = context(null);
      const { result, rerender } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(listed(result)).toEqual(['other', 'k510']));
      expect(result.current.matches[1].exclusion_reason).toMatch(/^Kizáró ok: a megvalósítás helye .+Zala\)$/);
      expect(setProfile).toHaveBeenCalledWith(company('Zala'));

      const reads = (supabase.from as jest.Mock).mock.calls.length;
      (useProfile as jest.Mock).mockReturnValue({ refreshProfile: jest.fn(), setProfile, profile: company('Heves') });
      rerender();
      const back = result.current.matches.find((m) => m.id === 'k510')!;
      expect(back.exclusion_reason).toBeNull();
      expect(back.awaits_score).toBe(true);
      expect((supabase.from as jest.Mock).mock.calls).toHaveLength(reads);
    });

    it("another company's profile in the context is not used", async () => {
      load({ data: calls, error: null });
      context(company('Heves', 'someone-else'));
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(listed(result)).toEqual(['other', 'k510']));
      expect(result.current.matches[1].exclusion_reason).not.toBeNull();
    });

    it('without the rules table the list is as before', async () => {
      load({ data: null, error: { message: 'no such table' } });
      context(null);
      const { result } = renderHook(() => useHomeData(mockNavigation));
      await waitFor(() => expect(listed(result)).toEqual(['other']));
      expect(result.current.loadError).toBeNull();
    });
  });
});
