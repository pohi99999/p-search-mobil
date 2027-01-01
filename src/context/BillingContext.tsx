import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import Purchases, { CustomerInfo, PurchasesPackage, PURCHASES_ERROR_CODE, SubscriptionOption } from 'react-native-purchases';
import { API_KEY_ANDROID, API_KEY_IOS } from '../config/env';
import { getErrorMessage, isPurchasesError } from '../utils/error';
import { logger } from '../utils/logger';
import { supabase } from '../lib/supabase';


/**
 * What a purchase came to (P-Search kör 2, Kenshin P1-2). The caller decides what to show and what to record:
 * until 2026-10-30 every outcome resolved the same way, so the paywall recorded purchase_done after a cancel,
 * a failure or with RevenueCat not configured.
 */
export type PurchaseResult = 'purchased' | 'cancelled' | 'failed' | 'unavailable';

/** A restore's outcome: whether the account has an active Pro entitlement now (Kenshin P1-3). Throws on failure. */
export interface RestoreResult {
  isPro: boolean;
}

/** What starting the 14-day trial came to (the server's start_pro_trial answers, P-Search kör 12-03). */
export type StartTrialResult = 'started' | 'used' | 'already_pro' | 'signed_out' | 'failed';

/**
 * The 14-day Pro trial on our own server (route B, Péter 19601). No card and no Play offer: the server keeps
 * profiles.trial_started_at / trial_ends_at, and every server-side Pro check counts a running trial as Pro.
 * - active: the trial runs now (isPro already includes it).
 * - endsAt: when it ends (null if it never started).
 * - available: the signed-in user may start it (never started, not Pro); the paywall shows the button only then.
 * - introOfferEligible: false once a trial was started, so the Play intro price (2 990 Ft, 3 months) is not offered
 *   too: a new customer gets one offer (Marveen 10148/10172).
 */
export interface TrialState {
  active: boolean;
  endsAt: Date | null;
  available: boolean;
  introOfferEligible: boolean;
}

interface BillingContextType {
  isPro: boolean;
  /**
   * A purchase gives Pro (RevenueCat on the phone, the server tier on the web), the trial not counted. The paywall
   * splits on it (Lumen 10248): a running trial without a purchase still offers the packages; a purchase shows
   * "manage on Google Play". isPro stays "purchase OR running trial".
   */
  subscribed: boolean;
  /**
   * A purchase is known from either side, the store or the server's mirror of it. Wider than `subscribed` on the
   * phone, where RevenueCat may not answer: for a warning that must reach every paying user (account deletion).
   * A running trial alone does not set it.
   */
  purchaseOnRecord: boolean;
  packages: PurchasesPackage[];
  purchasePackage: (pack: PurchasesPackage) => Promise<PurchaseResult>;
  restorePurchases: () => Promise<RestoreResult>;
  isLoading: boolean;
  /**
   * The signed-in user's row could not be read and no purchase is known from the store: neither Pro nor free. isPro is
   * false then (nothing opens on a guess), but nothing may call the account free or offer Pro for it either.
   */
  unknown: boolean;
  /** Reads the row again. While the state is unknown it is also read again by itself (RETRY_AFTER_MS). */
  reload: () => Promise<void>;
  trial: TrialState;
  startTrial: () => Promise<StartTrialResult>;
}

/** The waits before the row is read again by itself after a failed read. Then only the screens' own button does. */
export const RETRY_AFTER_MS = [3_000, 15_000, 60_000];

const NO_TRIAL: TrialState = { active: false, endsAt: null, available: false, introOfferEligible: true };

const BillingContext = createContext<BillingContextType>({
  isPro: false,
  subscribed: false,
  purchaseOnRecord: false,
  packages: [],
  purchasePackage: async () => 'unavailable',
  restorePurchases: async () => { throw new Error('RevenueCat is not configured.'); },
  isLoading: true,
  unknown: false,
  reload: async () => undefined,
  trial: NO_TRIAL,
  startTrial: async () => 'failed',
});

export const useBilling = () => useContext(BillingContext);

/**
 * The web has no RevenueCat (no store to buy from), so there the Pro state is the server's mirror of the purchase:
 * profiles.subscription_tier, kept by the revenuecat-webhook (P-Search kör 12-03, Marveen 10136). Without this a user
 * who paid in the Android app saw "Pro-ra váltok" on every Pro feature of the web app. The server-side limits
 * (searches, chat, follows, plan, document) already read the same column, so the web now agrees with them.
 * Android and iOS stay on RevenueCat. A user can only read their own row (RLS "Users can view own profile").
 */
