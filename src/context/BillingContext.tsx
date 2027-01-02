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
   * A purchase gives Pro (the store or the server's mirror of it, whichever says so), the trial not counted. The paywall
   * splits on it (Lumen 10248): a running trial without a purchase still offers the packages; a purchase shows
   * "manage on Google Play". isPro stays "purchase OR running trial".
   */
  subscribed: boolean;
  /** The same purchase, for the warning that must reach every paying user (account deletion). A running trial alone does not set it. */
  purchaseOnRecord: boolean;
  packages: PurchasesPackage[];
  /** The store was asked for the packages and gave no answer: none is shown, and that says nothing about what is sold. */
  packagesFailed: boolean;
  purchasePackage: (pack: PurchasesPackage) => Promise<PurchaseResult>;
  restorePurchases: () => Promise<RestoreResult>;
  isLoading: boolean;
  /**
   * No source says Pro, and one of them (the store on the phone, the user's row on the server) has not answered: neither
   * Pro nor free. isPro is false then (nothing opens on a guess), but nothing may call the account free, offer Pro for it
   * or show it an ad either.
   */
  unknown: boolean;
  /** Unknown only because an answer is still on its way: there is nothing to retry yet. */
  reading: boolean;
  /** Asks both again. While a read has failed they are also asked again by themselves (RETRY_AFTER_MS). */
  reload: () => Promise<void>;
  trial: TrialState;
  startTrial: () => Promise<StartTrialResult>;
}

/** The waits before the sources are asked again by themselves after a failed read. Then only the screens' own button does. */
export const RETRY_AFTER_MS = [3_000, 15_000, 60_000];

/**
 * A source that says nothing for this long counts as one that failed, so the retry and its button come (Ellenőr 15617:
 * neither the Supabase client nor Android's HTTP has a limit of its own, and the screens only waited). An answer that
 * comes later still counts, unless a newer question about the same user has been answered since.
 */
export const ANSWER_WITHIN_MS = 15_000;

