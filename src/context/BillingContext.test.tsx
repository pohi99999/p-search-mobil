import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Platform, Alert } from 'react-native';
import Purchases from 'react-native-purchases';
import { BillingProvider, useBilling } from './BillingContext';
import { logger } from '../utils/logger';
import { isPurchasesError } from '../utils/error';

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
// Reads held back on purpose: maybeSingle() for these ids waits until the test releases it.
let mockHeld: Record<string, (v: unknown) => void> = {};
let mockHoldIds: Set<string> = new Set();
let mockAuthCallback: ((event: string, session: { user: { id: string } } | null) => void) | null = null;
jest.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn(() => Promise.resolve({ data: { session: mockSession } })),
      onAuthStateChange: jest.fn((cb) => {
        mockAuthCallback = cb;
        return { data: { subscription: { unsubscribe: jest.fn() } } };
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
                mockHeld[id] = () => resolve({ data: tier === undefined ? null : { subscription_tier: tier }, error: null });
              });
            }
            if (mockTierError) return Promise.resolve({ data: null, error: mockTierError });
            const tier = mockTiers[id];
            return Promise.resolve({ data: tier === undefined ? null : { subscription_tier: tier }, error: null });
          },
        }),
      }),
    })),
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
    mockHeld = {};
    mockHoldIds = new Set();
    (isPurchasesError as jest.Mock).mockReturnValue(false);
  });

  afterAll(() => {
    global.__DEV__ = originalDev;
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
      expect(mockTierQueries).toEqual(['profiles.subscription_tier id=paid-user']);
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

    it('the phone does not read the server tier: Android stays on RevenueCat even when the row says pro', async () => {
      Platform.OS = 'android';
      mockSession = { user: { id: 'paid-user' } };
      mockTiers = { 'paid-user': 'pro' };
      const { getContext } = await renderProvider();
      expect(getContext().isPro).toBe(false);
      expect(mockTierQueries).toEqual([]);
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
