import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Platform, Alert } from 'react-native';
import Purchases from 'react-native-purchases';
import { ANSWER_WITHIN_MS, BillingProvider, RETRY_AFTER_MS, useBilling, chooseSubscriptionOption, isTrialActive } from './BillingContext';
import { logger } from '../utils/logger';
import { isPurchasesError } from '../utils/error';
import { supabase } from '../lib/supabase';

let mockEnv = {
  API_KEY_ANDROID: 'test-android-key',
  API_KEY_IOS: 'test-ios-key',
};

jest.mock('../config/env', () => ({
  get API_KEY_ANDROID() { return mockEnv.API_KEY_ANDROID; },
  get API_KEY_IOS() { return mockEnv.API_KEY_IOS; },
}));

jest.mock('../utils/error', () => {
  const original = jest.requireActual('../utils/error');
  return {
    ...original,
    isPurchasesError: jest.fn(),
  };
});

jest.mock('react-native-purchases', () => {
  return {
    configure: jest.fn(),
    getCustomerInfo: jest.fn().mockResolvedValue({ entitlements: { active: {} } }),
    logIn: jest.fn().mockResolvedValue({ customerInfo: { entitlements: { active: {} } }, created: false }),
    logOut: jest.fn().mockResolvedValue({ entitlements: { active: {} } }),
    getOfferings: jest.fn().mockResolvedValue({ current: null }),
    addCustomerInfoUpdateListener: jest.fn(),
    removeCustomerInfoUpdateListener: jest.fn(),
    restorePurchases: jest.fn(),
    purchasePackage: jest.fn(),
    purchaseSubscriptionOption: jest.fn(),
    PURCHASES_ERROR_CODE: {
      PURCHASE_CANCELLED_ERROR: 'PURCHASE_CANCELLED_ERROR',
    },
  };
});