export const isWebBilling = (): boolean => Platform.OS === 'web';

/** The signed-in user's entitlement row on the server: the purchase mirror and the trial. */
export interface ServerEntitlement {
  tier: string;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
}

export const FREE_ENTITLEMENT: ServerEntitlement = { tier: 'free', trialStartedAt: null, trialEndsAt: null };

/**
 * Reads the user's own profiles row (RLS: only the own row is readable). Signed out or no row: FREE_ENTITLEMENT.
 * A failed read is null ("unknown"), not free: the caller decides (Ellenőr 10166: for the same user the previous
 * state stays, so a transient error does not drop a paying or trial user to free).
 */
export async function readServerEntitlement(userId: string | null | undefined): Promise<ServerEntitlement | null> {
  if (!userId) return FREE_ENTITLEMENT;
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('subscription_tier, trial_started_at, trial_ends_at')
      .eq('id', userId)
      .maybeSingle();
    if (error) {
      // a PostgrestError is a plain object, not an Error: its message is the readable part
      logger.warn('Reading the subscription tier failed:', error.message);
      return null;
    }
    const row = data as { subscription_tier?: string | null; trial_started_at?: string | null; trial_ends_at?: string | null } | null;
    if (!row) return FREE_ENTITLEMENT;
    return {
      tier: row.subscription_tier ?? 'free',
      trialStartedAt: row.trial_started_at ?? null,
      trialEndsAt: row.trial_ends_at ?? null,
    };
  } catch (e) {
    logger.warn('Reading the subscription tier failed:', getErrorMessage(e));
    return null;
  }
}

/** Pure: does the trial run at `now`? The same rule as the server's has_pro(): the end is in the future. */
export function isTrialActive(e: ServerEntitlement | null | undefined, now: number = Date.now()): boolean {
  if (!e?.trialEndsAt) return false;
  const ends = new Date(e.trialEndsAt).getTime();
  return !Number.isNaN(ends) && ends > now;
}

/**
 * Pure. The Play option to buy (Google Play only; null = let RevenueCat pick its default). A user who had the trial
 * is not offered the intro price too, so they buy the base plan itself; everybody else gets the default option
 * (for a new customer that is the intro offer, Play decides the eligibility).
 */
export function chooseSubscriptionOption(
  pack: PurchasesPackage,
  introOfferEligible: boolean,
): SubscriptionOption | null {
  if (introOfferEligible) return null;
  return pack.product?.subscriptionOptions?.find((o) => o.isBasePlan) ?? null;
}