function inTime<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${ANSWER_WITHIN_MS} ms`)), ANSWER_WITHIN_MS);
  });
  return Promise.race([answer, limit]).finally(() => clearTimeout(timer));
}

const NO_TRIAL: TrialState = { active: false, endsAt: null, available: false, introOfferEligible: true };

const BillingContext = createContext<BillingContextType>({
  isPro: false,
  subscribed: false,
  purchaseOnRecord: false,
  packages: [],
  packagesFailed: false,
  purchasePackage: async () => 'unavailable',
  restorePurchases: async () => { throw new Error('RevenueCat is not configured.'); },
  isLoading: true,
  unknown: false,
  reading: false,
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
 * On the phone RevenueCat answers too, and a purchase either of them knows is a purchase (2027-01-01: while RevenueCat did
 * not answer, a paying user was offered Pro). A user can only read their own row (RLS "Users can view own profile").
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

/** Where the store's answer stands. 'none': there is no store to ask (the web, or a build without its key). */
type StoreRead = 'none' | 'reading' | 'known' | 'failed';

const hasPro = (customerInfo: CustomerInfo): boolean => typeof customerInfo.entitlements.active['pro'] !== 'undefined';

/** Starts RevenueCat. False: there is no store to ask. Throws when it could not be started. */
async function startStore(): Promise<boolean> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return false;
  const ios = Platform.OS === 'ios';
  const apiKey = ios ? API_KEY_IOS : API_KEY_ANDROID;
  if (!apiKey || apiKey.includes(ios ? 'placeholder' : 'PLACEHOLDER')) {
    logger.warn(`RevenueCat ${ios ? 'iOS' : 'Android'} API key is missing or placeholder. Skipping RevenueCat initialization.`);
    return false;
  }
  await Purchases.configure({ apiKey });
  return true;
}

export const BillingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // The store's answer (RevenueCat, phone only), whose it is, and who the store knows as signed in (undefined: whoever it
  // was at the last run of the app).
  const [storePro, setStorePro] = useState(false);
  const [storeRead, setStoreRead] = useState<StoreRead>(isWebBilling() ? 'none' : 'reading');
  const storeUser = useRef<string | null | undefined>(undefined);
  const storeIdentity = useRef<string | null | undefined>(undefined);
  const storeReadSeq = useRef(0);
  const storeAnswered = useRef(0);
  // The server's row for the signed-in user (all platforms: the purchase mirror and the trial), and whose it is.
  const [server, setServer] = useState<ServerEntitlement | null>(null);
  const serverUser = useRef<string | null>(null);
  // The same values as refs: the auth listener is registered once, so it must not read a stale render's state.
  const serverRef = useRef<ServerEntitlement | null>(null);
  const storeProRef = useRef(false);
  // undefined: the session has not been read yet.
  const [user, setUser] = useState<string | null | undefined>(undefined);
  const [serverFailed, setServerFailed] = useState(false);
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [packagesFailed, setPackagesFailed] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const configuredRef = useRef(false);
  // Bumped when a running trial reaches its end, so isPro is recomputed without a new read.
  const [clock, setClock] = useState(0);

  const trialActive = isTrialActive(server);
  // Either source is enough: the store may not answer, and the server's mirror may be late.
  const purchasePro = storePro || server?.tier === 'pro';
  const isPro = __DEV__ ? true : purchasePro || trialActive;

  /** Sets the store's Pro state from the customer info and returns the resulting isPro. */
  const checkProStatus = (customerInfo: CustomerInfo): boolean => {
    const pro = hasPro(customerInfo);
    storeProRef.current = pro;
    setStorePro(pro);
    setStoreRead('known');
    return proNow();
  };

  /** isPro from the refs, for a caller that cannot wait for the next render. */
  const proNow = (): boolean => __DEV__ || storeProRef.current || serverRef.current?.tier === 'pro' || isTrialActive(serverRef.current);

  // Every server read gets a number, and an answer counts unless a newer read has answered. It was "only the latest read's":
  // on a slow network the retry was asked before the answer came, so each answer was dropped for the next one (Ellenőr 15647:
  // a 20 s answer counted at 38 s). When the user changes, everything asked before counts as answered, so a slow read for the
  // previous user (or from before a sign-out) is dropped (Ellenőr 10162).
  const serverReadSeq = useRef(0);
  const serverAnswered = useRef(0);

  /**
   * Reads the server row of the signed-in user and returns the resulting isPro. A failed read keeps the previous
   * row when it is the same user (Ellenőr 10166: a re-delivered SIGNED_IN with a transient error must not drop a
   * paying or trial user to free); without an earlier row of this user it is null, "unknown" (12-31: it was "free",
   * so a paying user whose first read failed was offered Pro, and was not told that Play goes on charging). The row of
   * the user before is let go when the read starts, not when it answers: until then the new user is not known either.
   */
  const loadServer = async (userId: string | null | undefined): Promise<boolean> => {
    const seq = ++serverReadSeq.current;
    const id = userId ?? null;
    if (id !== serverUser.current || id === null) {
      serverAnswered.current = seq - 1;
      serverUser.current = id;
      serverRef.current = id === null ? FREE_ENTITLEMENT : null;
      setServer(serverRef.current);
      setServerFailed(false);
    }
    setUser(id);
    const take = (read: ServerEntitlement | null): boolean => {
      // "No answer" is the latest read's to say; an answer may also come from an earlier one.
      if (read === null ? seq !== serverReadSeq.current : seq <= serverAnswered.current) return false;
      if (read !== null) serverAnswered.current = seq;
      const next = read ?? serverRef.current;
      serverRef.current = next;
      setServer(next);
      setServerFailed(next === null);
      return proNow();
    };
    try {
      return await inTime(readServerEntitlement(id).then(take));
    } catch (e) {
      logger.warn('Reading the subscription tier failed:', getErrorMessage(e));
      return take(null);
    }
  };

  /**
   * Whether an answer of the store is about the signed-in user. Until it was told who that is, it speaks of whoever it
   * knew before: then a purchase counts only if that may be the same user (the app started without a network), and "no
   * purchase" says nothing.
   */
  const aboutThisUser = (pro: boolean): boolean =>
    !storeUser.current || storeIdentity.current === storeUser.current || (pro && storeIdentity.current === undefined);

  /** Asks the store about this user. A failed read keeps what is known of the same user, as with the row. */
  const readStore = async (userId: string | null): Promise<void> => {
    const seq = ++storeReadSeq.current;
    if (storeUser.current !== userId) {
      storeUser.current = userId;
      storeAnswered.current = seq - 1;
      storeProRef.current = false;
      setStorePro(false);
      setStoreRead('reading');
    }
    const ask = async (): Promise<void> => {
      if (userId !== null) {
        try {
          await Purchases.logIn(userId);
          storeIdentity.current = userId;
        } catch (e) {
          logger.warn('RevenueCat logIn failed (continuing):', getErrorMessage(e));
        }
      }
      const customerInfo = await Purchases.getCustomerInfo();
      // as with the row: unless a newer one has answered, or the user has changed
      if (seq <= storeAnswered.current) return;
      if (!aboutThisUser(hasPro(customerInfo))) throw new Error('the store does not know who signed in');
      storeAnswered.current = seq;
      checkProStatus(customerInfo);
    };
    try {
      await inTime(ask());
    } catch (e) {
      logger.warn('Reading the purchases from the store failed:', getErrorMessage(e));
      if (seq === storeReadSeq.current) setStoreRead((was) => (was === 'known' ? was : 'failed'));
    }
  };

  /** The packages to buy, until they have been read once. */
  const havePackages = useRef(false);
  const readPackages = async (): Promise<void> => {
    if (havePackages.current) return;
    try {
      await inTime(Purchases.getOfferings().then((offerings) => {
        setPackagesFailed(false);
        if (!offerings.current || offerings.current.availablePackages.length === 0) return;
        havePackages.current = true;
        setPackages(offerings.current.availablePackages);
      }));
    } catch (e) {
      setPackagesFailed(!havePackages.current);
      logger.warn('Reading the packages from the store failed:', getErrorMessage(e));
    }
  };

  /** Starts the store if it is not running; then `configured` is on. Whether there is a store to ask. */
  const openStore = async (): Promise<boolean> => {
    if (configuredRef.current) return true;
    try {
      const on = await startStore();
      if (!on) setStoreRead('none');
      configuredRef.current = on;
      setConfigured(on);
      return on;
    } catch (e) {
      logger.warn('Error setting up RevenueCat (prevented crash):', getErrorMessage(e));
      setStoreRead('failed');
      return false;
    }
  };

  const unknown = !__DEV__ && !isPro && user !== null && (user === undefined || server === null || storeRead === 'reading' || storeRead === 'failed');
  const reading = unknown && (user === undefined || (server === null && !serverFailed) || storeRead === 'reading');
  const failed = unknown && !reading;
  const reload = async () => {
    const userId = serverUser.current;
    await Promise.all([loadServer(userId), openStore().then((on) => (on ? Promise.all([readStore(userId), readPackages()]) : undefined))]);
  };
  const retries = useRef(0);
  useEffect(() => {
    if (!failed) { retries.current = 0; return; }
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const wait = () => {
      const after = RETRY_AFTER_MS[retries.current];
      if (over || after === undefined) return;
      timer = setTimeout(() => { retries.current++; void reload().then(wait); }, after);
    };
    wait();
    return () => { over = true; clearTimeout(timer); };
    // reload reads only refs, setters and module functions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);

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
      const store = await openStore();
      // Tie the RevenueCat identity to the Supabase user so the webhook's
      // app_user_id maps to profiles.id (Pro mirror). Anonymous until sign-in.
      let userId: string | null = null;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        userId = session?.user?.id ?? null;
        await loadServer(userId);
      } catch (e) {
        logger.warn('Reading the session for the Pro state failed:', getErrorMessage(e));
        // as signed out, until the auth listener says otherwise
        setUser((was) => was ?? null);
      }
      if (store) {
        // Somebody may have signed in or out while the row was read: then the listener below has asked about them.
        if (storeUser.current === undefined) await readStore(serverUser.current);
        await readPackages();
      }
      setIsLoading(false);
    };

    void setup();
    // it runs once, and what it calls reads only refs, setters and module functions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!configured) return;

    // Listen for customer info updates
    const customerInfoUpdateListener = (customerInfo: CustomerInfo) => {
      if (!aboutThisUser(hasPro(customerInfo))) return;
      // An older, slow question does not take this back. The one asked last still counts: the listener may speak from the
      // phone's memory, and that one comes from the store.
      storeAnswered.current = Math.max(storeAnswered.current, storeReadSeq.current - 1);
      checkProStatus(customerInfo);
    };
    
    Purchases.addCustomerInfoUpdateListener(customerInfoUpdateListener);

    return () => {
      Purchases.removeCustomerInfoUpdateListener(customerInfoUpdateListener);
    };
    // checkProStatus reads only refs, setters and module functions
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        void readStore(session.user.id);
        return;
      }
      if (storeUser.current) {
        // the purchase of the user who signed out is not the next one's
        storeUser.current = null;
        storeAnswered.current = ++storeReadSeq.current;
        storeProRef.current = false;
        setStorePro(false);
      }
      storeIdentity.current = null;
      Purchases.logOut().catch((e) =>
        logger.warn('RevenueCat logOut on sign-out failed:', getErrorMessage(e)));
    });
    return () => { authSub.subscription.unsubscribe(); };
    // readStore reads only refs, setters and module functions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured]);

  /**
   * The store's answer to a purchase or a restore that `asker` started. It is not the next user's, if somebody else has
   * signed in meanwhile (Ellenőr 15904: the next one stayed Pro). What the store was asked before it may still say "none".
   */
  const takeOwn = (customerInfo: CustomerInfo, asker: string | null | undefined): boolean => {
    // (undefined: started before the app knew who is signed in, so nobody has changed)
    if (asker !== undefined && storeUser.current !== asker) return proNow();
    storeAnswered.current = storeReadSeq.current;
    return checkProStatus(customerInfo);
  };

  // The paywall shows the message for each outcome; this context only reports it (no Alert of its own, so a
  // failure is never announced twice).
  const purchasePackage = async (pack: PurchasesPackage): Promise<PurchaseResult> => {
    if (!configured) {
      logger.warn('Cannot purchase package: RevenueCat is not configured.');
      return 'unavailable';
    }
    const asker = storeUser.current;
    try {
      setIsLoading(true);
      // After a trial the base plan itself, not the intro offer (one offer per new customer).
      const option = chooseSubscriptionOption(pack, introOfferEligible);
      const { customerInfo } = option
        ? await Purchases.purchaseSubscriptionOption(option)
        : await Purchases.purchasePackage(pack);
      takeOwn(customerInfo, asker);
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
    const asker = storeUser.current;
    try {
      setIsLoading(true);
      return { isPro: takeOwn(await Purchases.restorePurchases(), asker) };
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
      // (the row of whoever is signed in by now stays)
      if (serverUser.current === userId) await loadServer(userId);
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
    available: !!user && !unknown && server !== null && !server.trialStartedAt && !purchasePro,
    introOfferEligible,
  };

  return (
    <BillingContext.Provider
      value={{
        isPro,
        subscribed: __DEV__ ? true : purchasePro,
        purchaseOnRecord: __DEV__ ? true : purchasePro,
        packages,
        packagesFailed,
        purchasePackage,
        restorePurchases,
        isLoading,
        unknown,
        reading,
        reload,
        trial,
        startTrial,
      }}
    >
      {children}
    </BillingContext.Provider>
  );
};