jest.mock('../utils/logger', () => ({
  logger: {
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

let mockSession: { user: { id: string } } | null = null;
// The web reads profiles.subscription_tier: what the query answers, per user id, and what it was asked.
let mockTiers: Record<string, string> = {};
let mockTierError: { message: string } | null = null;
const mockTierQueries: string[] = [];
// The trial columns per user id (merged into the row), and what start_pro_trial answers.
let mockTrials: Record<string, { trial_started_at: string | null; trial_ends_at: string | null }> = {};
let mockRpcError: { message: string } | null = null;
const mockRpc = jest.fn();
// Reads held back on purpose: maybeSingle() for these ids waits until the test releases it.
let mockHeld: Record<string, (v: unknown) => void> = {};
let mockHoldIds: Set<string> = new Set();
let mockAuthCallback: ((event: string, session: { user: { id: string } } | null) => void) | null = null;
// Every listener there is now, as the real client calls them (mockAuthCallback is the last one alone).
const mockAuthCallbacks = new Set<NonNullable<typeof mockAuthCallback>>();
jest.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn(() => Promise.resolve({ data: { session: mockSession } })),
      onAuthStateChange: jest.fn((cb) => {
        mockAuthCallback = cb;
        mockAuthCallbacks.add(cb);
        return { data: { subscription: { unsubscribe: () => mockAuthCallbacks.delete(cb) } } };
      }),
    },
    from: jest.fn((table: string) => ({
      select: (cols: string) => ({
        eq: (col: string, id: string) => ({
          maybeSingle: () => {
            mockTierQueries.push(`${table}.${cols} ${col}=${id}`);
            if (mockHoldIds.has(id)) {
              const tier = mockTiers[id];
              return new Promise((resolve) => {
                mockHeld[id] = () => resolve({ data: tier === undefined ? null : { subscription_tier: tier, ...mockTrials[id] }, error: null });
              });
            }
            if (mockTierError) return Promise.resolve({ data: null, error: mockTierError });
            const tier = mockTiers[id];
            return Promise.resolve({ data: tier === undefined ? null : { subscription_tier: tier, ...mockTrials[id] }, error: null });
          },
        }),
      }),
    })),
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

describe('BillingContext', () => {
  const originalDev = global.__DEV__;

  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'ios';
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockEnv = {
      API_KEY_ANDROID: 'test-android-key',
      API_KEY_IOS: 'test-ios-key',
    };
    global.__DEV__ = false;
    mockSession = null;
    mockTiers = {};
    mockTierError = null;
    mockTierQueries.length = 0;
    mockAuthCallback = null;
    mockAuthCallbacks.clear();
    mockHeld = {};
    mockHoldIds = new Set();
    mockTrials = {};
    mockRpcError = null;
    mockRpc.mockImplementation(async (fn: string) => {
      if (mockRpcError) return { data: null, error: mockRpcError };
      // the server starts the trial: the next read sees it
      const id = mockSession?.user.id ?? 'nobody';
      mockTrials[id] = { trial_started_at: new Date().toISOString(), trial_ends_at: new Date(Date.now() + 14 * 86400_000).toISOString() };
      return { data: mockTrials[id].trial_ends_at, error: null, fn };
    });
    (isPurchasesError as jest.Mock).mockReturnValue(false);
  });

  afterAll(() => {
    global.__DEV__ = originalDev;
  });

  // Unmount every rendered provider, so a running trial's end timer does not keep jest alive.
  const mounted: any[] = [];
  afterEach(async () => {
    await act(async () => { while (mounted.length) mounted.pop().unmount(); });
  });

  const renderProvider = async () => {
    let contextValue: any;
    const TestComponent = () => {
      contextValue = useBilling();
      return null;
    };
    let root: any;
    await act(async () => {
      root = renderer.create(
        <BillingProvider>
          <TestComponent />
        </BillingProvider>
      );
    });
    mounted.push(root);
    return {
      getContext: () => contextValue,
      root
    };
  };

  // P-Search kör 12-03 (Marveen 10136): the web has no RevenueCat; a user who paid in the Android app must be Pro
  // there too. The web reads the server's mirror, profiles.subscription_tier; Android and iOS stay on RevenueCat.
  describe('Web: the Pro state is the server tier', () => {
    beforeEach(() => {
      Platform.OS = 'web';
    });

    it('a signed-in user with tier pro is Pro on the web, from their own profiles row, without RevenueCat', async () => {
      mockSession = { user: { id: 'paid-user' } };
      mockTiers = { 'paid-user': 'pro' };
      const { getContext } = await renderProvider();
      expect(getContext().isPro).toBe(true);
      expect(getContext().isLoading).toBe(false);
      expect(mockTierQueries).toEqual(['profiles.subscription_tier, trial_started_at, trial_ends_at id=paid-user']);
      expect(Purchases.configure).not.toHaveBeenCalled();
      expect(Purchases.getCustomerInfo).not.toHaveBeenCalled();
    });

    it('tier free, a missing row, no session or a failed read: not Pro (never guessed)', async () => {
      mockSession = { user: { id: 'free-user' } };
      mockTiers = { 'free-user': 'free' };
      expect((await renderProvider()).getContext().isPro).toBe(false);

      mockSession = { user: { id: 'no-row' } };
      expect((await renderProvider()).getContext().isPro).toBe(false);

      mockSession = null;
      mockTierQueries.length = 0;
      expect((await renderProvider()).getContext().isPro).toBe(false);
      expect(mockTierQueries).toEqual([]);

      mockSession = { user: { id: 'paid-user' } };
      mockTiers = { 'paid-user': 'pro' };
      mockTierError = { message: 'network down' };
      const failed = await renderProvider();
      expect(failed.getContext().isPro).toBe(false);
      expect(failed.getContext().isLoading).toBe(false);
      expect(logger.warn).toHaveBeenCalledWith('Reading the subscription tier failed:', 'network down');
    });

    it('follows sign-in and sign-out: a Pro user signing in becomes Pro, signing out drops it', async () => {
      mockTiers = { 'paid-user': 'pro', 'free-user': 'free' };
      const { getContext } = await renderProvider();
      expect(getContext().isPro).toBe(false);
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'paid-user' } }); });
      expect(getContext().isPro).toBe(true);
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'free-user' } }); });
      expect(getContext().isPro).toBe(false);
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'paid-user' } }); });
      expect(getContext().isPro).toBe(true);
      await act(async () => { mockAuthCallback?.('SIGNED_OUT', null); });
      expect(getContext().isPro).toBe(false);
    });

    it('restore on the web re-reads the server tier (a purchase made in the app shows up) instead of throwing', async () => {
      mockSession = { user: { id: 'paid-user' } };
      const { getContext } = await renderProvider();
      expect(getContext().isPro).toBe(false);
      mockTiers = { 'paid-user': 'pro' };
      let result: any;
      await act(async () => { result = await getContext().restorePurchases(); });
      expect(result).toEqual({ isPro: true });
      expect(getContext().isPro).toBe(true);
      expect(Purchases.restorePurchases).not.toHaveBeenCalled();
    });

    it('buying stays unavailable on the web (a separate decision)', async () => {
      mockSession = { user: { id: 'paid-user' } };
      mockTiers = { 'paid-user': 'pro' };
      const { getContext } = await renderProvider();
      let result: any;
      await act(async () => { result = await getContext().purchasePackage({} as any); });
      expect(result).toBe('unavailable');
      expect(Purchases.purchasePackage).not.toHaveBeenCalled();
    });

    // Ellenőr 10162: the reads answer in any order; only the latest one may set isPro.
    it('RACE A: a pro user signs in and out before the read answers; the late pro answer does not make the signed-out state Pro', async () => {
      mockTiers = { 'paid-user': 'pro' };
      mockHoldIds = new Set(['paid-user']);
      const { getContext } = await renderProvider();
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'paid-user' } }); });
      await act(async () => { mockAuthCallback?.('SIGNED_OUT', null); });
      expect(getContext().isPro).toBe(false);
      await act(async () => { mockHeld['paid-user'](undefined); });
      expect(getContext().isPro).toBe(false);
    });

    it('RACE B: pro out, free in; the free answer first, the old pro answer last: the free user stays free', async () => {
      mockTiers = { 'paid-user': 'pro', 'free-user': 'free' };
      mockHoldIds = new Set(['paid-user', 'free-user']);
      const { getContext } = await renderProvider();
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'paid-user' } }); });
      await act(async () => { mockAuthCallback?.('SIGNED_OUT', null); });
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'free-user' } }); });
      await act(async () => { mockHeld['free-user'](undefined); });
      expect(getContext().isPro).toBe(false);
      await act(async () => { mockHeld['paid-user'](undefined); });
      expect(getContext().isPro).toBe(false);
    });

    it('control: the same answers in order end on the last user (the guard drops only stale answers)', async () => {
      mockTiers = { 'free-user': 'free', 'paid-user': 'pro' };
      mockHoldIds = new Set(['free-user', 'paid-user']);
      const { getContext } = await renderProvider();
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'free-user' } }); });
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'paid-user' } }); });
      await act(async () => { mockHeld['free-user'](undefined); });
      expect(getContext().isPro).toBe(false);
      await act(async () => { mockHeld['paid-user'](undefined); });
      expect(getContext().isPro).toBe(true);
    });

    it('a token refresh (same user) does not re-read, so a transient error cannot drop a paying user to free', async () => {
      mockSession = { user: { id: 'paid-user' } };
      mockTiers = { 'paid-user': 'pro' };
      const { getContext } = await renderProvider();
      expect(getContext().isPro).toBe(true);
      mockTierQueries.length = 0;
      mockTierError = { message: 'network blip' };
      await act(async () => { mockAuthCallback?.('TOKEN_REFRESHED', { user: { id: 'paid-user' } }); });
      expect(mockTierQueries).toEqual([]);
      expect(getContext().isPro).toBe(true);
    });

    it('the phone takes the purchase from the server tier too: the row says pro, and RevenueCat knows of none (2027-01-01)', async () => {
      Platform.OS = 'android';
      mockSession = { user: { id: 'paid-user' } };
      mockTiers = { 'paid-user': 'pro' };
      const { getContext } = await renderProvider();
      expect([getContext().isPro, getContext().subscribed, getContext().trial.available]).toEqual([true, true, false]);
      expect(mockTierQueries).toEqual(['profiles.subscription_tier, trial_started_at, trial_ends_at id=paid-user']);
      expect(Purchases.configure).toHaveBeenCalled();
    });
  });

  describe('Initialization', () => {

    it('logs the Supabase user into RevenueCat so the webhook can map the tier', async () => {
      Platform.OS = 'ios';
      mockSession = { user: { id: 'user-xyz' } };
      await renderProvider();
      expect(Purchases.logIn).toHaveBeenCalledWith('user-xyz');
    });

    it('does not call logIn when no user is signed in', async () => {
      Platform.OS = 'ios';
      mockSession = null;
      await renderProvider();
      expect(Purchases.logIn).not.toHaveBeenCalled();
    });

    it('cleans up customer info update listener on unmount', async () => {
      const { root } = await renderProvider();
      expect(Purchases.addCustomerInfoUpdateListener).toHaveBeenCalled();

      await act(async () => {
        root.unmount();
      });

      expect(Purchases.removeCustomerInfoUpdateListener).toHaveBeenCalled();
    });
    it('configures for iOS and fetches customer info and offerings', async () => {
      Platform.OS = 'ios';
      (Purchases.getOfferings as jest.Mock).mockResolvedValueOnce({
        current: { availablePackages: [{ identifier: 'pro_monthly' }] }
      });
      const { getContext } = await renderProvider();

      expect(Purchases.configure).toHaveBeenCalledWith({ apiKey: 'test-ios-key' });
      expect(Purchases.getCustomerInfo).toHaveBeenCalled();
      expect(Purchases.getOfferings).toHaveBeenCalled();
      expect(getContext().packages.length).toBe(1);
      expect(getContext().isLoading).toBe(false);
    });

    it('configures for Android and fetches customer info', async () => {
      Platform.OS = 'android';
      const { getContext } = await renderProvider();

      expect(Purchases.configure).toHaveBeenCalledWith({ apiKey: 'test-android-key' });
      expect(getContext().isLoading).toBe(false);
    });

    it('skips initialization on iOS if placeholder API key', async () => {
      Platform.OS = 'ios';
      mockEnv.API_KEY_IOS = 'placeholder-key';
      const { getContext } = await renderProvider();

      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('RevenueCat iOS API key is missing or placeholder'));
      expect(Purchases.configure).not.toHaveBeenCalled();
      expect(getContext().isLoading).toBe(false);
    });

    it('skips initialization on Android if placeholder API key', async () => {
      Platform.OS = 'android';
      mockEnv.API_KEY_ANDROID = 'PLACEHOLDER_KEY';
      const { getContext } = await renderProvider();

      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('RevenueCat Android API key is missing or placeholder'));
      expect(Purchases.configure).not.toHaveBeenCalled();
      expect(getContext().isLoading).toBe(false);
    });

    it('handles setup error gracefully', async () => {
      (Purchases.configure as jest.Mock).mockRejectedValueOnce(new Error('Setup failed'));
      const { getContext } = await renderProvider();

      expect(logger.warn).toHaveBeenCalledWith('Error setting up RevenueCat (prevented crash):', 'Setup failed');
      expect(getContext().isLoading).toBe(false);
    });
  });

  describe('Pro Status (__DEV__ vs Prod)', () => {
    it('sets isPro to true automatically in __DEV__', async () => {
      global.__DEV__ = true;
      (Purchases.getCustomerInfo as jest.Mock).mockResolvedValueOnce({ entitlements: { active: {} } });
      const { getContext } = await renderProvider();

      expect(getContext().isPro).toBe(true);
    });

    it('sets isPro to true if customer has pro entitlement in prod', async () => {
      global.__DEV__ = false;
    mockSession = null;
      (Purchases.getCustomerInfo as jest.Mock).mockResolvedValueOnce({
        entitlements: { active: { pro: {} } }
      });
      const { getContext } = await renderProvider();

      expect(getContext().isPro).toBe(true);
    });

    it('sets isPro to false if customer lacks pro entitlement in prod', async () => {
      global.__DEV__ = false;
    mockSession = null;
      (Purchases.getCustomerInfo as jest.Mock).mockResolvedValueOnce({
        entitlements: { active: {} }
      });
      const { getContext } = await renderProvider();

      expect(getContext().isPro).toBe(false);
    });

    it('updates pro status when customer info changes via listener', async () => {
      global.__DEV__ = false;
    mockSession = null;
      let listener: any;
      (Purchases.addCustomerInfoUpdateListener as jest.Mock).mockImplementation((cb) => {
        listener = cb;
      });

      const { getContext } = await renderProvider();
      expect(getContext().isPro).toBe(false);

      // Simulate listener update
      await act(async () => {
        listener({ entitlements: { active: { pro: {} } } });
      });

      expect(getContext().isPro).toBe(true);
    });
  });

  // P-Search kör 12-03, route B (Péter 19601): the 14-day trial lives on the server (PR #312); the app reads it on
  // every platform, can start it, and after a trial buys the base plan, not the intro offer (one offer per customer).
  describe('The 14-day trial', () => {
    const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();
    const running = () => ({ trial_started_at: inDays(-2), trial_ends_at: inDays(12) });
    const ended = () => ({ trial_started_at: inDays(-20), trial_ends_at: inDays(-6) });

    it('a running trial is Pro on the web and on Android, with its end; not available again', async () => {
      for (const os of ['web', 'android'] as const) {
        Platform.OS = os;
        mockSession = { user: { id: 'trial-user' } };
        mockTiers = { 'trial-user': 'free' };
        mockTrials = { 'trial-user': running() };
        const { getContext } = await renderProvider();
        expect(getContext().isPro).toBe(true);
        expect(getContext().trial.active).toBe(true);
        expect(getContext().trial.endsAt?.toISOString()).toBe(mockTrials['trial-user'].trial_ends_at);
        expect(getContext().trial.available).toBe(false);
        expect(getContext().trial.introOfferEligible).toBe(false);
      }
    });

    it('an ended trial is free, not available again, and no intro offer', async () => {
      Platform.OS = 'web';
      mockSession = { user: { id: 'ended-user' } };
      mockTiers = { 'ended-user': 'free' };
      mockTrials = { 'ended-user': ended() };
      const { getContext } = await renderProvider();
      expect(getContext().isPro).toBe(false);
      expect(getContext().trial).toEqual(expect.objectContaining({ active: false, available: false, introOfferEligible: false }));
    });

    it('a free user who never had it: available, intro offer eligible; signed out or Pro: not available', async () => {
      Platform.OS = 'web';
      mockSession = { user: { id: 'free-user' } };
      mockTiers = { 'free-user': 'free', 'paid-user': 'pro' };
      let ctx = (await renderProvider()).getContext();
      expect(ctx.trial).toEqual({ active: false, endsAt: null, available: true, introOfferEligible: true });

      mockSession = null;
      ctx = (await renderProvider()).getContext();
      expect(ctx.trial.available).toBe(false);

      mockSession = { user: { id: 'paid-user' } };
      ctx = (await renderProvider()).getContext();
      expect(ctx.isPro).toBe(true);
      expect(ctx.trial.available).toBe(false);
    });

    it('startTrial calls the server once and the user is Pro right after, without a reload', async () => {
      Platform.OS = 'web';
      mockSession = { user: { id: 'free-user' } };
      mockTiers = { 'free-user': 'free' };
      const { getContext } = await renderProvider();
      expect(getContext().isPro).toBe(false);
      let result: unknown;
      await act(async () => { result = await getContext().startTrial(); });
      expect(result).toBe('started');
      expect(mockRpc).toHaveBeenCalledWith('start_pro_trial');
      expect(getContext().isPro).toBe(true);
      expect(getContext().trial.active).toBe(true);
      expect(getContext().trial.available).toBe(false);
    });

    it('startTrial maps the server refusals and does not change the state', async () => {
      Platform.OS = 'web';
      mockSession = { user: { id: 'free-user' } };
      mockTiers = { 'free-user': 'free' };
      const { getContext } = await renderProvider();
      for (const [msg, expected] of [['trial_used', 'used'], ['already_pro', 'already_pro'], ['not_signed_in', 'signed_out'], ['boom', 'failed']]) {
        mockRpcError = { message: msg };
        let result: unknown;
        await act(async () => { result = await getContext().startTrial(); });
        expect(result).toBe(expected);
        expect(getContext().isPro).toBe(false);
      }
      mockSession = null;
      const out = await renderProvider();
      mockRpc.mockClear();
      let result: unknown;
      await act(async () => { result = await out.getContext().startTrial(); });
      expect(result).toBe('signed_out');
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it('the trial ends while the app is open: isPro turns false at the end without a new read', async () => {
      jest.useFakeTimers();
      try {
        Platform.OS = 'web';
        mockSession = { user: { id: 'trial-user' } };
        mockTiers = { 'trial-user': 'free' };
        mockTrials = { 'trial-user': { trial_started_at: inDays(-14), trial_ends_at: new Date(Date.now() + 5_000).toISOString() } };
        const { getContext } = await renderProvider();
        expect(getContext().isPro).toBe(true);
        mockTierQueries.length = 0;
        await act(async () => { jest.advanceTimersByTime(6_000); });
        expect(getContext().isPro).toBe(false);
        expect(getContext().trial.active).toBe(false);
        expect(mockTierQueries).toEqual([]);
      } finally {
        jest.useRealTimers();
      }
    });

    it('Ellenőr 10166: a SIGNED_IN for the same user with a failed read keeps the previous state; another user gets free', async () => {
      Platform.OS = 'web';
      mockSession = { user: { id: 'paid-user' } };
      mockTiers = { 'paid-user': 'pro', 'trial-user': 'free' };
      mockTrials = { 'trial-user': running() };
      const { getContext } = await renderProvider();
      expect(getContext().isPro).toBe(true);
      mockTierError = { message: 'network blip' };
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'paid-user' } }); });
      expect(getContext().isPro).toBe(true);
      // a different user whose read fails is not shown the previous user's Pro
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'trial-user' } }); });
      expect(getContext().isPro).toBe(false);
      // and the trial user's own failed re-read keeps their (now known) state
      mockTierError = null;
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'trial-user' } }); });
      expect(getContext().isPro).toBe(true);
      mockTierError = { message: 'network blip' };
      await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'trial-user' } }); });
      expect(getContext().isPro).toBe(true);
    });

    // 12-31: the first read of a paying user failed and the account was "free" until the next start.
    describe('the row could not be read, and nothing is known of this user', () => {
      const state = (c: any) => [c.unknown, c.isPro, c.purchaseOnRecord, c.trial.available, c.isLoading];
      beforeEach(() => {
        Platform.OS = 'web';
        mockSession = { user: { id: 'paid-user' } };
        mockTiers = { 'paid-user': 'pro' };
        mockTierError = { message: 'network down' };
      });

      it('is neither Pro nor free: unknown, and no trial is offered', async () => {
        const { getContext } = await renderProvider();
        expect(state(getContext())).toEqual([true, false, false, false, false]);
      });

      it('the retry finds the purchase', async () => {
        const { getContext } = await renderProvider();
        mockTierError = null;
        await act(async () => { await getContext().reload(); });
        expect(state(getContext())).toEqual([false, true, true, false, false]);
      });

      it('it is read again by itself three times, then only by the button', async () => {
        jest.useFakeTimers();
        try {
          const { getContext } = await renderProvider();
          const reads = mockTierQueries.length;
          for (const [i, after] of RETRY_AFTER_MS.entries()) {
            await act(async () => { await jest.advanceTimersByTimeAsync(after - 1); });
            expect(mockTierQueries).toHaveLength(reads + i);
            await act(async () => { await jest.advanceTimersByTimeAsync(1); });
            expect(mockTierQueries).toHaveLength(reads + i + 1);
          }
          await act(async () => { await jest.advanceTimersByTimeAsync(10 * 60_000); });
          expect(mockTierQueries).toHaveLength(reads + RETRY_AFTER_MS.length);
          expect(getContext().unknown).toBe(true);
        } finally {
          jest.useRealTimers();
        }
      });

      it('once it was read, or the user signed out, it is not read again by itself', async () => {
        jest.useFakeTimers();
        try {
          const { getContext } = await renderProvider();
          mockTierError = null;
          await act(async () => { await jest.advanceTimersByTimeAsync(RETRY_AFTER_MS[0]); });
          expect(state(getContext())).toEqual([false, true, true, false, false]);
          const reads = mockTierQueries.length;
          await act(async () => { await jest.advanceTimersByTimeAsync(10 * 60_000); });
          mockTierError = { message: 'network down' };
          await act(async () => { mockAuthCallback?.('SIGNED_OUT', null); });
          await act(async () => { await jest.advanceTimersByTimeAsync(10 * 60_000); });
          expect(mockTierQueries).toHaveLength(reads);
          expect(state(getContext())).toEqual([false, false, false, false, false]);
        } finally {
          jest.useRealTimers();
        }
      });

      it('another user signing in with a failed read is unknown, never the earlier user\'s Pro', async () => {
        mockTierError = null;
        const { getContext } = await renderProvider();
        expect(getContext().isPro).toBe(true);
        mockTierError = { message: 'network down' };
        await act(async () => { mockAuthCallback?.('SIGNED_IN', { user: { id: 'free-user' } }); });
        expect(state(getContext())).toEqual([true, false, false, false, false]);
      });

      it('on the phone a purchase the store knows is enough; without one the trial is not known', async () => {
        Platform.OS = 'android';
        (Purchases.getCustomerInfo as jest.Mock).mockResolvedValueOnce({ entitlements: { active: { pro: {} } } });
        expect(state((await renderProvider()).getContext())).toEqual([false, true, true, false, false]);
        expect(state((await renderProvider()).getContext())).toEqual([true, false, false, false, false]);
      });

      it('while the first read is on its way it is unknown too, with nothing to retry', async () => {
        mockTierError = null;
        mockHoldIds = new Set(['paid-user']);
        const { getContext } = await renderProvider();
        expect(state(getContext())).toEqual([true, false, false, false, true]);
        expect(getContext().reading).toBe(true);
        await act(async () => { mockHeld['paid-user'](null); });
        expect(state(getContext())).toEqual([false, true, true, false, false]);
      });

      it('an account that was read as free is free, and one without a row too', async () => {
        mockTierError = null;
        mockTiers = { 'paid-user': 'free' };
        expect(state((await renderProvider()).getContext())).toEqual([false, false, false, true, false]);
        mockTiers = {};
        expect((await renderProvider()).getContext().unknown).toBe(false);
      });
    });

    it('Android after a trial buys the base plan option, not the intro offer; never-trialled buys the default', async () => {
      Platform.OS = 'android';
      mockSession = { user: { id: 'ended-user' } };
      mockTiers = { 'ended-user': 'free' };
      mockTrials = { 'ended-user': ended() };
      const base = { id: 'monthly', isBasePlan: true };
      const offer = { id: 'monthly:bevezeto-2990-3ho', isBasePlan: false };
      const pack = { identifier: '$rc_monthly', product: { subscriptionOptions: [offer, base], defaultOption: offer } };
      const bought = { customerInfo: { entitlements: { active: { pro: {} } } } };
      (Purchases.purchaseSubscriptionOption as jest.Mock).mockResolvedValue(bought);
      (Purchases.purchasePackage as jest.Mock).mockResolvedValue(bought);
      let ctx = (await renderProvider()).getContext();
      let result: unknown;
      await act(async () => { result = await ctx.purchasePackage(pack); });
      expect(result).toBe('purchased');
      expect(Purchases.purchaseSubscriptionOption).toHaveBeenCalledWith(base);
      expect(Purchases.purchasePackage).not.toHaveBeenCalled();

      jest.clearAllMocks();
      (Purchases.purchasePackage as jest.Mock).mockResolvedValue(bought);
      mockSession = { user: { id: 'new-user' } };
      mockTiers = { 'new-user': 'free' };
      ctx = (await renderProvider()).getContext();
      await act(async () => { result = await ctx.purchasePackage(pack); });
      expect(Purchases.purchasePackage).toHaveBeenCalledWith(pack);
      expect(Purchases.purchaseSubscriptionOption).not.toHaveBeenCalled();
    });

    it('subscribed is the purchase alone: a trial is not a subscription, a purchase during the trial is (Lumen 10248)', async () => {
      Platform.OS = 'web';
      mockSession = { user: { id: 'trial-user' } };
      mockTiers = { 'trial-user': 'free', 'paid-trial': 'pro', 'paid-user': 'pro' };
      mockTrials = { 'trial-user': running(), 'paid-trial': running() };
      let ctx = (await renderProvider()).getContext();
      expect([ctx.isPro, ctx.subscribed, ctx.trial.active]).toEqual([true, false, true]);
      mockSession = { user: { id: 'paid-trial' } };
      ctx = (await renderProvider()).getContext();
      expect([ctx.isPro, ctx.subscribed, ctx.trial.active]).toEqual([true, true, true]);
      mockSession = { user: { id: 'paid-user' } };
      ctx = (await renderProvider()).getContext();
      expect([ctx.isPro, ctx.subscribed, ctx.trial.active]).toEqual([true, true, false]);
      Platform.OS = 'android';
      mockSession = { user: { id: 'trial-user' } };
      (Purchases.getCustomerInfo as jest.Mock).mockResolvedValueOnce({ entitlements: { active: { pro: {} } } });
      ctx = (await renderProvider()).getContext();
      expect([ctx.isPro, ctx.subscribed, ctx.trial.active]).toEqual([true, true, true]);
    });

    it('purchaseOnRecord: the store or the server knows a purchase; a trial alone does not count (round 12-10, A1)', async () => {
      mockTiers = { 'trial-user': 'free', 'paid-trial': 'pro' };
      mockTrials = { 'trial-user': running(), 'paid-trial': running() };
      const read = async (os: 'web' | 'android', id: string) => {
        Platform.OS = os;
        mockSession = { user: { id } };
        const ctx = (await renderProvider()).getContext();
        return [ctx.isPro, ctx.subscribed, ctx.purchaseOnRecord];
      };
      expect(await read('web', 'trial-user')).toEqual([true, false, false]);
      expect(await read('web', 'paid-trial')).toEqual([true, true, true]);
      expect(await read('android', 'trial-user')).toEqual([true, false, false]);
      // the phone, RevenueCat did not answer: the server's mirror has the purchase
      (Purchases.getCustomerInfo as jest.Mock).mockRejectedValueOnce(new Error('offline'));
      expect(await read('android', 'paid-trial')).toEqual([true, true, true]);
      // the store has it, the server's mirror does not yet (the webhook is late)
      (Purchases.getCustomerInfo as jest.Mock).mockResolvedValueOnce({ entitlements: { active: { pro: {} } } });
      expect(await read('android', 'trial-user')).toEqual([true, true, true]);
    });

    it('a purchase with no trial (web and phone) is on record; the phone with RevenueCat silent too', async () => {
      mockTiers = { 'paid-no-trial': 'pro' };
      const read = async (os: 'web' | 'android') => {
        Platform.OS = os;
        mockSession = { user: { id: 'paid-no-trial' } };
        const ctx = (await renderProvider()).getContext();
        return [ctx.isPro, ctx.subscribed, ctx.purchaseOnRecord];
      };
      expect(await read('web')).toEqual([true, true, true]);
      (Purchases.getCustomerInfo as jest.Mock).mockRejectedValueOnce(new Error('offline'));
      expect(await read('android')).toEqual([true, true, true]);
    });

    // 2027-01-01 (Ellenőr 15591): while RevenueCat did not answer, a paying user on Android was offered the trial and Pro,
    // and was shown ads; and so was everybody signing in, until their row was read.
    describe('the phone has two sources: either says Pro, and it is Pro; one is silent and the other says no, and it is not known', () => {
      const PRO = { entitlements: { active: { pro: {} } } };
      const state = (c: any) => [c.isPro, c.unknown, c.reading, c.trial.available];
      const YES = [true, false, false, false];
      const NO = [false, false, false, true];
      const NOT_KNOWN = [false, true, false, false];
      const READING = [false, true, true, false];
      const storeFails = (times = 1) => { for (let i = 0; i < times; i++) (Purchases.getCustomerInfo as jest.Mock).mockRejectedValueOnce(new Error('offline')); };
      const signIn = (id: string) => act(async () => { for (const cb of mockAuthCallbacks) cb('SIGNED_IN', { user: { id } }); });
      const signOut = () => act(async () => { for (const cb of mockAuthCallbacks) cb('SIGNED_OUT', null); });
      beforeEach(() => {
        Platform.OS = 'android';
        mockSession = { user: { id: 'u' } };
        mockTiers = { u: 'free' };
      });

      it('every pair of answers', async () => {
        const answers = { pro: () => (Purchases.getCustomerInfo as jest.Mock).mockResolvedValueOnce(PRO), free: () => undefined, fails: () => storeFails() };
        const expected = {
          pro: { pro: YES, free: YES, fails: YES },
          free: { pro: YES, free: NO, fails: NOT_KNOWN },
          fails: { pro: YES, free: NOT_KNOWN, fails: NOT_KNOWN },
        };
        for (const row of ['pro', 'free', 'fails'] as const)
          for (const store of ['pro', 'free', 'fails'] as const) {
            mockTiers = { u: row === 'pro' ? 'pro' : 'free' };
            mockTierError = row === 'fails' ? { message: 'network down' } : null;
            answers[store]();
            const ctx = (await renderProvider()).getContext();
            expect({ row, store, state: state(ctx) }).toEqual({ row, store, state: expected[row][store] });
          }
      });

      it('the store answers later: asked again by itself, and by the button', async () => {
        jest.useFakeTimers();
        try {
          storeFails(2);
          const { getContext } = await renderProvider();
          expect(state(getContext())).toEqual(NOT_KNOWN);
          await act(async () => { await jest.advanceTimersByTimeAsync(RETRY_AFTER_MS[0]); });
          expect(state(getContext())).toEqual(NOT_KNOWN);
          await act(async () => { await jest.advanceTimersByTimeAsync(RETRY_AFTER_MS[1]); });
          expect(state(getContext())).toEqual(NO);
        } finally {
          jest.useRealTimers();
        }
        storeFails();
        const { getContext } = await renderProvider();
        (Purchases.getCustomerInfo as jest.Mock).mockResolvedValueOnce(PRO);
        await act(async () => { await getContext().reload(); });
        expect(state(getContext())).toEqual(YES);
      });

      it('the store could not be started: the row is read all the same, and the button starts it again', async () => {
        (Purchases.configure as jest.Mock).mockRejectedValueOnce(new Error('Setup failed'));
        const { getContext } = await renderProvider();
        expect(state(getContext())).toEqual(NOT_KNOWN);
        await act(async () => { await getContext().reload(); });
        expect(Purchases.configure).toHaveBeenCalledTimes(2);
        expect(state(getContext())).toEqual(NO);
      });

      // Ellenőr 15617: a source that neither answers nor fails left the screen waiting, with no button and no retry.
      describe('a source that says nothing', () => {
        const silent = () => new Promise<never>(() => undefined);
        const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
        const NONE = { entitlements: { active: {} } };
        const later = (mock: unknown) => {
          let answer: (v: unknown) => void = () => undefined;
          (mock as jest.Mock).mockImplementationOnce(() => new Promise((r) => { answer = r; }));
          return (v: unknown) => answer(v);
        };
        const tell = (v: unknown) => (Purchases.addCustomerInfoUpdateListener as jest.Mock).mock.calls.at(-1)[0](v);

        // Ellenőr 15904: the restore (or purchase) of the user before made the next one Pro, and silenced their own "none".
        for (const [what, mock, run] of [
          ['restore', Purchases.restorePurchases, (c: ReturnType<typeof useBilling>) => c.restorePurchases()],
          ['purchase', Purchases.purchasePackage, (c: ReturnType<typeof useBilling>) => c.purchasePackage({ identifier: 'monthly' } as never)],
        ] as const) {
          for (const first of ['before', 'after'] as const) {
            it(`the ${what} of the user before, answering ${first} the next one's own answer, is not the next one's`, async () => {
              mockTiers = { u: 'free', other: 'free' };
              const { getContext } = await renderProvider();
              const done = later(mock);
              let result: Promise<unknown> = Promise.resolve();
              await act(async () => { result = run(getContext()); });
              const theirs = later(Purchases.getCustomerInfo);
              await signOut();
              await signIn('other');
              const old = () => act(async () => { done(what === 'restore' ? PRO : { customerInfo: PRO }); await result; });
              const own = () => act(async () => { theirs(NONE); });
              if (first === 'before') { await old(); expect(getContext().isPro).toBe(false); await own(); } else { await own(); await old(); }
              expect([getContext().isPro, getContext().unknown]).toEqual([false, false]);
              expect(await result).toEqual(what === 'restore' ? { isPro: false } : 'purchased');
            });
          }
        }

        it('a restore counts that was started before the session was read', async () => {
          mockTiers = { u: 'free' };
          const session = later(supabase.auth.getSession);
          const { getContext } = await renderProvider();
          const done = later(Purchases.restorePurchases);
          let result: Promise<unknown> = Promise.resolve();
          await act(async () => { result = getContext().restorePurchases(); });
          (Purchases.getCustomerInfo as jest.Mock).mockImplementationOnce(silent);
          await act(async () => { session({ data: { session: mockSession } }); });
          await act(async () => { done(PRO); await result; });
          expect([await result, getContext().isPro]).toEqual([{ isPro: true }, true]);
        });

        it('a restore counts when the same user is told of again meanwhile', async () => {
          mockTiers = { u: 'free' };
          const { getContext } = await renderProvider();
          const done = later(Purchases.restorePurchases);
          let result: Promise<unknown> = Promise.resolve();
          await act(async () => { result = getContext().restorePurchases(); });
          const slow = later(Purchases.getCustomerInfo);
          await signIn('u');
          await act(async () => { done(PRO); await result; });
          await act(async () => { slow(NONE); });
          expect(getContext().isPro).toBe(true);
        });

        it("what the store's listener tells is not taken back by an older, slow question, and the latest one still counts", async () => {
          const slow = later(Purchases.getCustomerInfo), latest = later(Purchases.getCustomerInfo);
          const { getContext } = await renderProvider();
          await pass(ANSWER_WITHIN_MS);
          await pass(RETRY_AFTER_MS[0]);
          await act(async () => { tell(PRO); });
          await act(async () => { slow(NONE); });
          expect(getContext().isPro).toBe(true);
          // the listener may speak from the phone's memory: the question asked last knows better, in both directions
          await act(async () => { latest(NONE); });
          expect(getContext().isPro).toBe(false);
        });

        it("after a restore the listener speaks too, and what was asked before the restore still does not count", async () => {
          const slow = later(Purchases.getCustomerInfo);
          const { getContext } = await renderProvider();
          (Purchases.restorePurchases as jest.Mock).mockResolvedValueOnce(PRO);
          await act(async () => { await getContext().restorePurchases(); });
          await act(async () => { tell(PRO); });
          await act(async () => { slow(NONE); });
          expect(getContext().isPro).toBe(true);
        });

        it("a stale \"none\" of the store's listener does not silence the answer of the question that is out", async () => {
          const answer = later(Purchases.getCustomerInfo);
          const { getContext } = await renderProvider();
          await act(async () => { tell(NONE); });
          await act(async () => { answer(PRO); });
          expect(getContext().isPro).toBe(true);
        });

        it('a trial started by the user before does not put their row in the place of the next one\'s', async () => {
          mockTiers = { u: 'free', other: 'pro' };
          const { getContext } = await renderProvider();
          const started = later(mockRpc);
          let result: Promise<unknown> = Promise.resolve();
          await act(async () => { result = getContext().startTrial(); });
          await signOut();
          await signIn('other');
          expect(getContext().isPro).toBe(true);
          await act(async () => { started({ error: null }); await result; });
          expect(getContext().isPro).toBe(true);
        });
        beforeEach(() => { jest.useFakeTimers(); });
        afterEach(() => { jest.useRealTimers(); });

        it.each(['store', 'store sign-in', 'row'])('%s: waited for, then it counts as failed, and is asked again by itself', async (source) => {
          if (source === 'store') (Purchases.getCustomerInfo as jest.Mock).mockImplementationOnce(silent);
          if (source === 'store sign-in') (Purchases.logIn as jest.Mock).mockImplementationOnce(silent);
          if (source === 'row') mockHoldIds = new Set(['u']);
          const { getContext } = await renderProvider();
          expect(state(getContext())).toEqual(READING);
          await pass(ANSWER_WITHIN_MS - 1);
          expect(state(getContext())).toEqual(READING);
          await pass(1);
          expect(state(getContext())).toEqual(NOT_KNOWN);
          mockHoldIds = new Set();
          await pass(RETRY_AFTER_MS[0]);
          expect(state(getContext())).toEqual(NO);
        });

        it('the retries go on while it stays silent, and the button still asks after them', async () => {
          mockHoldIds = new Set(['u']);
          const { getContext } = await renderProvider();
          await pass(ANSWER_WITHIN_MS);
          const reads = mockTierQueries.length;
          for (const after of RETRY_AFTER_MS) await pass(after + ANSWER_WITHIN_MS);
          expect(mockTierQueries).toHaveLength(reads + RETRY_AFTER_MS.length);
          expect(state(getContext())).toEqual(NOT_KNOWN);
          mockHoldIds = new Set();
          await act(async () => { await getContext().reload(); });
          expect(state(getContext())).toEqual(NO);
        });

        it('an answer that comes late still counts', async () => {
          let answer: (v: unknown) => void = () => undefined;
          (Purchases.getCustomerInfo as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
          const { getContext } = await renderProvider();
          await pass(ANSWER_WITHIN_MS);
          await act(async () => { answer(PRO); });
          expect(state(getContext())).toEqual(YES);
          mockTiers = { u: 'pro' };
          mockHoldIds = new Set(['u']);
          const second = (await renderProvider()).getContext;
          await pass(ANSWER_WITHIN_MS);
          expect(state(second())).toEqual(NOT_KNOWN);
          await act(async () => { mockHeld.u(null); });
          expect(state(second())).toEqual(YES);
        });

        // Ellenőr 15647: the retry was asked 3 s after the limit, and the answer to the question before it was dropped.
        it('a slow answer counts although it was asked again since, the store\'s and the row\'s', async () => {
          let answer: (v: unknown) => void = () => undefined;
          (Purchases.getCustomerInfo as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; })).mockImplementationOnce(silent);
          const { getContext } = await renderProvider();
          await pass(ANSWER_WITHIN_MS);
          await pass(RETRY_AFTER_MS[0]);
          expect(Purchases.getCustomerInfo).toHaveBeenCalledTimes(2);
          await act(async () => { answer(PRO); });
          expect(state(getContext())).toEqual(YES);

          mockTiers = { u: 'pro' };
          mockHoldIds = new Set(['u']);
          const second = (await renderProvider()).getContext;
          const first = mockHeld.u;
          await pass(ANSWER_WITHIN_MS);
          await pass(RETRY_AFTER_MS[0]);
          expect(mockHeld.u).not.toBe(first);
          await act(async () => { first(null); });
          expect(state(second())).toEqual(YES);
          // and the newer question's "no answer" does not take it back
          await pass(ANSWER_WITHIN_MS);
          expect(state(second())).toEqual(YES);
        });

        it('an older answer does not overwrite a newer one, nor a purchase made or restored since', async () => {
          const held: ((v: unknown) => void)[] = [];
          const hold = () => new Promise((resolve) => { held.push(resolve); });
          (Purchases.getCustomerInfo as jest.Mock).mockImplementationOnce(hold).mockImplementationOnce(hold);
          const { getContext } = await renderProvider();
          await pass(ANSWER_WITHIN_MS);
          await pass(RETRY_AFTER_MS[0]);
          await act(async () => { held[1](PRO); });
          await act(async () => { held[0]({ entitlements: { active: {} } }); });
          expect(state(getContext())).toEqual(YES);

          (Purchases.getCustomerInfo as jest.Mock).mockImplementationOnce(hold);
          (Purchases.purchasePackage as jest.Mock).mockResolvedValueOnce({ customerInfo: PRO });
          const second = (await renderProvider()).getContext;
          await pass(ANSWER_WITHIN_MS);
          await act(async () => { await second().purchasePackage({ identifier: 'm' } as any); });
          await act(async () => { held[2]({ entitlements: { active: {} } }); });
          expect(state(second())).toEqual(YES);

          (Purchases.getCustomerInfo as jest.Mock).mockImplementationOnce(hold);
          (Purchases.restorePurchases as jest.Mock).mockResolvedValueOnce(PRO);
          const third = (await renderProvider()).getContext;
          await pass(ANSWER_WITHIN_MS);
          await act(async () => { await third().restorePurchases(); });
          await act(async () => { held[3]({ entitlements: { active: {} } }); });
          expect(state(third())).toEqual(YES);
        });

        it('the row: an older answer does not overwrite a newer one', async () => {
          mockTiers = { u: 'free' };
          mockHoldIds = new Set(['u']);
          const { getContext } = await renderProvider();
          const older = mockHeld.u;
          mockTiers = { u: 'pro' };
          await signIn('u');
          await act(async () => { mockHeld.u(null); });
          expect(state(getContext())).toEqual(YES);
          await act(async () => { older(null); });
          expect(state(getContext())).toEqual(YES);
        });

        it('the row: while a newer question waits for its answer, the older one\'s silence is not a failure', async () => {
          mockHoldIds = new Set(['u']);
          const { getContext } = await renderProvider();
          await pass(ANSWER_WITHIN_MS - 5_000);
          await signIn('u');
          await pass(5_000);
          expect(state(getContext())).toEqual(READING);
          await pass(ANSWER_WITHIN_MS - 5_000);
          expect(state(getContext())).toEqual(NOT_KNOWN);
        });

        describe('a late answer about the one before, while nothing has answered about the one there is now', () => {
          let answer: (v: unknown) => void;
          const hold = () => new Promise((resolve) => { answer = resolve; });
          beforeEach(() => { mockTiers = { u: 'free', other: 'free' }; });

          it('the row, another user signed in', async () => {
            mockTiers = { u: 'pro', other: 'free' };
            mockHoldIds = new Set(['u', 'other']);
            const { getContext } = await renderProvider();
            await signIn('other');
            await act(async () => { mockHeld.u(null); });
            expect(state(getContext())).toEqual(READING);
          });

          it('the store, another user signed in', async () => {
            (Purchases.getCustomerInfo as jest.Mock).mockImplementationOnce(hold).mockImplementationOnce(silent);
            const { getContext } = await renderProvider();
            await signIn('other');
            await act(async () => { answer(PRO); });
            expect(state(getContext())).toEqual(READING);
          });

          it('the store, signed out', async () => {
            (Purchases.getCustomerInfo as jest.Mock).mockImplementationOnce(hold);
            const { getContext } = await renderProvider();
            await signOut();
            await act(async () => { answer(PRO); });
            expect(getContext().isPro).toBe(false);
          });
        });

        it('a paying user whose row goes silent on a later read stays Pro', async () => {
          mockTiers = { u: 'pro' };
          const { getContext } = await renderProvider();
          mockHoldIds = new Set(['u']);
          await signIn('u');
          await pass(ANSWER_WITHIN_MS);
          expect(state(getContext())).toEqual(YES);
        });

        it('the packages: the paywall does not say "loading" for ever', async () => {
          (Purchases.getOfferings as jest.Mock).mockImplementationOnce(silent);
          const { getContext } = await renderProvider();
          expect(getContext().isLoading).toBe(true);
          await pass(ANSWER_WITHIN_MS);
          expect(getContext().isLoading).toBe(false);
          expect(getContext().packagesFailed).toBe(true);
        });
      });

      it('the subscription is known and only the packages failed: they can be asked for again', async () => {
        const packages = [{ identifier: 'm' }];
        (Purchases.getOfferings as jest.Mock).mockRejectedValueOnce(new Error('offline'));
        const { getContext } = await renderProvider();
        expect([state(getContext()), getContext().packagesFailed]).toEqual([NO, true]);
        (Purchases.getOfferings as jest.Mock).mockResolvedValueOnce({ current: { availablePackages: packages } });
        await act(async () => { await getContext().reload(); });
        expect([getContext().packages, getContext().packagesFailed]).toEqual([packages, false]);
        // a store that answers and sells nothing has not failed
        (Purchases.getOfferings as jest.Mock).mockRejectedValueOnce(new Error('offline'));
        const empty = (await renderProvider()).getContext;
        expect(empty().packagesFailed).toBe(true);
        await act(async () => { await empty().reload(); });
        expect([empty().packages, empty().packagesFailed]).toEqual([[], false]);
      });

      // Ellenőr 15617: the seq check of the store's answers was in the code, but no test held it.
      it('the store answers late about the user before: it is not the next one\'s purchase', async () => {
        mockTiers = { u: 'free', other: 'free' };
        let answer: (v: unknown) => void = () => undefined;
        (Purchases.getCustomerInfo as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
        const { getContext } = await renderProvider();
        await signIn('other');
        await act(async () => { answer(PRO); });
        expect(state(getContext())).toEqual(NO);
      });

      it('the store starts only on the retry: the packages are read then, and not a second time', async () => {
        const packages = [{ identifier: 'm' }];
        (Purchases.configure as jest.Mock).mockRejectedValueOnce(new Error('Setup failed'));
        (Purchases.getOfferings as jest.Mock).mockResolvedValue({ current: { availablePackages: packages } });
        try {
          const { getContext } = await renderProvider();
          expect(getContext().packages).toEqual([]);
          await act(async () => { await getContext().reload(); });
          expect(getContext().packages).toEqual(packages);
          await act(async () => { await getContext().reload(); });
          expect(Purchases.getOfferings).toHaveBeenCalledTimes(1);
        } finally {
          (Purchases.getOfferings as jest.Mock).mockResolvedValue({ current: null });
        }
      });

      it('a build without the store\'s key has one source, the row', async () => {
        mockEnv.API_KEY_ANDROID = 'PLACEHOLDER_KEY';
        expect(state((await renderProvider()).getContext())).toEqual(NO);
        mockTiers = { u: 'pro' };
        expect(state((await renderProvider()).getContext())).toEqual(YES);
      });

      it('signing in: not free until both have answered, and nothing of the account before', async () => {
        mockSession = null;
        mockTiers = { u: 'free', paid: 'pro' };
        const { getContext } = await renderProvider();
        expect([getContext().isPro, getContext().unknown]).toEqual([false, false]);
        mockHoldIds = new Set(['u']);
        await signIn('u');
        expect(state(getContext())).toEqual(READING);
        await act(async () => { mockHeld.u(null); });
        expect(state(getContext())).toEqual(NO);
        mockHoldIds = new Set();
        let answer: (v: unknown) => void = () => undefined;
        (Purchases.getCustomerInfo as jest.Mock).mockImplementationOnce(() => new Promise((r) => { answer = r; }));
        await signOut();
        await signIn('u');
        expect(state(getContext())).toEqual(READING);
        await act(async () => { answer(PRO); });
        expect(state(getContext())).toEqual(YES);
        // the purchase of the one before is not the next user's, and not while they are asked about either
        mockHoldIds = new Set(['other']);
        await signIn('other');
        expect(state(getContext())).toEqual(READING);
        await act(async () => { mockHeld.other(null); });
        expect(state(getContext())).toEqual(NO);
      });

      it('the store was not told who signed in: its answer is about somebody else', async () => {
        mockSession = null;
        const { getContext } = await renderProvider();
        await signOut();
        (Purchases.logIn as jest.Mock).mockRejectedValueOnce(new Error('offline'));
        (Purchases.getCustomerInfo as jest.Mock).mockResolvedValueOnce(PRO);
        await signIn('u');
        expect(state(getContext())).toEqual(NOT_KNOWN);
      });

      it('the store\'s own notice counts once it knows who signed in, not before', async () => {
        mockSession = null;
        let notice: (info: unknown) => void = () => undefined;
        (Purchases.addCustomerInfoUpdateListener as jest.Mock).mockImplementation((cb) => { notice = cb; });
        const { getContext } = await renderProvider();
        await signOut();
        let named: (v?: unknown) => void = () => undefined;
        (Purchases.logIn as jest.Mock).mockImplementationOnce(() => new Promise((r) => { named = r; }));
        await signIn('u');
        for (const info of [PRO, { entitlements: { active: {} } }]) {
          await act(async () => { notice(info); });
          expect(state(getContext())).toEqual(READING);
        }
        await act(async () => { named(); });
        expect(state(getContext())).toEqual(NO);
        await act(async () => { notice(PRO); });
        expect(state(getContext())).toEqual(YES);
      });

      it('before the session is read nothing is known on any platform; without a session nobody is asked about', async () => {
        for (const os of ['web', 'android'] as const) {
          Platform.OS = os;
          let session: (v: unknown) => void = () => undefined;
          (supabase.auth.getSession as jest.Mock).mockImplementationOnce(() => new Promise((r) => { session = r; }));
          const { getContext } = await renderProvider();
          expect(state(getContext())).toEqual(READING);
          await act(async () => { session({ data: { session: null } }); });
          expect(state(getContext())).toEqual([false, false, false, false]);
        }
        // the session cannot be read: as signed out, not waiting for ever
        (supabase.auth.getSession as jest.Mock).mockRejectedValueOnce(new Error('storage'));
        expect(state((await renderProvider()).getContext())).toEqual([false, false, false, false]);
      });

      it('started without a network: the purchase the store remembers counts, its "no purchase" does not', async () => {
        (Purchases.logIn as jest.Mock).mockRejectedValueOnce(new Error('offline'));
        (Purchases.getCustomerInfo as jest.Mock).mockResolvedValueOnce(PRO);
        expect(state((await renderProvider()).getContext())).toEqual(YES);
        (Purchases.logIn as jest.Mock).mockRejectedValueOnce(new Error('offline'));
        expect(state((await renderProvider()).getContext())).toEqual(NOT_KNOWN);
      });

      it('the same user asked about again, and the store fails: what was known stays', async () => {
        const { getContext } = await renderProvider();
        expect(state(getContext())).toEqual(NO);
        storeFails();
        await signIn('u');
        expect(state(getContext())).toEqual(NO);
      });

      it('restore tells of a purchase only the server knows', async () => {
        mockTiers = { u: 'pro' };
        const { getContext } = await renderProvider();
        (Purchases.restorePurchases as jest.Mock).mockResolvedValueOnce({ entitlements: { active: {} } });
        let result: unknown;
        await act(async () => { result = await getContext().restorePurchases(); });
        expect(result).toEqual({ isPro: true });
      });
    });

    it('until the server row has answered, nothing is on record', async () => {
      Platform.OS = 'web';
      mockSession = { user: { id: 'slow-user' } };
      mockTiers = { 'slow-user': 'pro' };
      mockHoldIds = new Set(['slow-user']);
      const { getContext } = await renderProvider();
      expect(getContext().purchaseOnRecord).toBe(false);
      await act(async () => { mockHeld['slow-user'](null); });
      expect(getContext().purchaseOnRecord).toBe(true);
    });

    it('pure helpers: isTrialActive and chooseSubscriptionOption', () => {
      const now = Date.parse('2026-12-03T12:00:00Z');
      expect(isTrialActive({ tier: 'free', trialStartedAt: 'x', trialEndsAt: '2026-12-03T12:00:01Z' }, now)).toBe(true);
      expect(isTrialActive({ tier: 'free', trialStartedAt: 'x', trialEndsAt: '2026-12-03T12:00:00Z' }, now)).toBe(false);
      expect(isTrialActive({ tier: 'free', trialStartedAt: 'x', trialEndsAt: 'nem datum' }, now)).toBe(false);
      expect(isTrialActive(null, now)).toBe(false);
      const base = { id: 'eves', isBasePlan: true };
      const packNoOptions = { identifier: '$rc_annual', product: { subscriptionOptions: null } };
      expect(chooseSubscriptionOption({ identifier: 'x', product: { subscriptionOptions: [base] } } as any, true)).toBeNull();
      expect(chooseSubscriptionOption({ identifier: 'x', product: { subscriptionOptions: [base] } } as any, false)).toBe(base);
      expect(chooseSubscriptionOption(packNoOptions as any, false)).toBeNull();
    });
  });

  describe('purchasePackage', () => {

    it('handles userCancelled error true without logging as error', async () => {
      const { getContext } = await renderProvider();
      const cancelError = new Error('User Cancelled');
      cancelError.userCancelled = true;

      (Purchases.purchasePackage as jest.Mock).mockRejectedValueOnce(cancelError);
      (isPurchasesError as jest.Mock).mockReturnValue(true);

      let result: unknown;
      await act(async () => {
        result = await getContext().purchasePackage({ identifier: 'pro' });
      });

      expect(result).toBe('cancelled');
      expect(logger.error).not.toHaveBeenCalled();
      expect(getContext().isLoading).toBe(false);
    });

    it('logs error for other PurchasesError types not cancelled', async () => {
      const { getContext } = await renderProvider();
      const otherError = new Error('Network Error');
      otherError.code = 'NETWORK_ERROR';
      otherError.userCancelled = false;

      (Purchases.purchasePackage as jest.Mock).mockRejectedValueOnce(otherError);
      (isPurchasesError as jest.Mock).mockReturnValue(true);

      let result: unknown;
      await act(async () => {
        result = await getContext().purchasePackage({ identifier: 'pro' });
      });

      expect(result).toBe('failed');
      expect(logger.error).toHaveBeenCalledWith('Error purchasing package:', 'Network Error');
      expect(getContext().isLoading).toBe(false);
    });
    it('warns if RevenueCat is not configured', async () => {
      mockEnv.API_KEY_IOS = 'placeholder-key'; // skip init
      const { getContext } = await renderProvider();

      let result: unknown;
      await act(async () => {
        result = await getContext().purchasePackage({ identifier: 'pro' });
      });

      expect(result).toBe('unavailable');
      expect(logger.warn).toHaveBeenCalledWith('Cannot purchase package: RevenueCat is not configured.');
      expect(Purchases.purchasePackage).not.toHaveBeenCalled();
    });

    it('purchases a package successfully and updates pro status', async () => {
      const { getContext } = await renderProvider();
      (Purchases.purchasePackage as jest.Mock).mockResolvedValueOnce({
        customerInfo: { entitlements: { active: { pro: {} } } }
      });

      let result: unknown;
      await act(async () => {
        result = await getContext().purchasePackage({ identifier: 'pro' });
      });

      expect(result).toBe('purchased');
      expect(Purchases.purchasePackage).toHaveBeenCalled();
      expect(getContext().isPro).toBe(true);
      expect(getContext().isLoading).toBe(false);
    });

    it('handles cancellation error without logging as error', async () => {
      const { getContext } = await renderProvider();
      const cancelError = new Error('Cancelled');
      (cancelError as any).code = 'PURCHASE_CANCELLED_ERROR';

      (Purchases.purchasePackage as jest.Mock).mockRejectedValueOnce(cancelError);
      (isPurchasesError as jest.Mock).mockReturnValue(true);

      await act(async () => {
        await getContext().purchasePackage({ identifier: 'pro' });
      });

      expect(logger.error).not.toHaveBeenCalled();
      expect(getContext().isLoading).toBe(false);
    });

    it('logs error for generic purchase errors', async () => {
      const { getContext } = await renderProvider();
      const error = new Error('Generic error');

      (Purchases.purchasePackage as jest.Mock).mockRejectedValueOnce(error);
      (isPurchasesError as jest.Mock).mockReturnValue(false);

      let result: unknown;
      await act(async () => {
        result = await getContext().purchasePackage({ identifier: 'pro' });
      });

      expect(result).toBe('failed');
      expect(logger.error).toHaveBeenCalledWith('Error purchasing package:', 'Generic error');
      // the paywall announces the failure; the context adds no second alert (kör 2)
      expect(Alert.alert).not.toHaveBeenCalled();
      expect(getContext().isLoading).toBe(false);
    });
  });

  describe('restorePurchases', () => {
    it('catches and logs error when Purchases.restorePurchases throws an error', async () => {
      const { getContext } = await renderProvider();
      const testError = new Error('Test restore error');
      (Purchases.restorePurchases as jest.Mock).mockRejectedValueOnce(testError);

      let thrown: unknown;
      await act(async () => {
        thrown = await getContext().restorePurchases().then(() => null, (e) => e);
      });

      expect(thrown).toBe(testError);
      expect(logger.error).toHaveBeenCalledWith('Error restoring purchases:', 'Test restore error');
    });

    it('warns if RevenueCat is not configured', async () => {
      mockEnv.API_KEY_IOS = 'placeholder-key'; // skip init
      const { getContext } = await renderProvider();

      let thrown: unknown;
      await act(async () => {
        thrown = await getContext().restorePurchases().then(() => null, (e) => e);
      });

      expect(thrown).toBeInstanceOf(Error);
      expect(logger.warn).toHaveBeenCalledWith('Cannot restore purchases: RevenueCat is not configured.');
      expect(Purchases.restorePurchases).not.toHaveBeenCalled();
    });

    it('restores purchases successfully and updates pro status', async () => {
      const { getContext } = await renderProvider();
      (Purchases.restorePurchases as jest.Mock).mockResolvedValueOnce({
        entitlements: { active: { pro: {} } }
      });

      let result: unknown;
      await act(async () => {
        result = await getContext().restorePurchases();
      });

      expect(result).toEqual({ isPro: true });
      expect(Purchases.restorePurchases).toHaveBeenCalled();
      expect(getContext().isPro).toBe(true);
      expect(getContext().isLoading).toBe(false);
    });

    it('handles restorePurchases error correctly', async () => {
      const { getContext } = await renderProvider();
      const error = new Error('Restore failed');
      (Purchases.restorePurchases as jest.Mock).mockRejectedValueOnce(error);

      await act(async () => {
        await getContext().restorePurchases().catch(() => {});
      });

      expect(Purchases.restorePurchases).toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalledWith('Error restoring purchases:', 'Restore failed');
      expect(getContext().isLoading).toBe(false);
    });
  });
});