export const BillingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // The store's answer (RevenueCat, phone only).
  const [storePro, setStorePro] = useState(false);
  // The server's row for the signed-in user (all platforms: the purchase mirror and the trial), and whose it is.
  const [server, setServer] = useState<ServerEntitlement | null>(null);
  const serverUser = useRef<string | null>(null);
  // The same values as refs: the auth listener is registered once, so it must not read a stale render's state.
  const serverRef = useRef<ServerEntitlement | null>(null);
  const storeProRef = useRef(false);
  const [signedIn, setSignedIn] = useState(false);
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  // Bumped when a running trial reaches its end, so isPro is recomputed without a new read.
  const [clock, setClock] = useState(0);

  const trialActive = isTrialActive(server);
  // The web has no store: there the purchase is the server's mirror. The phone keeps RevenueCat for the purchase.
  const purchasePro = isWebBilling() ? server?.tier === 'pro' : storePro;
  const isPro = __DEV__ ? true : purchasePro || trialActive;

  /** Sets the store's Pro state from the customer info and returns the resulting isPro. */
  const checkProStatus = (customerInfo: CustomerInfo): boolean => {
    const pro = typeof customerInfo.entitlements.active['pro'] !== 'undefined';
    storeProRef.current = pro;
    setStorePro(pro);
    return __DEV__ ? true : pro || isTrialActive(serverRef.current);
  };

  // Every server read gets a number, and only the latest one may set the state. A slow read for the previous user
  // (or from before a sign-out) that answers after a newer one is dropped (Ellenőr 10162).
  const serverReadSeq = useRef(0);

  /**
   * Reads the server row of the signed-in user and returns the resulting isPro. A failed read keeps the previous
   * row when it is the same user (Ellenőr 10166: a re-delivered SIGNED_IN with a transient error must not drop a
   * paying or trial user to free); without an earlier row of this user it is null, "unknown" (12-31: it was "free",
   * so a paying user whose first read failed was offered Pro, and was not told that Play goes on charging).
   */
  const loadServer = async (userId: string | null | undefined): Promise<boolean> => {
    const seq = ++serverReadSeq.current;
    const read = await readServerEntitlement(userId);
    if (seq !== serverReadSeq.current) return false;
    const sameUser = (userId ?? null) === serverUser.current;
    const next = read ?? (sameUser ? serverRef.current : null);
    serverUser.current = userId ?? null;
    serverRef.current = next;
    setSignedIn(!!userId);
    setServer(next);
    if (__DEV__) return true;
    return (isWebBilling() ? next?.tier === 'pro' : storeProRef.current) || isTrialActive(next);
  };

  const unknown = !__DEV__ && signedIn && server === null && !storePro;
  const reload = async () => { await loadServer(serverUser.current); };
  const retries = useRef(0);
  useEffect(() => {
    if (!unknown) { retries.current = 0; return; }
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const wait = () => {
      const after = RETRY_AFTER_MS[retries.current];
      if (over || after === undefined) return;
      timer = setTimeout(() => { retries.current++; void loadServer(serverUser.current).then(wait); }, after);
    };
    wait();
    return () => { over = true; clearTimeout(timer); };
    // loadServer reads only refs, setters and module functions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unknown]);

  // A running trial ends while the app is open: recompute isPro at the end (setTimeout caps at ~24.8 days).
  useEffect(() => {
    if (!server?.trialEndsAt) return;
    const left = new Date(server.trialEndsAt).getTime() - Date.now();
    if (!(left > 0) || left > 2_147_000_000) return;
    const t = setTimeout(() => setClock((c) => c + 1), left + 50);
    return () => clearTimeout(t);
  }, [server?.trialEndsAt, clock]);

  useEffect(() => {
    const setup = async () => {
      if (isWebBilling()) {
        try {
          const { data: { session } } = await supabase.auth.getSession();
          await loadServer(session?.user?.id);
        } catch (e) {
          logger.warn('Reading the web Pro state failed:', getErrorMessage(e));
        } finally {
          setIsLoading(false);
        }
        return;
      }
      try {
        const isPlaceholderAndroid = !API_KEY_ANDROID || API_KEY_ANDROID.includes('PLACEHOLDER');
        const isPlaceholderIOS = !API_KEY_IOS || API_KEY_IOS.includes('placeholder');

        if (Platform.OS === 'android' && isPlaceholderAndroid) {
          logger.warn('RevenueCat Android API key is missing or placeholder. Skipping RevenueCat initialization.');
          setIsLoading(false);
          return;
        }
        if (Platform.OS === 'ios' && isPlaceholderIOS) {
          logger.warn('RevenueCat iOS API key is missing or placeholder. Skipping RevenueCat initialization.');
          setIsLoading(false);
          return;
        }

        if (Platform.OS === 'android') {
          await Purchases.configure({ apiKey: API_KEY_ANDROID });
          setConfigured(true);
        } else if (Platform.OS === 'ios') {
          await Purchases.configure({ apiKey: API_KEY_IOS });
          setConfigured(true);
        }

        // Tie the RevenueCat identity to the Supabase user so the webhook's
        // app_user_id maps to profiles.id (Pro mirror). Anonymous until sign-in.
        // The same session's server row gives the trial (the purchase stays RevenueCat's on the phone).
        try {
          const { data: { session } } = await supabase.auth.getSession();
          await loadServer(session?.user?.id);
          if (session?.user) await Purchases.logIn(session.user.id);
        } catch (e) {
          logger.warn('RevenueCat logIn failed (continuing):', getErrorMessage(e));
        }

        const customerInfo = await Purchases.getCustomerInfo();
        checkProStatus(customerInfo);

        const offerings = await Purchases.getOfferings();
        if (offerings.current && offerings.current.availablePackages.length !== 0) {
          setPackages(offerings.current.availablePackages);
        }
      } catch (e) {
        logger.warn('Error setting up RevenueCat (prevented crash):', getErrorMessage(e));
      } finally {
        setIsLoading(false);
      }
    };

    setup();
  }, []);

  useEffect(() => {
    if (!configured) return;

    // Listen for customer info updates
    const customerInfoUpdateListener = (customerInfo: CustomerInfo) => {
      checkProStatus(customerInfo);
    };
    
    Purchases.addCustomerInfoUpdateListener(customerInfoUpdateListener);

    return () => {
      Purchases.removeCustomerInfoUpdateListener(customerInfoUpdateListener);
    };
  }, [configured]);

  // Follow sign-in and sign-out (all platforms: the trial is the server's), so the state is never the previous user's.
  useEffect(() => {
    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      // A token refresh is the same user: nothing to re-read, and a transient read error must not drop a paying
      // user to free for a moment.
      if (event === 'TOKEN_REFRESHED') return;
      void loadServer(session?.user?.id);
    });
    return () => { authSub.subscription.unsubscribe(); };
    // loadServer reads only refs, setters and module functions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the RevenueCat identity in sync with sign-in/out so purchases are always
  // attributed to the right Supabase user (and the webhook can mirror the tier).
  useEffect(() => {
    if (!configured) return;
    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        Purchases.logIn(session.user.id).catch((e) =>
          logger.warn('RevenueCat logIn on auth change failed:', getErrorMessage(e)));
      } else {
        Purchases.logOut().catch((e) =>
          logger.warn('RevenueCat logOut on sign-out failed:', getErrorMessage(e)));
      }
    });
    return () => { authSub.subscription.unsubscribe(); };
  }, [configured]);

  // The paywall shows the message for each outcome; this context only reports it (no Alert of its own, so a
  // failure is never announced twice).
  const purchasePackage = async (pack: PurchasesPackage): Promise<PurchaseResult> => {
    if (!configured) {
      logger.warn('Cannot purchase package: RevenueCat is not configured.');
      return 'unavailable';
    }
    try {
      setIsLoading(true);
      // After a trial the base plan itself, not the intro offer (one offer per new customer).
      const option = chooseSubscriptionOption(pack, introOfferEligible);
      const { customerInfo } = option
        ? await Purchases.purchaseSubscriptionOption(option)
        : await Purchases.purchasePackage(pack);
      checkProStatus(customerInfo);
      return 'purchased';
    } catch (e: unknown) {
      const isCancelled = isPurchasesError(e) && (e.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR || e.userCancelled);
      if (isCancelled) return 'cancelled';
      logger.error('Error purchasing package:', getErrorMessage(e));
      return 'failed';
    } finally {
      setIsLoading(false);
    }
  };

  const restorePurchases = async (): Promise<RestoreResult> => {
    if (isWebBilling()) {
      // Nothing to restore from a store on the web: re-read the server tier (a purchase made in the Android app).
      setIsLoading(true);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        return { isPro: await loadServer(session?.user?.id) };
      } finally {
        setIsLoading(false);
      }
    }
    if (!configured) {
      logger.warn('Cannot restore purchases: RevenueCat is not configured.');
      throw new Error('RevenueCat is not configured.');
    }
    try {
      setIsLoading(true);
      const customerInfo = await Purchases.restorePurchases();
      return { isPro: checkProStatus(customerInfo) };
    } catch (e) {
      logger.error('Error restoring purchases:', getErrorMessage(e));
      throw e;
    } finally {
      setIsLoading(false);
    }
  };

  const startTrial = async (): Promise<StartTrialResult> => {
    const userId = serverUser.current;
    if (!userId) return 'signed_out';
    try {
      const { error } = await supabase.rpc('start_pro_trial');
      if (error) {
        const msg = error.message ?? '';
        if (/trial_used/.test(msg)) return 'used';
        if (/already_pro/.test(msg)) return 'already_pro';
        if (/not_signed_in/.test(msg)) return 'signed_out';
        logger.warn('Starting the trial failed:', msg);
        return 'failed';
      }
      await loadServer(userId);
      return 'started';
    } catch (e) {
      logger.warn('Starting the trial failed:', getErrorMessage(e));
      return 'failed';
    }
  };

  // `clock` only forces this render at the trial's end; isTrialActive reads the time itself.
  void clock;
  const introOfferEligible = !server?.trialStartedAt;
  const trial: TrialState = {
    active: trialActive,
    endsAt: server?.trialEndsAt ? new Date(server.trialEndsAt) : null,
    available: signedIn && server !== null && !server.trialStartedAt && !purchasePro,
    introOfferEligible,
  };

  return (
    <BillingContext.Provider
      value={{
        isPro,
        subscribed: __DEV__ ? true : purchasePro,
        purchaseOnRecord: __DEV__ ? true : storePro || server?.tier === 'pro',
        packages,
        purchasePackage,
        restorePurchases,
        isLoading,
        unknown,
        reload,
        trial,
        startTrial,
      }}
    >
      {children}
    </BillingContext.Provider>
  );
};
